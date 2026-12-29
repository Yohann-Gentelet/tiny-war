import {squadSize} from '../../dist/game.js';
import {DAY_MINUTES_PER_SECOND,MINUTES_PER_DAY,timeOfDay} from '../../dist/day-night.js';
import {chooseSeason,seasons} from '../../dist/seasons.js';
import {createWeather,isRain,refreshWeatherTemperature,setWeather,snowCoverAt} from '../../dist/weather.js';

export const MAX_MAP_SEED=2**32-1;
export {DEFAULT_MAP_SEED} from './training-ground.js';
export const timeScales=Object.freeze([0,.25,.5,1,2,3,4,5,10,20]);
let current;
let controlChanged=()=>{};
let matchControls;
let mapSeedOverride;
export let showAllTroops=true;

export function setShowAllTroops(enabled) {
  showAllTroops=enabled;
}

export function developmentMatchOptions(options) {
  // Keep the unseeded placeholder used before joining a match.
  const mapSeed=options?.mapSeed===undefined ? undefined : mapSeedOverride??options.mapSeed;
  return {...options,phased:false,mapSeed,season:'spring'};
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

export function setSeasonMode(mode) {
  if (!current || (mode!=='auto' && !Object.hasOwn(seasons,mode))) return false;
  current.seasonMode=mode;
  const {game}=current, seed=game.map?.seed;
  const season=chooseSeason(mode,seed);
  if (season===game.season) return true;

  const {temperature,temperatureLimits}=createWeather(seed,season);
  const cover=snowCoverAt(game);
  game.season=season;
  game.weather={...game.weather,temperature,temperatureLimits,cover,sampledAt:game.time};
  const {kind,automatic}=game.weather;
  if (automatic && ((isRain(kind) && temperature<=0) || (kind==='snow' && temperature>0))) {
    setWeather(game,'auto');
  } else refreshWeatherTemperature(game);
  matchControls?.update();
  return true;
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
  game.devFrozenMinute=MINUTES_PER_DAY/2;
  game.dayStart=game.devFrozenMinute-game.time*DAY_MINUTES_PER_SECOND;
  setWeather(game,'clear');
  // There is no previous forecast to blend in at the start of a new match.
  game.weather.previousKind=null;
  game.weather.cover=0;
  current={game,seasonMode:game.season,solo:false,manual:true,blueAI:false,controlledTeam:0,waveDelay:null,timeScale:1,timeRemainder:0,singleSteps:0};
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
  current.singleSteps=0;
  return true;
}

// Keep the ordinary tick (including the AI and visibility) in charge of each step.
export function stepPausedSolo() {
  if (!current?.solo || current.timeScale!==0 || current.game.winner!==null) return false;
  current.singleSteps++;
  return true;
}

export function canStartTraining() {
  return Boolean(matchControls?.canStartSolo?.());
}

export function startTraining(setup,fitView=false) {
  if (!canStartTraining()) return false;
  mapSeedOverride=undefined;
  matchControls.startSolo(()=>{
    setTimeScale(0);
    setup(current.game);
    matchControls.centerTraining?.(fitView);
  });
  return true;
}

export function setTimeOfDay(minute) {
  if (!current || !Number.isInteger(minute) || minute<0 || minute>=MINUTES_PER_DAY) return false;
  const {game}=current;
  if (game.devFrozenMinute!==undefined) game.devFrozenMinute=minute;
  game.dayStart=minute-game.time*DAY_MINUTES_PER_SECOND;
  refreshWeatherTemperature(game);
  matchControls?.update();
  return true;
}

export function setDayFrozen(frozen) {
  if (!current || typeof frozen!=='boolean') return false;
  const {game}=current;
  if (frozen) game.devFrozenMinute=timeOfDay(game);
  else delete game.devFrozenMinute;
  matchControls?.update();
  return true;
}

export function simulationSteps(game) {
  if (!current || current.game!==game) return 1;
  if (current.singleSteps>0) {
    current.singleSteps--;
    return 1;
  }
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
  session.game.devFreePlacement=true;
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
