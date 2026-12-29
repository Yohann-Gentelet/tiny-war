import assert from 'node:assert/strict';
import test,{beforeEach} from 'node:test';
import {pressureScenes} from '../dev/admin/pressure-scenes.js';
import {rankStep} from '../dist/formations.js';
import {dt,seed} from './combat-reference.mjs';
import {legacyScenes,preparePressure,pressureEngines} from './pressure-comparison.mjs';

const {plain}=(await pressureEngines(false,true))['7B.2'];
const {engine,executeOrder}=plain;
const {speed,radius,turnRate}=engine.soldier;
const pitch=rankStep(radius), diameter=2*radius;
const epsilon=1e-8;
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<epsilon,actual+' vs '+expected);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const pose=({x,z,heading})=>({x,z,heading});
const accepted=(frame,kind)=>frame.movements.filter(m=>m.kind===kind && m.accepted>0);

beforeEach(t=>{
  let state=seed;
  t.mock.method(Math,'random',()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32));
});

function encounter(id='E1',{duration=dt,observe=true,swap=false,offset=0,deferred=true,
  scene=pressureScenes.find(s=>s.id===id)??legacyScenes.find(s=>s.id===id)}={}) {
  // The scene deploys through public orders on the seeded training ground.
  // Delay hits by default to isolate pressure from casualties.
  const actors=preparePressure(plain,scene,{deferred,swap,offset});
  const {game,center,attackers,defenders}=actors;
  const squad=game.squads.find(s=>s.id===center.squad);
  const rear=defenders.find(u=>u.x===center.x && u.id!==center.id);
  const home=new Map(game.units.map(u=>[u.id,pose(u)]));
  let latest;
  engine.setCollectiveRetreat(game,true,observe ? frame=>{ latest=frame; } : undefined);
  function step() {
    latest=undefined;
    engine.step(game,duration);
    if (observe) assert.equal(latest?.time,game.time);
    return latest;
  }
  function withdraw() {
    for (const attacker of attackers) attacker.hp=0;
  }
  function redirect(z) {
    const result=executeOrder(game,center.team,{action:'redirect',unit:center.id,x:0,z});
    assert.ok(result.ok,result.reason);
  }
  return {...actors,squad,rear,home,step,withdraw,redirect,duration};
}

function run({step,duration},seconds) {
  return Array.from({length:Math.round(seconds/duration)},()=>step());
}

function checkStep(frame,{game,duration}) {
  const moved=new Set();
  for (const move of frame.movements) {
    assert.ok(!moved.has(move.id),'one decision per body and step');
    moved.add(move.id);
    const unit=game.units.find(u=>u.id===move.id);
    const before=frame.units.find(u=>u.id===move.id);
    near(move.x,before.x);
    near(move.z,before.z);
    near(move.toX,unit.x);
    near(move.toZ,unit.z);
    assert.ok(move.requested>=0 && move.requested<=speed*duration+epsilon);
    assert.ok(move.accepted>=0 && move.accepted<=move.requested+epsilon);
    assert.ok(distance(before,unit)<=speed*duration+epsilon,'actual body displacement exceeds infantry pace');
    assert.ok(Math.cos(unit.heading-before.heading)>=Math.cos(turnRate*duration)-epsilon);
    if (move.accepted>0) near(move.accepted,distance(before,unit));
    else assert.ok(move.reason);
  }
}

test('a sustained advantage moves the compact file and lets the attacker follow the freed ground',()=>{
  for (const duration of [.025,.05,.1]) {
    const scene=encounter('E1',{duration,swap:duration===.1});
    const {center,rear,defenders,home,sign,squad,step}=scene;
    const slots=structuredClone(squad.slots), ids=squad.ids.slice();
    const post=[squad.defendX,squad.defendZ];
    let freed=0;
    let together=false,advance=false;
    for (let tick=0;tick<Math.round(2/duration);tick++) {
      const frame=step();
      checkStep(frame,scene);
      const retreat=accepted(frame,'retreat');
      if (retreat.some(m=>m.id===center.id) && retreat.some(m=>m.id===rear.id)) {
        together=true;
        for (const unit of [center,rear]) {
          assert.ok(sign*(unit.z-home.get(unit.id).z)>0);
          near(unit.heading,home.get(unit.id).heading);
        }
      }
      for (const move of accepted(frame,'advance')) {
        assert.ok(freed>0,'progression must follow a completed retreat');
        assert.ok(move.accepted<=freed+epsilon);
        assert.ok(sign*(move.toZ-move.z)>0);
        advance=true;
      }
      freed=Math.max(0,...retreat.map(m=>m.accepted));
      assert.deepEqual(squad.ids,ids);
      assert.deepEqual(squad.slots,slots);
      assert.deepEqual([squad.defendX,squad.defendZ],post);
      for (const unit of defenders) {
        for (const other of scene.game.units) {
          if (other!==unit) assert.ok(distance(unit,other)>=diameter-epsilon,'a retreat cannot overlap a living body');
        }
      }
    }
    assert.ok(together,'front and rear must yield together at '+duration);
    assert.ok(advance,'an ordered attacker must exploit the opening at '+duration);
  }
});

