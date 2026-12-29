import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {attackScenarios} from './combat-attack.mjs';
import {defenseScenarios} from './combat-defense.mjs';
import {developmentOrders,trainingPlacement,trainingTerrain} from '../dev/admin/training-placement.mjs';

const dist=new URL('../dist/',import.meta.url);
const source=async name=>(await readFile(new URL(name,dist),'utf8')).replaceAll('\r\n','\n');
const moduleUrl=code=>'data:text/javascript;base64,'+Buffer.from(code.replaceAll("from './",`from '${dist.href}`)).toString('base64');
export const dt=.05, seed=42;

// The order handler and step must share the same engine, including its private WeakMaps.
// Combat and optional movement probes leave the economy and waves unchanged.
export async function loadEngines({disableBlockProtection=false,observeMovement=code=>code,transform,training=false}={}) {
  const {createCombatLog}=await import('../dev/admin/combat-log.js');
  const {instrumentCombat}=await import('../dev/admin/combat-instrumentation.mjs');
  let orders=await source('duel-orders.js');
  let game=await source('game.js');
  if (training) {
    orders=developmentOrders(orders);
    game=trainingPlacement(game);
    // Keep the classical 7B.1 reference intact. The flanking approaches in
    // 7B.2 depend on the exact field bounds, even within the flat clearing.
    if (training==='ground') {
      const ground=new URL('../dev/admin/training-ground.js',import.meta.url).href;
      const terrain=moduleUrl(trainingTerrain(await source('terrain.js'),ground));
      const specifier=game.match(/from '(\.\/terrain\.js[^']*)'/)?.[1];
      assert.ok(specifier,'Cannot resolve training terrain');
      game=game.replace(specifier,terrain);
    }
  }
  if (transform) game=transform(game);
  const specifier=orders.match(/from ['"](\.\/game\.js(?:\?[^'"]+)?)['"]/)?.[1];
  assert.ok(specifier,'Cannot resolve game module used by duel-orders.js');
  const replace=(code,before,after)=>{
    assert.equal(code.split(before).length,2,`Missing or ambiguous combat probe: ${before}`);
    return code.replace(before,()=>after);
  };
  // Change only the melee multiplier, keeping the Block's spacing, pace,
  // eligibility checks and physical behavior in both versions of the control.
  const control=code=>disableBlockProtection
    ? replace(code,'if (melee && protectedUnits.has(target)) amount*=.90;',
      'if (melee && protectedUnits.has(target)) amount*=1;')
    : code;
  const observedUrl=moduleUrl(observeMovement(control(instrumentCombat(game,replace))));
  const plainUrl=disableBlockProtection || training || transform ? moduleUrl(control(game)) : null;
  return {
    plain:{engine:await import(plainUrl??new URL(specifier,dist)),...await import(plainUrl
      ? moduleUrl(orders.replace(specifier,plainUrl)) : '../dist/duel-orders.js')},
    observed:{engine:await import(observedUrl),createCombatLog,...await import(moduleUrl(orders.replace(specifier,observedUrl)))}
  };
}

export function fixture({engine,executeOrder},team,reversed) {
  const game=engine.create({season:'summer'});
  game.units=[];
  game.nextWaveAt=Infinity;
  function deploy(side,{type='soldier',count=1,level=1,role,formation='line',x=0,z=25,hold=true}={}) {
    const house=game.villages[side][type];
    house.level=level;
    house.specialization=role;
    house.stock.push(count);
    assert.ok(engine.deploy(game,side,x,side ? -z : z,type,hold,formation),`Cannot deploy ${count} ${type}`);
    const squad=game.squads.at(-1);
    assert.equal(squad.ids.length,count);
    return squad;
  }
  // Deployment is restricted to home territory. Translate the entire formation to the
  // encounter, preserving its actual spacing, heading, membership and slot assignment.
  function place(squad,x,z) {
    const members=game.units.filter(unit=>unit.squad===squad.id);
    for (const unit of members) {
      unit.x=x+(unit.x-squad.x);
      unit.z=z+(unit.z-squad.z);
    }
    Object.assign(squad,{x,z,defendX:x,defendZ:z});
    return members;
  }
  function order(side,command) {
    const result=executeOrder(game,side,command);
    assert.ok(result.ok,`${command.action}: ${result.reason??'order rejected'}`);
    return result;
  }
  return {engine,game,team,reversed,deploy,place,order,dt};
}

