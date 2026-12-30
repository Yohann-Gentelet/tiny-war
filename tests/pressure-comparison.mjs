import assert from 'node:assert/strict';
import {DEFAULT_MAP_SEED} from '../dev/admin/training-ground.js';
import {setWeather} from '../dist/weather.js';
import {soldier} from '../dist/game.js';
import {dt as defaultDt,seed,loadEngines} from './combat-reference.mjs';
import {placePressureScene,pressureScenes,observationScenes} from '../dev/admin/pressure-scenes.js';
import {withRetreat} from '../dev/admin/retreat-experiment.mjs';
import {placeRetreatScene,retreatScenes} from '../dev/admin/retreat-scenes.js';

const round=n=>+n.toFixed(5);
const mean=values=>values.length ? round(values.reduce((sum,n)=>sum+n,0)/values.length) : null;
const alive=u=>u.hp>0;
const ids=units=>units.map(u=>u.id);
const variants=[{}, {swap:true}, {reverse:true}, ...[.05,-.05,.10,-.10,.25,-.25].map(offset=>({offset})), {dt:.025}, {dt:.1}];
const trainingMaps=new WeakMap();
export const legacyScenes=retreatScenes.map((scene,i)=>({...scene,id:'R'+(i+1),legacy:true}));

// Committed arrivals can start and finish in the same step. For longer trips
// also expose the departed assignments still owned by the formation.
function observeRelief(source) {
  const site='    squad.slots[i]=gap.slot;';
  assert.equal(source.split(site).length,2,'Point de relève absent ou ambigu');
  return source.replace(site,site+`
    onRelief?.({id,from:source,to:gap.slot});`)+`
let onRelief;
export function watchRelief(callback) { onRelief=callback; }
export function* pendingRelief(game,team) {
  for (const squad of game.squads) {
    if (squad.team!==team) continue;
    const relief=squadRuntime.get(squad)?.relief;
    if (!relief) continue;
    for (const [id,gap] of relief.assigned) if (gap.departed) yield [id,gap.slot];
  }
}
`;
}

export async function pressureEngines(reference=false,collective=false) {
  const training={training:'ground',observeMovement:collective ? observeRelief : undefined};
  const original=await loadEngines(training);
  if (reference) return {'7A':original};
  const {withPressure}=await import('../dev/admin/pressure-experiment.mjs');
  const retreat=await loadEngines({...training,transform:withRetreat});
  const {withCollectiveRetreat}=collective ? await import('../dev/admin/collective-retreat.mjs') : {};
  const pressure=await loadEngines({...training,transform:source=>{
    const probe=withPressure(withRetreat(source));
    return collective ? withCollectiveRetreat(probe) : probe;
  }});
  return {'7A':original,'7B.1':retreat,'7B.2':pressure};
}

export function preparePressure({engine,executeOrder},scene,options={}) {
  const game=engine.create({mapSeed:DEFAULT_MAP_SEED,season:'spring'});
  // Only immutable terrain is shared. The map seed still sets up each match's
  // towers, rallies and weather. Keep the terrain caches local to each engine.
  if (!trainingMaps.has(engine)) trainingMaps.set(engine,Object.freeze(game.map));
  game.map=trainingMaps.get(engine);
  Object.assign(game,{units:[],serial:0,nextWaveAt:Infinity,devFreePlacement:true});
  setWeather(game,'clear');
  if (scene.legacy) {
    // Keep the original placements, orders and warm-up, including the
    // mounted charge. Only the pressure console's delayed hits are optional.
    assert.ok(!options.swap && !options.offset && !options.reverse,'Placement historique fixe');
    const actors=placeRetreatScene(game,scene,engine,executeOrder);
    if (options.deferred) for (const unit of game.units) unit.hit=100;
    const groups=game.squads.map(squad=>({
      squad,team:squad.team,kind:'main',members:game.units.filter(u=>u.squad===squad.id)
    }));
    const blues=game.units.filter(u=>u.team===0);
    const reserve=scene.breach ? blues.filter(u=>u.squad!==actors.center.squad) : [];
    return {game,...actors,groups,red:1,blue:0,sign:1,reserve,defenders:blues.filter(u=>!reserve.includes(u))};
  }
  const actors=placePressureScene(game,scene,engine,executeOrder,options);
  return {game,...actors};
}

