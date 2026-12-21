import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {formationColumns,rankStep} from '../dist/formations.js';
import {fixture} from './combat-reference.mjs';

export const seed=42, dt=.05, duration=5, settled=.06;
const epsilon=1e-6;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const pose=({x,z})=>({x,z});
const round=n=>+n.toFixed(5);
const time=tick=>round(tick*dt);

// A preserved engine must also use its own formation geometry.
// Commands and step must use the same module and its private runtime maps.
export async function loadReliefEngine(file,{probe=false}={}) {
  const gameUrl=file ? pathToFileURL(file) : new URL('../dist/game.js',import.meta.url);
  const dist=new URL('./',gameUrl);
  const orders=await readFile(new URL('duel-orders.js',dist),'utf8');
  const specifier=orders.match(/from ['"](\.\/game\.js(?:\?[^'"]+)?)['"]/)?.[1];
  assert.ok(specifier);
  if (!file && !probe) return {engine:await import(new URL(specifier,dist)),...await import('../dist/duel-orders.js')};
  const asUrl=code=>'data:text/javascript;base64,'+Buffer.from(code.replaceAll("from './",`from '${dist.href}`)).toString('base64');
  let code=await readFile(gameUrl,'utf8');
  if (probe) {
    const marker='function reliefOptions(relief,gap,adjacent) {';
    if (code.includes('function assignRelief(')) {
      assert.equal(code.split(marker).length,2,'Ambiguous candidate probe');
      code=code.replace(marker,marker+`
  const measurement=reliefScans.get(relief)??{passes:0,checks:0,maxPerPass:0};
  measurement.passes++;
  measurement.checks+=gap.candidates.length;
  measurement.maxPerPass=Math.max(measurement.maxPerPass,gap.candidates.length);
  reliefScans.set(relief,measurement);`);
    }
    code+=`
const reliefScans=new WeakMap();
export function readRelief(squad) {
  const relief=squadRuntime.get(squad)?.relief;
  return {
    gaps:[...(relief?.gaps.values()??[])],
    scans:reliefScans.get(relief)??{passes:0,checks:0,maxPerPass:0}
  };
}
`;
  }
  const engineUrl=asUrl(code);
  return {engine:await import(engineUrl),...await import(asUrl(orders.replace(specifier,engineUrl)))};
}

function seeded(callback) {
  const original=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try {return callback();} finally {Math.random=original;}
}

export function reliefFixture(runtime,columns,{mode='quiet',team=0}={}) {
  const context=fixture(runtime,team);
  const {engine,game,deploy,place,order}=context;
  const side=team ? -1 : 1, stats=engine.troopStats('soldier',1);
  const spacing=rankStep(stats.radius), rows=18/columns;
  const squad=deploy(team,{count:18});
  game.time=4;
  if (formationColumns('line',18)!==columns) {
    order(team,{action:'resize',squad:squad.id,columns});
    for (let tick=0;tick<200 && squad.reforming;tick++) engine.step(game,dt);
    assert.ok(!squad.reforming,'The initial resize did not finish');
  }
  const members=place(squad,0,side*(rows-1)*spacing/2);
  order(team,{action:'posture',squads:[squad.id],posture:'hold'});
  const originals=new Map(squad.ids.map((id,i)=>{
    const [x,z]=squad.slots[i];
    return [id,{x:squad.x+x,z:squad.z+z}];
  }));
  const front=members.filter(u=>Math.abs(originals.get(u.id).z)<epsilon);
  assert.equal(front.length,columns);
  const casualty=front.toSorted((a,b)=>Math.abs(a.x)-Math.abs(b.x)||a.x-b.x)[0];
  const gap=originals.get(casualty.id);
  for (const unit of members) {
    assert.ok(distance(unit,originals.get(unit.id))<=settled+epsilon);
    unit.hit=mode==='fatal' ? 0 : 100;
  }
  const rear=members.filter(u=>!front.includes(u));
  const sameFile=rear.filter(u=>Math.abs(originals.get(u.id).x-gap.x)<epsilon);
  const neighboringFiles=rear.filter(u=>Math.abs(originals.get(u.id).x-gap.x)<=spacing+epsilon && !sameFile.includes(u));
  const removed=[casualty];
  if (mode==='neighbor') removed.push(...sameFile);
  let attacker, target;
  if (mode==='pressure' || mode==='fatal') {
    [target]=place(deploy(team,{type:'archer',formation:'free'}),gap.x,side*((rows-1)*spacing+4));
    target.hit=100;
    [attacker]=place(deploy(1-team,{formation:'free'}),gap.x,-side*(mode==='fatal' ? 1.08 : 1.45));
    order(1-team,{action:'attack',squads:[attacker.squad],target:target.id});
    attacker.hit=mode==='fatal' ? 0 : 100;
  }
  if (mode==='fatal') casualty.hp=1; // The next admissible melee hit must kill this soldier.
  else for (const unit of removed) unit.hp=0;
  return {...context,side,spacing,rows,stats,squad,members,front,rear,sameFile,neighboringFiles,removed,casualty,gap,attacker,target};
}

