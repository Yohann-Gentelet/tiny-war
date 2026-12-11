import assert from 'node:assert/strict';
import test from 'node:test';
import {create, squadSize, step} from '../dist/game.js';
import {createOpponent} from '../dist/opponent.js';

// The development console starts every house at level 3, where the AI chooses shieldbearers.
function levelThreeDuel(mapSeed) {
  const game=create({mapSeed});
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    house.level=3;
    house.stock=Array.from({length:5},()=>({count:squadSize(type,3),trainedAt:game.time}));
  }
  const red=createOpponent(1), blue=createOpponent(0);
  return seconds=>{
    for (let tick=0;tick<Math.round(seconds/.05);tick++) {
      red(game);
      blue(game);
      step(game,.05);
    }
    return game;
  };
}

function escorts(game) {
  const shields=new Map();
  for (const unit of game.units) {
    if (unit.escort===undefined) continue;
    const key=unit.team+':'+unit.escort;
    if (!shields.has(key)) shields.set(key,new Set());
    shields.get(key).add(unit.squad);
  }
  return shields;
}

function centroid(game,squad) {
  const members=game.units.filter(unit=>unit.squad===squad);
  return members.length ? {
    x:members.reduce((sum,unit)=>sum+unit.x,0)/members.length,
    z:members.reduce((sum,unit)=>sum+unit.z,0)/members.length
  } : null;
}

const mapSeed=3601908955;

test('the AI gives each archer squad at most one shield squad', () => {
  const game=levelThreeDuel(mapSeed)(30);
  const shields=escorts(game);
  assert.ok(shields.size>=2);
  for (const [archers,squads] of shields) assert.equal(squads.size,1,`archers ${archers} have shields ${[...squads]}`);
});

test('AI shield squads keep up with the archers they escort', () => {
  const game=levelThreeDuel(mapSeed)(60);
  const gaps=[];
  for (const [key,squads] of escorts(game)) {
    const archers=centroid(game,Number(key.split(':')[1]));
    if (!archers) continue;
    for (const squad of squads) {
      const shields=centroid(game,squad);
      gaps.push(Math.hypot(shields.x-archers.x,shields.z-archers.z));
    }
  }
  gaps.sort((a,b)=>a-b);
  assert.ok(gaps.length>=4);
  // Fighting can pull a single pair apart. Stalled escorts once left the median above 20 tiles.
  const median=gaps[gaps.length>>1];
  assert.ok(median<8,`median shield gap ${median.toFixed(1)} tiles (${gaps.map(gap=>gap.toFixed(0))})`);
});
