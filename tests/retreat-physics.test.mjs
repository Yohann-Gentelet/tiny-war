import assert from 'node:assert/strict';
import test from 'node:test';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {placeRetreatScene,retreatScenes} from '../dev/admin/retreat-scenes.js';
import {elevationPace} from '../dist/terrain.js';
import {dt,fixture,loadEngines} from './combat-reference.mjs';

const {plain}=await loadEngines({transform:withRetreat});
const {engine}=plain;
const {radius,speed,attack,hp}=engine.soldier;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

function contact({team=0,x=0,z=0,enabled=true,defender={},count=2,spacing=count===1 ? 1.08 : .90}={}) {
  const setup=fixture(plain,team,false);
  const {game,place,deploy}=setup,events=[];
  if (enabled) engine.setRetreatExperiment(game,true,event=>events.push(event));
  const [unit]=place(deploy(team,defender),x,z);
  const enemies=place(deploy(1-team,{count}),x,z+(team ? 1 : -1)*spacing);
  const step=(duration=dt)=>engine.step(game,duration);
  return {...setup,unit,enemies,events,step};
}

test('one backward step uses the normal speed and preserves simultaneous blows and combat facing',()=>{
  for (const team of [0,1]) for (const duration of [.025,.05,.1,.25]) {
    const {unit,enemies,step,events}=contact({team});
    const control=contact({team,enabled:false});
    const ticks=Math.ceil(radius/2/(speed*duration));
    for (let i=1;i<=ticks;i++) {
      step(duration);
      control.step(duration);
      near(unit.x,0);
      near(unit.z,(team ? -1 : 1)*Math.min(radius/2,i*speed*duration));
      if (i===1) near(unit.heading,control.unit.heading);
      assert.equal(control.unit.z,0);
      assert.equal(unit.hp,hp-2*attack);
      assert.equal(enemies.reduce((sum,u)=>sum+u.hp,0),2*hp-attack);
      assert.equal(events.length,i===ticks ? 1 : 0);
    }
    const [event]=events;
    assert.deepEqual(event,{id:unit.id,team,x:0,z:0,toX:unit.x,toZ:unit.z,time:event.time,enemies:2,supports:0});
    near(event.time,ticks*duration);
  }
});

test('only nearby infantry facing the contact can balance the attackers',()=>{
  for (const [x,z,heading,expected] of [
    [0,1.4,Math.PI,0], [0,1.4,0,1], [0,1.4,Math.PI/2,1], [0,1.8,Math.PI,1],
    [1.1,.8,Math.PI,0], [1.1,.8,-1.22,1] // sees the defender but faces away from the contact
  ]) {
    const {step,place,deploy,events,unit}=contact();
    const [support]=place(deploy(0),x,z);
    support.heading=heading;
    step(.25);
    assert.equal(events.length,expected);
    near(unit.z,expected*radius/2);
    near(support.x,x);
    near(support.z,z);
  }
  const {step,place,deploy,events,enemies}=contact();
  for (const [i,enemy] of enemies.entries()) Object.assign(enemy,{x:(2*i-1)*.93,z:-.54});
  place(deploy(1),0,-1.07);
  place(deploy(0),0,1.4);
  step(.25);
  assert.deepEqual(events.map(e=>[e.enemies,e.supports]),[[3,1]]);
});

test('pressure needs two real, oriented melee contacts with a common rear',()=>{
  for (const kind of ['alone','far','turned','opposite','dead']) {
    const {unit,enemies,events,step}=contact({count:kind==='alone' ? 1 : 2});
    if (kind==='far') enemies[0].z=-2;
    if (kind==='turned') enemies[0].heading=Math.PI;
    if (kind==='opposite') Object.assign(enemies[0],{x:-enemies[1].x,z:.90,heading:Math.PI});
    if (kind==='dead') enemies[0].hp=0;
    step();
    near(unit.z,0);
    near(unit.x,0);
    assert.equal(events.length,0);
  }
});

test('a rear file physically blocks the whole retreat even when facing away',()=>{
  const {unit,step,place,deploy,events}=contact();
  const file=[1.16,2.32].map(z=>place(deploy(0),0,z)[0]);
  for (const ally of file) ally.heading=0;
  for (let i=0;i<60;i++) step();
  assert.deepEqual([unit,...file].map(u=>[u.x,u.z]),[[0,0],[0,1.16],[0,2.32]]);
  assert.deepEqual(events,[]);
});

test('pike setup, planted pikes, archers and riders stay put even under two infantry hits',()=>{
  for (const type of ['soldier','archer','cavalry','horseArcher']) {
    const pikes=type==='soldier';
    const {unit,step,events,order}=contact({defender:pikes ? {level:3,role:'pikeman'} : {type},
      spacing:engine.troops[type].radius>radius ? 1.15 : .90});
    if (pikes) order(0,{action:'pikes',squad:unit.squad,planted:true});
    for (let i=0;i<45;i++) {
      step();
      assert.deepEqual([unit.x,unit.z],[0,0]);
    }
    if (pikes) assert.ok(unit.planted);
    assert.ok(unit.hp<engine.troops[type].hp);
    assert.deepEqual(events,[]);
  }
});

test('a moving ally crossing the retreat in a long tick keeps its own path',()=>{
  const {step,place,deploy,events,unit,order}=contact();
  const [ally]=place(deploy(0),-1.6,1.13);
  ally.heading=Math.PI/2;
  order(0,{action:'redirect',unit:ally.id,x:3,z:1.13});
  step(1.5);
  // Both ends clear the defender. Only a sweep detects the crossing.
  near(ally.x,-1.6+1.5*speed);
  near(ally.z,1.13);
  near(unit.z,0);
  assert.deepEqual(events,[]);
});