function crossing(before,after,plane,side,gap,spacing) {
  if (side*(before.z-plane)>=0 || side*(after.z-plane)<0) return false;
  const x=before.x+(after.x-before.x)*(plane-before.z)/(after.z-before.z);
  return Math.abs(x-gap.x)<=spacing/2;
}

export function measureRelief(runtime,columns,options={},samples=[]) {
  return seeded(()=>{
    const context=reliefFixture(runtime,columns,options);
    const {engine,game,squad,members,front,rear,casualty,removed,sameFile,neighboringFiles,gap,spacing,side,stats,rows,attacker}=context;
    const survivors=members.filter(u=>!removed.includes(u));
    const start=new Map(survivors.map(u=>[u.id,pose(u)]));
    const initialPost={x:squad.defendX,z:squad.defendZ}, initialAnchor=pose(squad);
    const motion=new Map();
    const displacement=new Map(survivors.map(u=>[u.id,0]));
    const arrivals=[];
    let vacancy=gap, occupation=null, designation=null, firstOpen=null, openTicks=0, closure=null, frontCrossing=null, rearCrossing=null;
    let candidateScans={passes:0,checks:0,maxPerPass:0};
    let deathTick=null, firstCohesive=null, anchorDrift=0, postDrift=0, oldFrontDrift=0, clearance=0;
    let reserveStrikes=0;
    let crossedFront=false, crossedRear=false;
    for (let tick=1;tick<=Math.round(duration/dt);tick++) {
      const before=attacker && pose(attacker);
      const reserveHits=rear.map(u=>u.hit);
      const started=performance.now();
      engine.step(game,dt);
      samples.push(performance.now()-started);
      reserveStrikes+=rear.filter((u,i)=>u.hit>reserveHits[i]).length;
      assert.equal(squad.posture,'hold');
      assert.ok(game.squads.includes(squad),'Formation vanished during the measurement');
      if (game.units.includes(casualty)) continue;
      deathTick??=tick;
      const elapsed=tick-deathTick;
      const living=survivors.filter(u=>game.units.includes(u));
      if (engine.readRelief) {
        const {gaps,scans}=engine.readRelief(squad);
        candidateScans={
          passes:Math.max(candidateScans.passes,scans.passes),
          checks:Math.max(candidateScans.checks,scans.checks),
          maxPerPass:Math.max(candidateScans.maxPerPass,scans.maxPerPass)
        };
        const entry=!designation && gaps.find(({slot,id})=>id!==undefined
          && Math.hypot(squad.x+slot[0]-gap.x,squad.z+slot[1]-gap.z)<epsilon);
        const unit=entry && living.find(u=>u.id===entry.id);
        if (unit) designation={id:unit.id,seconds:time(elapsed),error:round(distance(unit,gap))};
      }
      for (const unit of living) {
        const traveled=distance(unit,start.get(unit.id));
        displacement.set(unit.id,Math.max(displacement.get(unit.id),traveled));
        if (traveled>epsilon && !motion.has(unit.id)) motion.set(unit.id,elapsed);
        if (!occupation && distance(unit,gap)<=settled+epsilon) occupation={id:unit.id,tick:elapsed};
      }
      if (vacancy) {
        const rank=squad.slots.findIndex(([x,z])=>Math.hypot(squad.x+x-vacancy.x,squad.z+z-vacancy.z)<epsilon);
        const unit=rank>=0 && living.find(u=>u.id===squad.ids[rank]);
        if (unit) {
          const error=distance(unit,vacancy);
          assert.ok(error<=settled+epsilon,'A slot changed hands before its replacement arrived');
          arrivals.push({id:unit.id,seconds:time(elapsed),error:round(error)});
          vacancy=start.get(unit.id);
        }
      }
      if (squad.cohesive) firstCohesive??=elapsed;
      anchorDrift=Math.max(anchorDrift,distance(squad,initialAnchor));
      postDrift=Math.max(postDrift,distance({x:squad.defendX,z:squad.defendZ},initialPost));
      // Measure existing front soldiers only. A rear soldier reaching the front is not drift.
      for (const unit of living.filter(u=>front.includes(u))) oldFrontDrift=Math.max(oldFrontDrift,displacement.get(unit.id));
      // A test body centered on the casualty's former position fits only if
      // its circle clears EVERY living defender. This is separate from slot occupation.
      const freeRadius=Math.min(...living.map(u=>distance(u,gap)-stats.radius));
      clearance=Math.max(clearance,freeRadius);
      if (freeRadius>=stats.radius-epsilon) {
        firstOpen??=elapsed;
        openTicks++;
      } else if (firstOpen!==null) closure??=elapsed;
      if (attacker) {
        if (crossing(before,attacker,gap.z,side,gap,spacing)) {
          frontCrossing??=elapsed;
          crossedFront=true;
        }
        // The entire attacking body must clear the original rear edge.
        if (crossing(before,attacker,gap.z+side*((rows-1)*spacing+2*stats.radius),side,gap,spacing)) {
          rearCrossing??=elapsed;
          crossedRear=true;
        }
      }
    }
    assert.ok(deathTick!==null,'The casualty must disappear in the simulated interval');
    const reserves=[...motion].filter(([id])=>rear.some(u=>u.id===id));
    // Contact can stop the first replacement before it reaches the slot.
    const replacements=new Set(arrivals.map(entry=>entry.id));
    if (!arrivals.length) replacements.add(reserves[0]?.[0]);
    const displacedOther=survivors.filter(u=>!replacements.has(u.id)).map(u=>displacement.get(u.id));
    const fileFor=id=>sameFile.some(u=>u.id===id) ? 'same' : neighboringFiles.some(u=>u.id===id) ? 'adjacent' : 'other';
    return {
      columns,rows,team:options.team??0,mode:options.mode??'quiet',casualtyId:casualty.id,
      deathSeconds:time(deathTick),occupancySeconds:occupation ? time(occupation.tick) : null,
      occupant:occupation ? {id:occupation.id,file:fileFor(occupation.id)} : null,
      assignment:arrivals[0]??null,arrivals,
      ...(engine.readRelief ? {designation,candidateScans} : {}),
      reserveMotion:reserves.map(([id,tick])=>({id,file:fileFor(id),seconds:time(tick),maxTravel:round(displacement.get(id))})),
      reserveStrikes,
      firstCohesiveSeconds:firstCohesive!==null ? time(firstCohesive) : null,
      openingSeconds:firstOpen!==null ? time(firstOpen) : null,openSampleSeconds:time(openTicks),
      centerBlockedSeconds:closure!==null ? time(closure) : null,maxFreeRadius:round(clearance),
      frontCrossings:Number(crossedFront),frontCrossingSeconds:frontCrossing!==null ? time(frontCrossing) : null,
      rearCrossings:Number(crossedRear),rearCrossingSeconds:rearCrossing!==null ? time(rearCrossing) : null,
      frontDrift:round(oldFrontDrift),otherDrift:round(Math.max(0,...displacedOther)),
      anchorDrift:round(anchorDrift),postDrift:round(postDrift),
      alive:survivors.filter(u=>game.units.includes(u)).length
    };
  });
}

