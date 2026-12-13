import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {hostOrders} from '../dist/duel-orders.js';
import {CASTLE_Z, create, deploy, rallySquadKey, snapshot, step, upgrade} from '../dist/game.js?v=battlefield-audio1';
import {createStateReceiver, createStateSender} from '../dist/state-sync.js';

globalThis.window = {};
const {publicRoom} = await import('../dist/public-room.js');

test('public binary transport preserves state deltas and unit field removals', async () => {
  const sender=createStateSender(), receiver=createStateReceiver();
  const {pack, unpack}=window.peerjs.util;
  const game={time:0,units:[{id:1,x:0,escort:3}],orderRoutes:{3:[{x:1,z:2}]}};
  const send=async()=>receiver.update(unpack(await pack(sender.update(0,game))));
  const initial=await send();
  delete game.units[0].escort;
  delete game.orderRoutes;
  game.units[0].x=-1.5;
  game.units.push({id:4,x:2.5});
  assert.deepEqual(await send(),game);
  assert.deepEqual(initial,{time:0,units:[{id:1,x:0,escort:3}],orderRoutes:{3:[{x:1,z:2}]}});
});

test('public guest drag orders accept rally destinations and enemy targets after binary encoding', async () => {
  const game = create();
  assert.ok(upgrade(game, 1, 'soldier'));
  assert.ok(deploy(game, 1, 0, -30));
  const [squad] = game.squads;
  const unit = game.units.find(unit => unit.squad === squad.id);
  const enemy = game.units.find(unit => unit.team === 0);
  const tower = game.towers[0];
  const acceptOrder = hostOrders(1, 0);
  const {pack, unpack} = window.peerjs.util;
  const drops = [
    {x: 14, z: -12, order: 'rally', destination: 'point'},
    {x: tower.x, z: tower.z, order: 'tower', destination: tower.id},
    {x: 0, z: CASTLE_Z, order: 'march', destination: 'castle'},
    {x: enemy.x, z: enemy.z, order: 'focus', destination: rallySquadKey(enemy), target: rallySquadKey(enemy)}
  ];
  for (const [index, {x, z, order, destination, target}] of drops.entries()) {
    const message = {type: 'order', id: index + 1, round: 0, action: 'redirect',
      unit: unit.id, squad: squad.id, wave: unit.wave, x, z, waypoints: [], target};
    assert.ok(acceptOrder(game, unpack(await pack(message))).ok, `Guest drop on ${destination}`);
    assert.equal(unit.order, order);
    assert.equal(unit.destination, destination);
    if (order === 'rally') assert.deepEqual([unit.rallyX, unit.rallyZ], [x, z]);
  }
});

test('public guest charge survives PeerJS encoding, deduplication and a new round', async () => {
  const game=create();
  assert.ok(deploy(game,1,18,-32,'cavalry',true,'column'));
  assert.ok(deploy(game,0,18,32,'soldier',true,'block'));
  const [cavalry,enemy]=game.squads;
  const {pack,unpack}=window.peerjs.util;
  const round=3, accept=hostOrders(1,round);
  const send=async order=>accept(game,unpack(await pack({type:'order',round,...order})));
  const order={id:1,action:'charge',squad:cavalry.id,target:enemy.ids[0]};
  const accepted=await send(order);
  assert.equal(accepted.ok,true);
  for (let i=0;i<30;i++) step(game,.05);
  assert.equal(cavalry.chargePhase,'charging');
  const before=JSON.stringify(snapshot(game));
  assert.deepEqual(await send(order),accepted);
  assert.equal(JSON.stringify(snapshot(game)),before);
  assert.equal((await send({...order,id:2,squad:enemy.id,target:cavalry.ids[0]})).ok,false);
  assert.equal(JSON.stringify(snapshot(game)),before);
  assert.equal((await send({id:3,action:'rally',squads:[cavalry.id],x:28,z:-23})).ok,true);
  assert.equal(cavalry.chargePhase,'recovering');
  const rematch=create();
  assert.equal(hostOrders(1,round+1)(rematch,unpack(await pack({type:'order',round,...order}))),null);
  assert.deepEqual(rematch.squads,[]);
});

function hostRoom(t) {
  t.mock.timers.enable({apis:['setTimeout']});
  const peer = new EventEmitter();
  peer.destroy = t.mock.fn();
  peer.disconnect = t.mock.fn();
  window.Peer = class {constructor() {return peer;}};
  const onInvite = t.mock.fn();
  const onOpen = t.mock.fn();
  const onClose = t.mock.fn();
  publicRoom(null, onInvite, onOpen, () => {}, onClose);
  peer.emit('open', 'test-room');
  assert.equal(onInvite.mock.calls[0].arguments[0], 'test-room');
  return {peer, onOpen, onClose};
}

function incomingConnection(peer) {
  const connection = new EventEmitter();
  connection.close = () => connection.emit('close');
  peer.emit('connection', connection);
  return connection;
}

test('a guest can join a public invite after the host waits five minutes', t => {
  const {peer, onOpen, onClose} = hostRoom(t);
  t.mock.timers.tick(300_001);
  assert.equal(onClose.mock.callCount(), 0);
  assert.equal(peer.destroy.mock.callCount(), 0);

  incomingConnection(peer).emit('open');
  assert.equal(onOpen.mock.callCount(), 1);
});

test('an unsuccessful public join leaves the host ready for another guest attempt', t => {
  const {peer, onOpen, onClose} = hostRoom(t);
  const first = incomingConnection(peer);
  peer.emit('error', {type:'webrtc'});
  first.emit('error');
  first.emit('open');
  assert.equal(onOpen.mock.callCount(), 0);
  assert.equal(onClose.mock.callCount(), 0);

  incomingConnection(peer).emit('open');
  assert.equal(onOpen.mock.callCount(), 1);
});

test('a guest that stops responding releases the public room slot', t => {
  const {peer, onOpen, onClose} = hostRoom(t);
  incomingConnection(peer);
  t.mock.timers.tick(30_001);
  assert.equal(onClose.mock.callCount(), 0);

  incomingConnection(peer).emit('open');
  assert.equal(onOpen.mock.callCount(), 1);
});
