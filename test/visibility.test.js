import assert from 'node:assert/strict';
import test from 'node:test';
import {create, deploy, snapshot, step, canSee, concealed, lineOfSight, teamView, visibleEnemies,
  ATTACK_REVEAL_TIME, FOREST_SPOT_RANGE, SIGHT_INTERVAL, SIGHT_RADIUS} from '../dist/game.js';
import {elevationPace, forestCanopy, forestTrees, generateMap, movementBounds, onBattlefield} from '../dist/terrain.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createStateReceiver, createStateSender} from '../dist/state-sync.js';

const SEED=7;
const throughJson=value=>JSON.parse(JSON.stringify(value));
const directions=Array.from({length:16},(_,i)=>({x:Math.sin(i*Math.PI/8),z:Math.cos(i*Math.PI/8)}));
const along=(point,dir,distance)=>({x:point.x+dir.x*distance,z:point.z+dir.z*distance});
const walkable=(map,p)=>onBattlefield(map,p.x,p.z,2) && elevationPace(map,p,p,1)>0;

// A quiet match: no militia waves and no starting troops.
function quietMatch() {
  const s=create({mapSeed:SEED});
  s.units.length=0;
  s.squads.length=0;
  s.nextWaveAt=Infinity;
  return s;
}
function refresh(s) {
  s.time+=SIGHT_INTERVAL;
}
// One troop of a holding squad, moved to a point on the field.
function place(s,team,type,point) {
  const home={x:0,z:(team===0 ? 1 : -1)*(s.map.castleDepth-14)};
  assert.ok(deploy(s,team,home.x,home.z,type,true));
  const squad=s.squads.at(-1);
  const [unit]=s.units.splice(s.units.findIndex(unit=>unit.squad===squad.id));
  s.units.push(unit);
  squad.ids=[unit.id];
  Object.assign(unit,point);
  Object.assign(squad,point);
  return unit;
}
function farFromCastles(s,p) {
  return [1,-1].every(side=>Math.hypot(p.x,p.z-side*s.map.castleDepth)>SIGHT_RADIUS.castle+8);
}

// A troop just inside woods with open, walkable ground towards an observer 11 tiles away.
function forestEdge(s) {
  const map=s.map, canopy=forestCanopy(map), {halfWidth,halfDepth}=movementBounds(map);
  for (let z=-halfDepth+20;z<halfDepth-20;z+=2) for (let x=-halfWidth+20;x<halfWidth-20;x+=2) {
    const target={x,z};
    if (!canopy.woodsAt(x,z) || !walkable(map,target) || !farFromCastles(s,target)) continue;
    if (!directions.every(dir=>canopy.woodsAt(x+dir.x,z+dir.z))) continue;
    for (const dir of directions) {
      const far=along(target,dir,11), near=along(target,dir,FOREST_SPOT_RANGE-1);
      let open=true;
      for (let k=2;k<=13 && open;k+=.5) open=!canopy.woodsAt(...Object.values(along(target,dir,k)));
      if (!open || !walkable(map,far) || !walkable(map,near) || !farFromCastles(s,far)) continue;
      if (lineOfSight(map,far,target) && lineOfSight(map,target,far)) return {target,far,near,dir};
    }
  }
  throw new Error('no forest edge found');
}

test('forest layout is deterministic, shared by seed and absent from the classic rules', () => {
  const first=forestTrees(generateMap(SEED),160), second=forestTrees(generateMap(SEED),160);
  assert.ok(first.length>200);
  assert.deepEqual(first,second);
  const canopy=forestCanopy(generateMap(SEED));
  assert.ok(canopy.woods.some(Boolean),'generated maps have woods');
  assert.ok(canopy.trees.every(tree=>Number.isFinite(tree.x) && Number.isFinite(tree.z) && tree.style>=0 && tree.style<1));
  assert.equal(forestCanopy(undefined),null);
  // A smaller radius plants the same trees well inside it.
  const inner=tree=>Math.max(Math.abs(tree.x),Math.abs(tree.z))<=120;
  assert.deepEqual(forestTrees(generateMap(SEED),140).filter(inner),first.filter(inner));
});

