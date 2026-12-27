import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,loadEngines} from './combat-reference.mjs';
import {breach,rush} from './breach-scenes.mjs';
import {createStateSender,createStateReceiver} from '../dist/state-sync.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createObserver,loadProbeEngine} from './movement-characterization-probe.mjs';

const {plain,observed}=await loadEngines();
const probe=await loadProbeEngine();

for (const type of ['soldier','cavalry','horseArcher','archer']) test(type+' receives another destination after settling, with console parity',()=>{
  function replay(runtime) {
    const {engine,executeOrder}=runtime;
    const game=engine.create({season:'summer'});
    game.units=[];
    game.nextWaveAt=Infinity;
    game.villages[0][type].stock.push(1);
    const send=message=>assert.ok(executeOrder(game,0,message).ok);
    send({action:'deploy',troop:type,x:0,z:25,formation:'free'});
    const [unit]=game.units;
    const trace=[];
    for (const z of [16,9]) {
      const start=unit.z;
      send({action:'redirect',unit:unit.id,squad:unit.squad,x:0,z});
      for (let i=0;i<120;i++) {
        engine.step(game,.05);
        trace.push([unit.x,unit.z,unit.heading,unit.order]);
      }
      assert.equal(unit.order,'waiting');
      assert.ok(start-unit.z>5 && Math.hypot(unit.x,unit.z-z)<3.5);
      assert.deepEqual(trace.at(-1),trace.at(-2));
    }
    return trace;
  }
  observed.engine.setCombatObserver(()=>{});
  try { assert.deepEqual(replay(observed),replay(plain)); }
  finally { observed.engine.setCombatObserver(undefined); }
});
const dt=.05;

test('guest assault replays once and renders the admitted position through filtered deltas',()=>{
  const {game,attackers}=rush(plain,{guest:true});
  const direct=rush(plain);
  const sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  const wire=value=>JSON.parse(JSON.stringify(value));
  let deltas=0, seen=false;
  for (let tick=0;tick<=24;tick++) {
    if (tick) {
      plain.engine.step(game,dt);
      plain.engine.step(direct.game,dt);
    }
    assert.deepEqual(attackers.map(pose),direct.attackers.map(pose));
    if (tick%2) continue;
    const filtered=wire(plain.engine.snapshot(game,1));
    const message=wire(sender.update(7,filtered));
    if (message.type==='state-delta') deltas++;
    const received=receiver.update(message);
    const own=state=>state.units.find(u=>u.id===attackers[0].id);
    assert.deepEqual(pose(own(received)),pose(attackers[0]));
    assert.ok(received.squads.every(s=>!('slots' in s)));
    playback.push(received);
    const frame=playback.sample(tick*50);
    if (Math.hypot(own(frame).x,own(frame).z)<.06) seen=true;
  }
  assert.ok(deltas>0 && seen);
  function pose({x,z,heading,hp}) { return {x,z,heading,hp}; }
});
const separation=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

for (const team of [0,1]) for (const reversed of [false,true]) {
  const label='team '+team+', reversed='+reversed;
  for (const distance of [1.05,1.4,3]) test('relief at distance '+distance+', '+label,()=>{
    const {game,unit,relief,side,guards,spacing}=breach(plain,{team,reversed,distance});
    const diameter=2*plain.engine.troopStats('soldier',1).radius;
    const rear=relief.z*side;
    let closest=Infinity;
    for (let i=0;i<60;i++) {
      plain.engine.step(game,dt);
      for (const guard of guards) if (guard.hp>0) closest=Math.min(closest,separation(unit,guard));
    }
    assert.ok(closest>=diameter-1e-6,'clearance '+closest);
    assert.ok(Math.abs(unit.x)<spacing/2);
    if (distance===3) {
      assert.ok(relief.z*side<.06 && unit.z*side<=-diameter);
    } else if (distance===1.4) {
      assert.ok(relief.z*side>.06 && relief.z*side<rear && unit.z*side<0);
    } else {
      assert.ok(unit.z*side>0 && relief.z*side>=diameter);
      unit.hp=1;
      relief.hit=0;
      for (let i=0;i<80;i++) plain.engine.step(game,dt);
      assert.ok(unit.hp<=0 && Math.hypot(relief.x,relief.z)<.06);
    }
  });

  for (const losses of [0,1,3]) test('rider against '+losses+' missing guards, '+label,()=>{
    const {game,unit,side,guards,spacing}=breach(plain,{team,reversed,type:'cavalry',distance:5,rows:1,losses});
    const required=plain.engine.troopStats('soldier',1).radius+plain.engine.troopStats('cavalry',1).radius;
    assert.equal((losses+1)*spacing>2*required,losses===3);
    for (let i=0;i<60;i++) {
      plain.engine.step(game,dt);
      for (const guard of guards) if (guard.hp>0) assert.ok(separation(unit,guard)>=required-1e-6);
      if (losses<3) assert.ok(unit.z*side<0);
    }
    if (losses===3) assert.ok(unit.z*side>3);
  });
}

function column(engine,count) {
  const {game,deploy,place}=fixture({engine},0);
  const line=deploy(0,{count:9,role:'pikeman',level:3});
  const pikes=place(line,0,0);
  const target=pikes.toSorted((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z))[0];
  assert.ok(engine.setPikes(game,0,line.id,true));
  const riders=[];
  for (let i=0;i<count;i++) {
    const squad=deploy(1,{type:'cavalry',formation:'free'});
    const [unit]=place(squad,0,-8-1.6*i);
    assert.ok(engine.chargeSquad(game,1,squad.id,target.id).ok);
    riders.push(unit);
  }
  return {game,riders,pikes};
}

test('following riders cannot push the stopped leader or restore its charge',()=>{
  function run(count) {
    const {game,riders,pikes}=column(probe,count);
    const leader=riders[0], frames=[], trace=[];
    probe.setProbe(createObserver([leader.id],frame=>frames.push(frame.units[0])));
    try {
      for (let i=0;i<75;i++) {
        probe.step(game,dt);
        assert.ok(riders.every(u=>u.z<-1));
        assert.ok(pikes.every(u=>u.hp===60));
        trace.push([leader.x,leader.z,leader.hp]);
      }
    } finally { probe.setProbe(undefined); }
    return {frames,trace};
  }
  const solo=run(1), columnRun=run(5);
  assert.deepEqual(columnRun.trace,solo.trace);
  const stopped=columnRun.trace.findIndex(([, ,hp])=>hp<columnRun.trace[0][2]);
  assert.ok(stopped>0);
  assert.ok(columnRun.frames.slice(0,stopped).some(row=>row.plan.rider?.armed));
  for (const row of columnRun.frames.slice(stopped+1)) assert.equal(row.plan.rider?.armed,false);
});
