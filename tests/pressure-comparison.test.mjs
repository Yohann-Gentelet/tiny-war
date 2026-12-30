import test from 'node:test';
import assert from 'node:assert/strict';
import {pressureScenes,observationScenes} from '../dev/admin/pressure-scenes.js';
import {soldier} from '../dist/game.js';
import {rankStep} from '../dist/formations.js';
import {pressureEngines,preparePressure,comparePressure,replayPressure,legacyScenes} from './pressure-comparison.mjs';

const engines=await pressureEngines();
const pitch=rankStep(soldier.radius);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' ≠ '+expected);
const sceneById=id=>pressureScenes.find(scene=>scene.id===id);

test('Les témoins historiques conservent la réserve, la cible et les frappes différées',()=>{
  assert.equal(legacyScenes.length,12);
  const runtime=engines['7A'].plain;
  const {center,defenders,reserve,attackers}=preparePressure(runtime,legacyScenes.find(s=>s.breach));
  assert.deepEqual(defenders,[center]);
  assert.equal(reserve.length,1);
  assert.equal(reserve[0].z,5);
  assert.equal(attackers.length,4);
  const prolonged=preparePressure(runtime,legacyScenes.find(s=>s.passiveHits));
  assert.ok(prolonged.game.units.every(u=>u.hit===100));
  const charge=preparePressure(runtime,legacyScenes.find(s=>s.pikes),{deferred:true});
  assert.ok(charge.attackers.every(u=>u.type==='cavalry' && u.hit===100));
  assert.ok(charge.center.planted);
});

test('Les scènes alignent les files réelles, les appuis et les axes de contact',()=>{
  const results=new Map();
  const runtime=engines['7B.2'].plain;
  assert.equal(observationScenes.length,24);
  assert.equal(new Set(pressureScenes.map(s=>s.id)).size,pressureScenes.length);
  for (const scene of pressureScenes) {
    const {game,red,blue,groups,attackers,defenders,front}=preparePressure(runtime,scene,{deferred:true});
    const guards=groups.filter(g=>g.team===blue);
    if (scene.id.startsWith('E')) {
      assert.equal(guards.length,scene.id==='E3' ? 2 : 1);
      assert.equal(guards[0].squad.posture,scene.id==='E4' ? 'engage' : 'hold');
      assert.equal(game.barricades.length,scene.id==='E2' ? 1 : 0);
    }
    assert.equal(front.length,scene.defense.width,scene.id);
    assert.equal(defenders.length,scene.defense.width*scene.defense.depth,scene.id);
    for (const {squad,shape,members} of groups) {
      assert.equal(squad.formation,shape.formation,scene.id);
      assert.equal(members.length,shape.width*shape.depth);
      assert.equal(new Set(squad.slots.map(([,z])=>z)).size,shape.depth);
      assert.equal(new Set(squad.slots.map(([x])=>x)).size,shape.width);
      assert.ok(members.every(u=>u.hit===100 && u.role===shape.role),scene.id);
    }
    const living=game.units.filter(u=>u.hp>0);
    for (const [i,u] of living.entries()) {
      for (const v of living.slice(i+1)) {
        assert.ok(Math.hypot(u.x-v.x,u.z-v.z)>=2*soldier.radius-1e-7,scene.id+' · chevauchement');
      }
    }
    if (scene.id==='D4') assert.ok(front.every(u=>u.planted));
    if (scene.id==='C6') assert.equal(attackers.filter(u=>u.hp<=0).length,1);
    let frame;
    runtime.engine.setPressureExperiment(game,true,sample=>{ frame=sample; });
    runtime.engine.step(game,.05);
    const ids=new Set(attackers.map(u=>u.id));
    const pairs=frame.contacts.filter(c=>ids.has(c.from));
    if (scene.id.startsWith('F')) {
      const count=scene.id==='F3' ? 108 : 36;
      assert.equal(attackers.length,count);
      assert.equal(defenders.length,count);
      assert.equal(front.length,18);
      assert.equal(pairs.filter(c=>c.active).length,scene.attack.width);
      assert.equal(groups.length,scene.id==='F3' ? 6 : 2);
      assert.ok(groups.every(g=>g.members.length===36 && !g.squad.reforming));
    }
    const links=frame.links.filter(l=>ids.has(l.from) && l.weight>0);
    results.set(scene.id,{pairs,links,units:frame.units.filter(u=>ids.has(u.id))});
    if (!scene.id.startsWith('A')) continue;
    // The sample contains poses at the decision, before accepted movement.
    const poses=frame.units;
    for (const [team,shape] of [[red,scene.attack],[blue,scene.defense]]) {
      const units=poses.filter(u=>u.team===team);
      assert.equal(units.length,3*shape.depth);
      for (let row=0;row<shape.depth;row++) {
        const z=team===red ? -2*soldier.radius-row*pitch : row*pitch;
        for (const x of [-pitch,0,pitch]) {
          const unit=units.find(u=>Math.hypot(u.x-x,u.z-z)<1e-7);
          assert.ok(unit,scene.id+' · '+x+', '+z);
          close(unit.heading,team===red ? 0 : Math.PI);
        }
      }
    }
  }
  for (const [i,net] of [0,.6,.95,1.1,0,.15].entries()) {
    const first=results.get('A'+(i+1));
    assert.equal(first.pairs.length,3);
    for (const contact of first.pairs) close(contact.net,net);
  }
  const ranks=results.get('A6').units.map(u=>u.rank);
  assert.deepEqual([1,2,3,4,0].map(rank=>ranks.filter(n=>n===rank).length),[3,3,3,3,6]);
  assert.ok(results.get('B6').pairs.every(c=>c.net===0));
  assert.equal(results.get('C1').links.length,0);
  assert.equal(results.get('C2').links.length,0);
  assert.equal(results.get('C3').links.length,3);
  assert.ok(results.get('C4').pairs.every(c=>c.pressure>0));
  assert.equal(results.get('C5').pairs.length,6);
  assert.equal(results.get('C6').links.length,4);
  assert.equal(results.get('D4').pairs.length,0);
});

