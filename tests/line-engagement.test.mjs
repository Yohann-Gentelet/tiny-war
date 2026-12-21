import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=horse-archer1';
import {executeOrder} from '../dist/duel-orders.js';
import {fixture,loadEngines} from './combat-reference.mjs';

const plain={engine,executeOrder};
function lines(runtime,team,count,posture,{wide=false,drag=false,offset=0}={}) {
  const {game,deploy,place,order}=fixture(runtime,team);
  const own=deploy(team,{count}), enemy=deploy(1-team,{count:count/2});
  if (wide) {
    game.time=4;
    for (const squad of [own,enemy]) order(squad.team,{action:'resize',squad:squad.id,columns:squad.ids.length});
    for (let i=0;i<200;i++) runtime.engine.step(game,.05);
    assert.ok(!own.reforming && !enemy.reforming);
  }
  const sign=team ? -1 : 1;
  const defenders=place(own,0,sign*5), attackers=place(enemy,offset,-sign*5);
  order(team,{action:'posture',squads:[own.id],posture});
  const target=defenders[0];
  order(1-team,drag ? {action:'redirect',unit:attackers[0].id,squad:enemy.id,x:target.x,z:target.z,target:String(own.id)}
    : {action:'attack',squads:[enemy.id],target:target.id});
  return {game,own,enemy,defenders,attackers,sign,order};
}

// A hit is counted on the tick the weapon actually fires. Merely moving a
// wing or entering the target's search radius is not evidence of a wrap.
function encounter(runtime,team,count,posture,options,dt=.05) {
  const {game,own,enemy,defenders,attackers,sign}=lines(runtime,team,count,posture,options);
  const halfWidth=Math.max(...attackers.map(u=>Math.abs(u.x)));
  const wings=new Map(defenders.filter(u=>Math.abs(u.x)>halfWidth+.2).map(u=>[u,Math.sign(u.x)]));
  const fought=new Set(), behind=new Set(), flanks=new Set();
  const trace=[];
  for (let i=0;i<Math.round(16/dt);i++) {
    const ready=defenders.map(u=>u.hit);
    const living=attackers.filter(u=>u.hp>0);
    if (!living.length) break;
    const front=Math.max(...living.map(u=>sign*u.z)), rear=Math.min(...living.map(u=>sign*u.z));
    runtime.engine.step(game,dt);
    const active=runtime.engine.squadActiveOrder(game,own.id);
    assert.notEqual(active,'return','the wings were recalled during the melee');
    assert.equal(game.squads.filter(s=>s.team===team).length,1);
    assert.deepEqual([own.defendX,own.defendZ],[0,sign*5]);
    assert.ok(Math.hypot(own.x,own.z-sign*5)<=engine.pursuitRadius[posture]+1e-6);
    for (const [j,u] of defenders.entries()) {
      if (!wings.has(u) || u.hit<=ready[j]) continue;
      fought.add(u.id);
      if (sign*u.z<front+.45) flanks.add(wings.get(u));
      if (sign*u.z<rear-.01) behind.add(wings.get(u));
    }
    trace.push([active,own.x,own.z,...game.units.flatMap(u=>[u.id,u.x,u.z,u.heading,u.hp,u.hit])]);
  }
  assert.equal(flanks.size,2);
  assert.equal(behind.size,2);
  assert.ok(fought.size>=wings.size*.75);
  for (let i=0;i<600;i++) runtime.engine.step(game,.05);
  assert.equal(enemy.ids.length,0);
  assert.equal(runtime.engine.squadActiveOrder(game,own.id),'waiting');
  assert.ok(own.cohesive);
  assert.ok(Math.hypot(own.x-own.defendX,own.z-own.defendZ)<.15);
  if (posture==='engage') assert.deepEqual([own.defendX,own.defendZ],[0,sign*5]);
  else assert.ok(sign*own.defendZ<3);
  return trace;
}

test('36 vs 18, both wings engage beyond the rear rank and return only after fighting',async()=>{
  const {plain,observed}=await loadEngines();
  observed.engine.setCombatObserver(()=>{});
  assert.deepEqual(encounter(observed,0,36,'engage',{}),encounter(plain,0,36,'engage',{}));
});

