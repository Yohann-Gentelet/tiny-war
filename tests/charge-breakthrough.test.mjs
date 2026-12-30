import assert from 'node:assert/strict';
import test,{beforeEach} from 'node:test';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {withPressure} from '../dev/admin/pressure-experiment.mjs';
import {withCollectiveRetreat} from '../dev/admin/collective-retreat.mjs';
import {withChargeBreakthrough} from '../dev/admin/charge-breakthrough.mjs';
import {chargeScenes} from '../dev/admin/charge-scenes.js';
import {loadEngines,seed} from './combat-reference.mjs';
import {preparePressure} from './pressure-comparison.mjs';

const {plain}=await loadEngines({training:'ground',transform:source=>
  withChargeBreakthrough(withCollectiveRetreat(withPressure(withRetreat(source))))+
  '\nexport const retainedSpeed=u=>mountedSpeed.get(u)??0;'});
const {engine,executeOrder}=plain;
const clearance=engine.cavalry.radius+engine.soldier.radius;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

beforeEach(t=>{
  let state=seed;
  t.mock.method(Math,'random',()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32));
});

function encounter(id='H1',{dt=.05,enabled=true,one=false,...options}={}) {
  const scene=chargeScenes.find(scene=>scene.id===id);
  const actors=preparePressure(plain,one ? {...scene,attack:{...scene.attack,width:1}} : scene,options);
  const {game,attackers,defenders,sign,front}=actors;
  const start=game.time;
  const places=defenders.map(({x,z})=>({x,z}));
  const width=Math.max(...front.map(u=>Math.abs(u.x)))+engine.soldier.radius;
  const back=Math.max(...defenders.map(u=>sign*u.z));
  const guard=game.squads.find(s=>s.id===front[0].squad);
  const displaced=()=>Math.max(...defenders.map((u,i)=>distance(u,places[i])));
  const through=()=>attackers.filter(u=>u.hp>0 && sign*u.z>back+clearance && Math.abs(u.x)<=width);
  engine.setCollectiveRetreat(game,enabled);
  engine.setChargeBreakthrough(game,enabled);
  function until(time,check) {
    while (game.time-start+1e-7<time) {
      engine.step(game,dt);
      check?.(game.time-start);
    }
  }
  return {...actors,guard,displaced,through,until};
}

for (const dt of [.025,.05,.1,.2]) {
  test('a moving charge clears living defenders, wheels and comes back at '+dt+' s',()=>{
    const {attackers,defenders,through,until,displaced,guard}=encounter('H1',{dt});
    const ids=[...guard.ids],slots=structuredClone(guard.slots);
    const previous=new Map([...attackers,...defenders].map(u=>[u,{x:u.x,z:u.z}]));
    until(5.2,time=>{
      for (const [body,last] of previous) {
        assert.ok(distance(last,body)<=5*dt+1e-6,'no discontinuous displacement');
        Object.assign(last,{x:body.x,z:body.z});
      }
      for (const rider of attackers) {
        if (time>2) assert.ok(engine.retainedSpeed(rider)>2,'must keep driving through contact');
        for (const body of defenders) assert.ok(distance(rider,body)>=clearance-.001);
      }
    });
    assert.equal(through().length,3);
    assert.ok(attackers.every(u=>u.z>4 && Math.cos(u.heading)>.9));
    assert.ok(defenders.every(u=>u.hp>0));
    assert.equal(defenders.reduce((sum,u)=>sum+engine.soldier.hp-u.hp,0),24,'one normal and one charge hit each');
    assert.ok(displaced()>2);
    until(6.4,()=>assert.ok(displaced()>2,'leave the gap open after the horses pass'));
    until(8.4);
    assert.ok(displaced()<.1,'the original guards have time to re-form');
    assert.deepEqual(guard.ids,ids);
    assert.deepEqual(guard.slots,slots);
    assert.equal(guard.defendZ,0);
    assert.ok(attackers.every(u=>Math.cos(u.heading)<0),'turn on the far side');
    until(12);
    assert.ok(attackers.every(u=>defenders.some(body=>distance(body,u)<1.5)),'re-engage');
  });
}