// Keep references to casualties that disappear from game.units during the step.
function checkImpacts(before,events,tick) {
  const losses=before.filter(([unit,hp])=>unit.hp<hp).map(([unit,hp])=>[unit.id,hp,unit.hp,hp-unit.hp]);
  const logged=events.filter(event=>event.type==='impact')
    .map(event=>[event.target.id,event.hpBefore,event.hpAfter,event.appliedDamage]);
  const byId=([a],[b])=>a-b;
  assert.deepEqual(logged.sort(byId),losses.sort(byId),`Combat log differs from HP changes at step ${tick}`);
}

function replay(runtime,scenario,team,reversed,{frames,measure}={}) {
  const {engine}=runtime;
  const originalRandom=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try {
    const context=fixture(runtime,team,reversed), {game}=context;
    const {afterStep,result}=scenario.setup(context);
    const deployed=game.units.length;
    const log=runtime.createCombatLog?.();
    const events=[];
    if (log) engine.setCombatObserver((game,event)=>{log.record(game,event);events.push(event);});
    for (let tick=1;tick<=scenario.steps;tick++) {
      const before=log && game.units.map(unit=>[unit,unit.hp]);
      const startIndex=events.length;
      const start=measure && performance.now();
      engine.step(game,dt);
      if (measure) measure.times.push(performance.now()-start);
      if (log) checkImpacts(before,events.slice(startIndex),tick);
      afterStep?.(tick);
      if (frames) {
        // The guest snapshot intentionally omits ideal slots. Check both layers.
        const snapshot=JSON.stringify([engine.snapshot(game,1),game.squads.map(s=>s.slots)]);
        if (log) assert.equal(snapshot,frames[tick-1],`Observation changed snapshot at step ${tick}`);
        else frames.push(snapshot);
      }
      if (measure && tick%2===0) {
        measure.bytes.push(Buffer.byteLength(JSON.stringify({type:'state',round:0,game:engine.snapshot(game,1)})));
      }
    }
    if (log) {
      const journal=log.latest().reverse();
      assert.deepEqual(journal,events);
      return {deployed,survivors:game.units.length,impacts:journal.filter(e=>e.type==='impact').length,...result(journal)};
    }
  } finally {
    engine.setCombatObserver?.(undefined);
    Math.random=originalRandom;
  }
}

export function characterize(engines,scenario,team,reversed) {
  const frames=[];
  replay(engines.plain,scenario,team,reversed,{frames});
  return replay(engines.observed,scenario,team,reversed,{frames});
}

export const scenarios=[...attackScenarios(),...defenseScenarios()];
export function variants(scenario) {
  const orders=scenario.singleSquad ? [false] : [false,true];
  return [0,1].flatMap(team=>orders.map(reversed=>({team,reversed})));
}

function benchmark(plain,scenario) {
  const measure={times:[],bytes:[]};
  for (let run=0;run<5;run++) {
    for (const {team,reversed} of variants(scenario)) replay(plain,scenario,team,reversed,{measure});
  }
  const {times,bytes}=measure;
  const p95=values=>values.sort((a,b)=>a-b)[Math.ceil(.95*values.length)-1];
  return {p95ms:+p95(times).toFixed(4),p95Bytes:p95(bytes)};
}

if (import.meta.main) {
  const behaviorOnly=process.argv.includes('--behavior');
  const engines=await loadEngines();
  const results=[];
  for (const scenario of scenarios) {
    const cases=variants(scenario).map(({team,reversed})=>({
      team,reversed,...characterize(engines,scenario,team,reversed)
    }));
    const metrics=behaviorOnly ? {} : benchmark(engines.plain,scenario);
    results.push({name:scenario.name,steps:scenario.steps,cases,...metrics});
  }
  console.log(JSON.stringify({seed,dt,results},null,2));
}