test('Le témoin collectif compare chaque version à sa propre répétition et mesure les pas acceptés',async()=>{
  const active=await pressureEngines(false,true);
  const [base,individual,result]=comparePressure(active,sceneById('E1'),{ticks:8,deferred:true,raw:true});
  assert.notDeepEqual(result.trace,base.trace);
  assert.deepEqual(individual.trace,base.trace);
  const moves=result.observations.flatMap(frame=>frame.movements);
  for (const kind of ['retreat','advance']) {
    const accepted=moves.filter(move=>move.kind===kind && move.accepted>0);
    assert.ok(accepted.length);
    assert.ok(Math.abs(result.motion[kind]-accepted.reduce((sum,m)=>sum+m.accepted,0))<1e-5);
  }
  assert.ok(result.motion.firstAdvance>=result.motion.firstRetreat);
  assert.ok(result.centerPeak>0 && result.peakProgress>0);
  assert.equal(result.redDamage+result.blueDamage,0);
  assert.deepEqual(result.fighters,{red:0,blue:0});
  assert.deepEqual(result.peakSupports,{red:[3,3,3],blue:[3,0,0]});
  assert.equal(base.peakSupports,null);
  assert.equal(result.reliefInterrupted+result.reliefPending,0);
  const blocked=comparePressure(active,sceneById('E2'),{ticks:8,deferred:true})[2];
  assert.equal(blocked.motion.firstRetreat,null);
  assert.equal(blocked.motion.retreat,0);
  assert.ok(blocked.motion.refused.terrain>0);
  assert.equal(blocked.peakPushed,0);

  const [released]=comparePressure({'7B.2':active['7B.2']},sceneById('B2'),{release:true,deferred:true,ticks:200});
  const home=released.positions[0].center;
  assert.notEqual(home[0],0);
  assert.ok(released.centerPeak>.06);
  assert.ok(released.firstHome>released.releaseAt && released.firstHome<=10);
  assert.equal(released.returns,1);
  assert.deepEqual(released.positions.at(-1).center,home);

  const [reference]=comparePressure({'7A':active['7A']},sceneById('B2'),{ticks:270});
  assert.ok(reference.reliefs.length>0);
  for (const team of ['red','blue']) {
    assert.ok(reference.fighters[team]>0 && reference.fighters[team]<=12);
    assert.equal(reference[team+'Hp']+reference[team+'Damage'],12*soldier.hp);
  }
  for (const relief of reference.reliefs) {
    assert.ok(reference.firstLoss!==null && relief.t>reference.firstLoss);
    assert.ok(relief.to[1]<relief.from[1]);
  }

  // A movement run may diverge from 7A, never from its own plain execution.
  const runtime=active['7B.2'];
  const frames=[];
  replayPressure(runtime.plain,sceneById('E1'),'7B.2',{ticks:2},frames);
  frames[1]='divergence';
  assert.throws(()=>replayPressure(runtime.observed,sceneById('E1'),'7B.2',{ticks:2},frames,true),/divergence/);
});

