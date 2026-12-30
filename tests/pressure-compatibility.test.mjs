import assert from 'node:assert/strict';
import test,{beforeEach} from 'node:test';
import {pressureScenes} from '../dev/admin/pressure-scenes.js';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {dt,seed} from './combat-reference.mjs';
import {preparePressure,pressureEngines} from './pressure-comparison.mjs';

const versions=await pressureEngines(false,true);
const {plain,observed}=versions['7B.2'];
const wire=value=>JSON.parse(JSON.stringify(value));
const unitIn=(state,unit)=>state.units.find(u=>u.id===unit.id);
const squadIn=(state,unit)=>state.squads.find(s=>s.id===unit.squad);
const pose=({x,z,heading})=>({x,z,heading});
const yields=(frame,unit)=>frame.movements.some(m=>m.id===unit.id && m.kind==='retreat' && m.accepted>0);

beforeEach(t=>{
  let state=seed;
  t.mock.method(Math,'random',()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32));
});

function encounter(id,{runtime=plain,swap=false,observe=true,changes={}}={}) {
  const {engine,executeOrder}=runtime;
  const scene={...pressureScenes.find(s=>s.id===id),...changes};
  const actors=preparePressure(runtime,scene,{deferred:true,swap});
  const {game,blue,center}=actors;
  let frame;
  engine.setCollectiveRetreat?.(game,true,observe ? sample=>{frame=sample;} : undefined);
  function tick(count=1) {
    for (let i=0;i<count;i++) engine.step(game,dt);
    return frame;
  }
  function order(command,side=blue) {
    const result=executeOrder(game,side,command);
    assert.ok(result.ok,command.action+' '+result.reason);
  }
  return {...actors,engine,order,tick,guard:squadIn(game,center)};
}

for (const posture of ['hold','engage','assault']) {
  test(posture+' wings and defended post after pressure breaks',()=>{
    const {game,order,tick,center,front,blue,attackers,guard,engine}=encounter('B1');
    order({action:'posture',squads:[guard.id],posture});
    const frame=tick(60);
    assert.ok(yields(frame,center));
    assert.equal(guard.defendZ,0);
    for (const wing of [front[0],front.at(-1)]) {
      if (posture==='hold') assert.equal(wing.z,0);
      else assert.ok(wing.z<-1);
    }
    const view=squadIn(engine.snapshot(game,blue),center);
    assert.equal(view.posture,posture);
    assert.equal(view.activeOrder,posture==='hold' ? 'hold' : 'react');
    for (const unit of attackers) unit.hp=0;
    tick(200);
    if (posture==='assault') assert.ok(guard.defendZ<-.5);
    else assert.equal(guard.defendZ,0);
    for (const unit of front) assert.ok(Math.abs(unit.z-guard.defendZ)<=.061);
  });
}

test('an explicit counterattack keeps its target without pinning a losing file in place',()=>{
  for (const id of ['A3','E1']) {
    const {game,blue,guard,center,attackers,defenders,tick,order,engine}=encounter(id);
    const target=attackers.find(u=>u.x===center.x);
    const rear=defenders.find(u=>u.x===center.x && u.z>1);
    assert.ok(yields(tick(20),center));
    const start=center.z,spacing=rear && rear.z-center.z;
    order({action:'attack',squads:[guard.id],target:target.id});
    for (let i=0;i<40;i++) {
      const frame=tick();
      assert.equal(engine.squadActiveOrder(game,guard.id),'attack');
      assert.ok(frame.contacts.some(c=>c.active && c.from===center.id && c.to===target.id));
      if (rear) assert.ok(Math.abs((rear.z-center.z)-spacing)<1e-6);
    }
    assert.ok(center.z-start>.3);
    order({action:'redirect',unit:center.id,x:0,z:8});
    const frame=tick();
    assert.equal(center.order,'rally');
    assert.ok(!yields(frame,center));
    for (const u of attackers) u.hp=0;
    tick(160);
    assert.equal(center.order,'waiting');
    assert.equal(guard.z,8);
  }
});

