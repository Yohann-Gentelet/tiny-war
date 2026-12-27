import assert from 'node:assert/strict';
import test from 'node:test';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {dt,fixture,loadEngines} from './combat-reference.mjs';

const {plain,observed}=await loadEngines({transform:withRetreat});

function encounter(runtime,enabled) {
  const {engine,game,order,deploy,place}=fixture(runtime,0,false);
  const log=runtime.createCombatLog?.(), retreats=[];
  if (log) engine.setCombatObserver((state,event)=>log.record(state,event));
  engine.setRetreatExperiment(game,enabled,event=>retreats.push(event));
  function player(count,x) {
    game.villages[0].soldier.stock.push(count);
    order(0,{action:'deploy',troop:'soldier',x,z:25,formation:'line'});
    return game.squads.at(-1);
  }
  const post=player(1,0), line=player(8,7);
  const defender=game.units.find(u=>u.squad===post.id);
  const neighbors=game.units.filter(u=>u.squad===line.id);
  const move=z=>order(0,{action:'redirect',unit:defender.id,x:0,z});
  const step=()=>engine.step(game,dt);
  order(0,{action:'link',squads:[post.id,line.id]});
  move(0);
  for (let i=0;i<350;i++) step();
  assert.equal(defender.order,'waiting');
  assert.equal(defender.z,0);
  assert.equal(line.x,7);
  assert.equal(line.z,0);

  // Two enemies press the isolated soldier while the linked Line loses a front slot.
  place(deploy(1,{count:2}),0,-.85);
  const vacancy=line.slots[1], reserve=neighbors[6];
  neighbors[1].hp=0;
  return {game,engine,post,line,defender,neighbors,vacancy,reserve,retreats,log,step,move};
}

function frames({engine,game}) {
  return [engine.snapshot(game),engine.snapshot(game,1)].map(state=>JSON.parse(JSON.stringify(state)));
}

function checkViews(views,baseline,{post,defender}) {
  for (const [index,view] of views.entries()) {
    const unit=view.units.find(u=>u.id===defender.id);
    const original=baseline[index];
    assert.equal(unit.z,defender.z);
    assert.deepEqual(Object.keys(view).sort(),Object.keys(original).sort());
    assert.deepEqual(view.units.map(u=>Object.keys(u).sort()),original.units.map(u=>Object.keys(u).sort()));
    assert.deepEqual(view.squads,original.squads);
  }
  const [host,guest]=views;
  assert.equal(host.squads.find(s=>s.id===post.id).activeOrder,'waiting');
  assert.equal('activeOrder' in guest.squads.find(s=>s.id===post.id),false);
}

test('a local retreat preserves the post, linked relief and host and guest orders',()=>{
  const control=encounter(plain,false), trial=encounter(plain,true), journal=encounter(observed,true);
  const {post,line,defender,retreats,reserve,vacancy}=trial;
  const group=post.moveGroup;
  assert.ok(Number.isInteger(group));
  try {
    for (let tick=1;tick<=40;tick++) {
      control.step();
      trial.step();
      journal.step();
      const views=frames(trial);
      assert.deepEqual(frames(journal),views);
      assert.deepEqual(trial.neighbors,control.neighbors);
      assert.deepEqual(line,control.line);
      // Leaving melee range can change engaged without changing the order or its anchor.
      assert.deepEqual({...post,engaged:control.post.engaged},control.post);
      if (tick===1) {
        assert.ok(defender.z>control.defender.z);
        checkViews(views,frames(control),trial);
      }
    }
    assert.deepEqual(retreats.map(event=>event.id),[defender.id]);
    assert.deepEqual(journal.retreats,retreats);
    assert.ok(journal.log.latest().some(event=>event.type==='impact'));
    assert.deepEqual(line.slots[line.ids.indexOf(reserve.id)],vacancy);
    assert.ok(Math.hypot(reserve.x-line.x-vacancy[0],reserve.z-line.z-vacancy[1])<=.061);
    assert.equal(post.moveGroup,group);
    assert.equal(line.moveGroup,group);
  } finally {
    observed.engine.setCombatObserver(undefined);
  }
});

test('a new linked order takes precedence while the soldier is still stepping back',()=>{
  const {game,step,move,post,line,defender,retreats}=encounter(plain,true);
  step();
  const interruptedAt=defender.z;
  assert.ok(interruptedAt>0);
  assert.equal(retreats.length,0);
  move(-5);
  step();
  assert.equal(defender.order,'rally');
  assert.ok(defender.z<=interruptedAt);
  assert.deepEqual(retreats.map(event=>event.toZ),[interruptedAt]);
  for (const enemy of game.units) if (enemy.team===1) enemy.hp=0;
  for (let i=0;i<160;i++) step();
  assert.equal(defender.order,'waiting');
  assert.equal(defender.z,-5);
  assert.equal(post.z,-5);
  assert.equal(line.z,-5);
  assert.equal(line.x,7);
});