test('the response to sustained pressure is bounded and comparable across tick sizes and small offsets',()=>{
  for (const [id,minimum] of [['B1',1],['E1',.48]]) {
    function measure(duration,offset) {
      const scene=encounter(id,{duration,offset});
      for (const frame of run(scene,3)) {
        for (const move of accepted(frame,'retreat')) assert.ok(move.requested<=.44*duration+epsilon);
      }
      return scene.center.z-scene.home.get(scene.center.id).z;
    }
    const aligned=[.025,.05,.1].map(duration=>measure(duration,0));
    assert.ok(Math.min(...aligned)>minimum,id+' '+aligned);
    assert.ok(Math.max(...aligned)-Math.min(...aligned)<.04,id+' '+aligned);
    for (const offset of [-.05,.05]) assert.ok(measure(dt,offset)>.8*aligned[1]);
  }
});

test('balanced opposition and a transient advantage do not displace a file',()=>{
  for (const duration of [.025,.05,.1,.25]) {
    for (const id of ['A1','A5','E1']) {
      const scene=encounter(id,{duration});
      const {step,center,home,withdraw}=scene;
      const first=step();
      assert.ok(first.contacts.some(c=>c.to===center.id && c.active));
      assert.deepEqual(accepted(first,'retreat'),[]);
      if (id==='E1') withdraw();
      for (const frame of run(scene,1)) assert.deepEqual(accepted(frame,'retreat'),[]);
      near(distance(center,home.get(center.id)),0);
    }
  }
});

test('a break in contact cancels progression and the same pair must establish pressure again',()=>{
  const scene=encounter();
  const {step,center,attackers}=scene;
  const before=run(scene,.25).at(-1);
  assert.ok(accepted(before,'retreat').some(m=>m.id===center.id));
  const poses=attackers.map(pose);
  for (const unit of attackers) unit.z-=5;
  const gap=step();
  assert.deepEqual(gap.contacts,[]);
  assert.deepEqual(gap.movements,[]);
  assert.equal(gap.units.length,scene.game.units.length);
  attackers.forEach((unit,i)=>Object.assign(unit,poses[i]));
  for (const frame of run(scene,.1)) {
    assert.ok(frame.contacts.some(c=>c.to===center.id && c.active));
    assert.deepEqual(frame.movements,[]);
  }
  assert.ok(accepted(step(),'retreat').some(m=>m.id===center.id));
});

test('the bridge and nine-man line guards do not shuttle home between renewed attacks',()=>{
  for (const id of ['R7','R11']) for (const deferred of [false,true]) {
    const scene=encounter(id,{deferred});
    const {center,step}=scene;
    let yielded=false,interrupted=false;
    for (let tick=0;tick<Math.round(20/dt) && center.hp>0;tick++) {
      const z=center.z,frame=step();
      if (accepted(frame,'retreat').some(m=>m.id===center.id)) yielded=true;
      if (yielded && !frame.contacts.some(c=>c.to===center.id && c.active)) interrupted=true;
      assert.ok(!accepted(frame,'return').some(m=>m.id===center.id),id+' returned at '+frame.time);
      assert.ok(center.z>=z-epsilon,id+' reversed at '+frame.time);
    }
    assert.ok(yielded && interrupted);
  }
});

function bridgeFile(duration) {
  const bridge=legacyScenes.find(s=>s.id==='R7');
  const scene=encounter('R7',{duration,scene:{...bridge,support:true}});
  const {rear,game}=scene;
  // The historical support is a separate squad. Bring it to one rank
  // behind the guard so the two bodies form a single compact file.
  rear.z=pitch;
  Object.assign(game.squads.find(s=>s.id===rear.squad),{z:pitch,defendZ:pitch});
  return scene;
}

test('the compact bridge file waits through short gaps and returns after a public enemy withdrawal',()=>{
  for (const duration of [.025,.05,.1]) {
    const scene=bridgeFile(duration);
    const {center,rear,game,attackers}=scene;
    for (const frame of run(scene,10)) assert.deepEqual(accepted(frame,'return'),[]);
    assert.ok(center.z>.06);
    near(rear.z-center.z,pitch);
    const leader=attackers[0];
    const result=executeOrder(game,leader.team,{action:'redirect',unit:leader.id,x:0,z:-5});
    assert.ok(result.ok,result.reason);
    const returned=run(scene,5).flatMap(frame=>accepted(frame,'return'));
    for (const unit of [center,rear]) assert.ok(returned.some(m=>m.id===unit.id));
    near(center.z,0);
    near(rear.z,pitch);
  }
});

