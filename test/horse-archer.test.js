import assert from 'node:assert/strict';
import test from 'node:test';
import {chargeSquad,create,deploy,linkSquads,movementSquads,rallySquadKey,rallySquads,snapshot,splitOptions,step,troopStats} from '../dist/game.js?v=breakthrough1';
import {hostOrders} from '../dist/duel-orders.js';
import {mountedBowDrawTime} from '../dist/troop-types.js?v=horse-archer1';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {createGuestPlayback} from '../dist/guest-playback.js';

const type='horseArcher';
const tick=(game,count,dt=.05)=>{ for (let i=0;i<count;i++) step(game,dt); };

function field() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function recruit(game,type,team=0,{x=14,z=33,hold=true,formation='free',count=1}={}) {
  game.villages[team][type].stock.push(count);
  assert.ok(deploy(game,team,x,team ? -z : z,type,hold,{formation}));
  return game.squads.at(-1);
}

for (const action of ['attack','redirect']) test(`horse archers reach a rally point then target the chosen enemy via ${action}`,t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=create({phased:true}), guest=hostOrders(1,0);
  let id=0;
  const send=order=>guest(game,{round:0,id:++id,...order});
  game.villages[1][type].stock.push(1);
  assert.ok(send({action:'deploy',troop:type,x:14,z:-32}).ok);
  const [rider]=game.units;
  recruit(game,'soldier',0,{x:18,z:22});
  recruit(game,'soldier',0,{x:14,z:28});
  const [decoy,enemy]=game.units.slice(1);
  const order=action==='attack' ? {action,squads:[rider.squad],target:enemy.id}
    : {action,unit:rider.id,x:enemy.x,z:enemy.z,target:rallySquadKey(enemy)};
  assert.equal(send(order).ok,false);
  step(game,game.phaseEndsAt);
  assert.ok(send({action:'rally',squads:[rider.squad],x:14,z:-17}).ok);
  tick(game,120);
  assert.equal(rider.order,'waiting');
  assert.ok(Math.abs(rider.z+17)<4);
  assert.ok(send(order).ok);
  let shot;
  for (let i=0;i<300 && !shot;i++) {
    step(game,.05);
    shot=game.arrows.find(arrow=>arrow.source===rider.id);
  }
  assert.ok(shot);
  assert.ok(Math.hypot(decoy.x-rider.x,decoy.z-rider.z)<Math.hypot(enemy.x-rider.x,enemy.z-rider.z));
  assert.equal(shot.target,enemy.id);
});

test('a stationary rider draws, releases an arcing projectile from the saddle and deals damage on arrival',t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=field(), stats=troopStats(type);
  recruit(game,type);
  recruit(game,'soldier',1);
  const [shooter,enemy]=game.units;
  Object.assign(enemy,{x:shooter.x-4,z:shooter.z});
  const initial={x:shooter.x,z:shooter.z,heading:shooter.heading};
  tick(game,1);
  assert.equal(shooter.bowDrawAt,game.time);
  step(game,mountedBowDrawTime-.01);
  assert.equal(game.arrows.length,0);
  assert.equal(enemy.hp,troopStats('soldier').hp);
  step(game,.01);
  const [arrow]=game.arrows;
  assert.equal(arrow.target,enemy.id);
  assert.equal(arrow.height,stats.arrowHeight);
  assert.equal(arrow.missed,false);
  assert.equal(shooter.bowShotAt,arrow.start);
  assert.equal(shooter.bowAim,-Math.PI/2);
  assert.equal(shooter.bowDrawAt,undefined);
  assert.equal(enemy.hp,troopStats('soldier').hp);
  step(game,arrow.end-game.time);
  assert.equal(enemy.hp,troopStats('soldier').hp-stats.attack);
  assert.deepEqual({x:shooter.x,z:shooter.z,heading:shooter.heading},initial);
});

for (const dt of [.025,.05,.1]) test(`a rider keeps its rally course and fires from motion at step ${dt}`,t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=field(), squad=recruit(game,type);
  recruit(game,'soldier',1);
  const [rider,enemy]=game.units;
  Object.assign(enemy,{x:17,z:24});
  assert.ok(rallySquads(game,0,[squad.id],14,11));
  let firstShot;
  for (let i=0;i<Math.ceil(4/dt) && !firstShot;i++) {
    step(game,dt);
    firstShot=game.arrows.find(arrow=>arrow.source===rider.id);
  }
  assert.ok(firstShot);
  assert.ok(firstShot.z<32.88 && rider.z<firstShot.z);
  assert.ok(Math.abs(rider.x-14)<1e-8);
  assert.ok(Math.abs(Math.cos(rider.heading)+1)<1e-8);
  assert.notEqual(rider.bowAim,rider.heading);
  tick(game,Math.ceil(1/dt),dt);
  assert.ok(rider.z<firstShot.z-2.5);
});

