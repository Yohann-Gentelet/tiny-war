import assert from 'node:assert/strict';
import test from 'node:test';
import {executeOrder,hostOrders} from '../dist/duel-orders.js';
import {CASTLE_HP,castleZ,create,deploy,openGround,rallySquads,snapshot,step,troops} from '../dist/game.js';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';

function battle(options) {
  const game=create(options);
  game.units=[];
  return game;
}

function wizard(game,team=0) {
  assert.ok(executeOrder(game,team,{action:'summon-wizard'}).ok);
  return game.units.find(unit=>unit.type==='wizard' && unit.team===team);
}

function sentry(game,team,x,z,hp=100) {
  const unit={id:++game.serial,team,type:'soldier',level:1,x,z,hp,hit:0,heading:0,hold:true};
  game.units.push(unit);
  return unit;
}

test('the wizard deploys once per team per round and takes ordinary movement orders',()=>{
  const game=battle({mapSeed:42});
  const blue=wizard(game), red=wizard(game,1);
  assert.ok(openGround(0,blue.x,blue.z,game));
  assert.ok(openGround(1,red.x,red.z,game));
  assert.deepEqual(game.recruitPoints,[150,150]);
  assert.equal(deploy(game,0,blue.x,blue.z,'wizard'),false);
  assert.equal(executeOrder(game,0,{action:'summon-wizard'}).ok,false);
  assert.ok(wizard(battle()));

  const start={x:blue.x,z:blue.z};
  assert.ok(rallySquads(game,0,[blue.squad],start.x+9,start.z));
  step(game,.05);
  assert.ok(Math.abs(Math.hypot(blue.x-start.x,blue.z-start.z)-troops.wizard.speed*.05)<1e-8);
  assert.ok(Math.abs(blue.heading-Math.PI/2)<1e-8);
  for (let i=0;i<139;i++) step(game,.05);
  assert.equal(blue.order,'waiting');
  assert.ok(Math.hypot(blue.x-start.x-9,blue.z-start.z)<3.5);
  assert.deepEqual(snapshot(game).units.find(unit=>unit.id===blue.id),blue);
  assert.ok(rallySquads(game,0,[blue.squad],start.x,start.z));
  const before=blue.x;
  step(game,.05);
  assert.ok(blue.x<before);
});

test('after ten seconds the wizard targets the enemy castle and destroys it on impact',()=>{
  const game=battle(), blue=wizard(game);
  const enemy=sentry(game,1,1,-45), far=sentry(game,1,0,20);
  const ally=sentry(game,0,-6,-42);
  game.castleReady=[Infinity,Infinity];
  assert.equal(blue.meteorAt,10);
  step(game,9.95);
  assert.equal(game.meteors.length,0);
  step(game,.1);
  assert.equal(game.meteors.length,1);
  const [meteor]=game.meteors;
  assert.equal(meteor.start,10);
  assert.deepEqual([meteor.x,meteor.z],[0,castleZ(game,1)]);
  assert.deepEqual(game.hp,[CASTLE_HP,CASTLE_HP]);
  assert.equal(enemy.hp,100);
  assert.equal(game.winner,null);
  step(game,meteor.impactAt-game.time+.05);
  assert.equal(game.winner,0);
  assert.deepEqual(game.hp,[CASTLE_HP,0]);
  assert.equal(enemy.hp,0);
  assert.equal(far.hp,100);
  assert.equal(ally.hp,100);
  assert.equal(blue.hp,troops.wizard.hp);
  assert.equal(game.time,meteor.impactAt);
  assert.equal(snapshot(game).meteors[0].landed,true);
  step(game,1);
  assert.equal(game.time,meteor.impactAt);
  assert.equal(blue.meteorAt,undefined);
});

test('simultaneous meteors destroy both castles and end in a draw',()=>{
  const game=battle({mapSeed:42});
  wizard(game,0);
  wizard(game,1);
  step(game,13);
  assert.deepEqual(game.hp,[0,0]);
  assert.equal(game.winner,2);
  assert.deepEqual(game.meteors.map(meteor=>meteor.z),[castleZ(game,1),castleZ(game,0)]);
  assert.ok(game.meteors.every(meteor=>meteor.landed));
});

test('a lethal hit on the casting tick prevents the meteor',()=>{
  const game=battle(), blue=wizard(game);
  game.arrows.push({id:++game.serial,team:1,target:blue.id,toX:blue.x,toZ:blue.z,damage:blue.hp,end:10});
  step(game,10.05);
  assert.ok(!game.units.includes(blue));
  assert.equal(game.meteors.length,0);
  assert.equal(executeOrder(game,0,{action:'summon-wizard'}).ok,false);
});

test('guest orders are deduplicated and the host publishes the meteor through state deltas',()=>{
  const game=battle(), handle=hostOrders(1,2);
  const sender=createStateSender(), receiver=createStateReceiver();
  const order={action:'summon-wizard',id:1,round:2,team:0};
  assert.equal(handle(game,{...order,round:1}),null);
  const reply=handle(game,order);
  assert.ok(reply.ok);
  assert.deepEqual(handle(game,order),reply);
  assert.equal(handle(game,{...order,id:2}).ok,false);
  const send=()=>receiver.update(structuredClone(sender.update(2,snapshot(game))));
  assert.deepEqual(send().units.map(unit=>[unit.type,unit.team]),[['wizard',1]]);
  step(game,10);
  assert.deepEqual(send().meteors,game.meteors);
  assert.equal(game.meteors[0].team,1);
  assert.equal(game.meteors[0].z,castleZ(game,0));
  step(game,3);
  const result=send();
  assert.equal(result.meteors[0].landed,true);
  assert.equal(result.winner,1);
});