test('a guard yielding alone no longer delays a separated support on the bridge',()=>{
  const scene=bridgeFile(dt);
  const {center,rear}=scene;
  assert.ok(run(scene,1).some(frame=>accepted(frame,'retreat').length===2));
  // Break the physical link without cancelling either soldier's order.
  rear.z+=.75;
  const frames=run(scene,1);
  const solo=frames.findIndex(frame=>accepted(frame,'retreat').some(m=>m.id===center.id));
  const returning=frames.findIndex(frame=>accepted(frame,'return').some(m=>m.id===rear.id));
  assert.ok(solo>=0 && returning>solo);
  assert.ok(!frames.some(frame=>accepted(frame,'retreat').some(m=>m.id===rear.id)));
  near(rear.z,pitch);
  assert.ok(center.z>0);
});

function singleFile(depth,attackDepth) {
  const scene=pressureScenes.find(s=>s.id==='A6');
  return encounter(scene.id,{scene:{...scene,
    defense:{...scene.defense,width:1,depth},attack:{...scene.attack,width:1,depth:attackDepth}}});
}

function shiftRank({squad,members},x) {
  for (const unit of members) unit.x+=x;
  Object.assign(squad,{x,defendX:x});
}

test('a diagonally weakened fourth attacker gives a small positive excess without displacing the guard',()=>{
  const scene=singleFile(3,4);
  const {center,groups}=scene;
  shiftRank(groups.at(-1),pitch*3/4);
  const frames=run(scene,.4);
  for (const frame of frames) {
    const contact=frame.contacts.find(c=>c.to===center.id && c.active);
    assert.ok(contact.net>0);
    assert.deepEqual(accepted(frame,'retreat'),[]);
  }
  near(center.z,scene.home.get(center.id).z);
});

test('the fifth rank stops a long yielding file without becoming another link',()=>{
  const scene=singleFile(5,6);
  const {groups,defenders,home}=scene;
  // Angled support weakens the defense, keeping all five bodies present.
  shiftRank(groups[1],radius);
  const last=defenders.at(-1), yielded=new Set();
  let blocked=false;
  for (let tick=0;tick<Math.round(4/dt);tick++) {
    const frame=scene.step();
    assert.equal(frame.units.find(u=>u.id===last.id).rank,0);
    for (const move of accepted(frame,'retreat')) yielded.add(move.id);
    if (frame.movements.some(m=>m.reason==='body')) blocked=true;
    for (const unit of defenders.slice(0,-1)) assert.ok(distance(last,unit)>=diameter-epsilon);
    near(distance(last,home.get(last.id)),0);
  }
  assert.deepEqual(yielded,new Set(defenders.slice(0,-1).map(u=>u.id)));
  assert.ok(blocked);
});

test('each soldier exhausts its own physical retreat budget even under sustained pressure',()=>{
  const scene=encounter('A3',{duration:.1});
  const travel=new Map(scene.defenders.map(u=>[u.id,0]));
  const limited=new Set();
  for (const frame of run(scene,10)) {
    for (const move of frame.movements) {
      if (move.kind!=='retreat') continue;
      const total=travel.get(move.id)+move.accepted;
      assert.ok(total<=2*pitch+epsilon);
      if (move.reason==='limit') {
        assert.equal(move.accepted,0);
        near(total,2*pitch);
        limited.add(move.id);
      }
      travel.set(move.id,total);
    }
  }
  assert.deepEqual(limited,new Set(travel.keys()));
  for (const unit of scene.defenders) near(distance(unit,scene.home.get(unit.id)),travel.get(unit.id));
});

test('a compact allied reserve joins a retreat without losing body clearance',()=>{
  const scene=encounter('D3');
  const {center,reserve}=scene;
  const middle=reserve.find(u=>u.x===center.x);
  let together=false;
  for (let tick=0;tick<Math.round(1/dt);tick++) {
    const retreat=accepted(scene.step(),'retreat');
    if (retreat.some(m=>m.id===center.id) && retreat.some(m=>m.id===middle.id)) together=true;
    assert.ok(distance(center,middle)>=diameter-epsilon);
  }
  assert.ok(together);
});

