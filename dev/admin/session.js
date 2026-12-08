import {squadSize} from '../../dist/game.js';

let current;

export function recordMatch(game) {
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    house.level=3;
    delete house.specialization;
    house.stock=Array.from({length:5},()=>({count:squadSize(type,3),trainedAt:game.time}));
    house.progress=0;
  }
  game.units=game.units.filter(unit=>!unit.militia);
  current={game,solo:false,manual:true,waveDelay:null};
  setMilitiaPaused(true);
}

export function developmentSession() {
  return current;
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
  return true;
}
