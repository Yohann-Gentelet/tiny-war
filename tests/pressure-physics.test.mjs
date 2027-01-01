import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {withPressure} from '../dev/admin/pressure-experiment.mjs';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {rankStep} from '../dist/formations.js';
import {dt,fixture,loadEngines} from './combat-reference.mjs';

const {plain}=await loadEngines({transform:source=>withPressure(withRetreat(source))});
const {engine}=plain;
const pitch=rankStep(engine.soldier.radius),touch=2*engine.soldier.radius;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
const measure=(frame,from,to)=>frame.contacts.find(c=>c.from===from.id && c.to===to.id);
const report=(frame,unit)=>frame.units.find(u=>u.id===unit.id);

function board({distance=touch,defense={},attack={},runtime=plain}={}) {
  const {game,order,deploy,place}=fixture(runtime,0,false);
  const add=(team,x,z,shape)=>place(deploy(team,shape),x,z);
  const blue=add(0,0,0,defense), red=add(1,0,-distance,attack);
  let latest;
  const observe=frame=>{ latest=frame; };
  runtime.engine.setPressureExperiment?.(game,true,observe);
  function step(duration=dt) {
    latest=undefined;
    runtime.engine.step(game,duration);
    return latest;
  }
  function press(units=red,foe=blue[0]) {
    order(units[0].team,{action:'attack',squads:[...new Set(units.map(u=>u.squad))],target:foe.id});
  }
  return {game,add,blue,red,step,press,order};
}

test('a missing or ambiguous observation point fails before loading the in-memory engine',async()=>{
  const game=(await readFile(new URL('../dist/game.js',import.meta.url),'utf8')).replaceAll('\r\n','\n');
  const anchor='  for (const u of s.units) command(u);';
  for (const source of [game,withRetreat(game)]) {
    assert.throws(()=>withPressure(source.replace(anchor,'')),/pressure anchor/);
    assert.throws(()=>withPressure(source+anchor),/pressure anchor/);
  }
});

test('switching from individual retreat to observation removes the previous rule on the same board',()=>{
  const {game,blue,step}=board({distance:.90,attack:{count:2}});
  const retreats=[],frames=[];
  engine.setRetreatExperiment(game,true,event=>retreats.push(event));
  engine.setPressureExperiment(game,true,frame=>frames.push(frame));
  for (let i=0;i<7;i++) step();
  assert.equal(frames.length,7);
  assert.equal(retreats.length,0);
  near(blue[0].z,0);
});

test('leaving observation restores live pressure on the same board',()=>{
  const {game,blue,step,press}=board({distance:touch,attack:{count:2}});
  press();
  for (const unit of game.units) unit.hit=100;
  for (let i=0;i<20;i++) step();
  near(blue[0].z,0);
  engine.setPressureExperiment(game,false);
  for (let i=0;i<40;i++) assert.equal(step(),undefined);
  assert.ok(blue[0].z>0);
});

test('body contact uses clearance and the stopping margin independently of weapon reach',()=>{
  for (const [distance,count] of [[touch,2],[1.12,2],[1.121,0],[1.4,0]]) {
    const {press,step}=board({distance});
    press();
    assert.equal(step().contacts.length,count);
  }
  const {game,red,step}=board({distance:1.75,defense:{level:3,role:'pikeman'}});
  Object.assign(game.units[0],{planted:true,planting:true,setup:2});
  assert.equal(step().contacts.length,0);
  assert.ok(red[0].hp<engine.soldier.hp,'a pike strike at a distance is not a body contact');
  const blocked=board({distance:1.12});
  blocked.game.barricades.push({id:++blocked.game.serial,team:0,x:0,z:-.56,halfWidth:1,halfDepth:.02,hp:100});
  assert.deepEqual(blocked.step().contacts,[]);
});

