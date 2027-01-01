import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=breakthrough1';
import {executeOrder} from '../dist/duel-orders.js';
import {fixture,loadEngines} from './combat-reference.mjs';

const scenario=()=>fixture({engine,executeOrder},0);
const tick=(game,n)=>{for (let i=0;i<n;i++) engine.step(game,.05);};
const near=(actual,expected,tolerance=.12)=>assert.ok(Math.abs(actual-expected)<=tolerance,actual+' vs '+expected);
const active=(game,squad)=>engine.squadActiveOrder(game,squad.id);
const command=(game,side,order)=>{
  const result=executeOrder(game,side,order);
  assert.ok(result.ok,order.action+' '+(result.reason??''));
};
const choose=(game,squad,posture)=>command(game,squad.team,{action:'posture',squads:[squad.id],posture});

for (const troop of Object.keys(engine.troops)) test(troop+' deploys in Hold and remembers its posture on successive orders',()=>{
  const game=engine.create({phased:true});
  game.villages[0][troop].stock.push(1);
  command(game,0,{action:'deploy',troop,x:0,z:30,formation:'free'});
  const [squad]=game.squads, [unit]=game.units;
  assert.equal(squad.posture,'hold');
  choose(game,squad,'engage');
  command(game,0,{action:'stage-move',squads:[squad.id],dx:4,dz:0});
  near(squad.defendX,4);
  engine.step(game,game.phaseEndsAt);
  assert.equal(game.phase,'battle');
  assert.equal(squad.posture,'engage');
  for (const x of [13,-4]) {
    command(game,0,{action:'rally',squads:[squad.id],x,z:26});
    tick(game,4);
    choose(game,squad,'assault');
    assert.equal(active(game,squad),'rally');
    tick(game,380);
    assert.equal(unit.order,'waiting');
    assert.ok(Math.hypot(unit.x-x,unit.z-26)<3.6);
    near(squad.defendX,unit.x,.25);
    assert.equal(squad.posture,'assault');
    assert.equal(squad.chargePhase,undefined);
  }
});

test('both ready votes and a linked march preserve distinct postures and update both posts',()=>{
  const game=engine.create({phased:true});
  for (const x of [-6,6]) {
    game.villages[0].soldier.stock.push(2);
    command(game,0,{action:'deploy',troop:'soldier',x,z:29,formation:'line'});
    choose(game,game.squads.at(-1),x<0 ? 'assault' : 'engage');
  }
  const squads=game.squads.map(squad=>squad.id);
  command(game,0,{action:'link',squads});
  for (const team of [0,1]) command(game,team,{action:'preparation-ready',ready:true,phaseEndsAt:game.phaseEndsAt});
  assert.equal(game.phase,'battle');
  command(game,0,{action:'rally',squads:[squads[0]],x:-6,z:16});
  tick(game,200);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['assault','engage']);
  for (const squad of game.squads) {
    near(squad.defendZ,16,.2);
    assert.equal(active(game,squad),'waiting');
  }
});

test('switching posture during relief returns just the unengaged reserve to its own rank',()=>{
  const {game,deploy}=scenario();
  const squad=deploy(0,{count:18,formation:'line'});
  const [front,reserve]=[4,13].map(i=>game.units.find(unit=>unit.id===squad.ids[i]));
  const start={x:reserve.x,z:reserve.z};
  const guards=game.units.filter(u=>u!==reserve && u!==front).map(u=>[u,u.x,u.z]);
  front.hp=0;
  tick(game,5);
  assert.ok(reserve.z<start.z-.15 && reserve.z>front.z+.15);
  choose(game,squad,'engage');
  tick(game,40);
  assert.equal(squad.posture,'engage');
  assert.ok(Math.hypot(reserve.x-start.x,reserve.z-start.z)<=.061);
  assert.ok(guards.every(([u,x,z])=>Math.hypot(u.x-x,u.z-z)<.001));
  assert.equal(active(game,squad),'hold');
});

test('changing posture during the second relief keeps the first replacement and recalls the last guard',()=>{
  const {game,deploy,order}=scenario();
  const squad=deploy(0,{count:18,formation:'line'});
  tick(game,50);
  order(0,{action:'resize',squad:squad.id,columns:6});
  tick(game,160);
  const [front,middle,back]=[2,8,14].map(i=>game.units.find(u=>u.id===squad.ids[i]));
  const target=middle.z, home=back.z;
  front.hp=0;
  tick(game,18);
  near(middle.z,front.z,.061);
  assert.ok(back.z<home-.15 && back.z>target+.15);
  choose(game,squad,'engage');
  tick(game,45);
  near(middle.z,front.z,.061);
  near(back.z,home,.061);
  assert.equal(squad.posture,'engage');
});