test('troops in woods are hidden until an enemy comes close', () => {
  const s=quietMatch(), spot=forestEdge(s);
  const hidden=place(s,1,'soldier',spot.target), watcher=place(s,0,'soldier',spot.far);
  assert.ok(concealed(s,hidden));
  assert.equal(canSee(s,0,hidden),false);
  assert.equal(visibleEnemies(s,0).has(hidden.id),false);
  // The hidden troop still sees the watcher in the open.
  assert.equal(canSee(s,1,watcher),true);
  Object.assign(watcher,spot.near);
  refresh(s);
  assert.equal(canSee(s,0,hidden),true,'an enemy within the spotting range reveals it');
  Object.assign(watcher,spot.far);
  refresh(s);
  assert.equal(canSee(s,0,hidden),false);
  // Out of the trees, the same troop is in plain view.
  Object.assign(hidden,along(spot.target,spot.dir,4));
  refresh(s);
  assert.equal(concealed(s,hidden),false);
  assert.equal(canSee(s,0,hidden),true);
});

test('attacking reveals a hidden troop for a while', () => {
  const s=quietMatch(), spot=forestEdge(s);
  const archer=place(s,1,'archer',spot.target), target=place(s,0,'soldier',spot.far);
  assert.equal(canSee(s,0,archer),false);
  let shotAt;
  for (let tick=0;tick<40 && shotAt===undefined;tick++) {
    step(s,.05);
    if (archer.revealedUntil>s.time) shotAt=s.time;
  }
  assert.ok(shotAt!==undefined,'the hidden archer shoots the soldier it sees');
  assert.ok(s.arrows.some(arrow=>arrow.source===archer.id));
  assert.equal(archer.revealedUntil,shotAt+ATTACK_REVEAL_TIME);
  refresh(s);
  assert.equal(canSee(s,0,archer),true);
  // Without further attacks the archer melts back into the trees.
  s.units.splice(s.units.indexOf(target),1);
  s.time=archer.revealedUntil+SIGHT_INTERVAL;
  assert.equal(concealed(s,archer),true);
  s.units.push(target);
  assert.equal(canSee(s,0,archer),false);
});

test('troops only target enemies their team sees', () => {
  const s=quietMatch(), spot=forestEdge(s);
  const hidden=place(s,1,'soldier',spot.target), archer=place(s,0,'archer',spot.far);
  for (let tick=0;tick<30;tick++) step(s,.05);
  assert.equal(s.arrows.filter(arrow=>arrow.source===archer.id).length,0,'no shots at a concealed troop');
  assert.equal(archer.revealedUntil,undefined);
  hidden.revealedUntil=s.time+ATTACK_REVEAL_TIME;
  refresh(s);
  for (let tick=0;tick<30;tick++) step(s,.05);
  assert.ok(s.arrows.some(arrow=>arrow.source===archer.id),'shots once the troop is revealed');
});

test('a ridge blocks the line of sight between troops', () => {
  const s=quietMatch(), map=s.map, canopy=forestCanopy(map), {halfWidth,halfDepth}=movementBounds(map);
  let pair, clear;
  search: for (let z=-halfDepth+30;z<halfDepth-30;z+=3) for (let x=-halfWidth+30;x<halfWidth-30;x+=3) {
    const from={x,z};
    if (!walkable(map,from) || canopy.woodsAt(x,z) || !farFromCastles(s,from)) continue;
    for (const dir of directions) {
      const to=along(from,dir,18);
      if (!walkable(map,to) || !farFromCastles(s,to)) continue;
      let woods=false;
      for (let k=0;k<=18 && !woods;k+=.5) woods=canopy.woodsAt(...Object.values(along(from,dir,k)));
      if (woods) continue;
      if (!lineOfSight(map,from,to) && !lineOfSight(map,to,from)) pair??={from,to};
      else if (lineOfSight(map,from,to)) clear??={from,to};
      if (pair && clear) break search;
    }
  }
  assert.ok(pair && clear,'the map has both a ridge and an open view');
  const watcher=place(s,0,'soldier',pair.from), enemy=place(s,1,'soldier',pair.to);
  assert.equal(concealed(s,enemy),false);
  assert.equal(canSee(s,0,enemy),false,'the ridge hides the enemy');
  Object.assign(watcher,clear.from);
  Object.assign(enemy,clear.to);
  refresh(s);
  assert.equal(canSee(s,0,enemy),true,'an open view shows it');
  // Sight has a range.
  const dx=clear.from.x-clear.to.x, dz=clear.from.z-clear.to.z, length=Math.hypot(dx,dz);
  Object.assign(watcher,along(clear.to,{x:dx/length,z:dz/length},SIGHT_RADIUS.soldier+6));
  refresh(s);
  assert.equal(canSee(s,0,enemy),false,'beyond sight range');
});