test('the pursuit chosen by the engine determines offense, including explicit attacks in Hold',()=>{
  for (const posture of ['hold','engage','assault']) {
    const {blue:[guard],red:[attacker],order,step,press}=board();
    order(1,{action:'posture',squads:[attacker.squad],posture});
    const first=step();
    const attack=measure(first,attacker,guard);
    assert.equal(attack.active,posture!=='hold');
    assert.equal(attack.pressure,posture==='hold' ? 0 : 1);
    assert.equal(attack.resistance,1);
    assert.equal(measure(first,guard,attacker).active,false);
    press();
    const next=measure(step(),attacker,guard);
    assert.ok(attacker.hit>0);
    assert.equal(next.pressure,1,'an attacker can maintain pressure between blows');
    assert.equal(next.net,0);
  }
});

test('a contact can be borne on the flank before a soldier turns into its arc',()=>{
  const {blue:[guard],red:[attacker],step,press}=board();
  guard.heading=Math.PI/2;
  attacker.heading=Math.PI;
  press();
  const first=measure(step(),attacker,guard);
  assert.deepEqual([first.pressure,first.resistance],[0,0]);
  guard.heading=Math.PI/2;
  attacker.heading=0;
  const flank=measure(step(),attacker,guard);
  assert.deepEqual([flank.pressure,flank.resistance],[1,0]);
});

test('separate lines supply the same bounded effort to all three files, for either side',()=>{
  for (const team of [0,1]) for (const [index,expected] of [1,1.6,1.95,2.1,2.1,2.1].entries()) {
    const {blue,red,add,press,step}=board({defense:{count:3},attack:{count:3}});
    const [front,foes]=team ? [red,blue] : [blue,red],allies=front.slice();
    for (let i=1;i<=index;i++) allies.push(...add(team,0,front[0].z+(team ? -1 : 1)*i*pitch,{count:3}));
    press(allies,foes[1]);
    const frame=step();
    for (const unit of front) {
      const target=foes.find(u=>u.x===unit.x);
      near(measure(frame,unit,target).pressure,expected);
      near(measure(frame,target,unit).resistance,expected);
      near(report(frame,unit).effort,expected);
    }
    assert.equal(frame.links.filter(l=>l.weight>0).length,3*Math.min(index,3));
    for (const link of frame.links) {
      const from=report(frame,{id:link.from}),to=report(frame,{id:link.to});
      if (link.weight) assert.equal(from.rank,to.rank+1);
    }
  }
});

test('losing or turning the second rank cuts the chain, including the third rank',()=>{
  for (const reason of ['gap','angle','terrain','role']) {
    const {game,blue:[guard],red:[foe],add,step}=board();
    const [middle]=add(0,0,pitch),[rear]=add(0,0,2*pitch);
    near(measure(step(),foe,guard).resistance,1.95);
    if (reason==='gap') middle.hp=0;
    if (reason==='angle') middle.heading=0;
    if (reason==='terrain') game.barricades.push({id:++game.serial,team:0,x:0,z:pitch/2,halfWidth:1,halfDepth:.04,hp:100});
    if (reason==='role') middle.stagger=1;
    const frame=step();
    assert.equal(measure(frame,foe,guard).resistance,1);
    assert.equal(report(frame,rear).rank,0);
    assert.ok(frame.links.some(l=>l.reason===reason && l.weight===0));
    assert.ok(frame.links.every(l=>l.weight===0));
  }
});

test('a diagonal transmits partial effort, with no pressure from a second rank only holding',()=>{
  const {blue:[guard],red:[foe],add,step,press}=board();
  const [rear]=add(0,pitch,pitch);
  press([guard],foe);
  const frame=step();
  near(measure(frame,foe,guard).resistance,1.3);
  near(measure(frame,guard,foe).pressure,1);
  near(report(frame,rear).effort,.3);
});

test('a shared support and its own rear split their effort only once between two files',()=>{
  function shared(reverse) {
    const {blue,red,add,step,press,game}=board({defense:{count:2},attack:{count:2}});
    const [middle]=add(0,0,pitch),[rear]=add(0,0,2*pitch);
    press([...blue,middle,rear],red[0]);
    if (reverse) game.units.reverse();
    return {frame:step(),blue,middle,rear};
  }
  const {frame,blue,middle,rear}=shared(false);
  assert.deepEqual(shared(true).frame,frame);
  const links=frame.links.filter(l=>l.from===middle.id && !l.reason);
  assert.equal(links.length,2);
  near(report(frame,middle).effort,.95);
  near(report(frame,rear).effort,.35);
  for (const link of links) near(link.weight,.95/2);
  for (const unit of blue) near(report(frame,unit).effort,1+.95/2);
});