test('a guest replacement order interrupts both linked ranks and preserves the second destination',()=>{
  const {game,engine,tick,order,center,reserve,attackers,guard}=encounter('D3',{swap:true});
  const ally=reserve[1],second=squadIn(game,ally);
  order({action:'link',squads:[guard.id,second.id]});
  const offset=ally.z-center.z;
  const frame=tick(8);
  assert.ok(yields(frame,center) && yields(frame,ally));
  const send=plain.hostOrders(1,2);
  const redirect=(id,z)=>send(game,{round:2,id,action:'redirect',unit:center.id,x:0,z});
  const first=redirect(1,-8);
  assert.ok(first.ok);
  for (const move of tick().movements) if ([center.id,ally.id].includes(move.id)) assert.equal(move.accepted,0);
  assert.equal(center.order,'rally');
  assert.equal(ally.order,'rally');
  for (const enemy of attackers) enemy.hp=0;
  tick(180);
  assert.equal(guard.z,-8);
  assert.equal(second.z,-8+offset);
  assert.ok(redirect(2,5).ok);
  assert.deepEqual(redirect(1,-8),first);
  tick(200);
  assert.equal(guard.moveGroup,second.moveGroup);
  assert.ok(Number.isInteger(guard.moveGroup));
  for (const unit of [center,ally]) {
    assert.equal(unit.order,'waiting');
    assert.ok(Math.abs(unit.z-(unit===center ? 5 : 5+offset))<.061);
    assert.deepEqual(pose(unitIn(engine.snapshot(game,1),unit)),pose(unit));
  }
});

test('a casualty during retreat gives relief priority over returning to the former rear slot',()=>{
  const {tick,guard,center,defenders,attackers}=encounter('E1');
  const rear=defenders.find(u=>u.x===center.x && u.z>1);
  const slot=u=>guard.slots[guard.ids.indexOf(u.id)];
  const vacancy=slot(center),home=slot(rear);
  assert.ok(yields(tick(20),rear));
  assert.equal(slot(rear),home);
  // Remove only the central file of attackers. The flanks remain engaged.
  center.hp=0;
  for (const unit of attackers) if (unit.x===center.x) unit.hp=0;
  for (let i=0;i<60;i++) {
    const frame=tick();
    if (rear.z<guard.z) assert.ok(!frame.movements.some(m=>m.id===rear.id && m.kind==='return' && m.accepted>0));
    if (slot(rear)===vacancy) break;
    assert.equal(slot(rear),home);
  }
  assert.equal(slot(rear),vacancy);
  assert.ok(Math.hypot(rear.x-guard.x-vacancy[0],rear.z-guard.z-vacancy[1])<=.061);
});

// Place a separate squad on the training field after deployment, then let
// the sight pass refresh before giving it a target.
function single({game,order},team,troop,x,z) {
  game.villages[team][troop].stock.push({count:1});
  order({action:'deploy',troop,x,z:(team ? -27 : 27),formation:'free'},team);
  const unit=game.units.at(-1);
  Object.assign(unit,{x,z,hit:100});
  Object.assign(game.squads.at(-1),{x,z,defendX:x,defendZ:z});
  return unit;
}

test('a yielding shield intercepts a live shot aimed at the ally behind it',t=>{
  t.mock.method(Math,'random',()=>.99);
  const scene=encounter('A3',{changes:{defense:{width:3,depth:1,formation:'line',role:'shieldbearer'}}});
  const {game,order,tick,center,red,blue}=scene;
  const shooter=single(scene,red,'archer',0,-6),target=single(scene,blue,'archer',0,2);
  tick(5);
  order({action:'attack',squads:[shooter.squad],target:target.id},red);
  shooter.hit=0;
  const before=game.units.map(u=>[u,u.hp]);
  let arrow;
  for (let i=0;i<50;i++) {
    const frame=tick();
    if (!arrow) arrow=game.arrows.find(a=>a.source===shooter.id);
    if (arrow && !game.arrows.includes(arrow)) {
      assert.equal(arrow.target,target.id);
      assert.equal(arrow.missed,false);
      assert.ok(yields(frame,center));
      assert.ok(Math.cos(center.heading)<-.99);
      assert.deepEqual(before.filter(([u,hp])=>u.hp<hp).map(([u])=>u.id),[center.id]);
      return;
    }
  }
  assert.fail('missing arrow impact');
});