function timings(samples) {
  const sorted=samples.toSorted((a,b)=>a-b);
  const percentile=p=>round(sorted[Math.ceil(sorted.length*p)-1]);
  return {medianMs:percentile(.5),p95Ms:percentile(.95)};
}

// Unlike the single controlled casualty, here real archers choose their
// targets. Leave a short interval for the last transfers to finish under
// light fire, without triggering a peacetime rebuild of the entire Circle.
function measureCircle(runtime,columns,options,samples=[]) {
  return seeded(()=>{
    const {engine,game,deploy,place,order}=fixture(runtime,0);
    const ring=deploy(0,{count:44,formation:'circle',z:32});
    game.time=4;
    order(0,{action:'resize',squad:ring.id,columns});
    for (let i=0;i<300;i++) engine.step(game,dt);
    assert.ok(!ring.reforming);
    place(ring,0,0);
    const archers=deploy(1,{type:'archer',count:20});
    const shooters=place(archers,0,-12);
    const outer=ring.slots.slice(0,21), inner=new Set(ring.ids.slice(35));
    const promoted=new Set(), observations=[];
    for (let tick=1;tick<=800;tick++) {
      if (tick===601) for (const archer of shooters) archer.hit=100;
      if (tick>600) {
        const guard=game.units.find(unit=>unit.team===0);
        game.arrows.push({target:guard.id,team:1,end:game.time,damage:.001,toX:guard.x,toZ:guard.z});
      }
      const start=performance.now();
      engine.step(game,dt);
      if (tick<=600) samples.push(performance.now()-start);
      assert.ok(!ring.reforming && ring.posture==='hold');
      const byId=new Map(game.units.map(unit=>[unit.id,unit]));
      const occupied=outer.filter(slot=>{
        const [x,z]=slot, id=ring.ids[ring.slots.indexOf(slot)];
        const unit=byId.get(id);
        if (!unit || Math.hypot(unit.x-x,unit.z-z)>settled+epsilon) return false;
        if (inner.has(id)) promoted.add(id);
        return true;
      });
      if (tick%200===0) observations.push({seconds:time(tick),alive:ring.ids.length,occupied:occupied.length,fromInner:promoted.size});
    }
    return {mode:options.mode,observations};
  });
}

