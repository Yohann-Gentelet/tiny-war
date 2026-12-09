import {squadSize} from '../../dist/game.js';
import {DAY_MINUTES_PER_SECOND,MINUTES_PER_DAY} from '../../dist/day-night.js';

let current;
let controlChanged=()=>{};

export function recordMatch(game) {
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    house.level=3;
    delete house.specialization;
    house.stock=Array.from({length:5},()=>({count:squadSize(type,3),trainedAt:game.time}));
    house.progress=0;
  }
  game.units=game.units.filter(unit=>!unit.militia);
  for (const tower of game.towers) tower.devLocked=false;
  game.devTimeScale=1;
  current={game,solo:false,manual:true,controlledTeam:0,waveDelay:null,timeScale:1,timeRemainder:0};
  controlChanged(0);
  setMilitiaPaused(true);
}

export function developmentSession() {
  return current;
}

export function setTimeScale(scale) {
  if (!current || ![0,.25,.5,1,2,3,4,5].includes(scale)) return false;
  current.timeScale=scale;
  current.game.devTimeScale=scale;
  return true;
}

export function setTimeOfDay(minute) {
  if (!current || !Number.isInteger(minute) || minute<0 || minute>=MINUTES_PER_DAY) return false;
  const {game}=current;
  game.dayStart=minute-game.time*DAY_MINUTES_PER_SECOND;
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
  } else delete game.passiveCombat;
}

export function controlOpponent(automatic) {
  const session=current;
  session.solo=true;
  return game=>{
    if (session.game!==game || !session.manual) automatic(game);
  };
}

export function takeManualControl(enabled) {
  if (!current?.solo) return false;
  current.manual=enabled===true;
  if (!current.manual) setControlledTeam(0);
  return true;
}

export function bindControlledTeam(callback) {
  controlChanged=callback;
}

export function setControlledTeam(team) {
  if (!current?.solo || (team!==0 && team!==1) || (team===1 && !current.manual)) return false;
  if (current.controlledTeam!==team) {
    current.controlledTeam=team;
    controlChanged(team);
  }
  return true;
}