test('the rear cannot pass through a wall or an allied body, and can move once the path clears',()=>{
  for (const id of ['E2','D3']) {
    const scene=encounter(id);
    const {game,center,defenders,reserve,groups,sign}=scene;
    // At half a file of lateral offset, the reserve still touches the
    // defenders but cannot step back as part of either compact file.
    if (reserve.length) {
      const x=pitch/2,z=Math.sqrt(diameter**2-x**2);
      const group=groups.find(g=>g.kind==='reserve');
      shiftRank(group,x);
      for (const unit of reserve) unit.z=z;
      Object.assign(group.squad,{z,defendZ:z});
    }
    if (reserve.length) {
      assert.ok(reserve.some(ally=>Math.abs(distance(ally,center)-diameter)<epsilon));
    }
    const initial=reserve.map(pose);
    const wall=game.barricades[0], reason=wall ? 'terrain' : 'body';
    const refusals=[];
    for (let tick=0;tick<Math.round(2/dt);tick++) {
      const frame=scene.step();
      checkStep(frame,scene);
      refusals.push(...frame.movements.filter(m=>m.id===center.id && m.kind==='retreat' && m.requested>0 && m.reason===reason && !m.accepted));
      for (const unit of defenders) {
        if (wall) assert.ok(sign*(wall.z-unit.z)>=wall.halfDepth+radius-epsilon);
        for (const ally of reserve) {
          assert.ok(distance(unit,ally)>=diameter-epsilon);
        }
      }
    }
    assert.deepEqual(reserve.map(pose),initial);
    assert.ok(refusals.length>0,id+' missing '+reason+' refusal');
    const blockedAt=center.z;
    if (wall) game.barricades.splice(game.barricades.indexOf(wall),1);
    else for (const ally of reserve) ally.hp=0;
    const frames=run(scene,2);
    assert.ok(frames.some(f=>accepted(f,'retreat').some(m=>m.id===center.id)));
    assert.ok(sign*(center.z-blockedAt)>0);
  }
});

test('a hold file returns to its post after release and only a casualty opens a relief slot',()=>{
  const scene=encounter();
  const {squad,center,rear,home,withdraw}=scene;
  const vacancy=squad.slots[squad.ids.indexOf(center.id)];
  const reserve=squad.slots[squad.ids.indexOf(rear.id)];
  const contact=run(scene,2);
  assert.ok(contact.some(f=>accepted(f,'retreat').some(m=>m.id===center.id)));
  assert.equal(squad.slots[squad.ids.indexOf(rear.id)],reserve);
  withdraw();
  const recovery=run(scene,4);
  assert.ok(recovery.some(f=>accepted(f,'return').some(m=>m.id===center.id)));
  assert.equal(squad.slots[squad.ids.indexOf(center.id)],vacancy);
  assert.equal(squad.slots[squad.ids.indexOf(rear.id)],reserve);
  for (const u of [center,rear]) {
    assert.ok(distance(u,home.get(u.id))<=.06+epsilon);
    near(u.heading,home.get(u.id).heading);
  }
  center.hp=0;
  run(scene,4);
  assert.equal(squad.slots[squad.ids.indexOf(rear.id)],vacancy);
  assert.ok(distance(rear,home.get(center.id))<=.06+epsilon);
});

test('a public redirect interrupts a retreat, settles and restarts identically with or without the observer',()=>{
  const trial=encounter(), control=encounter('E1',{observe:false});
  const {center,squad,step,game}=trial;
  function compare() {
    const frame=step();
    control.step();
    for (const team of [undefined,1]) {
      const actual=engine.snapshot(game,team);
      assert.deepEqual(actual,engine.snapshot(control.game,team));
      assert.deepEqual(pose(actual.units.find(u=>u.id===center.id)),pose(center));
    }
    return frame;
  }
  for (let tick=0;tick<Math.round(2/dt);tick++) {
    if (accepted(compare(),'retreat').some(m=>m.id===center.id)) break;
  }
  assert.ok(center.z>trial.home.get(center.id).z);
  for (const z of [6,-2]) {
    for (const scene of [trial,control]) scene.redirect(z);
    const start=center.z, direction=Math.sign(z-start);
    const first=compare();
    assert.equal(center.order,'rally');
    assert.ok(!first.movements.some(m=>m.id===center.id && m.accepted>0));
    for (const scene of [trial,control]) scene.withdraw();
    let progressed=false;
    for (let tick=0;tick<Math.round(10/dt) && Math.abs(z-squad.z)>epsilon;tick++) {
      compare();
      if ((center.z-start)*direction>radius) progressed=true;
    }
    assert.ok(progressed);
    assert.equal(center.order,'waiting');
    near(squad.z,z);
    near(center.z,z+squad.slots[squad.ids.indexOf(center.id)][1]);
    near(Math.cos(center.heading),direction);
    const settled=pose(center);
    for (let tick=0;tick<5;tick++) {
      compare();
      assert.deepEqual(pose(center),settled);
    }
  }
});