test('an advancing horse archer backs out of close combat and planted pikes can stop it',t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=field(), squad=recruit(game,type,0,{x:0,hold:false});
  recruit(game,'soldier',1);
  const [rider,enemy]=game.units;
  const origin=rider.z;
  Object.assign(enemy,{x:rider.x,z:rider.z-3});
  assert.equal(chargeSquad(game,0,squad.id,enemy.id).ok,false);
  tick(game,56);
  assert.ok(rider.z>origin+2);
  assert.ok(game.arrows.some(arrow=>arrow.source===rider.id) || enemy.hp<troopStats('soldier').hp);
  Object.assign(enemy,{x:rider.x+.9,z:rider.z,heading:-Math.PI/2,role:'pikeman',planted:true,planting:true,setup:2});
  const hp=rider.hp;
  tick(game,1);
  assert.ok(rider.stagger>0 && rider.hp<hp);
  assert.equal(rider.bowDrawAt,undefined);
});

test('a long step stops the mount at a swept contact and a later step can advance',()=>{
  const game=field(), squad=recruit(game,type);
  game.passiveCombat=true;
  recruit(game,'soldier',1);
  const [rider,enemy]=game.units;
  enemy.z=30;
  assert.ok(rallySquads(game,0,[squad.id],rider.x,18));
  step(game,2);
  const clearance=troopStats(type).radius+troopStats('soldier').radius;
  assert.ok(rider.z>=enemy.z+clearance-1e-6 && rider.z<33);
  enemy.x+=6;
  tick(game,30);
  assert.ok(rider.z<30);
});

test('a ranked horse archer fires while keeping the pace of linked infantry',t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=field(), riders=recruit(game,type,0,{formation:'line'});
  const infantry=recruit(game,'soldier',0,{x:20});
  recruit(game,'soldier',1);
  const [rider,ally,enemy]=game.units;
  Object.assign(enemy,{x:8,z:25});
  assert.ok(linkSquads(game,0,[riders.id,infantry.id]));
  assert.ok(rallySquads(game,0,[riders.id],17,14));
  tick(game,50);
  const maxTravel=2.5*troopStats('soldier').speed;
  assert.ok(rider.z<30 && 33-rider.z<=maxTravel+1e-8);
  assert.ok(Math.abs(ally.z-rider.z)<.5);
  assert.ok(enemy.hp<troopStats('soldier').hp);
});

test('guest recruitment, Merge, Split and Link use the mounted formations and preserve troop IDs',()=>{
  const game=field();
  game.passiveCombat=true;
  const accept=hostOrders(0,7);
  const send=(id,action,fields)=>accept(game,JSON.parse(JSON.stringify({id,round:7,action,...fields})));
  const deployOrder=(id,x,formation)=>send(id,'deploy',{troop:type,x,z:41,formation});
  assert.equal(deployOrder(1,0,'circle').ok,false);
  assert.ok(deployOrder(2,-7,'column').ok);
  assert.ok(deployOrder(3,7,'skein').ok);
  const [a,b]=game.squads, unitIds=game.units.map(unit=>unit.id);
  const stats=troopStats(type);
  assert.equal(a.ids.length,stats.size);
  assert.equal(game.recruitPoints[0],150-2*stats.cost);
  const result=send(4,'merge',{squads:[a.id,b.id]});
  assert.equal(result.ok,true,result.reason);
  tick(game,440);
  assert.equal(game.squads.length,1);
  const [parent]=game.squads;
  assert.equal(splitOptions(game,0,parent.id)[0].count,2*stats.size);
  const split=send(5,'split',{squad:parent.id,counts:{[type]:stats.size}});
  assert.equal(split.ok,true,split.reason);
  assert.deepEqual(send(5,'split',{squad:parent.id,counts:{[type]:stats.size}}),split);
  const child=game.squads.find(squad=>squad.id===split.squadId);
  assert.equal(child.formation,'free');
  assert.deepEqual(game.units.map(unit=>unit.id),unitIds);
  assert.ok(send(6,'link',{squads:[parent.id,child.id]}).ok);
  assert.deepEqual(movementSquads(game,0,parent.id),[parent.id,child.id]);
});

test('the guest receives aim and release fields together with the projectile',()=>{
  const game=field(), sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  recruit(game,type);
  recruit(game,'soldier',1);
  const [rider,enemy]=game.units;
  enemy.z=rider.z-4;
  const push=()=>{
    const message=JSON.parse(JSON.stringify(sender.update(1,snapshot(game,1))));
    playback.push(receiver.update(message));
  };
  push();
  tick(game,1);
  push();
  playback.sample(0);
  const draw=playback.sample(300).units.find(unit=>unit.id===rider.id);
  assert.equal(draw.bowDrawAt,rider.bowDrawAt);
  step(game,mountedBowDrawTime);
  push();
  const released=playback.sample(700), shot=released.units.find(unit=>unit.id===rider.id);
  assert.equal(shot.bowDrawAt,undefined);
  assert.equal(shot.bowShotAt,released.arrows[0].start);
});
