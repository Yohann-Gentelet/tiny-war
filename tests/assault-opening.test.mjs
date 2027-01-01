import assert from 'node:assert/strict';
import test from 'node:test';
import {rankStep} from '../dist/formations.js';
import {fixture,loadEngines} from './combat-reference.mjs';
import {withReference} from '../dev/admin/pressure-experiment.mjs';

const {plain,observed}=await loadEngines();
const {soldier}=plain.engine, spacing=rankStep(soldier.radius);
const contact=2*soldier.radius+.08;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const angle=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));

// Two neighbours face a guard. One is directly opposite, the other a file
// away. With two defending ranks the first blow opens the middle file.
function front({runtime=plain,team=0,reversed=false,line=false,posture='assault',
  command=true,formation='line',count=2,offset=spacing/2,dt=.05}={}) {
  const {game,deploy,order,place,engine}=fixture(runtime,team);
  const sign=team ? -1 : 1;
  const attack=()=>deploy(1-team,{count,formation});
  const defend=()=>deploy(team,{count:line ? 18 : 1});
  const [defense,squad]=reversed ? [attack(),defend()].reverse() : [defend(),attack()];
  const guards=place(defense,0,line ? sign*spacing/2 : 0);
  const depth=Math.max(...squad.slots.map(([,z])=>z*sign));
  const attackers=place(squad,offset,-sign*(1.1+depth));
  const guard=guards[line ? 4 : 0];
  for (const unit of game.units) unit.hit=100;
  if (line) {
    guard.hp=1;
    attackers[0].hit=0;
  }
  order(1-team,{action:'posture',squads:[squad.id],posture});
  if (command) order(1-team,{action:'attack',squads:[squad.id],target:guard.id});
  function advance() {
    const previous=attackers.map(({x,z,heading})=>({x,z,heading}));
    engine.step(game,dt);
    for (const [i,unit] of attackers.entries()) {
      if (unit.hp<=0) continue;
      assert.ok(distance(unit,previous[i])<=dt*soldier.speed+1e-6,'A contact accelerated an attacker');
      assert.ok(angle(unit.heading,previous[i].heading)<=dt*soldier.turnRate+1e-6,'Instant turn');
      for (const other of guards) if (other.hp>0) {
        assert.ok(distance(unit,other)>=2*soldier.radius-1e-5,'Crossed a living defender');
      }
    }
  }
  return {game,engine,squad,defense,guards,guard,attackers,sign,order,advance};
}

for (const team of [0,1]) for (const command of [false,true]) {
  test(`Assault takes the open file before the relief arrives (defense ${team}, ordered=${command})`,()=>{
    for (const dt of [.025,.05]) for (const reversed of [false,true]) {
      const {advance,attackers:[point,wing],guards,guard,sign,game,squad,engine,defense}=
        front({team,line:true,reversed,command,dt});
      const reserve=guards[13], home=defense.slots[13];
      for (let i=0;i<1.5/dt;i++) advance();
      assert.ok(guard.hp<=0);
      assert.ok(Math.hypot(point.x,point.z)<.06);
      assert.ok(reserve.z*sign>2*soldier.radius);
      assert.equal(defense.slots[defense.ids.indexOf(reserve.id)],home);
      assert.ok(reserve.hp<soldier.hp,'The next blow did not reach the relief');
      assert.equal(wing.z*sign,-1.1);
      assert.equal(engine.squadActiveOrder(game,squad.id),command ? 'attack' : 'react');
    }
  });
}

test('a wider breach lets adjacent files advance without converging on a single point',()=>{
  for (const losses of [2,3]) {
    const {game,engine,deploy,order,place}=fixture(plain,0);
    const guards=place(deploy(0,{count:5}),0,0);
    const squad=deploy(1,{count:2});
    const pair=place(squad,spacing/2,-1.1);
    order(1,{action:'posture',squads:[squad.id],posture:'assault'});
    order(1,{action:'attack',squads:[squad.id],target:guards[2].id});
    for (const u of game.units) u.hit=100;
    for (const u of guards.slice(4-losses,4)) u.hp=0;
    let occupied=false;
    for (let i=0;i<20 && !occupied;i++) {
      engine.step(game,.05);
      occupied=pair.every((u,j)=>Math.hypot(u.x-j*spacing,u.z)<.06);
    }
    assert.ok(occupied);
  }
});

test('Hold stays on station and Engage keeps fighting within the defended sector',()=>{
  for (const posture of ['hold','engage']) {
    const {advance,attackers:[point],guard,game,squad,engine}=front({line:true,posture,command:false});
    const initial=[point.x,point.z];
    for (let i=0;i<60;i++) {
      advance();
      assert.ok(Math.hypot(squad.x-squad.defendX,squad.z-squad.defendZ)<=engine.pursuitRadius[posture]+1e-6);
      assert.ok(point.z<-.4);
    }
    assert.ok(guard.hp<=0);
    if (posture==='hold') assert.deepEqual([point.x,point.z],initial);
    else assert.equal(engine.squadActiveOrder(game,squad.id),'react');
  }
});