if (import.meta.main) {
  const baselineIndex=process.argv.indexOf('--baseline');
  if (baselineIndex>=0) assert.ok(process.argv[baselineIndex+1],'--baseline requires a preserved game.js path');
  const circle=process.argv.includes('--circle');
  const measure=circle ? measureCircle : measureRelief;
  const cases=circle ? [{columns:7,mode:'circle'}] : [
    ...[18,9,6].flatMap(columns=>['quiet','pressure'].map(mode=>({columns,mode}))),
    {columns:9,mode:'neighbor'},{columns:6,mode:'fatal'}
  ];
  const files=baselineIndex>=0 ? [process.argv[baselineIndex+1],undefined] : [undefined];
  const runtimes=await Promise.all(files.map(file=>loadReliefEngine(file)));
  const probes=await Promise.all(files.map(file=>loadReliefEngine(file,{probe:true})));
  const labels=runtimes.length===2 ? ['baseline','current'] : ['current'];
  const results=[];
  for (const {columns,mode} of cases) {
    const measurements=runtimes.map(()=>({samples:[],runP95Ms:[],behavior:null}));
    for (let run=-1;run<5;run++) {
      const indices=runtimes.map((_,i)=>i);
      if (run%2===0) indices.reverse();
      for (const i of indices) {
        const {samples,runP95Ms,behavior}=measurements[i];
        const sample=[];
        const observed=measure(runtimes[i],columns,{mode},sample);
        if (behavior) assert.deepEqual(observed,behavior,'The same seed produced different behavior');
        else measurements[i].behavior=observed;
        if (run>=0) {
          samples.push(...sample);
          runP95Ms.push(timings(sample).p95Ms);
        }
      }
    }
    for (const [i,{samples,runP95Ms,behavior}] of measurements.entries()) {
      const {designation,candidateScans,...observed}=measure(probes[i],columns,{mode});
      assert.deepEqual(observed,behavior,'Relief observation changed the measured behavior');
      results.push({engine:labels[i],...behavior,designation,candidateScans,...timings(samples),runP95Ms});
    }
  }
  console.log(JSON.stringify({seed,dt,duration:circle ? 40 : duration,settled,runs:5,results},null,2));
}