test('the opposite camp wraps a smaller Line after a drag attack',()=>{
  encounter(plain,1,36,'engage',{drag:true});
});

test('Assault wraps both flanks and regroups on the ground taken',()=>{
  encounter(plain,0,36,'assault',{});
});

for (const dt of [.025,.05,.1]) test('single ranks, 24 vs 12, outer soldiers reach the rear at dt='+dt,()=>{
  encounter(plain,1,24,'engage',{wide:true,drag:true},dt);
});

test('Hold keeps its wings on station against a shorter Line',()=>{
  const {game,own,defenders}=lines(plain,0,36,'hold');
  const wings=defenders.filter(u=>Math.abs(u.x)>6.2).map(u=>[u,u.x,u.z]);
  assert.ok(wings.length>=2);
  for (let i=0;i<220;i++) {
    engine.step(game,.05);
    assert.equal(engine.squadActiveOrder(game,own.id),'hold');
    for (const [unit,x,z] of wings) assert.ok(Math.hypot(unit.x-x,unit.z-z)<.15);
  }
  assert.ok(defenders.some(u=>u.hp<engine.soldier.hp));
});

test('reaching the pursuit limit in an off-center fight still allows local flank attacks',()=>{
  const {game,own,defenders,attackers,order}=lines(plain,0,36,'engage',{offset:5});
  const freeWing=defenders.filter(u=>u.x< -3);
  let reached=false, joined=false;
  for (let i=0;i<320;i++) {
    const before=freeWing.map(u=>u.hit);
    engine.step(game,.05);
    const gap=Math.hypot(own.x,own.z-5);
    assert.ok(gap<=4.000001);
    if (reached) {
      assert.equal(engine.squadActiveOrder(game,own.id),'react');
      joined ||= freeWing.some((u,j)=>u.hit>before[j]);
    }
    reached ||= gap>3.99;
  }
  assert.ok(reached && joined);
  assert.ok(attackers.some(u=>u.hp>0));
  order(0,{action:'rally',squads:[own.id],x:-16,z:9});
  engine.step(game,.05);
  assert.equal(engine.squadActiveOrder(game,own.id),'rally');
});

test('an isolated enemy in contact cannot drag the wings after its retreating comrades',()=>{
  const {game,deploy,place,order}=fixture(plain,0);
  const line=deploy(0,{count:18}), small=deploy(1,{count:6});
  const defenders=place(line,0,10), attackers=place(small,0,8.34);
  for (const unit of [...defenders,...attackers]) unit.hp=1000;
  order(0,{action:'posture',squads:[line.id],posture:'engage'});
  for (let i=0;i<440;i++) {
    if (i>=40 && i%4===0) {
      for (const u of attackers.slice(1)) u.z-=.18;
      small.z-=.18;
    }
    engine.step(game,.05);
    if (i===20) assert.equal(engine.squadActiveOrder(game,line.id),'react');
    assert.ok(defenders.every(u=>u.z>1),'a soldier followed the distant group out of the contested area');
  }
  assert.ok(attackers[1].z< -8);
  assert.equal(line.defendZ,10);
});

test('small withdrawals break contact without resetting the original pursuit budget',()=>{
  const {game,deploy,place,order}=fixture(plain,0);
  const line=deploy(0,{count:18}), small=deploy(1,{count:6});
  const defenders=place(line,0,10), attackers=place(small,0,8.34);
  for (const unit of [...defenders,...attackers]) unit.hp=1000;
  order(0,{action:'posture',squads:[line.id],posture:'engage'});
  let engaged=false, returned=false;
  for (let i=0;i<420;i++) {
    if (i>=40 && i%4===0) {
      for (const u of attackers) u.z-=.18;
      small.z-=.18;
    }
    engine.step(game,.05);
    const active=engine.squadActiveOrder(game,line.id);
    engaged ||= active==='react';
    returned ||= active==='return';
    assert.ok(Math.hypot(line.x,line.z-10)<=engine.pursuitRadius.engage+1e-6);
  }
  assert.ok(engaged && returned);
  assert.equal(engine.squadActiveOrder(game,line.id),'waiting');
  assert.ok(Math.hypot(line.x,line.z-10)<.12 && line.cohesive);
});
