import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import * as original from '../dist/game.js';
import {angleDifference,mountedStep} from '../dist/mounted-motion.js';
import {isMounted} from '../dist/troop-types.js?v=horse-archer1';
import {createObserver,loadHistoricalEngine,loadProbeEngine} from './movement-characterization-probe.mjs';

const dt=.05, seed=42, epsilon=1e-8;
const magnitude=p=>Math.hypot(p.x,p.z);
const delta=(a,b)=>({x:a.x-b.x,z:a.z-b.z});
const siegeTypes=new Set(['catapult','batteringRam']);

function lot(engine,game,type,{x=14,z=31,formation='free',count=8,hold=true}={}) {
  game.villages[0][type].stock.push(count);
  assert.ok(engine.deploy(game,0,x,z,type,hold,formation));
  return game.squads.at(-1);
}

function match(engine,passive=true) {
  const game=engine.create({season:'spring'});
  game.units=[];
  game.nextWaveAt=Infinity;
  if (passive) game.passiveCombat=true;
  return game;
}

const fixtures={
  reform(engine,game) {
    const squad=lot(engine,game,'cavalry');
    return {ticks:245,actions:{45:()=>assert.ok(engine.reform(game,0,squad.id,'line').ok)}};
  },
  crossing(engine,game) {
    const first=lot(engine,game,'cavalry',{x:0,z:49,formation:'column'});
    const crowd=lot(engine,game,'soldier',{x:0,z:36,count:20});
    const second=lot(engine,game,'cavalry',{x:0,z:22,formation:'column'});
    return {ticks:792,actions:{42:()=>{
      assert.ok(engine.rallySquads(game,0,[first.id],0,10));
      assert.ok(engine.rallySquads(game,0,[second.id],0,49));
    }},verify:()=>{
      assert.ok(Math.abs(first.z-10)<.12 && Math.abs(second.z-49)<.12);
      assert.ok(Math.hypot(crowd.x,crowd.z-36)<.65);
    },measure:()=>({heldDrift:Math.hypot(crowd.x,crowd.z-36),cohesive:first.cohesive && second.cohesive})};
  },
  'rest-free':rest('free'),
  'rest-line':rest('line'),
  'rest-column':rest('column'),
  'rest-skein':rest('skein'),
  'horse-archer'(engine,game) {
    const squad=lot(engine,game,'horseArcher',{count:4,x:14,z:38,formation:'column'});
    const reached=(x,z)=>game.units.every(unit=>unit.order==='waiting')
      && Math.hypot(squad.x-x,squad.z-z)<.15 && squad.cohesive;
    assert.ok(engine.rallySquads(game,0,[squad.id],14,25));
    return {ticks:580,actions:{280:()=>{
      assert.ok(reached(14,25));
      assert.ok(engine.rallySquads(game,0,[squad.id],22,19));
    }},verify:()=>assert.ok(reached(22,19))};
  },
  circle(engine,game) {
    const ring=lot(engine,game,'soldier',{formation:'circle',count:18,x:0,z:32});
    const archers=lot(engine,game,'archer',{count:10,x:0,z:47});
    const inside=()=>game.units.filter(u=>u.squad===archers.id && Math.hypot(u.x-ring.x,u.z-ring.z)<3).length;
    return {ticks:1150,actions:{
      0:()=>assert.ok(engine.rallySquads(game,0,[archers.id],0,32)),
      420:()=>{
        assert.equal(inside(),10);
        assert.ok(engine.rallySquads(game,0,[ring.id],8,20));
      },
      720:()=>{
        assert.ok(Math.hypot(ring.x-8,ring.z-20)<.12 && ring.cohesive);
        assert.equal(inside(),10);
        assert.ok(engine.rallySquads(game,0,[archers.id],8,35));
      }
    },verify:()=>assert.ok(!inside() && ring.cohesive)};
  },
  catapult:siegeRally('catapult'),
  batteringRam:siegeRally('batteringRam'),
  reopened(engine,game) {
    const squad=lot(engine,game,'cavalry',{x:4,z:48,formation:'column'});
    game.barricades.push({id:++game.serial,team:0,x:0,z:34,halfWidth:89,halfDepth:.4,hp:100});
    assert.ok(engine.rallySquads(game,0,[squad.id],4,12));
    return {ticks:800,actions:{200:()=>{
      assert.ok(game.units.every(unit=>unit.z>=35.14-epsilon));
      game.barricades=[];
    }},verify:()=>assert.ok(Math.hypot(squad.x-4,squad.z-12)<.12)};
  },
  route(engine,game) {
    const squad=lot(engine,game,'cavalry',{x:0,z:44,formation:'column'});
    return {ticks:920,actions:{42:()=>assert.ok(engine.redirect(game,0,squad.ids[0],3,10,squad.id,undefined,
      [{x:0,z:32},{x:12,z:25},{x:12,z:24}]))},verify:()=>{
      assert.equal(game.rallyRoutes,undefined);
      assert.ok(Math.hypot(squad.x-3,squad.z-10)<.2);
    }};
  },
  push(engine,game) {
    const squad=lot(engine,game,'cavalry',{count:1});
    const infantry=lot(engine,game,'soldier',{x:19,z:31,count:1});
    const rider=game.units.find(unit=>unit.id===squad.ids[0]);
    const other=game.units.find(unit=>unit.id===infantry.ids[0]);
    return {ticks:12,actions:{
      3:()=>Object.assign(other,{x:rider.x+.4,z:rider.z}),
      7:()=>{
        rider.x=89.26;
        Object.assign(other,{x:rider.x-.4,z:rider.z});
      }
    }};
  },
  pursuit(engine,game) {
    const squad=lot(engine,game,'cavalry',{count:1});
    game.villages[1].archer.stock.push(1);
    assert.ok(engine.deploy(game,1,18,-28,'archer',true,'free'));
    const target=game.units.find(unit=>unit.team===1), enemy=game.squads.at(-1);
    Object.assign(target,{z:23,hp:100});
    enemy.z=23;
    assert.ok(engine.chargeSquad(game,0,squad.id,target.id).ok);
    return {ticks:155,verify:()=>assert.ok(target.hp<100)};
  }
};

