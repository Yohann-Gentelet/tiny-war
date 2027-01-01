import assert from 'node:assert/strict';
import test from 'node:test';
import {withReference,withCombatTrials} from '../dev/admin/pressure-experiment.mjs';
import {chargeScenes} from '../dev/admin/charge-scenes.js';
import {dt,fixture,loadEngines,seed} from './combat-reference.mjs';
import {preparePressure} from './pressure-comparison.mjs';

const field=await loadEngines({transform:source=>source+
  '\nexport const speedOf=unit=>mountedSpeed.get(unit)??0;'});
const reference=await loadEngines({training:'ground',transform:withReference});
const live=await loadEngines({training:'ground'});
const trials=await loadEngines({training:'ground',transform:withCombatTrials});

function ride(runtime) {
  const {game,order,engine}=fixture(runtime,0,false);
  game.villages[0].cavalry.stock.push(1);
  order(0,{action:'deploy',troop:'cavalry',formation:'free',x:14,z:30});
  const [rider]=game.units;
  const frames=[];
  function tick(count) {
    for (let i=0;i<count;i++) {
      engine.step(game,dt);
      frames.push([rider.x,rider.z,rider.heading,rider.order,engine.speedOf(rider)]);
    }
  }
  tick(5);
  assert.equal(rider.z,30);
  for (const z of [20,30]) {
    const start=rider.z;
    order(0,{action:'redirect',unit:rider.id,x:14,z});
    tick(40);
    assert.ok(Math.abs(rider.z-start)>2 && engine.speedOf(rider)>0);
    tick(100);
    assert.equal(rider.order,'waiting');
    assert.ok(Math.hypot(rider.x-14,rider.z-z)<3.5);
    assert.ok(Math.cos(rider.heading)*Math.sign(z-start)>.95);
    assert.equal(engine.speedOf(rider),0);
    const rest=frames.at(-1);
    tick(10);
    assert.deepEqual(frames.at(-1),rest);
  }
  return frames;
}

test('a deployed rider settles, reverses on a second public order and stops again',()=>{
  assert.deepEqual(ride(field.observed),ride(field.plain));
});

function compare(actual,expected) {
  for (const [i,frame] of expected.entries()) assert.ok(actual[i]===frame,'Divergence at step '+(i+1));
}

function replay(runtime,enabled,id='H1') {
  const {engine}=runtime;
  const line=chargeScenes.find(scene=>scene.id==='H1');
  const scene=id==='attack' ? {...line,charge:false} : chargeScenes.find(scene=>scene.id===id);
  const {game,attackers,defenders}=preparePressure(runtime,scene);
  if (!enabled) engine.setCombatReference?.(game);
  let state=seed;
  const random=Math.random;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  const events=[];
  if (runtime.createCombatLog) engine.setCombatObserver((game,event)=>events.push(event));
  try {
    const frames=[];
    for (let i=0;i<160;i++) {
      engine.step(game,dt);
      frames.push(JSON.stringify([engine.snapshot(game,0),engine.snapshot(game,1),game.squads.map(s=>s.slots)]));
    }
    if (id==='H3') assert.ok(attackers.some(u=>u.stagger>0 || u.hp<engine.cavalry.hp));
    else assert.ok(defenders.some(u=>u.hp<engine.troopStats(u.type,u.level).hp));
    if (runtime.createCombatLog) assert.ok(events.length);
    return frames;
  } finally {
    Math.random=random;
    if (runtime.createCombatLog) engine.setCombatObserver(null);
  }
}

test('disabled breakthrough reproduces 7A and combat observation preserves the active charge',()=>{
  const baseline=replay(reference.plain,false);
  compare(replay(trials.plain,false),baseline);
  const active=replay(live.plain,true);
  assert.ok(active.some((frame,i)=>frame!==baseline[i]));
  compare(replay(live.observed,true),active);
  compare(replay(trials.plain,true),active);
});

test('planted pikes preserve the 7A trajectory through the interception',()=>{
  compare(replay(live.plain,true,'H3'),replay(reference.plain,false,'H3'));
});

test('a public rally after impact supersedes the return to the original fight',()=>{
  const {engine,executeOrder}=live.plain;
  const {game,attackers,defenders,red}=preparePressure(live.plain,chargeScenes.find(s=>s.id==='H1'));
  const squad=game.squads.find(s=>s.id===attackers[0].squad);
  for (let i=0;i<100 && squad.chargePhase!=='melee';i++) engine.step(game,dt);
  assert.equal(squad.chargePhase,'melee');
  // Remove the physical obstruction so only the order priority is under test.
  for (const defender of defenders) defender.hp=0;
  assert.ok(executeOrder(game,red,{action:'rally',squads:[squad.id],x:12,z:0}).ok);
  for (let i=0;i<240;i++) engine.step(game,dt);
  assert.equal(squad.x,12);
  for (const rider of attackers) {
    assert.equal(rider.order,'waiting');
    assert.ok(rider.x>8);
  }
});

test('ordinary mounted attacks keep 7A motion even with a long approach',()=>{
  compare(replay(live.plain,true,'attack'),replay(reference.plain,false,'attack'));
});
