import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';

const dist=new URL('../dist/',import.meta.url);
const root=new URL('../',import.meta.url);
const baseline='77a0173', seed=42, dt=.05, lanes=64, warmup=20, repetitions=80;
const candidateMarker='const sx=shield.x-target.x, sz=shield.z-target.z;';
const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source.replaceAll("from './",`from '${dist.href}`)).toString('base64');

async function loadEngine(revision,{probe=false}={}) {
  const source=async name=>revision
    ? execFileSync('git',['show',`${revision}:dist/${name}`],{cwd:root,encoding:'utf8',maxBuffer:10_000_000})
    : readFile(new URL(name,dist),'utf8');
  let [game,specializations]=await Promise.all([source('game.js'),source('specializations.js')]);
  if (probe) {
    const entry=/export function shieldTarget\([^)]*\) {/;
    assert.match(specializations,entry);
    assert.equal(specializations.split(candidateMarker).length,2,'Ambiguous candidate probe');
    specializations=specializations.replace(entry,match=>match+'\n  candidateChecks.push(0);')
      .replace(candidateMarker,'candidateChecks[candidateChecks.length-1]++;\n    '+candidateMarker);
    specializations+='\nexport const candidateChecks=[];\n';
  }
  const specUrl=moduleUrl(specializations);
  const specImport=/\.\/specializations\.js(?:\?[^']+)?/g;
  assert.match(game,specImport);
  const engine=await import(moduleUrl(game.replaceAll(specImport,()=>specUrl)));
  const checks=probe ? (await import(specUrl)).candidateChecks : undefined;
  return {engine,checks};
}

function seeded(callback) {
  const original=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try {return callback();} finally {Math.random=original;}
}

function fixture(engine,reserveRows) {
  const game=engine.create({season:'summer'});
  game.units=[];
  game.time=1;
  game.nextWaveAt=Infinity;
  game.castleReady=[Infinity,Infinity];
  // Keep the volley itself in isolation: the archers have already fired a set of
  // successful shots at the rear rank. Everybody is stationary and out of melee.
  const frontIds=[], targetIds=[];
  function unit(type,team,x,z,role) {
    const level=role ? 3 : 1;
    const hp=engine.troopStats(type,level).hp;
    const troop={id:++game.serial,team,type,role,level,x,z,heading:team ? 0 : Math.PI,
      hp,hit:100,hold:true,order:'waiting',destination:'point'};
    game.units.push(troop);
    return troop;
  }
  for (let lane=0;lane<lanes;lane++) {
    const x=(lane-(lanes-1)/2)*1.6;
    const archer=unit('archer',1,x,-5);
    const target=unit('soldier',0,x,6);
    targetIds.push(target.id);
    for (const z of [0,2,4]) {
      const shield=unit('soldier',0,x,z,'shieldbearer');
      if (z===0) frontIds.push(shield.id);
    }
    for (let row=0;row<reserveRows;row++) unit('soldier',0,x,22+row*2,'shieldbearer');
    const end=game.time+dt;
    game.arrows.push({id:++game.serial,team:1,source:archer.id,target:target.id,
      x:archer.x,z:archer.z,toX:target.x,toZ:target.z,damage:3,height:1,
      missed:false,qualified:true,start:end-Math.hypot(target.x-archer.x,target.z-archer.z)/14,end});
  }
  return {game,frontIds,targetIds};
}

function volley(runtime,reserveRows,{verify=false,times}={}) {
  return seeded(()=>{
    const {engine,checks}=runtime;
    const {game,frontIds,targetIds}=fixture(engine,reserveRows);
    const hp=new Map(game.units.map(unit=>[unit.id,unit.hp]));
    if (checks) checks.length=0;
    const started=performance.now();
    engine.step(game,dt);
    const elapsed=performance.now()-started;
    if (times) times.push(elapsed);
    assert.equal(game.arrows.length,0,'Every arrow should land in one step');
    assert.equal(game.units.length,hp.size);
    const recipients=game.units.filter(unit=>unit.hp<hp.get(unit.id)).map(unit=>unit.id);
    assert.equal(recipients.length,lanes,'Every shot should damage one distinct defender');
    assert.ok(recipients.every(id=>frontIds.includes(id)) || recipients.every(id=>targetIds.includes(id)));
    if (verify) return {
      state:JSON.stringify(engine.snapshot(game)),
      hitsOnShields:recipients.filter(id=>frontIds.includes(id)).length,
      checks:checks && [...checks]
    };
  });
}

const percentile=(values,p)=>values.toSorted((a,b)=>a-b)[Math.ceil(p*values.length)-1];
const round=n=>+n.toFixed(4);
function summarize(times,observation) {
  const {checks,hitsOnShields}=observation;
  assert.equal(checks.length,lanes);
  return {
    p50ms:round(percentile(times,.5)),p95ms:round(percentile(times,.95)),
    candidatesPerShot:round(checks.reduce((sum,n)=>sum+n,0)/checks.length),
    maxCandidatesPerShot:Math.max(...checks), hitsOnShields
  };
}

const revisions=[baseline,undefined];
const plain=await Promise.all(revisions.map(revision=>loadEngine(revision)));
const probed=await Promise.all(revisions.map(revision=>loadEngine(revision,{probe:true})));
const results=[];
for (const reserveRows of [0,3]) {
  const observations=plain.map((runtime,index)=>{
    const expected=volley(runtime,reserveRows,{verify:true});
    const measured=volley(probed[index],reserveRows,{verify:true});
    assert.equal(measured.state,expected.state,'Candidate probes changed the simulation');
    assert.equal(measured.hitsOnShields,index===0 ? 0 : lanes);
    return measured;
  });
  const times=[[],[]];
  for (let i=0;i<warmup+repetitions;i++) {
    // Alternate the execution order to limit warmup, turbo and GC bias.
    for (const index of i%2===0 ? [0,1] : [1,0]) {
      volley(plain[index],reserveRows,{times:i>=warmup ? times[index] : undefined});
    }
  }
  results.push({arrows:lanes,shieldbearers:lanes*(3+reserveRows),reserveRows,
    before:summarize(times[0],observations[0]),after:summarize(times[1],observations[1])});
}
assert.equal(results[0].after.candidatesPerShot,results[1].after.candidatesPerShot,
  'Distant reserves should not increase local shield searches');
console.log(JSON.stringify({baseline,seed,dt,warmup,repetitions,results},null,2));