test('the same public charge in 7A and in the trial, with a larger mounted front',()=>{
  for (const id of ['H1','H4']) {
    const reference=encounter(id,{enabled:false}),trial=encounter(id);
    reference.until(5);
    trial.until(5);
    assert.equal(reference.through().length,0);
    assert.equal(reference.displaced(),0);
    assert.ok(trial.through().length>=Math.ceil(trial.attackers.length/2));
    assert.ok(trial.defenders.every(u=>u.hp>0));
    assert.ok(trial.displaced()>1);
  }
});

test('team, deployment order and a small offset do not decide whether the line breaks',()=>{
  for (const options of [{swap:true},{reverse:true,offset:.25},{offset:-.25}]) {
    const {through,until}=encounter('H1',options);
    until(5);
    assert.equal(through().length,3);
  }
});

test('depth comes from the actual supporting ranks, including in a depleted Block',()=>{
  for (const thin of [false,true]) {
    const {defenders,front,through,until,displaced,attackers,guard}=encounter('H2',{one:true});
    if (thin) for (const u of defenders) if (!front.includes(u)) u.hp=0;
    until(5);
    assert.equal(guard.formation,'block');
    assert.equal(through().length,thin ? 1 : 0);
    if (!thin) {
      assert.equal(displaced(),0);
      assert.ok(attackers[0].z<0);
    }
  }
});

test('a barricade behind a line, planted pikes or a short approach prevent a breakthrough',()=>{
  for (const mode of ['wall','pikes','short']) {
    const {game,blue,displaced,attackers,through,until}=encounter(mode==='pikes'?'H3':'H1');
    if (mode==='wall') game.barricades.push({id:++game.serial,team:blue,x:0,z:1.2,halfWidth:8,halfDepth:.6,hp:100});
    if (mode==='short') for (const u of attackers) u.z=-2;
    let staggered=false;
    until(5,()=>{
      staggered ||= attackers.some(u=>u.stagger>0);
      assert.equal(through().length,0,mode);
    });
    assert.equal(displaced(),0,mode);
    assert.equal(staggered,mode==='pikes');
  }
});

test('a single planted pike stops its rider while both flanks pass, regardless of iteration order',()=>{
  for (const reverse of [false,true]) {
    const {game,center,front,attackers,through,until}=encounter('H3');
    for (const u of front) if (u!==center) {
      delete u.role;
      delete u.planted;
      delete u.planting;
    }
    const rider=attackers.find(u=>u.x===0);
    if (reverse) game.units.reverse();
    until(3.2);
    assert.ok(rider.stagger>0);
    until(5.2);
    assert.equal(through().length,2);
    assert.ok(rider.z<0);
    assert.equal(center.z,0);
  }
});

test('losing a guard during the approach still allows a charge on the visible survivors',()=>{
  const {center,through,until}=encounter('H1',{one:true});
  until(.05);
  center.hp=0;
  until(5);
  assert.equal(through().length,1);
});

test('a moving line can be scattered and a new order releases the affected guards',()=>{
  for (const action of ['attack','rally']) {
    const {game,guard,blue,attackers,center,until}=encounter();
    const order=command=>assert.ok(executeOrder(game,blue,{squads:[guard.id],...command}).ok);
    order(action==='attack' ? {action,target:attackers[1].id} : {action,x:0,z:-10});
    until(3.8);
    assert.ok(attackers.some(u=>u.z>center.z+clearance));
    const position={x:center.x,z:center.z};
    order({action:'rally',x:10,z:-2});
    until(5.3);
    // The rank pivots as it leaves. Its centre moves east while the former
    // middle guard can take a different slot on the rotating front.
    assert.ok(guard.x>1 && distance(center,position)>1);
  }
});
