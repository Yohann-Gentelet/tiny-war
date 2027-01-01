import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {hostOrders} from '../dist/duel-orders.js';
import {CASTLE_Z, create, deploy, rallySquadKey, snapshot, step, upgrade} from '../dist/game.js?v=breakthrough1';
import {createStateReceiver, createStateSender} from '../dist/state-sync.js';

globalThis.window = {};
const {publicRoom} = await import('../dist/public-room.js');

test('public binary transport preserves state deltas and unit field removals', async () => {
  const sender=createStateSender(), receiver=createStateReceiver();
  const {pack, unpack}=window.peerjs.util;
  const game={time:0,units:[{id:1,x:0,stagger:3}],orderRoutes:{3:[{x:1,z:2}]}};
  const send=async()=>receiver.update(unpack(await pack(sender.update(0,game))));
  const initial=await send();
  delete game.units[0].stagger;
  delete game.orderRoutes;
  game.units[0].x=-1.5;
  game.units.push({id:4,x:2.5});
  assert.deepEqual(await send(),game);
  assert.deepEqual(initial,{time:0,units:[{id:1,x:0,stagger:3}],orderRoutes:{3:[{x:1,z:2}]}});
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

test('public guests cannot issue the removed escort command, including after a replay', async () => {
  const game=create();
  Object.assign(game.villages[1].soldier,{level:3,specialization:'shieldbearer'});
  assert.ok(deploy(game,1,-10,-30,'soldier',true));
  assert.ok(deploy(game,1,10,-30,'archer',true));
  const [shields,archers]=game.squads;
  assert.ok(game.units.some(unit=>unit.squad===shields.id && unit.role==='shieldbearer'));

  const {pack,unpack}=window.peerjs.util;
  const round=3, accept=hostOrders(1,round);
  const send=async order=>accept(game,unpack(await pack({type:'order',round,...order})));
  const order={id:1,action:'escort',squad:shields.id,target:archers.id};
  const before=JSON.stringify(snapshot(game));
  const rejected=await send(order);
  assert.equal(rejected.ok,false);
  assert.equal(rejected.reason,'Unknown order.');
  assert.equal(JSON.stringify(snapshot(game)),before);
  assert.deepEqual(await send(order),rejected);
  assert.equal(JSON.stringify(snapshot(game)),before);
  assert.equal((await send({id:2,action:'rally',squads:[shields.id],x:-16,z:-20})).ok,true);
});

test('public guest posture commands preserve ownership, phase, replay and state visibility', async () => {
  const game=create({phased:true});
  assert.ok(deploy(game,1,-16,-28,'soldier',true));
  assert.ok(deploy(game,1,0,-28,'soldier',true));
  assert.ok(deploy(game,0,0,28,'soldier',true));
  const [first,second,enemy]=game.squads;
  const {pack,unpack}=window.peerjs.util;
  const round=3, accept=hostOrders(1,round);
  const send=async order=>accept(game,unpack(await pack({type:'order',round,phaseEndsAt:60,...order})));
  const ids=[first.id,second.id], request={id:1,action:'posture',squads:ids,posture:'engage'};

  const sender=createStateSender(), receiver=createStateReceiver();
  const sync=async()=>receiver.update(unpack(await pack(sender.update(round,snapshot(game,1)))));
  const initial=await sync();
  assert.deepEqual(initial.squads.map(squad=>squad.posture),['hold','hold']);
  const accepted=await send(request);
  assert.equal(accepted.ok,true,accepted.reason);
  const update=await sync();
  assert.deepEqual(update.squads.map(squad=>squad.posture),['engage','engage']);
  assert.ok(update.squads.every(squad=>Number.isFinite(squad.defendX) && Number.isFinite(squad.defendZ)));
  assert.ok(update.squads.every(squad=>squad.activeOrder==='hold'));
  assert.deepEqual(initial.squads.map(squad=>squad.posture),['hold','hold']);
  assert.equal(snapshot(game,0).squads.some(squad=>ids.includes(squad.id)),false);

  const original=JSON.stringify(snapshot(game));
  for (const [id,args] of [[2,{squads:[first.id,enemy.id]}],[3,{squads:[first.id,first.id]}],
    [4,{posture:'invalid'}],[5,{squads:null}],[6,{phaseEndsAt:61}]]) {
    assert.equal((await send({...request,id,...args})).ok,false);
    assert.equal(JSON.stringify(snapshot(game)),original);
  }
  assert.equal(await send({...request,round:2,id:7}),null);
  assert.equal((await send({...request,id:8,posture:'assault',squads:[first.id]})).ok,true);
  assert.deepEqual(await send(request),accepted);
  assert.equal(first.posture,'assault');
  assert.equal(second.posture,'engage');
  assert.equal(enemy.posture,'hold');

  step(game,60);
  assert.equal((await send({...request,id:9})).ok,false);
  assert.equal((await send({...request,id:10,phaseEndsAt:game.phaseEndsAt,posture:'hold'})).ok,true);
  const battleView=await sync();
  assert.deepEqual(battleView.squads.filter(squad=>squad.team===1).map(squad=>squad.posture),['hold','hold']);
  const enemyView=battleView.squads.find(squad=>squad.id===enemy.id);
  assert.ok(enemyView);
  for (const field of ['posture','defendX','defendZ','activeOrder']) assert.equal(Object.hasOwn(enemyView,field),false);
});

test('public guest mixed merges require a posture even after binary encoding', async () => {
  const game=create({phased:true});
  for (const x of [-16,0,22]) assert.ok(deploy(game,1,x,-28,'soldier',true));
  const [first,second,third]=game.squads;
  const {pack,unpack}=window.peerjs.util;
  const accept=hostOrders(1,0);
  const send=async order=>accept(game,unpack(await pack({type:'order',round:0,phaseEndsAt:60,...order})));
  const set={id:1,action:'posture',squads:[third.id],posture:'engage'};
  assert.equal((await send(set)).ok,true);

  const same=await send({id:2,action:'merge',first:first.id,second:second.id});
  assert.ok(same.ok,same.reason);
  const merged=game.squads.find(squad=>squad.id===same.squadId);
  assert.equal(merged.posture,'hold');
  const request={id:3,action:'merge',squads:[merged.id,third.id]};
  assert.equal((await send(request)).ok,false);
  assert.equal(game.squads.length,2);
  const mixed=await send({...request,id:4,posture:'assault'});
  assert.ok(mixed.ok,mixed.reason);
  assert.deepEqual(await send({...request,id:4,posture:'hold'}),mixed);
  assert.equal(game.squads.length,1);
  assert.equal(game.squads[0].posture,'assault');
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