test('one attacker binds the isolated guard while a neighbour rounds his shoulder',()=>{
  for (const dt of [.025,.05,.1,.5]) for (const team of [0,1]) {
    const {advance,attackers:[point,wing],guard,sign}=front({dt,team});
    for (let i=0;i<2/dt;i++) {
      advance();
      // Check the moving front. The guard can yield while still bound.
      assert.ok(distance(point,guard)<=contact+.08);
      assert.ok((guard.z-point.z)*sign>.9);
    }
    assert.ok((wing.z-guard.z)*sign>-.1 && wing.x-guard.x>.9);
    wing.hit=0;
    advance();
    assert.ok(guard.hp<soldier.hp);
  }
});

test('a symmetric approach turns onto a clear tangent without losing the first contact',()=>{
  const {advance,attackers,guard}=front({offset:0});
  for (let i=0;i<40;i++) {
    advance();
    assert.ok(attackers.some(u=>distance(u,guard)<=contact+.08));
  }
  // Either file can turn outwards when the guard steps back.
  const [point,wing]=attackers.slice().sort((a,b)=>a.z-b.z);
  assert.ok(point.z-guard.z<-.9 && wing.z-guard.z>-.6);
  assert.ok(Math.abs(point.x)<.6 && Math.abs(wing.x)>.9);
  assert.ok(distance(point,guard)<=contact+.08 && distance(wing,guard)<=contact+.08);
});

test('a barricade closes the exposed side until the terrain is clear',()=>{
  const {advance,attackers:[,wing],game,guard}=front();
  game.barricades.push({id:++game.serial,team:0,x:1.10,z:0,halfWidth:.15,halfDepth:.15,hp:100});
  for (let i=0;i<40;i++) {
    advance();
    assert.ok(wing.z<-.6);
  }
  assert.equal(guard.hp,soldier.hp);
  game.barricades=[];
  for (let i=0;i<40;i++) advance();
  assert.ok(wing.z>0);
});

test('7A control: additional ranks cannot push the first two through, but can replace a casualty',async()=>{
  const {plain:runtime}=await loadEngines({transform:withReference});
  const frames=[];
  for (const count of [2,6]) {
    const {advance,attackers:[point,wing,next],guard}=front({runtime,formation:'block',count});
    for (let i=0;i<40;i++) {
      advance();
      const pose=[point.x,point.z,wing.x,wing.z,guard.x,guard.z];
      if (count===2) frames.push(pose);
      else for (const [j,value] of pose.entries()) assert.ok(Math.abs(value-frames[i][j])<1e-6);
    }
    if (next) {
      assert.ok(next.z< -2);
      point.hp=0;
      next.hit=0;
      for (let i=0;i<40;i++) advance();
      assert.ok(guard.hp<soldier.hp && distance(next,guard)<=1.120001);
    }
  }
});

test('a supporting file follows a yielding guard and replaces a casualty without passing through him',()=>{
  const {advance,attackers:[point,,next],guard}=front({formation:'block',count:6});
  for (let i=0;i<40;i++) {
    advance();
    assert.ok(next.z<point.z && point.z<guard.z);
  }
  assert.ok(guard.z>0 && next.z< -2);
  point.hp=0;
  next.hit=0;
  for (let i=0;i<40;i++) advance();
  assert.ok(guard.hp<soldier.hp && distance(next,guard)<=contact+.08);
});

test('soldiers approaching abreast can close on a lone target from outside contact',()=>{
  for (const formation of ['line','block','free']) for (const dt of [.025,.05,.1,.5]) {
    const {game,engine,deploy,order,place}=fixture(plain,0);
    const [guard]=place(deploy(0),0,0);
    const squad=deploy(1,{count:6,formation});
    place(squad,spacing/2,-6);
    order(1,{action:'posture',squads:[squad.id],posture:'assault'});
    order(1,{action:'attack',squads:[squad.id],target:guard.id});
    for (let i=0;i<5/dt && guard.hp===soldier.hp;i++) engine.step(game,dt);
    assert.ok(guard.hp<soldier.hp,`${formation} stalled on approach at dt=${dt}`);
  }
});

test('a new rally interrupts a flank and both orders finish identically under observation',()=>{
  function trace(runtime) {
    const {game,squad,advance,order,attackers,engine}=front({runtime});
    for (let i=0;i<5;i++) advance();
    assert.ok(attackers[1].z>-.7 && attackers[1].z<0);
    const frames=[];
    for (const x of [0,8]) {
      order(1,{action:'rally',squads:[squad.id],x,z:-10});
      for (let i=0;i<150;i++) {
        engine.step(game,.05);
        frames.push(engine.snapshot(game,1));
      }
      assert.equal(engine.squadActiveOrder(game,squad.id),'waiting');
      assert.ok(Math.hypot(squad.x-x,squad.z+10)<.15 && squad.cohesive);
    }
    return frames;
  }
  observed.engine.setCombatObserver(()=>{});
  assert.deepEqual(trace(observed),trace(plain));
});