test('a planted pike stops a charge beside an actively yielding file',()=>{
  const scene=encounter('E1');
  const {game,order,tick,center,red,blue}=scene;
  const rider=single(scene,red,'cavalry',6,-10);
  Object.assign(game.villages[blue].soldier,{level:3,specialization:'pikeman'});
  const pike=single(scene,blue,'soldier',6,0);
  const hp=pike.hp;
  pike.hit=0;
  order({action:'pikes',squad:pike.squad,planted:true});
  tick(5);
  order({action:'charge',squad:rider.squad,target:pike.id},red);
  let armed=false;
  for (let i=0;i<100;i++) {
    const frame=tick();
    armed ||= squadIn(game,rider).chargePhase==='charging';
    assert.ok(!frame.movements.some(m=>m.id===pike.id || m.id===rider.id));
    if (rider.stagger>0) {
      assert.ok(armed && pike.planted);
      assert.equal(pike.z,0);
      assert.equal(pike.hp,hp);
      assert.ok(yields(frame,center));
      return;
    }
  }
  assert.fail('missing pike interruption');
});

test('turn is rejected during pressure and takes effect once the guard can reform',()=>{
  const {game,tick,guard,center,attackers,engine,order}=encounter('E1');
  const turn={action:'turn',squad:guard.id,heading:Math.PI/2};
  assert.ok(yields(tick(10),center));
  assert.equal(plain.executeOrder(game,center.team,turn).ok,false);
  assert.ok(yields(tick(),center));
  assert.equal(guard.angle,0);
  for (const unit of attackers) unit.hp=0;
  tick(45);
  order(turn);
  tick(100);
  assert.equal(guard.reforming,false);
  assert.equal(guard.angle,-Math.PI/2);
  for (const side of [0,1]) {
    const view=engine.snapshot(game,side);
    assert.equal(squadIn(view,center).angle,guard.angle);
    assert.equal(unitIn(view,center).heading,turn.heading);
  }
});

test('pressure, combat and relief probes preserve public poses and keep temporary data private',()=>{
  const trial=encounter('E1',{runtime:observed});
  const silent=encounter('E1',{observe:false});
  const baseline=encounter('E1',{runtime:versions['7A'].plain});
  const {engine,game,center}=trial;
  const sender=createStateSender(),receiver=createStateReceiver();
  const log=observed.createCombatLog();
  engine.setCombatObserver((state,event)=>log.record(state,event));
  const arrivals=[];
  engine.watchRelief(event=>arrivals.push(event));
  // Compare the wire schema against 7A while allowing actual movement to differ.
  function schema(state) {
    return [Object.keys(state).sort(),state.units.map(u=>Object.keys(u).sort()),state.squads.map(s=>Object.keys(s).sort())];
  }
  try {
    let moved=false;
    for (let i=0;i<20;i++) {
      const frame=trial.tick();
      silent.tick();
      baseline.tick();
      moved ||= yields(frame,center);
      for (const side of [undefined,0,1]) {
        const view=wire(engine.snapshot(game,side));
        assert.deepEqual(view,wire(silent.engine.snapshot(silent.game,side)));
        assert.deepEqual(schema(view),schema(wire(baseline.engine.snapshot(baseline.game,side))));
        assert.deepEqual(pose(unitIn(view,center)),pose(center));
        if (side===1) {
          const guest=receiver.update(wire(sender.update(1,view)));
          assert.deepEqual(guest,view);
          const enemy=squadIn(guest,center);
          for (const key of ['posture','defendX','defendZ','activeOrder','slots']) assert.ok(!(key in enemy));
        } else {
          assert.equal(squadIn(view,center).activeOrder,'hold');
        }
      }
    }
    assert.ok(moved);
    assert.notEqual(center.z,baseline.center.z);
    assert.deepEqual(arrivals,[]);
  } finally {
    engine.setCombatObserver(undefined);
    engine.watchRelief(undefined);
  }
});
