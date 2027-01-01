import assert from 'node:assert/strict';
import {setWeather} from '../dist/weather.js';
import {performance} from 'node:perf_hooks';
import {dt,seed,loadEngines} from './combat-reference.mjs';
import {placeRetreatScene,retreatScenes} from '../dev/admin/retreat-scenes.js';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {withReference} from '../dev/admin/pressure-experiment.mjs';

const ticks=400;
const redirectTick=4;
const settled=.06; // RANK_SETTLED in game.js
const round=n=>+n.toFixed(5);

function seeded(run) {
  const random=Math.random;
  let state=seed;
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  try { return run(); }
  finally { Math.random=random; }
}

function trainingGame({engine},enabled,observe) {
  const game=engine.create({season:'spring'});
  game.units=[];
  game.serial=0;
  game.nextWaveAt=Infinity;
  game.devFreePlacement=true;
  setWeather(game,'clear');
  engine.setRetreatExperiment?.(game,enabled,observe);
  return game;
}

function setup(runtime,scene,enabled,observe) {
  const {engine,executeOrder}=runtime;
  const game=trainingGame(runtime,enabled,observe);
  const actors=placeRetreatScene(game,scene,engine,executeOrder);
  return {game,...actors};
}

function replay(runtime,scene,enabled,frames,redirect=false) {
  const {engine,executeOrder}=runtime;
  const log=runtime.createCombatLog?.(), events=[], retreats=[];
  if (log) engine.setCombatObserver((game,event)=>{
    log.record(game,event);
    events.push(event);
  });
  try {
    const {game,front,attackers,center}=setup(runtime,scene,enabled,log ? e=>retreats.push(e) : undefined);
    const defenders=game.units.filter(u=>u.team===0);
    assert.equal(center.x,0);
    assert.equal(center.z,0);
    if (scene.pikes) assert.ok(front.every(u=>u.planted));
    if (scene.release==='waiting') assert.equal(center.order,'waiting');
    const initial=game.units.slice();
    const initialHp=initial.map(u=>u.hp);
    const reserves=defenders.filter(u=>!front.includes(u)).map(unit=>({unit,x:unit.x,z:unit.z,peak:0}));
    const orders=new Set();
    const trace=[];
    let breach=null,death=null,peak=0,lateral=0,returns=0,out=false,arrival=null;
    let direction=1,extreme=0,reversals=0;
    let central=null,backAtPost=null;
    const duration=scene.release ? ticks+200 : ticks;
    for (let tick=0;tick<=duration;tick++) {
      const t=round(tick*dt);
      // Remove all pressure simultaneously without moving the defender or issuing a new order.
      if (scene.release && tick===ticks+1) for (const unit of attackers) unit.hp=0;
      if (tick) engine.step(game,dt);
      if (redirect && tick===redirectTick) {
        const response=executeOrder(game,0,{action:'rally',squads:[center.squad],x:0,z:6});
        assert.ok(response.ok);
        assert.equal(center.order,'rally');
        assert.equal(center.rallyZ,6);
      }
      const state=JSON.stringify([engine.snapshot(game),engine.snapshot(game,1),game.squads.map(s=>s.slots)]);
      if (log) assert.equal(state===frames[tick],true,scene.label+' · observation · '+t);
      else frames.push(state);
      // Enemy center beyond the original post, including an outflanking path.
      if (breach===null && attackers.some(u=>u.hp>0 && u.z>=1)) breach=t;
      if (central===null && attackers.some(u=>u.hp>0 && u.z>=1 && Math.abs(u.x)<=.58)) central=t;
      if (death===null && center.hp<=0) death=t;
      for (const reserve of reserves) {
        const {unit,x,z}=reserve;
        if (unit.hp>0) reserve.peak=Math.max(reserve.peak,Math.hypot(unit.x-x,unit.z-z));
      }
      if (center.hp>0) {
        orders.add(engine.squadActiveOrder(game,center.squad));
        if (redirect && arrival===null && center.z>=5.9) arrival=t;
        peak=Math.max(peak,center.z);
        lateral=Math.max(lateral,Math.abs(center.x));
        if (scene.release && tick>ticks && backAtPost===null && Math.hypot(center.x,center.z)<=settled) backAtPost=t;
        // A 0.05-tile excursion counts even a single interrupted movement tick.
        if ((center.z-extreme)*direction>0) extreme=center.z;
        if ((extreme-center.z)*direction>=.05) {
          direction*=-1;
          extreme=center.z;
          reversals++;
        }
        if (Math.hypot(center.x,center.z)>settled) out=true;
        if (out && Math.hypot(center.x,center.z)<=settled) {
          out=false;
          returns++;
        }
      }
      if (log) trace.push(initial.map(u=>u.hp>0 ? [round(u.x),round(u.z),u.hp] : null));
    }
    if (log) {
      assert.deepEqual(log.latest().reverse(),events);
      const combat=trace[ticks];
      const hpLeft=units=>units.map(u=>combat[initial.indexOf(u)]?.[2]??0);
      const losses=units=>hpLeft(units).filter(hp=>hp<=0).length;
      const damage=units=>units.reduce((sum,u)=>sum+initialHp[initial.indexOf(u)],0)-hpLeft(units).reduce((a,b)=>a+b,0);
      const reserveDrift=reserves.map(r=>round(r.peak));
      const centerSteps=retreats.filter(e=>e.id===center.id).length;
      const release=scene.release ? {posture:scene.release,at:ticks*dt,backAtPost,
        finalDistance:Math.hypot(center.x,center.z)} : null;
      return {breach,central,death,peak:round(peak),lateral:round(lateral),reversals,returns,orders:[...orders],arrival,
        release,ticks:duration,
        reserveDrift,centerSteps,centerId:center.id,blueHp:hpLeft(defenders),redHp:hpLeft(attackers),
        blueLost:losses(defenders),redLost:losses(attackers),blueDamage:damage(defenders),redDamage:damage(attackers),
        impacts:events.filter(e=>e.type==='impact').length,retreats,
        ids:initial.map(u=>u.id),front:front.map(u=>u.id),events,trace};
    }
  } finally { engine.setCombatObserver?.(undefined); }
}