function state(engine,game) {
  return JSON.stringify([engine.snapshot(game),engine.snapshot(game,1),game.squads.map(s=>s.slots)]);
}

// Measure bodies in the original attack direction in every version. Separate
// their displacement (including collisions) from steps attributed by the probe.
function motionStatistics({front,center,sign,groups,blue}) {
  const {x:homeX,z:homeZ}=center;
  const guard=groups.find(g=>g.squad.id===center.squad);
  const main=groups.filter(g=>g.team!==blue && g.kind==='main').flatMap(g=>g.members);
  const lead=Math.max(...main.map(u=>sign*u.z));
  const firstRank=main.filter(u=>alive(u) && Math.abs(sign*u.z-lead)<1e-6);
  const startZ=new Map(firstRank.map(u=>[u,u.z]));
  const accepted={retreat:0,advance:0,return:0};
  const refused={};
  let firstRetreat=null,firstAdvance=null,firstReturn=null;
  let centerPeak=0,peakBow=0,peakWidth=0,peakPushed=0,firstBack=null,firstHome=null,peakProgress=null;
  let reversals=0,returns=0,direction=1,extreme=0,out=false;
  function sample(t,living,movements=[],position) {
    for (const move of movements) {
      if (!move.accepted) {
        const reason=move.reason??'other';
        refused[reason]=(refused[reason]??0)+1;
        continue;
      }
      accepted[move.kind]+=move.accepted;
      if (move.kind==='retreat') firstRetreat??=t;
      if (move.kind==='advance') firstAdvance??=t;
      if (move.kind==='return') firstReturn??=t;
    }
    const z=alive(center) ? sign*center.z : null;
    if (z!==null) {
      centerPeak=Math.max(centerPeak,z);
      if (z>=.05) firstBack??=t;
      if ((z-extreme)*direction>0) extreme=z;
      if ((extreme-z)*direction>=.05) {
        direction*=-1;
        extreme=z;
        reversals++;
      }
      if (Math.hypot(center.x-homeX,center.z-homeZ)>.06) out=true;
      else if (out) {
        firstHome??=t;
        returns++;
        out=false;
      }
    }
    const width=living.length ? Math.max(...living.map(u=>u.x))-Math.min(...living.map(u=>u.x)) : null;
    const progress=mean(firstRank.filter(alive).map(u=>sign*(u.z-startZ.get(u))));
    if (progress!==null) peakProgress=Math.max(peakProgress??0,progress);
    const pushed=living.filter(u=>sign*u.z>.06).length;
    peakPushed=Math.max(peakPushed,pushed);
    const wings=[front[0],front.at(-1)];
    const bow=front.length>=3 && z!==null && wings.every(alive) ? z-sign*(wings[0].z+wings[1].z)/2 : null;
    peakWidth=Math.max(peakWidth,width??0);
    peakBow=Math.max(peakBow,Math.abs(bow??0));
    if (position) {
      const {squad,members}=guard;
      const point=(x,z)=>[round(x),round(sign*z)];
      const bodies=members.filter(alive);
      Object.assign(position,{pushed,progress,width:width===null ? null : round(width),bow:bow===null ? null : round(bow),
        center:z===null ? null : point(center.x,center.z),
        anchor:bodies.length ? point(squad.x,squad.z) : null,
        post:bodies.length ? point(squad.defendX,squad.defendZ) : null,
        centroid:bodies.length ? point(mean(bodies.map(u=>u.x)),mean(bodies.map(u=>u.z))) : null});
    }
  }
  function finish(retreats) {
    // The individual prototype emits only completed retreats. Its timestamp
    // marks the last accepted step, not the beginning of the movement.
    for (const e of retreats) accepted.retreat+=Math.hypot(e.toX-e.x,e.toZ-e.z);
    const distance=kind=>round(accepted[kind]);
    return {centerPeak:round(centerPeak),peakBow:round(peakBow),peakWidth:round(peakWidth),peakPushed,peakProgress,
      firstBack,firstHome,reversals,returns,
      motion:{firstRetreat,firstAdvance,firstReturn,retreat:distance('retreat'),
        advance:distance('advance'),return:distance('return'),refused}};
  }
  return {sample,finish};
}