test('a Block on Hold waits for its pikemen to be released before filling a loss',()=>{
  const {game,deploy,order}=scenario();
  const squad=deploy(0,{count:16,formation:'block',role:'pikeman',level:3});
  const lower=planted=>order(0,{action:'pikes',squad:squad.id,planted});
  lower(true);
  tick(game,60);
  assert.ok(game.units.every(u=>u.planted));
  const front=game.units.find(u=>u.id===squad.ids[1]);
  const rear=game.units.filter(u=>u.x===front.x && u.z>front.z).sort((a,b)=>a.z-b.z);
  const places=rear.map(u=>u.z);
  assert.ok(rear.length>=2);
  front.hp=0;
  tick(game,40);
  assert.deepEqual(rear.map(u=>u.z),places);
  lower(false);
  tick(game,60);
  for (const [i,unit] of rear.entries()) {
    const z=i===0 ? front.z : places[i-1];
    assert.ok(Math.hypot(unit.x-front.x,unit.z-z)<=.061);
  }
});

function retreat(runtime,posture,type='soldier') {
  const {game,deploy,place,order}=fixture(runtime,0);
  const own=deploy(0,{type,formation:'free'}), enemy=deploy(1,{type:'archer',formation:'free'});
  const [unit]=place(own,0,20), [foe]=place(enemy,0,type==='cavalry' ? 18.7 : 18.95);
  foe.hp=1000;
  foe.hit=100;
  order(0,{action:'posture',squads:[own.id],posture});
  const trace=[];
  for (let i=0;i<260;i++) {
    if (i>=30 && i%5===0 && i<200) foe.z-=.39;
    runtime.engine.step(game,.05);
    assert.equal(own.chargePhase,undefined);
    assert.equal(game.squads.length,2);
    trace.push([unit.z,unit.heading,unit.hit,foe.hp,own.defendZ]);
  }
  return trace;
}

test('repeated retreats cannot renew a pursuit, with or without the combat observer',async()=>{
  const {plain,observed}=await loadEngines();
  observed.engine.setCombatObserver(()=>{});
  for (const posture of ['hold','engage','assault']) {
    const trace=retreat(plain,posture);
    assert.deepEqual(retreat(observed,posture),trace);
    const limit=20-engine.pursuitRadius[posture];
    near(Math.min(...trace.map(step=>step[0])),limit,.001);
    const [z,,,hp,post]=trace.at(-1);
    assert.ok(hp<1000);
    near(z,post);
    near(post,posture==='assault' ? limit : 20);
    assert.ok(trace.every(step=>step[4]===20 || posture==='assault'));
  }
  const mounted=retreat(plain,'assault','cavalry');
  assert.ok(mounted.some(step=>step[0]<16));
});

for (const posture of ['hold','engage','assault']) test(posture+' against a Block keeps one Line and recovers its ranks',()=>{
  const {game,deploy,place}=scenario();
  const line=deploy(0,{count:15}),block=deploy(1,{formation:'block',count:6});
  const own=place(line,0,20);
  const enemies=place(block,0,20+Math.min(...line.slots.map(slot=>slot[1]))-Math.max(...block.slots.map(slot=>slot[1]))-1.08);
  for (const unit of enemies) Object.assign(unit,{hp:500,hit:100});
  choose(game,line,posture);
  const fought=new Set(), initial=own.map(u=>u.x);
  for (let i=0;i<130;i++) {
    tick(game,1);
    own.forEach((unit,i)=>{if (unit.hit) fought.add(initial[i]);});
    assert.equal(game.squads.filter(squad=>squad.team===0).length,1);
  }
  assert.ok(fought.size>0);
  assert.equal([...fought].some(x=>x>2) && [...fought].some(x=>x< -2),posture!=='hold');
  for (const unit of enemies) unit.hp=0;
  tick(game,180);
  assert.equal(line.ids.length,own.length);
  assert.ok(line.cohesive);
  // Assault keeps the ground actually won, which varies as the Block yields.
  if (posture==='assault') assert.ok(line.defendZ<20-engine.soldier.radius*2);
  else near(line.defendZ,20);
  near(line.z,line.defendZ);
  for (const unit of own) {
    const [dx,dz]=line.slots[line.ids.indexOf(unit.id)];
    near(unit.x,line.x+dx);
    near(unit.z,line.z+dz);
  }
});

