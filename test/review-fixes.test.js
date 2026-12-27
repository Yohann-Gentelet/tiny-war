import assert from 'node:assert/strict';
import test from 'node:test';
import {castleZ, create, deploy, reform, step, troopStats} from '../dist/game.js?v=horse-archer1';
import {createOpponent} from '../dist/opponent.js?v=horse-archer1';
import {hostOrders} from '../dist/duel-orders.js?v=player-placement1';
import {MESSAGE_PART, messageParts, messageReader} from '../dist/peer.js?v=optimization2';

function quiet(options) {
  const game=create(options);
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

test('the solo opponent fields engineers on the classic field and on generated maps', () => {
  for (const mapSeed of [undefined,7,11,23,99,555,4242,12345,90210]) {
    const game=quiet(mapSeed===undefined ? {} : {mapSeed});
    const z=castleZ(game,1)+10;
    game.units.push({id:++game.serial,type:'soldier',level:1,team:0,x:0,z,hp:60,hit:0,heading:Math.PI,hold:true,destination:'castle'});
    game.time=6;
    createOpponent(1)(game);
    assert.ok(game.units.some(unit=>unit.team===1 && unit.role==='engineer'),`map ${mapSeed}`);
  }
});

test('shieldbearers keep their own orders when a nearby allied squad falls', () => {
  const game=quiet();
  game.passiveCombat=true;
  game.villages[0].soldier.specialization='shieldbearer';
  assert.ok(deploy(game,0,0,30,'soldier',true));
  assert.ok(deploy(game,0,0,40,'archer',true));
  const [shields,archers]=game.squads;
  const accept=hostOrders(0,0);
  assert.ok(accept(game,{id:1,round:0,action:'rally',squads:[shields.id],x:20,z:25}).ok);
  step(game,.05);
  const members=game.units.filter(unit=>unit.squad===shields.id);
  assert.ok(members.length && members.every(unit=>unit.order==='rally'));
  for (const unit of game.units) if (unit.squad===archers.id) unit.hp=0;
  step(game,.05);
  step(game,.05);
  assert.ok(members.every(unit=>unit.order==='rally' && unit.rallyX===20 && unit.rallyZ===25));
  // Reforming also asks for two seconds out of combat.
  for (let tick=0;tick<60;tick++) step(game,.05);
  assert.ok(reform(game,0,shields.id,'line').ok);
});

test('a guest cannot order the engineer squad kept for the solo opponent', () => {
  const game=quiet(), host=hostOrders(1,0);
  assert.ok(host(game,{id:1,round:0,action:'deploy',troop:'soldier',x:0,z:-30,engineer:true}).ok);
  assert.equal(game.units.length,troopStats('soldier').size);
  assert.ok(game.units.every(unit=>unit.role!=='engineer'));
});

test('long duel messages travel in parts and short ones stay whole', () => {
  const read=messageReader();
  assert.deepEqual(messageParts('{"a":1}'),['{"a":1}']);
  assert.equal(read('{"a":1}'),'{"a":1}');
  const text=JSON.stringify({units:Array.from({length:4000},(_,id)=>({id,x:id/7,z:-id/3,note:'é#'}))});
  const parts=messageParts(text);
  assert.ok(parts.length>1 && parts.every(part=>part.length<=MESSAGE_PART+32));
  const results=parts.map(read);
  assert.ok(results.slice(0,-1).every(result=>result===null));
  assert.equal(results.at(-1),text);
  // An unfinished text is dropped when the next one starts, and gaps are refused.
  const next=messageParts('x'.repeat(MESSAGE_PART*2+5));
  read(parts[0]);
  assert.equal(next.map(read).at(-1),'x'.repeat(MESSAGE_PART*2+5));
  read(next[0]);
  assert.throws(()=>read(next[2]));
});