test('a soldier facing two contacts can spend at most one file of effort across them',()=>{
  const {blue:[guard],red,add,step,press}=board({distance:.9,attack:{count:2}});
  const [middle]=add(0,0,pitch);
  press([guard,middle],red[0]);
  const frame=step();
  assert.equal(frame.contacts.length,4);
  const opposed=red.map(foe=>measure(frame,foe,guard).resistance);
  near(opposed[0],opposed[1]);
  assert.ok(opposed[0]>0 && opposed[0]+opposed[1]<=1.6);
  near(opposed[0]+opposed[1],report(frame,guard).effort);
  assert.equal(frame.contacts.filter(c=>c.from===guard.id && c.active).length,1);
  assert.equal(report(frame,guard).supports,1);
});

test('archers, engines, mounted, planted, planting and staggered units exert no pressure',()=>{
  for (const type of ['archer','catapult','batteringRam','horseArcher','cavalry','planting','planted','stagger']) {
    const defense=engine.troops[type] ? {type,formation:'free'} : type==='stagger' ? {} : {level:3,role:'pikeman'};
    const {blue:[unit],step}=board({defense});
    if (type==='stagger') unit.stagger=1;
    if (type==='planting' || type==='planted') Object.assign(unit,{planting:true,setup:type==='planted' ? 2 : 0});
    assert.deepEqual(step().contacts,[]);
  }
});

test('persistence follows simulation time and is forgotten as soon as physical contact breaks',()=>{
  for (const duration of [.025,.05,.1,.25]) {
    const {blue:[guard],red:[attacker],add,press,step}=board();
    const [support]=add(0,0,pitch);
    press();
    let first,last;
    for (let tick=0;tick<Math.round(.5/duration);tick++) {
      last=measure(step(duration),attacker,guard);
      first??=last;
    }
    near(last.sustained,-.6*(1-Math.exp(-.5/.25)));
    assert.ok(last.sustained<first.sustained && first.sustained<0);
    attacker.z=-2;
    assert.equal(step().contacts.length,0);
    attacker.z=-touch;
    near(measure(step(duration),attacker,guard).sustained,first.sustained);
    if (duration===dt) {
      for (let i=0;i<9;i++) step();
      support.hp=0;
      const [rear]=add(1,0,-touch-pitch);
      press([attacker,rear]);
      const reversal=measure(step(),attacker,guard);
      assert.ok(reversal.net>0 && reversal.sustained<0);
    }
  }
});

test('a balanced bilateral attack stays neutral and the observer owns no simulation references',async()=>{
  const reference=board({runtime:(await loadEngines()).plain});
  const observed=board();
  for (const {red,blue,press} of [reference,observed]) {
    press();
    press(blue,red[0]);
  }
  for (let tick=0;tick<30;tick++) {
    reference.step();
    const frame=observed.step();
    assert.equal(frame.contacts.length,2);
    assert.ok(frame.contacts.every(c=>c.active && c.net===0 && c.sustained===0));
    frame.units[0].x=100;
    frame.contacts[0].sustained=100;
    assert.deepEqual(observed.game,reference.game);
  }
  observed.game.passiveCombat=true;
  assert.deepEqual(observed.step().contacts,[]);
  engine.setPressureExperiment(observed.game,false);
  assert.equal(observed.step(),undefined);
});

test('a simultaneous ranged attack consumes the same randomness with or without the probe',()=>{
  const random=Math.random;
  function run(enabled) {
    let draws=0;
    Math.random=()=>{ draws++; return .5; };
    const {game,add,press,step}=board();
    add(1,3,-8,{type:'archer'});
    press();
    if (!enabled) engine.setPressureExperiment(game,false);
    draws=0;
    step();
    assert.ok(draws>0);
    return {draws,host:engine.snapshot(game),guest:engine.snapshot(game,1)};
  }
  try { assert.deepEqual(run(true),run(false)); }
  finally { Math.random=random; }
});