for (const linked of [false,true]) for (const action of ['attack','redirect']) {
  test(action+' from a previous tower guard ends on the battlefield, linked='+linked,()=>{
    const {game,deploy,place,order}=scenario();
    const guards=[deploy(0,{x:-3}),...(linked ? [deploy(0,{x:3})] : [])];
    const tower=game.towers[0];
    const units=guards.flatMap((squad,i)=>place(squad,tower.x+4*i,tower.z));
    for (const unit of units) Object.assign(unit,{order:'guard',destination:tower.id,hold:false});
    for (const squad of guards) squad.hold=false;
    const [foe]=place(deploy(1),tower.x,14);
    Object.assign(foe,{hit:100,hp:3});
    if (linked) order(0,{action:'link',squads:guards.map(squad=>squad.id)});
    order(0,action==='attack' ? {action,squads:[guards[0].id],target:foe.id}
      : {action,unit:units[0].id,squad:guards[0].id,x:foe.x,z:foe.z,target:String(foe.squad)});
    tick(game,340);
    assert.equal(foe.hp,0);
    assert.ok(units.every(unit=>unit.order==='waiting' && unit.z>10));
    for (const guard of guards) {
      near(guard.defendZ,guard.z,.2);
      assert.equal(guard.posture,'hold');
    }
    order(0,{action:'rally',squads:[guards[0].id],x:tower.x,z:23});
    tick(game,220);
    near(guards[0].z,23);
  });
}

test('an archer holds its firing position after victory, with its normal reload',()=>{
  const {game,deploy,place,order}=scenario();
  const archers=deploy(0,{type:'archer',formation:'free'});
  const [archer]=place(archers,0,22), [victim]=place(deploy(1),0,13);
  victim.hp=1;
  order(0,{action:'attack',squads:[archers.id],target:victim.id});
  tick(game,1);
  const reload=archer.hit;
  assert.ok(reload>0);
  choose(game,archers,'assault');
  assert.equal(archer.hit,reload);
  tick(game,80);
  assert.equal(victim.hp,0);
  near(archer.z,22);
  near(archers.defendZ,22);
});

function forestEncounter(x=-26) {
  const game=engine.create({mapSeed:23});
  game.units=[];
  game.nextWaveAt=Infinity;
  game.time=10;
  for (const team of [0,1]) {
    game.villages[team].soldier.stock.push(1);
    command(game,team,{action:'deploy',troop:'soldier',x:team ? x : 0,z:team ? -80 : 80});
  }
  const [bait,guard]=game.units,[enemy,squad]=game.squads;
  Object.assign(bait,{x:-19,z:-80,hit:900,revealedUntil:game.time+.5});
  Object.assign(enemy,{x:bait.x,z:bait.z});
  assert.ok(engine.canSee(game,1,bait));
  return {game,bait,guard,squad};
}

test('Engage breaks off on losing sight of a shooter and ignores its hidden position',()=>{
  const {game,guard,bait,squad}=forestEncounter();
  choose(game,squad,'engage');
  game.arrows.push({target:guard.id,team:0,damage:1,end:game.time+.05,source:bait.id,sourceSquad:bait.squad});
  tick(game,7);
  assert.equal(active(game,squad),'react');
  assert.ok(guard.x>-26);
  tick(game,7);
  assert.equal(engine.canSee(game,1,bait),false);
  assert.equal(active(game,squad),'return');
  tick(game,60);
  near(guard.x,-26);
  assert.equal(active(game,squad),'waiting');
  assert.equal(executeOrder(game,1,{action:'attack',squads:[squad.id],target:bait.id}).ok,false);
  assert.equal(executeOrder(game,1,{action:'redirect',unit:guard.id,squad:squad.id,target:String(bait.squad),x:bait.x,z:bait.z}).ok,false);
});

for (const action of ['attack','redirect']) test(action+' pauses on brief concealment and resumes on renewed sight',()=>{
  const {game,guard,bait,squad}=forestEncounter(-31);
  command(game,1,action==='attack' ? {action,squads:[squad.id],target:bait.id}
    : {action,unit:guard.id,squad:squad.id,target:String(bait.squad),x:bait.x,z:bait.z});
  tick(game,14);
  assert.equal(engine.canSee(game,1,bait),false);
  const x=guard.x;
  tick(game,7);
  assert.equal(active(game,squad),'attack');
  near(guard.x,x,.001);
  assert.ok(!engine.snapshot(game,1).units.some(unit=>unit.id===bait.id));
  bait.revealedUntil=game.time+1;
  tick(game,12);
  assert.ok(guard.x>x+.3);
  assert.equal(active(game,squad),'attack');
  tick(game,70);
  assert.equal(active(game,squad),'waiting');
  near(guard.x,squad.defendX);
  assert.ok(bait.hp>0);
});