function siegeRally(type) {
  return (engine,game)=>{
    assert.ok(engine.deploy(game,0,14,34,type,true));
    const squad=game.squads.at(-1), [unit]=game.units;
    const speed=engine.troopStats(type).speed;
    assert.ok(engine.rallySquads(game,0,[squad.id],14,27));
    return {ticks:340,actions:{
      20:()=>{
        assert.ok(Math.abs(unit.z-(34-speed))<epsilon);
        assert.ok(Math.abs(Math.cos(unit.heading)+1)<epsilon);
      },
      160:()=>{
        assert.equal(unit.order,'waiting');
        assert.ok(Math.abs(unit.z-27-3.4)<epsilon);
        assert.ok(engine.rallySquads(game,0,[squad.id],21,unit.z));
      },
      180:()=>{
        assert.ok(Math.abs(unit.x-(14+speed))<epsilon);
        assert.ok(Math.abs(unit.heading-Math.PI/2)<epsilon);
      }
    },verify:()=>{
      assert.equal(unit.order,'waiting');
      assert.ok(Math.abs(unit.x-21+3.4)<epsilon);
    },measure:()=>({pose:{x:unit.x,z:unit.z,heading:unit.heading},order:unit.order})};
  };
}

function rest(formation) {
  return (engine,game)=>{
    const squad=lot(engine,game,'cavalry',{z:39,formation});
    assert.ok(engine.rallySquads(game,0,[squad.id],27,16));
    return {ticks:640,verify:()=>assert.ok(game.units.every(unit=>unit.order==='waiting'))};
  };
}

function seededStep(engine,game,state) {
  const random=Math.random;
  Math.random=()=>{
    state.seed=(Math.imul(state.seed,1664525)+1013904223)>>>0;
    return state.seed/2**32;
  };
  try { engine.step(game,dt); }
  finally { Math.random=random; }
}

function passageTiming(frames,issuedAt) {
  const entry=frames.find(frame=>frame.passages.some(p=>p.event==='enter'));
  const exit=frames.findLast(frame=>frame.passages.some(p=>p.event==='exit'));
  if (!entry || !exit) return;
  const recovered=frames.find(frame=>frame.time>=exit.time && frame.units.every(row=>
    row.final?.order==='waiting' && row.plan?.slot && !row.plan.crossings?.length
    && Math.hypot(row.final.x-row.plan.slot[0],row.final.z-row.plan.slot[1])<=.06));
  return {approach:entry.time-issuedAt,passage:exit.time-entry.time,
    recovery:recovered && recovered.time-exit.time,total:recovered && recovered.time-issuedAt};
}