test('the classic field keeps every troop visible', () => {
  const s=create();
  assert.ok(deploy(s,0,0,30,'soldier'));
  assert.ok(deploy(s,1,0,-30,'archer'));
  step(s,1);
  const red=s.units.filter(unit=>unit.team===1), blue=s.units.filter(unit=>unit.team===0);
  assert.equal(visibleEnemies(s,0).size,red.length);
  assert.ok(blue.every(unit=>canSee(s,1,unit)));
  assert.equal(teamView(s,0),s);
  assert.equal(snapshot(s,1).units.length,s.units.length);
  assert.ok(s.units.every(unit=>unit.revealedUntil===undefined));
});

test('guest snapshots omit the blue troops red cannot see', () => {
  const s=quietMatch(), spot=forestEdge(s);
  const hidden=place(s,0,'soldier',spot.target), shown=place(s,0,'cavalry',along(spot.far,spot.dir,3));
  const red=place(s,1,'soldier',spot.far);
  s.units.push({...red,id:++s.serial,x:red.x+1});
  const guest=snapshot(s,1);
  assert.deepEqual(guest.units.map(unit=>unit.id).sort(),[shown.id,red.id,s.serial].sort());
  assert.equal(guest.squads.some(squad=>squad.id===hidden.squad),false);
  assert.ok(guest.squads.some(squad=>squad.id===shown.squad));
  assert.ok(guest.squads.some(squad=>squad.id===red.squad));
  // The host's own snapshot and view keep its own troops; the guest's view of red is complete.
  assert.ok(snapshot(s).units.some(unit=>unit.id===hidden.id));
  assert.ok(teamView(s,0).units.some(unit=>unit.id===hidden.id));

  // Deltas drop a troop when it hides and send it whole when it reappears.
  const sender=createStateSender(), receiver=createStateReceiver();
  const send=()=>{
    const expected=throughJson(snapshot(s,1));
    const message=throughJson(sender.update(0,snapshot(s,1)));
    assert.deepEqual(receiver.update(message),expected);
    return message;
  };
  send();
  Object.assign(red,spot.near);
  refresh(s);
  let message=send();
  assert.ok(message.changed.some(([id,record])=>id===hidden.id && record.hp===hidden.hp && record.type==='soldier'));
  Object.assign(red,spot.far);
  refresh(s);
  message=send();
  assert.ok(message.removed.includes(hidden.id));
});

test('guest playback handles troops appearing and disappearing between snapshots', () => {
  const playback=createGuestPlayback();
  const unit=(id,x)=>({id,team:0,type:'soldier',x,z:0,heading:0,hp:60});
  const state=(time,units)=>({time,units,squads:[],arrows:[],winner:null});
  playback.push(state(0,[unit(1,0),unit(2,0)]));
  playback.push(state(.1,[unit(2,1)]));
  playback.push(state(.2,[unit(1,10),unit(2,2)]));
  playback.push(state(.3,[unit(1,11),unit(2,3)]));
  let now=0, view=playback.sample(now);
  const frames=[];
  for (let i=0;i<40;i++) {
    now+=10;
    view=playback.sample(now);
    frames.push({time:view.time,units:view.units.map(({id,x})=>({id,x}))});
  }
  for (const {time,units} of frames) {
    const one=units.find(entry=>entry.id===1), two=units.find(entry=>entry.id===2);
    assert.ok(two && Number.isFinite(two.x));
    if (time>=.1-1e-9 && time<.2-1e-9) assert.equal(one,undefined,'hidden while absent');
    if (one && time>=.2-1e-9) assert.ok(one.x>=10 && one.x<=11,'reappears at its new position');
  }
  assert.ok(frames.some(({time})=>time>=.2));
});