test('one straggler and a dead target cannot define the new Assault post',()=>{
  const {game,deploy,place}=scenario();
  const squad=deploy(0,{count:5,formation:'free'});
  const members=place(squad,0,20);
  const [enemy]=place(deploy(1),members[0].x,members[0].z-1.08);
  enemy.hit=100;
  choose(game,squad,'assault');
  tick(game,1);
  assert.equal(active(game,squad),'react');
  enemy.z=12;
  tick(game,24);
  game.units=game.units.filter(u=>u!==enemy);
  const body=members.slice(0,4).map(unit=>unit.z);
  members.at(-1).z=36;
  tick(game,1);
  assert.ok(squad.defendZ>=Math.min(...body) && squad.defendZ<=Math.max(...body));
  assert.ok(squad.defendZ>12 && squad.defendZ<20);
});

for (const phase of ['react','return']) test('a player order overrides an autonomous '+phase,()=>{
  const {game,deploy,place,order}=scenario();
  const squad=deploy(0), [unit]=place(squad,0,20);
  const [bait]=place(deploy(1),0,18.9);
  bait.hit=100;
  choose(game,squad,'engage');
  tick(game,1);
  bait.z=8;
  tick(game,phase==='react' ? 16 : 51);
  assert.equal(active(game,squad),phase);
  order(0,{action:'rally',squads:[squad.id],x:10,z:20});
  tick(game,180);
  near(unit.x,10);
  near(squad.defendX,10);
  assert.equal(squad.posture,'engage');
});

for (const [type,role] of [['soldier','pikeman'],['archer','longbow'],['catapult'],['batteringRam']]) {
  test(type+' '+(role??'siege')+' setup, targets and cooldown survive a posture change',()=>{
    const {game,deploy,place,order}=scenario();
    const squad=deploy(0,{type,role,formation:'free'}), [unit]=place(squad,0,20);
    const [foe]=place(deploy(1),0,10);
    if (role==='pikeman') order(0,{action:'pikes',squad:squad.id,planted:true});
    tick(game,10);
    if (role) assert.ok(unit.setup>0);
    if (type==='catapult') assert.ok(unit.siegeAt!==undefined);
    const before={...unit};
    choose(game,squad,'assault');
    assert.deepEqual(unit,before);
    game.arrows.push({target:unit.id,team:1,damage:1,end:game.time+.05,source:foe.id,sourceSquad:foe.squad});
    tick(game,50);
    near(unit.z,20);
    if (role==='pikeman') assert.ok(unit.planted);
    if (type==='batteringRam') assert.equal(unit.siegeAt,undefined);
    assert.notEqual(active(game,squad),'react');
  });
}

for (const type of ['archer','horseArcher']) test(type+' answers a distant shooter from standing range',t=>{
  t.mock.method(Math,'random',()=>.99);
  const {game,deploy,place}=scenario();
  const squad=deploy(0,{type,formation:'free'}), [archer]=place(squad,0,20);
  const [shooter]=place(deploy(1,{type:'archer',formation:'free'}),0,20-engine.troops[type].holdRange-2);
  Object.assign(shooter,{hp:500,hit:100});
  choose(game,squad,'engage');
  game.arrows.push({target:archer.id,team:1,damage:1,end:.05,source:shooter.id,sourceSquad:shooter.squad});
  tick(game,80);
  assert.ok(shooter.hp<500);
  assert.ok(archer.z-shooter.z>engine.troops[type].range);
  // The horse still needs its usual braking distance after reaching the firing position.
  assert.ok(archer.z-shooter.z<=engine.troops[type].holdRange);
  game.units=game.units.filter(unit=>unit!==shooter);
  tick(game,180);
  near(archer.z,20);
});

test('changing posture during a charge leaves the order, momentum and cooldown intact',()=>{
  const {game,deploy,place,order}=scenario();
  const squad=deploy(0,{type:'cavalry',formation:'free'}), [rider]=place(squad,0,20);
  const [target]=place(deploy(1),0,7);
  target.hit=100;
  order(0,{action:'charge',squad:squad.id,target:target.id});
  tick(game,32);
  assert.equal(squad.chargePhase,'charging');
  const before={...rider};
  choose(game,squad,'assault');
  assert.equal(squad.chargePhase,'charging');
  assert.deepEqual(rider,before);
  tick(game,80);
  assert.ok(target.hp<engine.soldier.hp);
  assert.equal(squad.chargePhase,'recovering');
  choose(game,squad,'hold');
  assert.equal(squad.chargePhase,'recovering');
});
