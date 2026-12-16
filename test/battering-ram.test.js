import assert from 'node:assert/strict';
import test from 'node:test';
import {attackSquads,castleZ,create,deploy,linkSquads,movementSquads,rallySquads,redirect,snapshot,step,troopStats} from '../dist/game.js?v=battering-ram1';
import {hostOrders} from '../dist/duel-orders.js';
import {ramCycle} from '../dist/siege.js?v=battering-ram1';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {createGuestPlayback} from '../dist/guest-playback.js';

const type='batteringRam';
const stats=troopStats(type);
const tick=(game,count)=>{ for (let i=0;i<count;i++) step(game,.05); };

function battle() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function recruit(game,team,type,x=14,z=30) {
  game.villages[team][type].stock.push(1);
  assert.ok(deploy(game,team,x,team===0 ? z : -z,type,true));
  return game.units.at(-1);
}

function barricade(game,{x=14,z=17,hp=115}={}) {
  const wall={id:++game.serial,team:1,x,z,halfWidth:1.75,halfDepth:.25,hp};
  game.barricades.push(wall);
  return wall;
}

test('a guest recruits and links a ram as one siege body with a shared march pace',()=>{
  const game=battle();
  const accept=hostOrders(0,7);
  const send=(id,action,fields)=>accept(game,JSON.parse(JSON.stringify({id,round:7,action,...fields})));
  game.villages[0][type].level=4;
  assert.equal(send(1,'deploy',{troop:type,x:3,z:33,hold:true,formation:'line'}).ok,false);
  assert.ok(send(2,'deploy',{troop:type,x:3,z:33,hold:true,formation:'free'}).ok);
  const [ram]=game.units;
  assert.equal(game.units.length,1);
  assert.deepEqual(game.squads[0].ids,[ram.id]);
  assert.equal(ram.hp,stats.hp);
  assert.equal(game.recruitPoints[0],150-stats.cost);
  const soldier=recruit(game,0,'soldier',10,33);
  assert.ok(send(3,'link',{squads:[ram.squad,soldier.squad]}).ok);
  assert.deepEqual(movementSquads(game,0,ram.squad),[ram.squad,soldier.squad]);
  assert.ok(send(4,'rally',{squads:[ram.squad],x:6.5,z:24}).ok);
  tick(game,80);
  for (const unit of [ram,soldier]) assert.ok(unit.z<31 && unit.z>=33-4*stats.speed-1e-8);
  const wall=barricade(game,{x:6.5,z:15});
  assert.ok(send(5,'rally',{squads:[ram.squad],x:wall.x,z:wall.z}).ok);
  for (const unit of [ram,soldier]) assert.equal(unit.rallyZ,wall.z);
});

test('the ram approaches a barricade, aligns, stops and strikes once per impact',()=>{
  const game=battle(), ram=recruit(game,0,type);
  const wall=barricade(game);
  const enemy=recruit(game,1,'soldier',18,29);
  Object.assign(enemy,{x:16.5,z:19});
  assert.equal(attackSquads(game,0,[ram.squad],enemy.id),false);
  assert.equal(redirect(game,0,ram.id,enemy.x,enemy.z,ram.squad,undefined,[],String(enemy.squad)),false);
  assert.ok(rallySquads(game,0,[ram.squad],wall.x,wall.z));
  for (let i=0;ram.siegeAt===undefined && i<300;i++) tick(game,1);
  assert.equal(ram.siegeAt,game.time);
  assert.ok(Math.abs(Math.cos(ram.heading)+1)<1e-8);
  assert.ok(Math.abs(ram.z-wall.z-wall.halfDepth-stats.range)<1e-6);
  const stopped=ram.z, first=ram.siegeAt;
  step(game,ramCycle.impact-.01);
  assert.equal(ram.z,stopped);
  assert.equal(wall.hp,115);
  step(game,.01);
  assert.equal(wall.hp,115-stats.attack);
  assert.equal(enemy.hp,troopStats('soldier').hp);
  tick(game,30);
  assert.equal(wall.hp,115-stats.attack);
  for (let i=0;(ram.siegeAt===undefined || ram.siegeAt===first) && i<100;i++) tick(game,1);
  assert.ok(Math.abs(ram.siegeAt-first-stats.interval)<=.05+1e-8);
  step(game,ramCycle.impact);
  assert.equal(wall.hp,115-2*stats.attack);
});

