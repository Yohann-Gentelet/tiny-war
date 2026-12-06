import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';

globalThis.window = {};
const {publicRoom} = await import('../dist/public-room.js');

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