// Distinguish bending the line from actually crossing it. Follow the
// segment between two originally adjacent living guards, even when oblique.
// Require the attacker to enter between their bodies and then advance a
// radius beyond the cut. Neither an unoccupied slot nor a flank counts.
function lineCrossing(front,attackers,sign,bypass) {
  const diameter=2*soldier.radius;
  const gaps=front.slice(1).map((right,i)=>({left:front[i],right,approach:new Set(),entered:new Map()}));
  return ()=>{
    for (const {left,right,approach,entered} of gaps) {
      if (!alive(left) || !alive(right)) continue;
      const dx=right.x-left.x,dz=right.z-left.z,width=Math.hypot(dx,dz);
      if (dx<=0 || width<2*diameter-1e-6) {
        approach.clear();
        entered.clear();
        continue;
      }
      const nx=-sign*dz/width,nz=sign*dx/width;
      for (const u of attackers) {
        if (!alive(u) || bypass.has(u)) continue;
        const x=u.x-left.x,z=u.z-left.z;
        const depth=x*nx+z*nz;
        if (depth<0) {
          approach.add(u);
          entered.delete(u);
          continue;
        }
        if (approach.delete(u)) {
          const along=(x*dx+z*dz)/width;
          if (along>=diameter-1e-6 && along<=width-diameter+1e-6) {
            entered.set(u,{nx,nz,plane:left.x*nx+left.z*nz});
          }
        }
        const cut=entered.get(u);
        if (cut && depth>=soldier.radius && u.x*cut.nx+u.z*cut.nz-cut.plane>=soldier.radius) return true;
      }
    }
    return false;
  };
}

function statistics(scene,actors,options) {
  const {attackers,defenders,front,center,reserve,sign,groups,game}=actors;
  const red=attackers.filter(alive), blue=defenders.concat(reserve);
  const initial=game.units.filter(alive).map(u=>({u,x:u.x,z:u.z,hp:u.hp}));
  const width=Math.max(...front.map(u=>Math.abs(u.x)))+soldier.radius;
  const back=Math.max(...defenders.map(u=>sign*u.z));
  const flank=groups.filter(g=>g.kind==='flank').flatMap(g=>g.members);
  const bypass=new Set(flank);
  const origin=new Map(initial.map(a=>[a.u,a]));
  const times={frontPass:null,inside:null,around:null,beyond:null,flankEntry:null,opening:null,pastLiving:null,firstLoss:null,centerLoss:null,reserveHit:null};
  const crossing=options.collective && scene.defense?.depth===1 && !flank.length
    ? lineCrossing(front,red,sign,bypass) : null;
  if (crossing) times.lineCrossing=null;
  const startHp=reserve.map(u=>u.hp);
  const positions=[];
  const motion=options.collective ? motionStatistics(actors) : undefined;
  let peak=0,lateral=0;
  function sample(t,movements,last) {
    const living=front.filter(alive);
    // A lateral gap between live neighbours large enough for a whole body.
    const files=living.map(u=>u.x).sort((a,b)=>a-b);
    if (files.some((x,i)=>i && x-files[i-1]>=4*soldier.radius)) times.opening??=t;
    if (flank.some(u=>alive(u) && u.x>=-width+soldier.radius+1)) times.flankEntry??=t;
    for (const u of red) if (alive(u) && !flank.includes(u)) {
      if (Math.abs(u.x)>width) bypass.add(u);
      if (sign*u.z>=1) {
        times.frontPass??=t;
        if (bypass.has(u)) times.around??=t;
        else {
          times.inside??=t;
          if (living.some(v=>Math.abs(v.x-u.x)<=soldier.radius && sign*(u.z-v.z)>=1)) times.pastLiving??=t;
          if (sign*u.z>=back+1) times.beyond??=t;
        }
      }
    }
    if (crossing && times.lineCrossing===null && crossing()) times.lineCrossing=t;
    if (living.length<front.length) times.firstLoss??=t;
    if (!alive(center)) times.centerLoss??=t;
    if (reserve.some((u,i)=>u.hp<startHp[i])) times.reserveHit??=t;
    if (living.length) {
      peak=Math.max(peak,...living.map(u=>sign*u.z));
      lateral=Math.max(lateral,...living.map(u=>Math.abs(u.x-origin.get(u).x)));
    }
    const position=[0,1,3,5,10,20].includes(t) || motion && last
      ? {t,frontZ:mean(living.map(u=>sign*u.z)),survivors:living.length} : null;
    motion?.sample(t,living,movements,position);
    if (position) positions.push(position);
  }
  function damage() {
    const taken=team=>initial.filter(a=>a.u.team===team).reduce((sum,a)=>sum+a.hp-Math.max(0,a.u.hp),0);
    const remaining=team=>initial.reduce((sum,{u})=>u.team===team ? sum+Math.max(0,u.hp) : sum,0);
    return {redLost:red.length-red.filter(alive).length,blueLost:blue.length-blue.filter(alive).length,
      ...(options.collective ? {redHp:remaining(actors.red),blueHp:remaining(actors.blue)} : {}),
      redDamage:taken(actors.red),blueDamage:taken(actors.blue)};
  }
  function finish(retreats,combat) {
    return {...times,peak:round(peak),lateral:round(lateral),positions,...motion?.finish(retreats),...(combat??damage())};
  }
  return {sample,finish,initial,damage};
}

