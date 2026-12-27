import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {fixture} from './combat-reference.mjs';
import {rush} from './breach-scenes.mjs';
import {seed,loadReliefEngine} from './relief-benchmark.mjs';

const repeats=7;
const dt=process.argv.includes('--sweep') ? .2 : .05;
const ticks=Math.round(5/dt);
const phases=['sweepContacts','separateUnits','updateAlliedPassages','assaultOpening'];
const json=process.argv.includes('--json');

// Instrument only the local copy. Orders must share the same private state as step.
async function instrument(file) {
  const dist=new URL('./',pathToFileURL(file));
  const source=name=>readFile(new URL(name,dist),'utf8');
  const data=code=>'data:text/javascript;base64,'+Buffer.from(code.replaceAll("from './",`from '${dist.href}`)).toString('base64');
  let code=await source('game.js');
  const orders=await source('duel-orders.js');
  const specifier=orders.match(/from ['"](\.\/game\.js(?:\?[^'"]+)?)['"]/)?.[1];
  assert.ok(specifier);
  code+='\nexport const sample={};\n';
  for (const phase of phases) {
    const call=phase+'(';
    const calls=code.split(call).length-1;
    if (!calls && phase==='assaultOpening') continue;
    assert.equal(calls,phase==='updateAlliedPassages' ? 1 : 2,phase);
    const index=code.lastIndexOf(call);
    code=code.slice(0,index)+'measured'+code.slice(index);
    code+=`
function measured${phase}(...args) {
  ${phase==='assaultOpening' ? 'sample.calls++; sample.candidates+=args[3].length;' : ''}
  const start=performance.now();
  const result=${phase}(...args);
  sample.${phase}+=performance.now()-start;
  return result;
}
`;
  }
  const url=data(code);
  return {engine:await import(url),...await import(data(orders.replace(specifier,url)))};
}

function scene(runtime,dense,extra=0) {
  const context=dense ? fixture(runtime,0) : rush(runtime);
  const {game}=context;
  const {deploy,place,order}=context;
  game.time=4;
  if (dense) for (const x of [-14,0,14]) {
    const guards=place(deploy(0,{count:36}),x,1.16);
    const squad=deploy(1,{count:36});
    place(squad,x,-2.26);
    order(1,{action:'posture',squads:[squad.id],posture:'assault'});
    order(1,{action:'attack',squads:[squad.id],target:guards[5].id});
  }
  for (let i=0;i<extra;i++) place(deploy(0,{count:20}),i%2 ? -14 : 14,17);
  return game;
}

function run(runtime,dense,extra=0) {
  const random=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try {
    const game=scene(runtime,dense,extra);
    const sample=runtime.engine.sample??{};
    Object.assign(sample,{calls:0,candidates:0,step:0});
    for (const phase of phases) sample[phase]=0;
    for (let i=0;i<ticks;i++) {
      const start=performance.now();
      runtime.engine.step(game,dt);
      sample.step+=performance.now()-start;
    }
    const {calls,candidates}=sample;
    const times=Object.fromEntries(['step',...phases].map(key=>[key,sample[key]/ticks]));
    return {times,calls,candidates,survivors:game.units.length};
  } finally { Math.random=random; }
}

// Count a forward crossing only between two living neighbours of the same original rank.
function outcome(runtime,isolated) {
  const random=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try { return observeRush(runtime,isolated); }
  finally { Math.random=random; }
}

function observeRush(runtime,isolated) {
  const {game,guards,attackers}=rush(runtime,{isolated});
  const [point]=attackers;
  const result={pointAt060:null,access:null,crossings:[]};
  const rows=isolated ? [] : [guards.slice(0,9),guards.slice(9)];
  const tracks=attackers.flatMap(unit=>rows.map((row,index)=>({unit,row,index,side:null,z:unit.z})));
  const round=n=>+n.toFixed(5);
  for (let tick=0;tick<=ticks;tick++) {
    if (tick) runtime.engine.step(game,dt);
    const time=round(tick*dt);
    if (time===.6) {
      result.pointAt060=[round(point.x),round(point.z)];
      result.wingAt060=[round(attackers[1].x),round(attackers[1].z)];
    }
    if (point.hp>0 && result.access===null && Math.hypot(point.x,point.z)<.06) result.access=time;
    for (const track of tracks) {
      const {unit,row,index}=track;
      if (unit.hp<=0 || track.done) continue;
      const living=row.filter(u=>u.hp>0).sort((a,b)=>a.x-b.x);
      const right=living.findIndex(u=>u.x>unit.x);
      if (right<1) track.side=null;
      else {
        const a=living[right-1], b=living[right];
        const side=unit.z-a.z-(b.z-a.z)*(unit.x-a.x)/(b.x-a.x);
        if (track.side!==null && track.side<=0 && side>0 && unit.z>track.z) {
          result.crossings.push({time,rank:index+1,unit:unit.id,between:[a.id,b.id]});
          track.done=true;
        }
        track.side=side;
      }
      track.z=unit.z;
    }
  }
  const dead=units=>units.filter(u=>u.hp<=0).length;
  return {...result,deadGuards:dead(guards),deadAttackers:dead(attackers),
    guardHp:guards.reduce((sum,u)=>sum+Math.max(0,u.hp),0),
    attackerHp:attackers.map(u=>Math.max(0,u.hp))};
}

const files=process.argv.slice(2).filter(arg=>!['--json','--sweep'].includes(arg));
if (!files.length) files.push('dist/game.js');
const engines=await Promise.all(files.map(instrument));
const plain=await Promise.all(files.map(file=>loadReliefEngine(file)));
for (const dense of [false,true]) {
  const timings=engines.map(()=>[]), counts=engines.map(()=>[]);
  for (let pass=-2;pass<repeats;pass++) {
    const order=engines.keys().toArray();
    if (pass%2) order.reverse();
    for (const i of order) {
      const {times,...result}=run(engines[i],dense);
      if (!json) {
        const {times:clean,survivors}=run(plain[i],dense);
        assert.equal(survivors,result.survivors);
        times.step=clean.step;
      }
      if (pass<0) continue;
      if (counts[i].length) assert.deepEqual(result,counts[i][0]);
      counts[i].push(result);
      timings[i].push(times);
    }
  }
  for (const [i,file] of files.entries()) {
    const record={file,scene:dense ? 'dense' : 'breach',ticks,seed,dt,...counts[i][0]};
    if (!dense) {
      const remote=run(engines[i],false,1);
      assert.equal(remote.calls,record.calls);
      assert.equal(remote.candidates,record.candidates);
      record.withTwentyMore=remote.candidates;
      record.line=outcome(plain[i],false);
      record.isolated=outcome(plain[i],true);
    }
    if (!json) {
      record.medianMsPerTick={};
      for (const key of Object.keys(timings[i][0])) {
        const sorted=timings[i].map(sample=>sample[key]).sort((a,b)=>a-b);
        record.medianMsPerTick[key]=+sorted[Math.floor(repeats/2)].toFixed(6);
      }
    }
    console.log(JSON.stringify(record));
  }
}