test('Quatre rangs percent entre des gardes vivants avant la première perte',async()=>{
  const versions=await pressureEngines(false,true);
  const collective={'7B.2':versions['7B.2']};
  const [base,individual,armed]=comparePressure(versions,sceneById('B4'),{ticks:135});
  for (const control of [base,individual]) {
    assert.equal(control.lineCrossing,null);
    assert.equal(control.inside,null);
  }
  assert.equal(armed.firstLoss,null);
  assert.ok(armed.lineCrossing>armed.inside && armed.inside>0);
  assert.ok(armed.blueDamage>0 && armed.redDamage>0);
  for (const [id,options] of [
    ['B4',{dt:.025}],['B4',{dt:.1}],['B4',{swap:true}],['B4',{reverse:true}],
    ['G2',{}],['G2',{offset:-.25}],['G4',{}]
  ]) {
    const [row]=comparePressure(collective,sceneById(id),{
      ...options,deferred:true,ticks:Math.round((id==='G4' ? 10 : 7)/(options.dt??.05))
    });
    const label=JSON.stringify([id,options]);
    assert.ok(row.lineCrossing>0,label);
    assert.equal(row.firstLoss,null,label);
    assert.equal(row.redDamage+row.blueDamage,0);
    assert.equal(row.around,null,label);
    if (id==='G2') assert.equal(row.offset,options.offset??.25);
    if (id==='G4') assert.ok(row.first.t>2 && row.lineCrossing>armed.lineCrossing);
  }
});

test('Plier le front ne suffit pas à compter une percée',async()=>{
  const versions=await pressureEngines(false,true);
  for (const id of ['A4','G1','G3']) {
    const [row]=comparePressure({'7B.2':versions['7B.2']},sceneById(id),{ticks:160,deferred:true});
    assert.equal(row.lineCrossing,null,id);
    if (id==='G1') assert.equal(row.centerPeak,0);
    else assert.ok(row.centerPeak>0,id);
    if (id==='A4') assert.ok(row.inside>0);
  }
});

test('Le banc conserve les vues et les places en combat armé et sur les variantes de profondeur',()=>{
  for (const options of [{deferred:true},{swap:true},{reverse:true},{offset:.05},{offset:-.25},{dt:.025},{dt:.1}]) {
    const [base,,result]=comparePressure(engines,sceneById('A3'),{...options,ticks:4,raw:true});
    assert.equal(result.first.pairs,3);
    assert.equal(result.observations.length,4);
    assert.equal('motion' in result,false);
    assert.equal(result.trace.length,5);
    assert.deepEqual(result.trace,base.trace);
    assert.equal(result.redDamage+result.blueDamage>0,!options.deferred);
  }
});