function sample(frames,name) {
  const reform={during:0,after:0,withSteering:0,withCorrection:0,rankChanges:0,endsAt:null};
  const crossing={pairs:0,inversions:0,changes:{},steeringDelta:0,maxTickVectorJump:0};
  const motion={contactTicks:0,terrainTicks:0,arcRefusals:0,rankRefusals:0,headingTicks:0,brakingTicks:0,
    largestCorrection:0,largestArcLoss:0,maxPhysicalWithoutPropulsion:0};
  const events={}, stages=[], previous=new Map(), paths=new Map();
  for (const [i,frame] of frames.entries()) {
    for (const {event,reason} of frame.passages) increment(events,event+':'+reason);
    for (const {reason} of frame.groups) increment(events,reason);
    for (const row of frame.units) {
      if (!row.final) continue;
      const {id,plan,intent,start,final,contact,terrain,retained,proposal,navigation}=row;
      const distance=magnitude(delta(final,start)), angle=Math.abs(angleDifference(final.heading,start.heading));
      const old=previous.get(id);
      previous.set(id,row);
      if (magnitude(contact)>epsilon) motion.contactTicks++;
      if (magnitude(terrain)>epsilon) motion.terrainTicks++;
      if (row.arcRefusal) motion.arcRefusals++;
      if (row.refusal==='relative-rank') motion.rankRefusals++;
      if (intent?.kind==='heading') motion.headingTicks++;
      if (intent?.kind==='brake') motion.brakingTicks++;
      motion.largestCorrection=Math.max(motion.largestCorrection,magnitude(delta(final,row.accepted??start)));
      motion.largestArcLoss=Math.max(motion.largestArcLoss,(proposal?.travelled??0)-(retained?.travelled??0));
    if (!retained?.travelled && (!siegeTypes.has(name) || !magnitude(row.acceptedDisplacement))) {
      motion.maxPhysicalWithoutPropulsion=Math.max(motion.maxPhysicalWithoutPropulsion,distance);
    }
      if (name.startsWith('rest-') && i>=520) {
        const path=paths.get(id)??{distance:0,maxStep:0,maxTurn:0,maxSpeed:0};
        path.distance+=distance;
        path.maxStep=Math.max(path.maxStep,distance);
        path.maxTurn=Math.max(path.maxTurn,angle);
        path.maxSpeed=Math.max(path.maxSpeed,retained?.speed??0);
        paths.set(id,path);
      }
      if (name==='reform' && i>=45) {
        if (plan?.reforming && !row.finalReforming) reform.endsAt??=frame.time;
        if (i>45 && old?.plan?.rank!==plan?.rank) reform.rankChanges++;
        if (distance>.0001 && distance<.04 && angle>.12) {
          if (plan?.reforming) reform.during++;
          else reform.after++;
          if (navigation && magnitude(delta(navigation.after,navigation.before))>epsilon) reform.withSteering++;
          if (magnitude(contact)+magnitude(terrain)>epsilon) reform.withCorrection++;
        }
      }
      if (name==='route' && old?.plan && plan && JSON.stringify(old.plan.goal)!==JSON.stringify(plan.goal) && row===frame.units[0]) {
        const tail=frame.units.at(-1);
        stages.push({time:frame.time,goal:plan.goal,tail:tail.start,tailSlot:tail.plan?.slot,trace:plan.trace});
      }
      if (!plan?.crossings?.length || !old?.plan?.crossings?.length || !intent || !old.intent) continue;
      crossing.pairs++;
      const drivingVector=({navigation})=>navigation?.after??{x:0,z:0};
      const vectorJump=magnitude(delta(drivingVector(row),drivingVector(old)));
      crossing.maxTickVectorJump=Math.max(crossing.maxTickVectorJump,vectorJump);
      const bearing=({intent,start})=>angleDifference(intent.bearing??intent.heading??start.heading,start.heading);
      const before=bearing(old), after=bearing(row), turn=Math.abs(angleDifference(after,before));
      if (before*after>=0 || turn<=.2 || turn>=Math.PI) continue;
      crossing.inversions++;
      const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
      const tags={pair:changed(plan.crossings,old.plan.crossings),rank:plan.inRank!==old.plan.inRank,
        offset:changed(plan.offset,old.plan.offset),target:changed(plan.goal,old.plan.goal),
        passageTarget:changed(plan.passageTarget,old.plan.passageTarget),detour:changed(navigation?.waypoint,old.navigation?.waypoint),
        guiding:Boolean(navigation && magnitude(delta(navigation.after,navigation.before))>epsilon) !==
          Boolean(old.navigation && magnitude(delta(old.navigation.after,old.navigation.before))>epsilon),
        correcting:magnitude(contact)+magnitude(old.contact)>epsilon};
      for (const [tag,applies] of Object.entries(tags)) if (applies) increment(crossing.changes,tag);
      if (!Object.values(tags).some(Boolean)) increment(crossing.changes,'noneOfThese');
      if (navigation) crossing.steeringDelta=Math.max(crossing.steeringDelta,magnitude(delta(navigation.after,navigation.before)));
    }
  }
  const window=Object.fromEntries(['distance','maxStep','maxTurn','maxSpeed'].map(key=>[key,
    Math.max(0,...[...paths.values()].map(path=>path[key]))]));
  const restTiming=name.startsWith('rest-') && {
    waitingAt:frames.find(frame=>frame.units.every(row=>row.final?.order==='waiting'))?.time,
    lastMotionAt:frames.findLast(frame=>frame.units.some(row=>row.final
      && (magnitude(delta(row.final,row.start))>epsilon
        || Math.abs(angleDifference(row.final.heading,row.start.heading))>epsilon
        || row.retained?.speed>epsilon || row.retained?.travelled>epsilon)))?.time
  };
  return {motion,events,...(name==='reform' && {reform}),...(name==='crossing' && {
    crossing,passageTiming:passageTiming(frames,42*dt)
  }),
    ...(restTiming && {window,restTiming}),...(name==='route' && {stages})};
}