test('field edge, castle and seeded cliff reject a partial opening before the first step',()=>{
  for (const [x,z,mapSeed] of [[17,engine.H/2-.65],[0,engine.CASTLE_Z-engine.CASTLE_DEPTH/2-.65],[-44,-26.45,123]]) {
    const {game,unit,step,events}=contact({x,z});
    if (mapSeed) {
      game.map=engine.create({mapSeed}).map;
      assert.ok(elevationPace(game.map,unit,unit,radius)>0);
      assert.equal(elevationPace(game.map,unit,{x,z:z+radius/2},radius),0);
    }
    for (let i=0;i<4;i++) step();
    assert.equal(unit.hp,hp-2*attack);
    assert.deepEqual([unit.x,unit.z],[x,z]);
    assert.deepEqual(events,[]);
  }
});

test('a newly blocked exit ends the step and reports only the distance already accepted',()=>{
  const {game,unit,step,events}=contact();
  step();
  near(unit.z,speed*dt);
  game.barricades.push({id:++game.serial,team:0,x:0,z:1.28,halfWidth:1.75,halfDepth:.6,hp:100});
  step();
  near(unit.z,speed*dt);
  assert.equal(events.length,1);
  near(events[0].toZ,unit.z);
  near(events[0].time,dt);
});

test('a sustained attack leaves at least two seconds between successive retreats',()=>{
  const {step,unit,enemies,order,events}=contact();
  order(1,{action:'attack',squads:[enemies[0].squad],target:unit.id});
  let restFrom;
  for (let i=1;i<=100;i++) {
    const before=unit.z;
    step();
    if (restFrom && unit.z>before) {
      assert.ok(i*dt-restFrom>=2-1e-8);
      restFrom=undefined;
    }
    if (events.at(-1)?.time>(i-1)*dt+1e-8) restFrom=events.at(-1).time;
  }
  assert.ok(events.length>=2);
});

test('passive combat closes the accepted prefix before a new post replaces the old one',()=>{
  const {step,game,unit,order,events}=contact();
  step();
  near(unit.z,speed*dt);
  game.passiveCombat=true;
  order(0,{action:'rally',squads:[unit.squad],x:0,z:6});
  step();
  assert.equal(events.length,1);
  near(events[0].toZ,speed*dt);
  near(events[0].time,dt);
  for (let i=0;i<100;i++) step();
  assert.equal(unit.order,'waiting');
  near(unit.z,6);
  game.passiveCombat=false;
  for (let i=0;i<10;i++) step();
  near(unit.z,6);
  assert.equal(events.length,1);
});

test('after contact ends, both a deployed guard and a rallied guard regain their own post',()=>{
  for (const waiting of [false,true]) for (const formation of ['line','free']) {
    const {game,place,deploy,order}=fixture(plain,0,false);
    const squad=deploy(0,{formation});
    const [unit]=place(squad,0,waiting ? 4 : 0);
    engine.setRetreatExperiment(game,true);
    if (waiting) {
      order(0,{action:'rally',squads:[squad.id],x:0,z:0});
      for (let i=0;i<100;i++) engine.step(game,dt);
      assert.equal(unit.order,'waiting');
    }
    const origin=unit.z;
    const post=()=>[unit.hold,unit.order,squad.defendX,squad.defendZ];
    const initial=post();
    const attackers=place(deploy(1,{count:2}),0,origin-.9);
    for (const body of game.units) body.hit=100;
    order(1,{action:'attack',squads:[attackers[0].squad],target:unit.id});
    for (let i=0;i<400;i++) engine.step(game,dt);
    assert.ok(unit.z-origin>2);
    assert.deepEqual(post(),initial);
    for (const attacker of attackers) attacker.hp=0;
    for (let i=0;i<100;i++) {
      const before=unit.z;
      engine.step(game,dt);
      assert.ok(Math.abs(unit.z-before)<=speed*dt+1e-8);
    }
    near(unit.z,origin);
    if (formation==='line') assert.ok(squad.cohesive);
    assert.deepEqual(post(),initial);
  }
});

test('a returning defender waits for the occupied post to clear without displacing a file',async()=>{
  const {plain:training}=await loadEngines({transform:withRetreat,training:true});
  const {engine,game,order}=fixture(training,0,false);
  game.devFreePlacement=true;
  engine.setRetreatExperiment(game,true);
  const scene=retreatScenes.find(scene=>scene.passiveHits);
  const {center,attackers}=placeRetreatScene(game,scene,engine,training.executeOrder);
  for (let i=0;i<400;i++) engine.step(game,dt);
  for (const enemy of attackers) enemy.hp=0;
  engine.step(game,dt);
  const posts=[[0,0],[.604,-.993],[1.208,-1.986]];
  const file=posts.map(([x,z])=>{
    game.villages[0].soldier.stock.push(1);
    order(0,{action:'deploy',troop:'soldier',formation:'line',spawn:'home',x,z});
    return game.units.at(-1);
  });
  const waiting=[center.x,center.z];
  assert.ok(Math.hypot(...waiting)>1.5);
  for (let i=0;i<100;i++) engine.step(game,dt);
  assert.deepEqual(file.map(u=>[u.x,u.z]),posts);
  assert.deepEqual([center.x,center.z],waiting);
  file[0].hp=0;
  for (let i=0;i<100;i++) engine.step(game,dt);
  near(center.x,0);
  near(center.z,0);
  assert.deepEqual(file.slice(1).map(u=>[u.x,u.z]),posts.slice(1));
});
