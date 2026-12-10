import assert from 'node:assert/strict';
import test from 'node:test';
import {create, deploy, snapshot, step} from '../dist/game.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createStateReceiver, createStateSender} from '../dist/state-sync.js';

const throughJson = value => JSON.parse(JSON.stringify(value));

test('duel deltas match snapshots after orders, deployment and combat', () => {
  const game=create({mapSeed:15});
  const sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  let fullBytes=0, syncBytes=0;
  const send=()=>{
    const expected=throughJson(snapshot(game));
    const update=sender.update(0,snapshot(game));
    const received=receiver.update(throughJson(update));
    assert.deepEqual(received,expected);
    playback.push(received);
    fullBytes+=Buffer.byteLength(JSON.stringify({type:'state',round:0,game:expected}));
    syncBytes+=Buffer.byteLength(JSON.stringify(update));
    return received;
  };
  assert.ok(deploy(game,0,0,55,'soldier',false,{destination:'castle'}));
  const initial=send(), before=throughJson(initial);
  assert.ok(deploy(game,1,0,-55,'archer',true));
  game.units.shift();
  delete game.units[0].destination;
  game.orderRoutes={1:[{x:0,z:0}]};
  send();
  delete game.orderRoutes;
  for (let tick=0;tick<120;tick++) {
    step(game,.1);
    send();
    assert.ok(playback.sample(tick*100).units.length);
  }
  assert.deepEqual(initial,before);
  assert.ok(syncBytes<fullBytes*.65,`${syncBytes} delta bytes vs ${fullBytes} full snapshot bytes`);
});

test('duel deltas resume at a full update after a gap and restart from a clean baseline', () => {
  const sender=createStateSender(), receiver=createStateReceiver();
  const game={time:0,units:[]};
  const send=(round=0)=>throughJson(sender.update(round,game));
  assert.deepEqual(receiver.update(send()),game);
  game.time=.1;
  const dropped=send();
  game.time=.2;
  assert.equal(receiver.update(send()),undefined);
  for (let i=0;i<17;i++) assert.equal(receiver.update(send()),undefined);
  const full=send();
  assert.equal(full.type,'state');
  assert.deepEqual(receiver.update(full),game);
  assert.equal(receiver.update(dropped),undefined);
  sender.reset();
  receiver.reset();
  game.time=0;
  const rematch=send(1);
  assert.equal(rematch.type,'state');
  assert.equal(rematch.round,1);
  assert.deepEqual(receiver.update(rematch),game);
});