function pressureSummary(frame,red) {
  const attackers=frame.units.filter(u=>u.team===red);
  const ids=new Set(attackers.map(u=>u.id));
  const contacts=frame.contacts.filter(c=>ids.has(c.from));
  return {ranks:[1,2,3,4,0].map(rank=>attackers.filter(u=>u.rank===rank).length),
    links:frame.links.filter(l=>ids.has(l.from) && l.weight>0).length,
    pairs:contacts.length,pressure:mean(contacts.map(c=>c.pressure)),
    resistance:mean(contacts.map(c=>c.resistance)),net:mean(contacts.map(c=>c.net)),
    sustained:mean(contacts.map(c=>c.sustained))};
}

function collectiveParticipation(engine,{game,red,blue,defenders},recordRelief,collective) {
  const guards=new Set(ids(defenders));
  const fighters=[new Set(),new Set()];
  const support=collective ? [[0,0,0],[0,0,0]] : null;
  let pending=new Map(),interrupted=0;
  engine.watchRelief(event=>{
    if (!guards.has(event.id)) return;
    recordRelief(event);
    pending.delete(event.id);
  });
  engine.setCombatObserver((game,event)=>{
    if (event.type!=='impact') return;
    for (const {attacker} of event.hits) {
      if (attacker.squad!==undefined) fighters[attacker.team].add(attacker.id);
    }
  });
  function sample(frame) {
    // Identity of both the reserve and the vacancy matters. An unfinished
    // journey at the time limit is neither a failure nor an arrival.
    const current=new Map();
    for (const [id,slot] of engine.pendingRelief(game,blue)) {
      if (guards.has(id)) current.set(id,slot);
    }
    for (const [id,slot] of pending) if (current.get(id)!==slot) interrupted++;
    pending=current;
    if (!frame) return;
    const counts=[[0,0,0],[0,0,0]];
    for (const u of frame.units) {
      // One body per rank even when the file forks. Count defensive support too.
      if (u.rank>=2 && u.effort>0) counts[u.team][u.rank-2]++;
    }
    for (const team of [red,blue]) {
      for (let i=0;i<3;i++) support[team][i]=Math.max(support[team][i],counts[team][i]);
    }
  }
  function finish() {
    return {fighters:{red:fighters[red].size,blue:fighters[blue].size},
      reliefInterrupted:interrupted,reliefPending:pending.size,
      peakSupports:support && {red:support[red],blue:support[blue]}};
  }
  return {sample,finish};
}

