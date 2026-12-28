import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRecruit, canSee, create, deploy, deploymentPreview, orderTrajectories, previewStagedMove, snapshot, step, teamView, troops
} from '../dist/game.js?v=horse-archer1';
import {executeOrder, hostOrders, previewPlayerDeployment} from '../dist/duel-orders.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createOpponent} from '../dist/opponent.js';
import {createStateReceiver, createStateSender} from '../dist/state-sync.js';

const createMatch = () => create({phased:true});
const soldierOrder = {action:'deploy',troop:'soldier',x:0,z:-28};
const near = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≈ ${expected}`);

for (const troop of Object.keys(troops)) test(`player deployment leaves ${troop} in place until ordered`,()=>{
  for (const team of [0,1]) {
    const game=createMatch();
    const order={action:'deploy',troop,x:team ? -32 : 0,z:team ? -32 : 32};
    // Even an old guest asking to advance cannot assign a route at deployment.
    if (team) Object.assign(order,{id:1,round:0,hold:false,destination:'west',rally:true});
    const preview=previewPlayerDeployment(game,team,order);
    assert.equal(preview.route.length,1);
    const result=team ? hostOrders(team,0)(game,order) : executeOrder(game,team,order);
    assert.ok(result.ok,result.reason);
    const poses=()=>game.units.map(({x,z})=>[x,z]);
    const start=poses();
    assert.deepEqual(start,preview.positions.map(({x,z})=>[x,z]));
    assert.equal(game.squads[0].hold,true);
    assert.ok(game.units.every(unit=>unit.hold && unit.order===undefined));
    step(game,game.phaseEndsAt);
    for (let i=0;i<20;i++) step(game,.05);
    assert.deepEqual(orderTrajectories(game,team),[]);
    assert.deepEqual(poses(),start);
  }
});

test('preparation freezes the field and the loop uses only the allotted battle time', () => {
  const game=createMatch();
  assert.deepEqual(game.recruitPoints,[500,500]);
  assert.deepEqual(game.units,[]);
  assert.ok(deploy(game,0,0,28));
  const [unit]=game.units, startZ=unit.z;
  assert.equal(executeOrder(game,0,{action:'redirect',unit:unit.id,x:0,z:0}).ok,false);
  step(game,59.95);
  assert.equal(game.phase,'preparation');
  assert.equal(game.time,0);
  assert.equal(unit.z,startZ);
  assert.deepEqual(game.recruitPoints,[470,500]);

  step(game,.10);
  assert.equal(game.phase,'battle');
  near(game.time,.05);
  assert.ok(unit.z<startZ);
  assert.equal(game.units.length,18);
  assert.equal(canRecruit(game,1,'soldier'),false);
  assert.equal(deploymentPreview(game,1,0,-28),null);
  const before=snapshot(game);
  assert.equal(deploy(game,1,0,-28),false);
  assert.deepEqual(game.recruitPoints,before.recruitPoints);
  assert.equal(game.serial,before.serial);
  assert.equal(game.units.length,18);

  const empty=createMatch();
  step(empty,245);
  assert.equal(empty.phase,'preparation');
  assert.equal(empty.phaseEndsAt,300);
  assert.equal(empty.time,180);
  assert.deepEqual(empty.recruitPoints,[500,500]);
  step(empty,55);
  assert.equal(empty.phase,'battle');
  assert.equal(empty.phaseEndsAt,480);
  assert.equal(empty.time,180);
  assert.deepEqual(empty.units,[]);
});

test('both Ready votes start a full battle immediately and stale votes cannot leak into the next phase', () => {
  const game=createMatch();
  const guest=hostOrders(1,0);
  const vote=(id,ready)=>({round:0,id,action:'preparation-ready',phaseEndsAt:60,ready});
  assert.ok(deploy(game,1,0,-28,'soldier',true));
  step(game,12);
  const first=guest(game,vote(1,true));
  assert.equal(first.ok,true);
  assert.deepEqual(snapshot(game,0).preparationReady,[false,true]);
  assert.deepEqual(snapshot(game,0).units,[]);
  assert.equal(game.phase,'preparation');

  assert.equal(guest(game,vote(2,false)).ok,true);
  assert.deepEqual(guest(game,vote(1,true)),first);
  assert.deepEqual(game.preparationReady,[false,false]);
  assert.equal(executeOrder(game,0,vote(3,true)).ok,true);
  assert.equal(game.phase,'preparation');
  assert.equal(guest(game,vote(3,true)).ok,true);
  assert.equal(game.phase,'battle');
  assert.equal(game.matchTime,12);
  assert.equal(game.time,0);
  assert.equal(game.phaseEndsAt,192);
  assert.deepEqual(game.preparationReady,[false,false]);
  assert.equal(snapshot(game,0).units.length,18);

  step(game,180);
  assert.equal(game.phase,'preparation');
  assert.equal(game.phaseEndsAt,252);
  assert.deepEqual(game.preparationReady,[false,false]);
  assert.equal(guest(game,vote(4,true)).ok,false);
  assert.deepEqual(game.preparationReady,[false,false]);
});

test('one Ready vote still allows the countdown to expire normally', () => {
  const game=createMatch();
  const vote={action:'preparation-ready',phaseEndsAt:60,ready:true};
  assert.equal(executeOrder(game,0,vote).ok,true);
  step(game,59);
  assert.equal(game.phase,'preparation');
  step(game,1);
  assert.equal(game.phase,'battle');
  assert.equal(game.phaseEndsAt,240);
  assert.deepEqual(game.preparationReady,[false,false]);
});

test('the duel sends staged squads only to their owners until battle opens', () => {
  const game=createMatch();
  const orders=hostOrders(1,0);
  const sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  const receive=()=>{
    const state=receiver.update(sender.update(0,snapshot(game,1)));
    playback.push(state);
    return state;
  };
  receive();
  assert.ok(deploy(game,0,0,28,'archer',true));
  const red={...soldierOrder,id:1,round:0};
  const accepted=orders(game,red);
  assert.equal(accepted.ok,true);
  assert.deepEqual(orders(game,red),accepted);
  const blueUnit=game.units.find(unit=>unit.team===0);
  assert.equal(canSee(game,1,blueUnit),false);
  assert.ok(teamView(game,0).units.every(unit=>unit.team===0));
  const prepared=receive();
  assert.deepEqual(prepared.recruitPoints,[null,470]);
  assert.equal(prepared.squads.length,1);
  assert.ok(prepared.units.every(unit=>unit.team===1));
  assert.ok(playback.sample(0).units.every(unit=>unit.team===1));

  step(game,60);
  assert.equal(orders(game,{...red,id:2}).ok,false);
  assert.deepEqual(orders(game,red),accepted);
  const deployed=receive();
  assert.equal(deployed.phase,'battle');
  assert.equal(deployed.squads.length,2);
  assert.ok(playback.sample(100).units.some(unit=>unit.id===blueUnit.id));
  assert.equal(canSee(game,1,blueUnit),true);

  // An existing unit stays visible while its newly staged reinforcement remains private.
  step(game,180);
  assert.ok(deploy(game,0,20,28,'archer',true));
  const next=receive();
  assert.equal(next.phase,'preparation');
  assert.equal(next.squads.length,2);
  assert.ok(next.units.some(unit=>unit.id===blueUnit.id));
  assert.ok(next.units.every(unit=>unit.team===1 || !unit.staged));
  assert.equal(playback.sample(200).units.length,next.units.length);
});

test('kills credit the opposing team once and combat ends the phase loop on victory', () => {
  const game=createMatch();
  assert.ok(deploy(game,1,0,-28,'soldier',true));
  const target=game.units[0];
  game.arrows.push({target:target.id,team:0,damage:100,end:.05});
  step(game,60);
  assert.equal(target.hp,60);
  assert.deepEqual(game.recruitPoints,[500,470]);
  step(game,.05);
  assert.equal(game.units.includes(target),false);
  assert.deepEqual(game.recruitPoints,[503,470]);

  game.arrows.push({target:null,team:0,damage:1000,end:.10});
  step(game,.05);
  assert.equal(game.winner,0);
  assert.deepEqual(game.recruitPoints,[503,470]);
  step(game,240);
  near(game.matchTime,60.10);
});

test('tower rewards and income follow ownership and count only battle time', () => {
  const game=createMatch();
  const [tower,second]=game.towers;
  step(game,300);
  const claimant={id:++game.serial,team:0,type:'archer',level:1,x:tower.x,z:tower.z,hp:36,hit:0,hold:true};
  game.units.push(claimant);
  step(game,4.95);
  assert.equal(tower.owner,null);
  assert.deepEqual(game.recruitPoints,[500,500]);
  step(game,.05);
  assert.equal(tower.owner,0);
  assert.deepEqual(game.recruitPoints,[600,500]);
  second.owner=0;
  step(game,1.25);
  near(game.recruitPoints[0],602.50);

  // A troop already on the tower begins to retake it while its previous owner earns income.
  claimant.team=1;
  step(game,5);
  assert.equal(tower.owner,1);
  near(game.recruitPoints[0],612.50);
  near(game.recruitPoints[1],600);
  step(game,480-game.matchTime);
  assert.equal(game.phase,'preparation');
  const balance=game.recruitPoints.slice();
  step(game,60);
  assert.deepEqual(game.recruitPoints,balance);
  step(game,1);
  game.recruitPoints.forEach((points,team)=>near(points,balance[team]+1));
});

test('solo AI spends its starting pool in preparation and has the same battle economy', () => {
  const game=createMatch();
  const opponent=createOpponent(1,{difficulty:'brutal',seed:7});
  for (let tick=0;tick<1200;tick++) {
    opponent(game);
    step(game,.05);
  }
  const {spent}=opponent.report();
  assert.equal(game.phase,'battle');
  assert.ok(game.units.length>0);
  assert.equal(game.recruitPoints[1],500-Object.values(spent).reduce((sum,cost)=>sum+cost,0));
  const balance=game.recruitPoints.slice(), army=game.units.length;
  for (let tick=0;tick<60;tick++) {
    opponent(game);
    step(game,.05);
  }
  assert.deepEqual(game.recruitPoints,balance);
  assert.equal(game.units.length,army);
});

test('the solo opponent signals Ready after recruiting', () => {
  const game=createMatch(), opponent=createOpponent(1,{difficulty:'brutal',seed:7});
  assert.equal(executeOrder(game,0,{action:'preparation-ready',phaseEndsAt:60,ready:true}).ok,true);
  opponent(game);
  assert.equal(game.phase,'preparation');
  while (game.phase==='preparation' && game.matchTime<59) {
    opponent(game);
    step(game,.05);
  }
  assert.equal(game.phase,'battle');
  assert.ok(game.matchTime<59);
  assert.ok(game.units.some(unit=>unit.team===1));
  assert.ok(game.recruitPoints[1]<40);
});

test('a guest can place, reform, link and merge staged squads without spending again', () => {
  const game=createMatch();
  const orders=hostOrders(1,0);
  let serial=0;
  const order=(action,args)=>orders(game,{action,...args,id:++serial,round:0,phaseEndsAt:60});
  const deployAt=x=>order('deploy',{x,z:-28,troop:'soldier'});
  assert.ok(deployAt(-16).ok);
  assert.ok(deployAt(0).ok);
  assert.ok(deployAt(22).ok);
  const [first,second,third]=game.squads;
  const ids=game.units.map(unit=>unit.id);
  const points=game.recruitPoints.slice();
  assert.ok(order('reform',{squad:first.id,formation:'line'}).ok);
  assert.equal(first.formation,'line');
  assert.equal(first.reforming,false);
  for (const [i,id] of first.ids.entries()) {
    const unit=game.units.find(unit=>unit.id===id);
    near(unit.x-first.x,first.slots[i][0]);
    near(unit.z-first.z,first.slots[i][1]);
  }
  assert.ok(order('link',{squads:[first.id,second.id]}).ok);
  const start=game.units.map(unit=>({x:unit.x,z:unit.z}));
  const squads=[first.id,third.id];
  assert.equal(previewStagedMove(game,1,squads,0,-5).length,54);
  const moved=order('stage-move',{squads,dx:0,dz:-5});
  assert.ok(moved.ok);
  assert.deepEqual(orders(game,{action:'stage-move',squads,dx:0,dz:-5,id:serial,round:0,phaseEndsAt:60}),moved);
  game.units.forEach((unit,i)=>{
    near(unit.x,start[i].x);
    near(unit.z,start[i].z-5);
  });
  const placed=JSON.stringify(snapshot(game));
  assert.equal(order('stage-move',{squads,dx:500,dz:0}).ok,false);
  assert.equal(order('stage-move',{squads:[first.id],dx:0,dz:25}).ok,false);
  assert.equal(executeOrder(game,0,{action:'stage-move',squads,dx:0,dz:-1}).ok,false);
  assert.equal(JSON.stringify(snapshot(game)),placed);

  const merged=order('merge',{squads:[first.id,second.id]});
  assert.ok(merged.ok,merged.reason);
  assert.equal(game.squads.find(squad=>squad.id===merged.squadId).ids.length,36);
  assert.equal(game.squads.length,2);
  assert.deepEqual(game.units.map(unit=>unit.id),ids);
  assert.deepEqual(game.recruitPoints,points);
  assert.deepEqual(snapshot(game,0).units,[]);
  assert.equal(game.time,0);

  step(game,60);
  assert.equal(order('reform',{squad:third.id,formation:'block'}).ok,false);
  assert.equal(executeOrder(game,1,{action:'stage-move',squads:[third.id],dx:1,dz:0}).ok,false);
  assert.equal(snapshot(game,0).units.length,54);
});

test('upgrading a house updates troops of that type placed in the current preparation phase', () => {
  const game=createMatch();
  assert.ok(deploy(game,0,-18,28,'archer',true));
  const veteran=game.units[0];
  step(game,240);
  assert.ok(deploy(game,0,9,30,'archer',true));
  assert.ok(deploy(game,0,24,30,'soldier',true));
  assert.ok(deploy(game,1,18,-30,'archer',true));
  const newArchers=game.units.filter(unit=>unit.team===0 && unit.type==='archer' && unit.staged);
  const otherTroops=game.units.filter(unit=>!newArchers.includes(unit));
  assert.ok(newArchers.length);
  assert.ok(executeOrder(game,0,{action:'upgrade',troop:'archer'}).ok);
  assert.ok(newArchers.every(unit=>unit.level===2));
  assert.ok(otherTroops.every(unit=>unit.level===1));
  assert.ok(deploy(game,0,-35,31,'archer',true));
  assert.ok(game.units.filter(unit=>unit.team===0 && unit.type==='archer' && unit.staged).every(unit=>unit.level===2));
  assert.equal(executeOrder(game,0,{action:'stage-move',squads:[veteran.squad],dx:1,dz:0}).ok,false);
});

test('staged cavalry starts battle from its placed ranks, arrives, and takes a new order', () => {
  const game=createMatch();
  const order=(action,args)=>executeOrder(game,1,{action,...args});
  assert.ok(order('deploy',{troop:'cavalry',x:8,z:-31}).ok);
  const [squad]=game.squads;
  assert.ok(order('reform',{squad:squad.id,formation:'line'}).ok);
  assert.ok(order('stage-move',{squads:[squad.id],dx:5,dz:-4}).ok);
  step(game,60);
  near(squad.x,13);
  near(squad.z,-35);
  const rally=(x,z)=>order('rally',{squads:[squad.id],x,z});
  const advance=()=>{ for (let i=0;i<320;i++) step(game,.05); };
  assert.ok(rally(13,-22).ok);
  advance();
  assert.ok(Math.hypot(squad.x-13,squad.z+22)<.3);
  assert.ok(rally(20,-22).ok);
  advance();
  assert.ok(Math.hypot(squad.x-20,squad.z+22)<.3);
});
