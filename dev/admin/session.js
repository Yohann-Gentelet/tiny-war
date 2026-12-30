import {squadSize} from '../../dist/game.js';
import {DAY_MINUTES_PER_SECOND,MINUTES_PER_DAY} from '../../dist/day-night.js';
import {chooseSeason,seasons} from '../../dist/seasons.js';
import {createWeather,isRain,refreshWeatherTemperature,setSnowCover,setWeather,snowCoverAt} from '../../dist/weather.js';

export const MAX_MAP_SEED=2**32-1;
export const timeScales=Object.freeze([0,.25,.5,1,2,3,4,5,10,20]);
let current;
let controlChanged=()=>{};
let matchControls;
let seasonMode='auto', mapSeedOverride;
let villageViewState, villageSeasonMode='auto', villageTimeScale=1;
export let showAllTroops=true;

export function setShowAllTroops(enabled) {
  showAllTroops=enabled;
}

export function developmentMatchOptions(options) {
  if (options?.mapSeed===undefined) return {...options,phased:false};
  return {...options,phased:false,mapSeed:mapSeedOverride??options.mapSeed,
    season:seasonMode==='auto' ? options.season : seasonMode};
}

export function bindMatchControls(controls) {
  matchControls=controls;
}

export function setMapSeed(seed) {
  if (!matchControls || (seed!==undefined && (!Number.isInteger(seed) || seed<0 || seed>MAX_MAP_SEED))) return false;
  mapSeedOverride=seed;
  matchControls.restart();
  return true;
}

function applySeason(state,mode) {
  const seed=state.map?.seed;
  const season=chooseSeason(mode,seed);
  if (season===state.season) return false;

  const {temperature,temperatureLimits}=createWeather(seed,season);
  const cover=snowCoverAt(state);
  state.season=season;
  state.weather={...state.weather,temperature,temperatureLimits,cover,sampledAt:state.time};
  const {kind,automatic}=state.weather;
  if (automatic && ((isRain(kind) && temperature<=0) || (kind==='snow' && temperature>0))) {
    setWeather(state,'auto');
  } else refreshWeatherTemperature(state);
  return true;
}

export function setSeasonMode(mode) {
  if (!current || (mode!=='auto' && !Object.hasOwn(seasons,mode))) return false;
  seasonMode=mode;
  if (applySeason(current.game,mode)) matchControls?.update();
  return true;
}

export function wrapVillageView(inner) {
  let virtualNow, lastNow;
  return function villageView(now,profile,level) {
    if (virtualNow===undefined) {
      virtualNow=now;
      lastNow=now;
    }
    const rawMs=Math.max(0,Math.min(100,now-lastNow));
    lastNow=now;
    let remaining=rawMs*villageTimeScale, view;
    do {
      const stepMs=Math.min(100,remaining);
      virtualNow+=stepMs;
      remaining-=stepMs;
      view=inner(virtualNow,profile,level);
      if (view!==villageViewState) {
        villageViewState=view;
        if (villageSeasonMode!=='auto') applySeason(view,villageSeasonMode);
      }
    } while (remaining>1e-6);
    return view;
  };
}

export function villageSession() {
  if (!villageViewState) return undefined;
  return {view:villageViewState,seasonMode:villageSeasonMode,timeScale:villageTimeScale};
}

export function setVillageTimeScale(scale) {
  if (!timeScales.includes(scale)) return false;
  villageTimeScale=scale;
  return true;
}

export function setVillageTimeOfDay(minute) {
  if (!villageViewState || !Number.isInteger(minute) || minute<0 || minute>=MINUTES_PER_DAY) return false;
  const elapsed=villageViewState.time*DAY_MINUTES_PER_SECOND;
  const shift=Math.max(0,Math.ceil((elapsed-minute)/MINUTES_PER_DAY))*MINUTES_PER_DAY;
  let dayStart=minute-elapsed+shift;
  if (dayStart+elapsed<minute+shift) dayStart+=1e-9;
  villageViewState.dayStart=dayStart;
  refreshWeatherTemperature(villageViewState);
  return true;
}

export function setVillageSeasonMode(mode) {
  if (mode!=='auto' && !Object.hasOwn(seasons,mode)) return false;
  villageSeasonMode=mode;
  if (villageViewState) applySeason(villageViewState,mode);
  return true;
}

