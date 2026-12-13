import assert from 'node:assert/strict';
import test from 'node:test';
import {attackSquads,create,deploy,movementSquads,rallySquads,snapshot,step,troopStats} from '../dist/game.js?v=battlefield-audio1';
import {launchStone,siegeCycle,stonePosition,stoneRadius} from '../dist/catapult.js?v=forest-zones1';
import {battlefieldElevation,generateMap} from '../dist/terrain.js?v=forest-zones1';
import {hostOrders} from '../dist/duel-orders.js';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {createGuestPlayback} from '../dist/guest-playback.js';

function match() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function recruit(game,team,type,x,z) {
  if (type!=='catapult') game.villages[team][type].stock.push(1);
  assert.ok(deploy(game,team,x,z,type,true));
  return game.units.at(-1);
}

test('a guest deploys one siege unit and rallies it with infantry through Link',()=>{
  const game=match();
  game.villages[1].catapult.level=4;
  const accept=hostOrders(1,7);
  const send=(id,action,fields)=>accept(game,JSON.parse(JSON.stringify({id,round:7,action,...fields})));
  assert.ok(send(1,'deploy',{troop:'catapult',x:3,z:-33,hold:true,formation:'free'}).ok);
  const [engine]=game.units;
  const infantry=recruit(game,1,'soldier',10,-33);
  const stats=troopStats('catapult',4);
  assert.equal(stats.category,'siege');
  assert.equal(engine.hp,stats.hp);
  assert.equal(game.recruitPoints[1],150-stats.cost);
  assert.deepEqual(game.squads[0].ids,[engine.id]);
  const squads=[engine.squad,infantry.squad];
  assert.ok(send(2,'link',{squads}).ok);
  assert.deepEqual(movementSquads(game,1,engine.squad),squads);
  assert.ok(send(3,'rally',{squads:[engine.squad],x:6.5,z:-24}).ok);
  for (let i=0;i<80;i++) step(game,.05);
  for (const unit of [engine,infantry]) {
    assert.ok(unit.z>-31 && unit.z<=-33+4*stats.speed+1e-8);
  }
});

test('a shot locks movement, then damages the enemies at its landing point once',t=>{
  t.mock.method(Math,'random',()=>0);
  const game=match(), stats=troopStats('catapult');
  const engine=recruit(game,0,'catapult',0,22);
  const intended=recruit(game,1,'soldier',0,-26);
  const first=recruit(game,1,'soldier',5,-26);
  const second=recruit(game,1,'soldier',9,-26);
  const ally=recruit(game,0,'soldier',5,26);
  Object.assign(intended,{x:0,z:4});
  assert.ok(attackSquads(game,0,[engine.squad],intended.id));
  step(game,.05);
  const start=engine.siegeAt;
  assert.equal(start,game.time);
  assert.ok(rallySquads(game,0,[engine.squad],10,25));
  step(game,siegeCycle.release-.01);
  assert.equal(game.stones.length,0);
  assert.equal(engine.x,0);
  step(game,.01);
  const [stone]=game.stones;
  assert.ok(game.combatSounds.at(-1).events.some(e=>e.kind==='stoneRelease' && e.x===stone.x && e.z===stone.z));
  assert.equal(stone.start,start+siegeCycle.release);
  assert.equal(engine.x,0);
  assert.equal(intended.hp,60);
  const landing=stonePosition(stone,stone.end);
  assert.ok(Math.hypot(landing.x,landing.z-4)<1e-6);
  assert.ok(stonePosition(stone,(stone.start+stone.end)/2).y>stone.y);

  Object.assign(intended,{x:8,z:4});
  Object.assign(first,{x:-1,z:4});
  Object.assign(second,{x:1,z:4});
  Object.assign(ally,{x:0,z:6});
  step(game,stone.end-game.time-.01);
  assert.equal(first.hp,60);
  assert.equal(second.hp,60);
  assert.ok(engine.x>0);
  step(game,.01);
  assert.equal(first.hp,60-stats.attack);
  assert.ok(game.combatSounds.at(-1).events.some(e=>e.kind==='stoneLanding' && e.x===landing.x && e.z===landing.z));
  assert.equal(second.hp,60-stats.attack);
  assert.equal(intended.hp,60);
  assert.equal(ally.hp,60);
  assert.equal(game.upgradeCharge[0],600+2*stats.attack);
  step(game,.4);
  assert.equal(first.hp,60-stats.attack);
  assert.equal(game.stones.length,0);
});

test('dispersion stays within its disk and a ridge intercepts a stone before the aim point',t=>{
  t.mock.method(Math,'random',()=>.81);
  const stats=troopStats('catapult'), unit={x:0,z:20,heading:Math.PI}, aim={x:0,z:0};
  const flat=launchStone(undefined,unit,aim,stats,0);
  const spread=stonePosition(flat,flat.end);
  assert.ok(Math.abs(Math.hypot(spread.x,spread.z)-stats.dispersion*.9)<1e-8);

  const map=generateMap(42);
  map.angle=0;
  const surface=battlefieldElevation(map);
  surface.heights.fill(0);
  const row=(8+surface.halfDepth)/surface.spacing;
  surface.heights.fill(14,row*surface.columns,(row+1)*surface.columns);
  const intercepted=launchStone(map,unit,aim,{...stats,dispersion:0},0);
  const hit=stonePosition(intercepted,intercepted.end);
  assert.ok(hit.z>8 && hit.z<10);
  assert.ok(Math.abs(hit.y-stoneRadius-surface.heightAt(hit.x,hit.z))<.001);
});

test('a siege unit uses ordinary obstacle clearance and moves again when the way opens',()=>{
  const game=match();
  game.passiveCombat=true;
  const engine=recruit(game,0,'catapult',14,34);
  const wall={id:++game.serial,team:0,x:0,z:30,halfWidth:89,halfDepth:.4,hp:100};
  game.barricades.push(wall);
  assert.ok(rallySquads(game,0,[engine.squad],14,18));
  for (let i=0;i<80;i++) step(game,.05);
  assert.ok(engine.z<34);
  assert.ok(engine.z>=wall.z+wall.halfDepth+troopStats('catapult').radius-1e-6);
  game.barricades=[];
  for (let i=0;i<250;i++) step(game,.05);
  assert.ok(engine.z<wall.z);
  assert.equal(engine.order,'waiting');
});

test('guest playback sees the phase and projectile between authoritative updates',()=>{
  const game=match(), sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  const engine=recruit(game,0,'catapult',0,22);
  const target=recruit(game,1,'soldier',0,-26);
  target.z=4;
  function push() {
    const message=JSON.parse(JSON.stringify(sender.update(1,snapshot(game))));
    playback.push(receiver.update(message));
  }
  push();
  step(game,.05);
  step(game,.05);
  push();
  assert.equal(playback.sample(0).units[0].siegeAt,undefined);
  assert.equal(playback.sample(110).units[0].siegeAt,engine.siegeAt);
  for (let i=0;i<11;i++) {
    step(game,.05);
    step(game,.05);
    push();
  }
  const view=playback.sample(1110);
  assert.equal(view.stones[0].start,engine.siegeAt+siegeCycle.release);
  assert.equal(view.units[0].siegeAt,engine.siegeAt);
});