export function replayPressure(runtime,scene,version,options={},frames=[],observed=false) {
  const {engine}=runtime;
  const collective=typeof engine.setCollectiveRetreat==='function';
  const random=Math.random;
  let value=seed;
  Math.random=()=>((value=(Math.imul(value,1664525)+1013904223)>>>0)/2**32);
  try {
    const actors=preparePressure(runtime,scene,options);
    const {game,red}=actors;
    const retreats=[],trace=[],observations=[],reliefs=[];
    const stats=observed && statistics(scene,actors,options);
    const dt=options.dt??defaultDt;
    const ticks=options.ticks??Math.round(20/dt);
    let latest,first=null,peakNet=null,combat,t=0;
    const participation=observed && options.collective
      ? collectiveParticipation(engine,actors,event=>reliefs.push({t,...event}),collective) : null;
    if (observed && !participation) engine.setCombatObserver(()=>{});
    if (version==='7B.1') engine.setRetreatExperiment(game,true,observed ? e=>retreats.push(e) : undefined);
    if (version==='7B.2') {
      const activate=collective ? engine.setCollectiveRetreat : engine.setPressureExperiment;
      activate(game,true,observed ? frame=>{ latest=frame; } : undefined);
    }
    for (let tick=0;tick<=ticks;tick++) {
      t=round(tick*dt);
      if (options.release && round((tick-1)*dt)===5) {
        if (observed) combat=stats.damage();
        for (const u of actors.attackers) u.hp=0;
      }
      if (tick) engine.step(game,dt);
      const current=state(engine,game);
      if (!observed && frames[tick]===undefined) frames.push(current);
      else assert.ok(frames[tick]===current,scene.id+' · '+version+' · divergence à '+t+' s');
      if (!observed) continue;
      if (tick) participation?.sample(latest);
      stats.sample(t,latest?.movements,tick===ticks);
      if (options.raw) trace.push(stats.initial.map(({u})=>alive(u) ? [u.x,u.z,u.heading,u.hp] : null));
      if (tick && version==='7B.2') {
        assert.ok(latest && latest.time===game.time,scene.id+' · pas sans observation');
        if (options.raw) observations.push(latest);
        if (latest.contacts.length) {
          const summary=pressureSummary(latest,red);
          first??={t,...summary};
          if (summary.net!==null) peakNet=Math.max(peakNet??-Infinity,summary.net);
        }
        latest=undefined;
      }
    }
    if (observed) return {id:scene.id,version,seed,dt,ticks,deferred:Boolean(options.deferred),
      swap:Boolean(options.swap),reverse:Boolean(options.reverse),offset:options.offset??scene.offset??0,
      ...stats.finish(retreats,combat),steps:retreats.length,first,peakNet,
      ...(options.collective ? {collective,reliefs,releaseAt:combat ? 5 : null,...participation.finish()} : {}),
      ...(options.raw ? {trace,ids:ids(stats.initial.map(a=>a.u)),retreats,observations} : {})};
  } finally {
    Math.random=random;
    runtime.engine.setCombatObserver?.(undefined);
    runtime.engine.watchRelief?.(undefined);
  }
}

export function comparePressure(engines,scene,options={}) {
  const collective=Boolean(engines['7B.2']?.plain.engine.setCollectiveRetreat || engines['7A']?.observed.engine.watchRelief);
  options={...options,collective};
  const baseline=[];
  const results=[];
  for (const [version,{plain,observed}] of Object.entries(engines)) {
    // Only the passive pressure probe must also match the 7A trajectory.
    const frames=version==='7A' || (version==='7B.2' && !collective) ? baseline : [];
    replayPressure(plain,scene,version,options,frames);
    results.push(replayPressure(observed,scene,version,options,frames,true));
  }
  return results;
}

if (import.meta.main) {
  const args=process.argv.slice(2);
  const collective=args.includes('--collective');
  const legacy=args.includes('--legacy');
  assert.ok(!legacy || !args.includes('--variants'),'Les témoins historiques ont un placement fixe');
  const duration=args.find(arg=>arg.startsWith('--seconds='));
  const seconds=duration ? Number(duration.slice(10)) : 20;
  assert.ok(Number.isInteger(seconds) && seconds>0 && seconds<=20,'Durée attendue de 1 à 20 secondes');
  const engines=await pressureEngines(args.includes('--reference'),collective);
  const selected=args.filter(arg=>!arg.startsWith('--'));
  const scenes=legacy ? legacyScenes : collective || selected.length ? pressureScenes : observationScenes;
  for (const id of selected) assert.ok(scenes.some(scene=>scene.id===id),id);
  for (const scene of scenes) {
    if (selected.length && !selected.includes(scene.id)) continue;
    for (const variant of args.includes('--variants') ? variants : [{}]) {
      for (const deferred of scene.passiveHits ? [true] : [false,true]) {
        const options={...variant,deferred,release:args.includes('--release'),raw:args.includes('--raw'),
          ticks:args.includes('--initial') ? 5 : Math.round(seconds/(variant.dt??defaultDt))};
        for (const row of comparePressure(engines,scene,options)) console.log(JSON.stringify(row));
      }
    }
  }
}
