import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=horse-archer1';
import {executeOrder} from '../dist/duel-orders.js';
import {SPECIALIZATIONS,specializedTroopStats} from '../dist/specializations.js?v=horse-archer1';
import {angleDifference,mountedStep} from '../dist/mounted-motion.js';
import {fixture} from './combat-reference.mjs';

const field=()=>fixture({engine,executeOrder},0,false);
const rad=degrees=>degrees*Math.PI/180;
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} vs ${expected}`);

// Each experiment changes just one entry in this test process.
function override(t,entry,key,value) {
  const original=Object.getOwnPropertyDescriptor(entry,key);
  t.after(()=>original ? Object.defineProperty(entry,key,original) : delete entry[key]);
  entry[key]=value;
}

test('orientation defaults propagate across levels without adding melee sectors to bows or siege',()=>{
  for (const level of [1,3,engine.MAX_LEVEL]) {
    for (const type of Object.keys(engine.troops)) {
      const base=engine.troopStats(type,level);
      const mounted=type==='cavalry' || type==='horseArcher';
      assert.equal(base.turnRate,mounted ? 3 : type==='soldier' ? 4*Math.PI/3 : undefined);
      assert.equal(base.meleeArc,type==='soldier' || type==='cavalry' ? 2*Math.PI/3 : undefined);
      for (const role of Object.keys(SPECIALIZATIONS[type])) {
        const stats=specializedTroopStats({type,role},base);
        assert.equal(stats.turnRate,base.turnRate);
        assert.equal(stats.meleeArc,base.meleeArc);
      }
    }
  }
});

test('pike setup overrides the rate, installation overrides the full arc and release restores inheritance',t=>{
  const base=engine.troopStats('soldier',3);
  const role=SPECIALIZATIONS.soldier.pikeman;
  override(t,role,'orientation',{...role.orientation,turnRate:2,meleeArc:rad(150)});
  const {game,deploy,order}=field();
  const squad=deploy(0,{role:'pikeman',level:3});
  const pike=game.units[0];
  const read=()=>{
    const {turnRate,meleeArc}=specializedTroopStats(pike,base);
    return [turnRate,meleeArc];
  };
  assert.deepEqual(read(),[2,rad(150)]);
  const plant=planted=>order(0,{action:'pikes',squad:squad.id,planted});
  plant(true);
  engine.step(game,1.2);
  assert.deepEqual(read(),[Math.PI/2,rad(150)]);
  engine.step(game,.05);
  assert.deepEqual(read(),[Math.PI/2,Math.PI/2]);
  plant(false);
  assert.deepEqual(read(),[2,rad(150)]);
  assert.equal(base.turnRate,4*Math.PI/3);
  assert.equal(base.meleeArc,2*Math.PI/3);
});

test('an installed arc override controls both frontal priority and the actual strike',t=>{
  override(t,SPECIALIZATIONS.soldier.pikeman.orientation,'planted',{meleeArc:rad(140)});
  const {game,place,deploy,order}=field();
  const [pike]=place(deploy(1,{role:'pikeman',level:3}),0,0);
  order(1,{action:'pikes',squad:pike.squad,planted:true});
  engine.step(game,1.25);
  const [lure]=place(deploy(0),0,-1.1);
  const [rider]=place(deploy(0,{type:'cavalry'}),2*Math.sin(rad(65)),2*Math.cos(rad(65)));
  engine.step(game,.05);
  assert.equal(lure.hp,engine.soldier.hp);
  assert.equal(rider.stagger,1.2);
  close(pike.heading,rad(4.5));
});

function firstStep(type,role) {
  const {game,deploy,place,order}=field();
  const [unit]=place(deploy(1,{type,role,level:3}),0,0);
  const distance=type==='soldier' ? 1.08 : 1.3;
  const [enemy]=place(deploy(0),distance*Math.sin(rad(75)),distance*Math.cos(rad(75)));
  enemy.hit=100;
  order(1,{action:'attack',squads:[unit.squad],target:enemy.id});
  engine.step(game,.05);
  return {heading:unit.heading,hit:unit.hit>0};
}

test('a slower infantry role keeps its inherited strike sector without slowing its peers',t=>{
  override(t,SPECIALIZATIONS.soldier.shieldbearer,'orientation',{turnRate:1});
  const shield=firstStep('soldier','shieldbearer'), peer=firstStep('soldier');
  close(shield.heading,.05);
  close(peer.heading,rad(12));
  assert.equal(shield.hit,false);
  assert.equal(peer.hit,false);
  const base=engine.troopStats('soldier',3);
  override(t,base,'meleeArc',rad(160));
  assert.ok(firstStep('soldier','shieldbearer').hit);
  assert.equal(engine.troopStats('soldier',1).meleeArc,rad(120));
});

test('mounted roles can override either field independently in melee',t=>{
  override(t,SPECIALIZATIONS.cavalry.scout,'orientation',{meleeArc:rad(160)});
  override(t,SPECIALIZATIONS.cavalry.heavy,'orientation',{turnRate:1.25});
  const scout=firstStep('cavalry','scout'), heavy=firstStep('cavalry','heavy'), peer=firstStep('cavalry');
  assert.ok(scout.hit && !heavy.hit && !peer.hit);
  close(scout.heading,.15);
  close(peer.heading,.15);
  close(heavy.heading,1.25*.05);
});

test('the horse archer uses its own pivot rate on consecutive orders',t=>{
  override(t,engine.troopStats('horseArcher',1),'turnRate',1.25);
  const {game,deploy,place,order}=field();
  const [unit]=place(deploy(1,{type:'horseArcher'}),0,0);
  for (const z of [-8,6]) {
    order(1,{action:'rally',squads:[unit.squad],x:0,z});
    const start=unit.heading;
    engine.step(game,.05);
    close(Math.abs(angleDifference(unit.heading,start)),1.25*.05);
    // The order can enter waiting before the mount has finished braking.
    for (let tick=0;tick<180;tick++) engine.step(game,.05);
    assert.equal(unit.order,'waiting');
    assert.ok(Math.hypot(unit.x,unit.z-z)<.15);
  }
  assert.equal(engine.troopStats('cavalry').turnRate,3);
});

test('the pivot parameter leaves braking and moving arcs untouched',()=>{
  const pose={x:0,z:0,heading:0};
  const step=(speed,intent,turnRate)=>mountedStep(pose,speed,{...intent,turnRate},.1,()=>true);
  const turn={heading:Math.PI/2,remaining:0,budget:0};
  close(step(0,turn,0).heading,0);
  close(step(0,turn,undefined).heading,.3);
  for (const intent of [turn,{bearing:.6,remaining:5,budget:.38}]) {
    assert.deepEqual(step(3,intent,.5),step(3,intent,6));
  }
});