test('a linked troop attack leaves the ram without a troop target',()=>{
  const game=battle(), ram=recruit(game,0,type);
  const soldier=recruit(game,0,'soldier',18);
  const enemy=recruit(game,1,'soldier',18);
  enemy.z=25;
  assert.ok(linkSquads(game,0,[ram.squad,soldier.squad]));
  assert.ok(attackSquads(game,0,[ram.squad,soldier.squad],enemy.id));
  tick(game,80);
  assert.equal(ram.siegeAt,undefined);
  assert.ok(ram.z>=29.9);
  assert.ok(enemy.hp<troopStats('soldier').hp);
});

test('new orders, loss of reach and destruction interrupt pending hits',()=>{
  for (const interruption of ['order','wall','out of reach','death']) {
    const game=battle(), ram=recruit(game,0,type);
    Object.assign(ram,{z:23});
    const wall=barricade(game,{z:21.5});
    tick(game,1);
    assert.ok(ram.siegeAt!==undefined,interruption);
    if (interruption==='order') assert.ok(rallySquads(game,0,[ram.squad],23,23));
    if (interruption==='wall') game.barricades=[];
    if (interruption==='out of reach') ram.z+=4;
    if (interruption==='death') {
      ram.hp=1;
      const enemy=recruit(game,1,'soldier',18,27);
      Object.assign(enemy,{x:11.55,z:23});
    }
    tick(game,3);
    if (interruption==='death') assert.ok(!game.units.includes(ram));
    else assert.equal(ram.siegeAt,undefined,interruption);
    step(game,ramCycle.impact);
    assert.equal(wall.hp,115,interruption);
  }
});

test('archer arrows bounce even after their shooter dies, while castle volleys and other hits still apply',()=>{
  const game=battle(), ram=recruit(game,0,type,0);
  const bow=recruit(game,1,'archer',0);
  Object.assign(bow,{z:26});
  tick(game,1);
  assert.ok(game.arrows.some(arrow=>arrow.source===bow.id && arrow.target===ram.id));
  game.units=game.units.filter(unit=>unit!==bow);
  tick(game,12);
  assert.equal(ram.hp,stats.hp);
  assert.equal(game.upgradeCharge[1],600);

  const soldier=recruit(game,1,'soldier',6);
  Object.assign(soldier,{x:0,z:27.55});
  tick(game,1);
  assert.ok(ram.hp<stats.hp);
  assert.equal(soldier.hp,troopStats('soldier').hp);
  game.units=game.units.filter(unit=>unit!==soldier);
  Object.assign(ram,{z:castleZ(game,1)+4.06});
  const before=ram.hp, castleBefore=game.hp[1];
  tick(game,10);
  assert.ok(ram.hp<before);
  assert.equal(game.hp[1],castleBefore);
  tick(game,16);
  assert.equal(game.hp[1],castleBefore-stats.attack);
});

test('catapult splash reaches the ram through its roof',t=>{
  t.mock.method(Math,'random',()=>0);
  const game=battle(), ram=recruit(game,0,type);
  const catapult=recruit(game,1,'catapult');
  catapult.z=15;
  assert.ok(attackSquads(game,1,[catapult.squad],ram.id));
  tick(game,70);
  assert.equal(ram.hp,stats.hp-troopStats('catapult').attack);
});

test('guest state tracks the ram attack clock and removes the entire body on destruction',()=>{
  const game=battle(), ram=recruit(game,0,type);
  barricade(game,{z:28});
  const sender=createStateSender(), receiver=createStateReceiver(), guest=createGuestPlayback();
  function push() {
    const message=JSON.parse(JSON.stringify(sender.update(1,snapshot(game,1))));
    guest.push(receiver.update(message));
  }
  push();
  tick(game,2);
  push();
  assert.equal(guest.sample(0).units[0].siegeAt,undefined);
  assert.equal(guest.sample(110).units[0].siegeAt,ram.siegeAt);
  ram.hp=0;
  tick(game,2);
  push();
  assert.deepEqual(guest.sample(400).units,[]);
});