export function setVillageWeather(mode) {
  return Boolean(villageViewState && setWeather(villageViewState,mode));
}

export function setVillageSnowCover(cover) {
  return Boolean(villageViewState && setSnowCover(villageViewState,cover));
}

export function recordMatch(game) {
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    house.level=3;
    delete house.specialization;
    house.stock=Array.from({length:5},()=>({count:squadSize(type,3),trainedAt:game.time}));
    house.progress=0;
  }
  for (const tower of game.towers) tower.devLocked=true;
  game.devTimeScale=1;
  current={game,solo:false,manual:true,blueAI:false,controlledTeam:0,waveDelay:null,timeScale:1,timeRemainder:0};
  setMilitiaPaused(true);
  controlChanged(0);
}

export function developmentSession() {
  return current;
}

export function developmentSnapshot(state) {
  // PeerJS cannot encode the host's Infinity sentinel for suspended waves.
  return Number.isFinite(state.nextWaveAt) ? state : {...state,nextWaveAt:null};
}

export function setTimeScale(scale) {
  if (!current || !timeScales.includes(scale)) return false;
  current.timeScale=scale;
  current.game.devTimeScale=scale;
  return true;
}

export function setTimeOfDay(minute) {
  if (!current || !Number.isInteger(minute) || minute<0 || minute>=MINUTES_PER_DAY) return false;
  const {game}=current;
  game.dayStart=minute-game.time*DAY_MINUTES_PER_SECOND;
  refreshWeatherTemperature(game);
  return true;
}

export function simulationSteps(game) {
  if (!current || current.game!==game) return 1;
  current.timeRemainder+=current.timeScale;
  const steps=Math.floor(current.timeRemainder+1e-9);
  current.timeRemainder-=steps;
  return steps;
}

export function setMilitiaPaused(paused) {
  if (!current || (current.waveDelay!==null)===paused) return;
  const {game}=current;
  if (paused) {
    current.waveDelay=Math.max(0,game.nextWaveAt-game.time);
    // The existing simulation skips the wave while its deadline is unreachable.
    game.nextWaveAt=Infinity;
  } else {
    game.nextWaveAt=game.time+current.waveDelay;
    current.waveDelay=null;
  }
}

export function setPassiveMode(enabled) {
  if (!current) return;
  const {game}=current;
  if (enabled) {
    game.passiveCombat=true;
    game.arrows=[];
    game.stones=[];
  } else delete game.passiveCombat;
}

export function controlOpponent(red,blue) {
  const session=current;
  session.solo=true;
  return game=>{
    if (current!==session || session.game!==game) return;
    if (session.blueAI) blue?.(game);
    if (!session.manual) red(game);
  };
}

export function takeManualControl(enabled) {
  return setAIControl(1,enabled!==true);
}

export function isAIControlled(team) {
  return current?.solo===true && (team===0 ? current.blueAI : !current.manual);
}

function syncControlledTeam() {
  const team=current.controlledTeam;
  if (!isAIControlled(team)) return;
  if (!isAIControlled(1-team)) setControlledTeam(1-team);
  else controlChanged(team);
}

export function setAIControl(team,enabled) {
  if (!current?.solo || (team!==0 && team!==1)) return false;
  if (enabled===true && !isAIControlled(team)) setMilitiaPaused(false);
  if (team===0) current.blueAI=enabled===true;
  else current.manual=enabled!==true;
  syncControlledTeam();
  return true;
}

export function canStartAIDuel() {
  return (current?.solo && current.game.winner===null) || Boolean(matchControls?.canStartSolo?.());
}

export function startAIDuel() {
  if (!canStartAIDuel()) return false;
  const enableAI=()=>{
    current.blueAI=true;
    current.manual=false;
    setMilitiaPaused(false);
    syncControlledTeam();
  };
  if (!current?.solo || current.game.winner!==null) matchControls.startSolo(enableAI);
  else enableAI();
  return true;
}

export function bindControlledTeam(callback) {
  controlChanged=callback;
}

export function setControlledTeam(team) {
  if (!current?.solo || (team!==0 && team!==1) || isAIControlled(team)) return false;
  if (current.controlledTeam!==team) {
    current.controlledTeam=team;
    controlChanged(team);
  }
  return true;
}