function increment(counts,key) { counts[key]=(counts[key]??0)+1; }

async function characterize(engine,name,{trace=false}={}) {
  const lanes=[original,engine,engine].map(api=>{
    const game=match(api,name!=='pursuit');
    return {api,game,fixture:fixtures[name](api,game),seed};
  });
  const [plain,silent,observed]=lanes;
  const frames=[];
  const observer=createObserver(observed.game.units.filter(u=>name==='circle' || isMounted(u.type) || siegeTypes.has(u.type))
    .map(u=>u.id),frame=>frames.push(frame));
  for (let i=0;i<observed.fixture.ticks;i++) {
    for (const lane of lanes) {
      engine.setProbe(lane===observed ? observer : undefined);
      lane.fixture.actions?.[i]?.();
      seededStep(lane.api,lane.game,lane);
    }
    for (const lane of [silent,observed]) {
      assert.deepEqual(lane.game,plain.game,`${name} état au pas ${i+1}`);
      assert.deepEqual(lane.api.snapshot(lane.game),original.snapshot(plain.game),`${name} instantané au pas ${i+1}`);
    }
    assert.equal(engine.privateMovement(observed.game),engine.privateMovement(silent.game),`${name} état cinématique au pas ${i+1}`);
  }
  engine.setProbe(undefined);
  assert.equal(frames.length,observed.fixture.ticks);
  observed.fixture.verify?.();
  const summary=sample(frames,name);
  if (name==='push') assert.ok(summary.motion.maxPhysicalWithoutPropulsion>.1 && summary.motion.terrainTicks>0);
  if (name==='reopened') assert.ok(summary.events['trace-detour']>0,JSON.stringify(summary));
  if (name==='route') assert.equal(summary.stages.length,4,JSON.stringify(summary.stages));
  if (name==='crossing') assert.ok(summary.crossing.pairs>0);
  if (name==='reform') assert.ok(summary.reform.endsAt && summary.reform.rankChanges===0);
  if (name.startsWith('rest-')) assert.ok(Object.values(summary.window).every(value=>value<=epsilon),JSON.stringify(summary));
  if (name==='pursuit') assert.notEqual(observed.seed,seed,'Le témoin doit exercer le hasard du combat');
  if (trace) for (const frame of frames) console.log(JSON.stringify(frame));
  else console.log(JSON.stringify({name,ticks:frames.length,...summary,...observed.fixture.measure?.()}));
}

