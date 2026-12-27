import assert from 'node:assert/strict';
import test from 'node:test';
import {retreatScenes} from '../dev/admin/retreat-scenes.js';
import {compare} from './retreat-comparison.mjs';

test('paired replays separate pressure, support, physical passage and commanded movement',async()=>{
  const rows=await compare();
  function pair(scene,redirect=false) {
    const matches=rows.filter(row=>row.label===scene.label && row.redirect===redirect && !row.release);
    assert.deepEqual(matches.map(row=>row.enabled),[false,true]);
    return matches;
  }
  const [base,solo]=pair(retreatScenes[0]);
  assert.equal(base.peak,0);
  assert.ok(solo.centerSteps>=2);
  assert.ok(solo.peak>.5 && solo.peak<1);
  assert.equal(solo.breach,null);
  assert.deepEqual(solo.orders,['hold']);
  const [,rally]=pair(retreatScenes[0],true);
  assert.deepEqual(rally.orders,['hold','rally']);
  assert.equal(rally.reversals,1);
  assert.ok(rally.peak>0 && rally.peak<solo.peak);

  const second=pair(retreatScenes.find(s=>s.support && !s.sideways && !s.depth))[1];
  const third=pair(retreatScenes.find(s=>s.depth))[1];
  assert.equal(second.centerSteps,0);
  assert.deepEqual(second.reserveDrift,[0]);
  assert.deepEqual(third.reserveDrift,[0,0]);
  assert.equal(third.death,second.death);
  const sideways=pair(retreatScenes.find(s=>s.sideways))[1];
  assert.equal(sideways.centerSteps,1);
  assert.ok(sideways.peak>.20);

  const [before,after]=pair(retreatScenes.find(s=>s.breach));
  assert.ok(before.breach>0 && before.breach<before.death);
  assert.equal(after.breach,before.breach);
  assert.ok(after.central>after.breach);
  assert.equal(after.central,before.central);
  assert.equal(after.centerSteps,1);
  assert.ok(after.retreats.length>after.centerSteps);
  const [stationary,sustained]=pair(retreatScenes.find(s=>s.passiveHits));
  assert.equal(stationary.breach,null);
  assert.ok(sustained.breach>0);
  assert.ok(sustained.peak>1 && sustained.lateral>0);
  assert.equal(sustained.reversals,0);
  assert.equal(sustained.blueLost+sustained.redLost,0);

  const [line,step]=pair(retreatScenes.find(s=>s.ranks==='line'));
  const [block,tight]=pair(retreatScenes.find(s=>s.ranks==='block'));
  assert.equal(line.front.length,9);
  assert.equal(block.front.length,3);
  assert.equal(line.blueLost,1);
  assert.equal(step.centerSteps,1);
  assert.equal(step.blueLost,0);
  assert.equal(step.returns,1);
  assert.equal(step.redLost,line.redLost);
  assert.deepEqual(block.blueHp,tight.blueHp);
  assert.equal(tight.centerSteps,0);
  assert.deepEqual(tight.reserveDrift,[0,0,0,0,0,0]);

  const released=rows.filter(row=>row.release);
  assert.equal(released.length,4);
  for (const row of released) {
    const expected=row.enabled ? sustained : stationary;
    assert.deepEqual(row.trace.slice(0,expected.trace.length),expected.trace);
    assert.equal(row.redLost+row.redDamage,0);
    assert.ok(row.release.backAtPost>20 && row.release.backAtPost<30);
    assert.equal(row.release.finalDistance,0);
  }
});
