import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {dt,seed} from './combat-reference.mjs';
import {pressureEngines,preparePressure} from './pressure-comparison.mjs';
import {pressureScenes} from '../dev/admin/pressure-scenes.js';

const file={id:'2v1',label:'Deux contre un',attack:{formation:'line',width:1,depth:2},
  defense:{formation:'line',width:1,depth:1}};
const cases=[
  {id:'2v1',scene:file},
  {id:'B1'},
  {id:'F2'},
  {id:'F3'},
  {id:'F1'},
  {id:'distant',source:'F3',separation:20},
  {id:'F4'}
];

function sample({engine,...orders},version,scene,separation,ticks) {
  const random=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try {
    const {game,attackers,defenders}=preparePressure({engine,...orders},scene,{deferred:true,separation});
    if (version==='7B.1') engine.setRetreatExperiment(game,true);
    if (version==='7B.2') engine.setCollectiveRetreat(game,true);
    const count=game.units.length;
    const steps=[];
    for (let i=0;i<ticks;i++) {
      const start=performance.now();
      engine.step(game,dt);
      steps.push(performance.now()-start);
    }
    assert.equal(game.units.length,count);
    assert.ok(game.units.every(u=>u.hp>0));
    if (separation) assert.ok(Math.max(...attackers.map(u=>u.z))+2<Math.min(...defenders.map(u=>u.z)));
    return {count,steps,final:JSON.stringify(engine.snapshot(game))};
  } finally { Math.random=random; }
}

function percentile(values,p) {
  const sorted=values.toSorted((a,b)=>a-b);
  return sorted[Math.ceil(sorted.length*p)-1];
}

async function benchmark(quick) {
  const engines=await pressureEngines(false,true);
  const versions=Object.keys(engines);
  const warmup=quick ? 0 : 3, repetitions=quick ? 3 : 9, ticks=quick ? 6 : 100;
  for (const {id,source=id,scene=pressureScenes.find(s=>s.id===source),separation=0} of cases) {
    const results=versions.map(()=>({steps:[],means:[]}));
    for (let pass=0;pass<warmup+repetitions;pass++) {
      for (let index=0;index<versions.length;index++) {
        const i=(index+pass)%versions.length;
        const version=versions[i];
        const {steps,count,final}=sample(engines[version].plain,version,scene,separation,ticks);
        const row=results[i];
        row.final??=final;
        assert.ok(row.final===final,id+' · '+version+' · état final instable');
        if (pass<warmup) continue;
        row.count=count;
        row.steps.push(...steps);
        row.means.push(steps.reduce((a,b)=>a+b,0)/ticks);
      }
    }
    for (const [i,{count,steps,means}] of results.entries()) {
      console.log(JSON.stringify({id,source,separation,version:versions[i],seed,dt,ticks,deferred:true,
        warmup,repetitions,count,medianStepMs:percentile(steps,.5),p95StepMs:percentile(steps,.95),
        medianMeanMs:percentile(means,.5),means}));
    }
  }
}

if (import.meta.main) await benchmark(process.argv.includes('--quick'));