function directCalls() {
  const rider={x:0,z:0,heading:0};
  const open=()=>true;
  const cap=mountedStep(rider,0,{remaining:0,heading:Math.PI/2,budget:0},.05,open);
  assert.equal(cap.travelled,0);
  assert.ok(Math.abs(cap.heading-.15)<epsilon);
  const brake=mountedStep(rider,2,{bearing:0,remaining:.2,budget:0},.05,open);
  assert.ok(Math.abs(brake.speed-1.5)<epsilon && Math.abs(brake.travelled-.0875)<epsilon);
  let attempts=0;
  const partial=mountedStep(rider,2,{bearing:0,remaining:3,budget:.2},.1,()=>++attempts===1);
  assert.equal(attempts,2);
  assert.ok(Math.abs(partial.travelled-.1)<epsilon && partial.speed===0);
  const refused=mountedStep(rider,2,{bearing:Math.PI/2,remaining:3,budget:.1},.05,()=>false);
  assert.equal(refused.travelled,0);
  assert.equal(refused.speed,0);
  assert.equal(refused.heading,rider.heading);
  console.log(JSON.stringify({name:'direct',cap,brake,partial,refused}));
}

function overtake(engine,start) {
  const game=match(engine,false);
  const riders=lot(engine,game,'cavalry',{x:0,z:start,count:5,hold:false,formation:'line'});
  const infantry=lot(engine,game,'soldier',{x:0,z:34,count:20,hold:false,formation:'line'});
  assert.ok(engine.rallySquads(game,0,[riders.id],0,9));
  assert.ok(engine.rallySquads(game,0,[infantry.id],0,17));
  let pass,near,settled,firstHalfSecond,slowest=Infinity,before=[riders.z,infantry.z];
  const state={seed};
  const frames=[];
  engine.setProbe?.(createObserver(riders.ids,frame=>frames.push(frame)));
  for (let i=0;i<500;i++) {
    seededStep(engine,game,state);
    const time=(i+1)*dt;
    if (Math.abs(riders.z-infantry.z)<4) near??=time;
    if (riders.z<infantry.z) pass??={time,infantryZ:infantry.z};
    if (Math.abs(riders.z-9)<.2 && Math.abs(infantry.z-17)<.2 && riders.cohesive && infantry.cohesive) settled??=time;
    if (i%10!==9) continue;
    const progress=[before[0]-riders.z,before[1]-infantry.z];
    firstHalfSecond??=progress;
    if (Math.abs(riders.z-infantry.z)<4 && infantry.z>20) slowest=Math.min(slowest,...progress);
    before=[riders.z,infantry.z];
  }
  engine.setProbe?.(undefined);
  assert.ok(slowest>.4 && Number.isFinite(slowest) && settled && pass);
  assert.ok(Math.abs(riders.z-9)<.2 && Math.abs(infantry.z-17)<.2 && riders.cohesive && infantry.cohesive);
  return {start,firstHalfSecond,near,pass,slowest,settled,historicalAssertion:pass.infantryZ>20,
    passageTiming:passageTiming(frames,0)};
}

async function compareOvertakes() {
  const historical='dfb8f366964b8528161bcd5737b02eef9ee5752d';
  const reference=await loadHistoricalEngine(name=>execFileSync('git',['show',`${historical}:dist/${name}`],{encoding:'utf8'}));
  for (const [version,engine] of [[historical,reference],['worktree',await loadProbeEngine()]]) {
    for (const start of [49,45]) {
      const result=overtake(engine,start);
      if (version===historical || start===45) assert.ok(result.historicalAssertion);
      console.log(JSON.stringify({version,...result}));
    }
  }
}

const [option]=process.argv.slice(2);
if (option==='--overtakes') await compareOvertakes();
else {
  const name=option?.replace(/^--trace=/,'');
  if (name) assert.ok(Object.hasOwn(fixtures,name),`Scène inconnue : ${name}`);
  const engine=await loadProbeEngine();
  for (const scene of name ? [name] : Object.keys(fixtures)) {
    await characterize(engine,scene,{trace:option?.startsWith('--trace=')});
  }
  if (!name) {
    directCalls();
    await compareOvertakes();
  }
}