export async function compare() {
  const reference=await loadEngines({training:true,transform:withReference});
  const experiment=await loadEngines({training:true,transform:withRetreat});
  const rows=[];
  const contact=retreatScenes.find(s=>s.passiveHits);
  for (const scene of [...retreatScenes,...['hold','waiting'].map(release=>({...contact,release}))]) {
    for (const redirect of scene===retreatScenes[0] ? [false,true] : [false]) {
      const frames=[];
      seeded(()=>replay(reference.plain,scene,false,frames,redirect));
      const baseline=seeded(()=>replay(reference.observed,scene,false,frames,redirect));
      for (const enabled of [false,true]) {
        const variant=[];
        seeded(()=>replay(experiment.plain,scene,enabled,variant,redirect));
        if (!enabled) assert.ok(variant.every((state,i)=>state===frames[i]),scene.label+' · 7A');
        const result=seeded(()=>replay(experiment.observed,scene,enabled,variant,redirect));
        if (!enabled) assert.deepEqual(result,baseline);
        if (redirect) assert.ok(result.retreats.every(e=>e.time<=redirectTick*dt+1e-8));
        if (enabled && scene===retreatScenes[0]) assert.ok(result.retreats.length>0);
        if (scene.pikes || scene.wall || scene.depth || scene.support && !scene.sideways) {
          assert.deepEqual(result,baseline,scene.label);
        }
        rows.push({label:scene.label,redirect,enabled,seed,dt,...result});
      }
    }
  }
  return rows;
}

// Three independent clashes, each with a twelve-file, three-rank line on either side.
function denseScene(runtime,enabled) {
  const {executeOrder}=runtime;
  const game=trainingGame(runtime,enabled);
  for (const x of [-14,0,14]) {
    const groups=[];
    for (const team of [0,1]) {
      game.villages[team].soldier.stock=[{count:36}];
      const result=executeOrder(game,team,{action:'deploy',troop:'soldier',formation:'line',spawn:'home',x:team ? x+.58 : x,z:team ? -2.26 : 1.16});
      assert.ok(result.ok);
      groups.push(game.squads.at(-1));
    }
    const squads=[groups[1].id];
    assert.ok(executeOrder(game,1,{action:'posture',squads,posture:'assault'}).ok);
    assert.ok(executeOrder(game,1,{action:'attack',squads,target:groups[0].ids[4]}).ok);
  }
  assert.equal(game.units.length,216);
  return game;
}

function sample(runtime,dense,enabled) {
  const game=dense ? denseScene(runtime,enabled) : setup(runtime,retreatScenes[0],enabled).game;
  const count=game.units.length;
  const start=performance.now();
  for (let i=0;i<100;i++) runtime.engine.step(game,dt);
  const elapsed=(performance.now()-start)/100;
  return {elapsed,count,survivors:game.units.length,state:JSON.stringify(runtime.engine.snapshot(game))};
}

async function benchmark() {
  const original=await loadEngines({training:true,transform:withReference});
  const experiment=await loadEngines({training:true,transform:withRetreat});
  const variants=[original.plain,experiment.plain,experiment.plain];
  for (const dense of [false,true]) {
    const times=variants.map(()=>[]);
    const outcomes=[];
    for (let pass=-12;pass<9;pass++) {
      for (let index=0;index<3;index++) {
        const i=(index+pass+12)%3;
        const {elapsed,count,survivors,state}=seeded(()=>sample(variants[i],dense,i===2));
        outcomes[i]??=state;
        assert.ok(outcomes[i]===state,'Inconsistent outcome across repetitions');
        if (pass>=0) times[i].push({elapsed,count,survivors});
      }
    }
    assert.ok(outcomes[0]===outcomes[1],'Experiment disabled differs from baseline');
    const medianMs=times.map(samples=>samples.map(s=>s.elapsed).sort((a,b)=>a-b)[4]);
    console.log(JSON.stringify({dense,seed,dt,ticks:100,changed:outcomes[2]!==outcomes[0],variants:['7A','off','on'],medianMs,times}));
  }
}

if (import.meta.main) {
  if (process.argv.includes('--bench')) await benchmark();
  else for (const row of await compare()) {
    const {trace,ids,front,events,retreats,...summary}=row;
    console.log(JSON.stringify(process.argv.includes('--raw') ? row : {...summary,steps:retreats.length}));
  }
}
