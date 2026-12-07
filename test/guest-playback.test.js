import assert from 'node:assert/strict';
import test from 'node:test';
import {createGuestPlayback} from '../dist/guest-playback.js';

const troop=(id,x,heading=0)=>({id,x,z:-x,heading});
const snapshot=(time,units,arrows=[])=>({time,units,arrows});

test('guest movement advances between snapshots along the shortest turn',()=>{
  const playback=createGuestPlayback();
  const start=troop(1,0,Math.PI-.1), end=troop(1,1,-Math.PI+.1);
  const arrow={id:2,start:1,end:1.2};
  playback.push(snapshot(1,[start],[arrow]));
  playback.sample(0);
  playback.push(snapshot(1.1,[end],[arrow]));
  playback.sample(100);
  const firstFrame=playback.sample(180).units[0].x;
  const middle=playback.sample(205);
  assert.ok(firstFrame>0 && middle.units[0].x>firstFrame && middle.units[0].x<1);
  assert.equal(middle.units[0].x,-middle.units[0].z);
  assert.ok(Math.abs(middle.units[0].heading-Math.PI)<.03);
  assert.ok(middle.time>1 && middle.time<1.1);
  assert.deepEqual(middle.arrows,[arrow]);
  assert.deepEqual(start,troop(1,0,Math.PI-.1));
  assert.deepEqual(end,troop(1,1,-Math.PI+.1));
});

test('guest playback holds during a gap and clears old troops on a rematch',()=>{
  const playback=createGuestPlayback();
  const arrow={id:3,start:2,end:2.1};
  playback.push(snapshot(2,[troop(1,0)],[arrow]));
  playback.sample(0);
  playback.push(snapshot(2.1,[troop(2,5)]));
  playback.push(snapshot(2,[troop(4,9)]));
  assert.deepEqual(playback.sample(200).units,[troop(1,0)]);
  const stopped=playback.sample(1000);
  assert.equal(stopped.time,2.1);
  assert.deepEqual(stopped.units,[troop(2,5)]);
  assert.deepEqual(stopped.arrows,[]);
  playback.reset();
  assert.equal(playback.sample(1016),undefined);
  playback.push(snapshot(.1,[troop(1,12)]));
  const restarted=playback.sample(1032);
  assert.equal(restarted.time,.1);
  assert.deepEqual(restarted.units,[troop(1,12)]);
});

test('an order update can replace a snapshot at the same match time',()=>{
  const playback=createGuestPlayback();
  playback.push(snapshot(1,[troop(1,0)]));
  assert.deepEqual(playback.sample(0).units,[troop(1,0)]);
  playback.push(snapshot(1,[troop(1,0),troop(2,7)]));
  assert.deepEqual(playback.sample(16).units,[troop(1,0),troop(2,7)]);
});
