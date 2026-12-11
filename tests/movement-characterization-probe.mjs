import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {angleDifference} from '../dist/mounted-motion.js';

const dist=new URL('../dist/',import.meta.url);
const source=async name=>(await readFile(new URL(name,dist),'utf8')).replaceAll('\r\n','\n');
const asModule=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');

function patch(code,before,after) {
  assert.equal(code.split(before).length,2,`Point de sonde déplacé ou ambigu : ${before}`);
  return code.replace(before,()=>after);
}

function instrumentMotion(code) {
  for (const [before,after] of [
    ['mountedStep(unit,speed,intent,dt,fits,path)', 'mountedStep(unit,speed,intent,dt,fits,path,observe)'],
    ['      pivot+=delta;', `      pivot+=delta;
      observe?.({dt:h,distance,wanted,desired:0,speed,nextSpeed:0,length:0,from,to:{x,z,heading},allowed:true,pivot:delta});`],
    ['if (!allowed)', `observe?.({dt:h,distance,wanted,desired,speed,nextSpeed,length,from,to:next,allowed});
    if (!allowed)`]
  ]) code=patch(code,before,after);
  return code;
}

function instrumentPassages(code) {
  for (const [before,after] of [
    ['    clearPassage(plan,mover,blocker);\n    mover.state.passageRetryAt',
      `    observe?.(mover.squad.id+':'+blocker.squad.id,'exit','detour-stalled');
    clearPassage(plan,mover,blocker);
    mover.state.passageRetryAt`],
    ['function followDetour(plan,mover,blocker,time) {','function followDetour(plan,mover,blocker,time,observe) {'],
    ['    if (plan.index===plan.stages.length-1) clearPassage(plan,mover,blocker);',
      `    if (plan.index===plan.stages.length-1) {
      observe?.(mover.squad.id+':'+blocker.squad.id,'exit','detour-completed');
      clearPassage(plan,mover,blocker);
    }`],
    ['        clearPassage(plan,mover,blocker);\n      } else if (group===mover)',
      `        options.observe?.(plan.mover.id+':'+plan.blocker.id,'exit','detour-invalidated');
        clearPassage(plan,mover,blocker);
      } else if (group===mover)`],
    ['} else if (group===mover) followDetour(plan,mover,blocker,game.time);',
      '} else if (group===mover) followDetour(plan,mover,blocker,game.time,options.observe);'],
    ['      followDetour(plan,mover,blocker,game.time);',
      `      options.observe?.(mover.squad.id+':'+blocker.squad.id,'enter','detour-eligible');
      followDetour(plan,mover,blocker,game.time,options.observe);`]
  ]) code=patch(code,before,after);
  const before=`    if (![mover,blocker].every(group=>group && !group.rigid && !group.state.passage && !group.converging)
      || (!mover.goal && !blocker.goal)
      || goalChanged(mover.goal,plan.goal) || goalChanged(blocker.goal,plan.blockerGoal)
      || mover.squad.slots!==plan.moverSlots || blocker.squad.slots!==plan.blockerSlots
      || mover.squad.angle!==plan.moverAngle || blocker.squad.angle!==plan.blockerAngle
      || !mayPass(mover) || !mayPass(blocker) || !followWeave(plan,mover,blocker,options)) crossings.delete(key);`;
  code=patch(code,before,`    const reason=![mover,blocker].every(group=>group && !group.rigid && !group.state.passage && !group.converging) ? 'ineligible-group'
      : !mover.goal && !blocker.goal ? 'no-goal'
      : goalChanged(mover.goal,plan.goal) || goalChanged(blocker.goal,plan.blockerGoal) ? 'goal'
      : mover.squad.slots!==plan.moverSlots || blocker.squad.slots!==plan.blockerSlots ? 'slots'
      : mover.squad.angle!==plan.moverAngle || blocker.squad.angle!==plan.blockerAngle ? 'angle'
      : !mayPass(mover) || !mayPass(blocker) ? 'mayPass'
      : !followWeave(plan,mover,blocker,options) ? 'outside-weave' : null;
    if (reason) {
      options.observe?.(key,'exit',reason);
      crossings.delete(key);
    }`);
  return patch(code,'if (followWeave(plan,mover,blocker,options)) crossings.set(key,plan);',`if (followWeave(plan,mover,blocker,options)) {
          crossings.set(key,plan);
          options.observe?.(key,'enter','weave-eligible');
        }`);
}

function instrumentColumn(code) {
  for (const [before,after] of [
    ['{fits,detour,radius}) {','{fits,detour,radius,observe}) {'],
    ['  const distance=Math.hypot(dx,dz);\n  if (!waypoint',`  const distance=Math.hypot(dx,dz);
  if (waypoint) observe?.('trace-detour',undefined,{x:waypoint[0],z:waypoint[1],distance});
  if (!waypoint`],
    ['      if (!fits({x:px,z:pz},next)) return;',`      if (!fits({x:px,z:pz},next)) {
        observe?.('arrival-terrain',i);
        return;
      }`],
    ['    if (!result) continue;',`    if (!result) {
      observe?.('row-spacing');
      continue;
    }`],
    ['    if (!result.targets.every(([x,z],i)=>fits({x:old[i][0],z:old[i][1]},{x,z}))) continue;',
      `    if (!result.targets.every(([x,z],i)=>fits({x:old[i][0],z:old[i][1]},{x,z}))) {
      observe?.('trace-terrain');
      continue;
    }`]
  ]) code=patch(code,before,after);
  return code;
}

function instrumentEngine(code) {
  const patches=[
    ['function fight(s,dt) {','function fight(s,dt) {\n  probe?.begin(s,dt);'],
    ['      rankPosition:(squad,i)=>{','      observe:probe?.crossing,\n      rankPosition:(squad,i)=>{'],
    ['  if (crowd) {\n    const steer=',`  const before=probe && {x:vx,z:vz};
  if (crowd) {
    const steer=`],
    ['    if (strength>.02 && (!waypoint || distance>.25)) {',`    probe?.unit(u,'steering',{x:steer.x,z:steer.z,strength});
    if (strength>.02 && (!waypoint || distance>.25)) {`],
    ['  if (vx*vx+vz*vz>timeTolerance**2) {',`  probe?.unit(u,'navigation',{target:point(target),waypoint,reach,distance,distanceLimit,travel,
    brakingDistance:Math.max(0,distance-(waypoint ? 0 : reach)),before,after:{x:vx,z:vz}});
  if (vx*vx+vz*vz>timeTolerance**2) {`],
    ['    const passageTarget=group?.passageTargets?.get(u.id);',`    const passageTarget=group?.passageTargets?.get(u.id);
    if (probe?.tracks(u.id)) probe.unit(u,'plan',readPlan(s,u,member,passageTarget));`],
    ['        const previous=group.previousRanks;',`        probe?.unit(u,'rankDrive',{slot,steering});
        const previous=group.previousRanks;`],
    ['{fits,detour,radius:stats.radius});',`{fits,detour,radius:stats.radius,
          observe:probe && ((reason,rank,detail)=>probe.group(squad.id,{reason,rank,detail}))});`],
    ['if (state.columnTrace?.slots!==squad.slots) state.columnTrace=columnPath(squad,members);',
      `if (state.columnTrace?.slots!==squad.slots) {
        probe?.group(squad.id,{reason:'trace-seed'});
        state.columnTrace=columnPath(squad,members);
      }`],
    ['    } else if (state.columnTrace && (group.converging || group.passageTargets)) {',
      `    } else if (state.columnTrace && (group.converging || group.passageTargets)) {
      probe?.group(squad.id,{reason:group.converging ? 'trace-converging' : 'trace-passage'});`],
    ['      interruptMomentum(u,membership);\n      moves.delete(u);',`      probe?.unit(u,'refusal','role-stops');
      interruptMomentum(u,membership);
      moves.delete(u);`],
    [`    const fits=(from,to)=>passageFits(s,from,to,cavalry.radius);
    moves.set(u,mountedStep(u,speed,goal,dt,fits,path));`,
      `    const fits=(from,to)=>{
      const terrain=passageFits(s,from,to,cavalry.radius);
      if (!terrain) probe?.unit(u,'arcRefusal','terrain');
      return terrain;
    };
    const capture=probe?.tracks(u.id);
    if (capture) probe.unit(u,'intent',{...goal,speed,kind:!intent ? 'brake' : goal.bearing===undefined ? 'heading' : 'drive'});
    const proposal=mountedStep(u,speed,goal,dt,fits,path,capture ? substep=>probe.substep(u,substep) : undefined);
    if (capture) probe.unit(u,'proposal',{...proposal});
    moves.set(u,proposal);`],
    ['    b.stopped=true;',`    probe?.unit(b.unit,'arcRefusal',{sweep:other.unit.id,acceptedTravel:b.from.travelled??0});
    b.stopped=true;`],
    ['      blocked.add(group);',`      probe?.group(group.squad.id,{reason:'relative-rank',unit:unit.id,other:other.id});
      blocked.add(group);`],
    [`    const accepted=!(unit.stagger>0) && !blockedRanks.has(membership.get(unit.id)?.group);`,
      `    const accepted=!(unit.stagger>0) && !blockedRanks.has(membership.get(unit.id)?.group);
    probe?.unit(unit,'accepted',accepted ? point(position) : point(unit));
    if (!accepted) probe?.unit(unit,'refusal',unit.stagger>0 ? 'stagger' : 'relative-rank');`],
    ['  for (const unit of units) keepOnGround(s,unit);','  for (const unit of units) projectGround(s,unit);'],
    ['    for (const {unit} of candidates) keepOnGround(s,unit);','    for (const {unit} of candidates) projectGround(s,unit);'],
    ['            Object.assign(unit,unitPush);',
      `            probe?.correction(unit,'contact',unitPush.x-unit.x,unitPush.z-unit.z,other.id);
            Object.assign(unit,unitPush);`],
    ['            Object.assign(other,otherPush);',
      `            probe?.correction(other,'contact',otherPush.x-other.x,otherPush.z-other.z,unit.id);
            Object.assign(other,otherPush);`],
    ['    if (!member?.group.merging && !member?.group.passageTargets && !member?.group.linkTarget',
      `    if (probe?.tracks(unit.id)) probe.unit(unit,'retained',{
      speed:mountedSpeed.get(unit)??0,travelled:moves.get(unit)?.retainedTravel??0,
      rider:readCharge(member?.group.state.charge?.riders.get(unit.id))});
    if (!member?.group.merging && !member?.group.passageTargets && !member?.group.linkTarget`],
    ['}\n\nfunction updateTowers(s,dt) {','  probe?.finish(s);\n}\n\nfunction updateTowers(s,dt) {']
  ];
  for (const [before,after] of patches) code=patch(code,before,after);
  return code+`
let probe;
export function setProbe(next) { probe=next; }
export function privateMovement(s) {
  return JSON.stringify({speed:s.units.map(u=>mountedSpeed.get(u)??0),groups:s.squads.map(squad=>{
    const state=squadRuntime.get(squad);
    const action=state?.charge;
    return [state?.physicalAngle,state?.turning,state?.columnTrace,state?.columnTargets,
      state?.passage?.index,action && [...action.riders],action?.best,action?.closeAt,[...state?.contactSince??[]]];
  })});
}
function point(p) { return p && {x:p.x,z:p.z}; }
function readCharge(rider) { return rider && {...rider}; }
function projectGround(s,unit) {
  const {x,z}=unit;
  keepOnGround(s,unit);
  if (probe && (x!==unit.x || z!==unit.z)) probe.correction(unit,'terrain',unit.x-x,unit.z-z);
}
function readPlan(s,u,member,passageTarget) {
  const group=member?.group, state=group?.state, squad=group?.squad;
  const rank=squad?.slots && member.i;
  const slot=rank==null ? null : orderedSlot(squad,rank);
  const nominal=rank==null ? null : rotateSlot(squad.slots[rank],state.physicalAngle??squad.angle);
  return {order:u.order,destination:u.destination,goal:point(orderPosition(s,u)),steps:s.rallyRoutes?.[rallySquadKey(u)],
    anchor:point(squad),angle:squad?.angle,physicalAngle:state?.physicalAngle,turning:state?.turning,
    rank,nominal:nominal && [squad.x+nominal[0],squad.z+nominal[1]],slot,offset:point(group?.weaveOffsets?.get(u.id)),
    passageTarget:point(passageTarget),recovery:Boolean(passageTarget && group.passageTargets===state.passageRecovery),
    detour:state?.passage && {mover:state.passage.mover.id,blocker:state.passage.blocker.id,stage:state.passage.index},
    crossings:group?.crossings && [...group.crossings.keys()],localCrossing:group?.localCrossing,
    inRank:slot && inRank(squad,rank,u),rigid:group?.rigid,contact:state?.contacts?.has(u.id),
    charge:squad?.chargePhase,rider:readCharge(state?.charge?.riders.get(u.id)),
    reforming:squad?.reforming,formation:squad?.formation,
    trace:state?.columnTrace && {head:state.columnTrace.head,count:state.columnTrace.count,done:state.columnTrace.done}};
}
`;
}

export async function loadProbeEngine() {
  const modules=new Map(await Promise.all([
    ['mounted-motion.js',instrumentMotion],['column-path.js',instrumentColumn],['allied-passage.js',instrumentPassages]
  ].map(async ([name,instrument])=>{
    const code=instrument(await source(name));
    return [name,asModule(resolveImports(code))];
  })));
  return import(asModule(resolveImports(instrumentEngine(await source('game.js')),modules)));
}

export function loadHistoricalEngine(read) {
  const modules=new Map();
  for (const name of ['formations.js','allied-passage.js','specializations.js']) {
    modules.set(name,asModule(resolveImports(read(name),modules,false)));
  }
  return import(asModule(resolveImports(read('game.js'),modules,false)));
}

function resolveImports(code,modules=new Map(),allowLocal=true) {
  return code.replace(/from '\.\/([^'?]+)([^']*)'/g,(_,name,query)=>{
    assert.ok(allowLocal || modules.has(name),`Dépendance historique non chargée : ${name}`);
    return `from '${modules.get(name)??new URL(name+query,dist).href}'`;
  });
}

export function createObserver(ids,onTick) {
  const pose=({x,z,heading,order,hold,stagger,hp})=>({x,z,heading,order,hold,stagger,hp});
  const tracked=new Set(ids);
  let frame,rows;
  return {
    tracks:id=>tracked.has(id),
    begin(game,dt) {
      rows=new Map(game.units.filter(u=>tracked.has(u.id)).map(u=>[u.id,
        {id:u.id,squad:u.squad,start:pose(u),substeps:[],contact:{x:0,z:0},terrain:{x:0,z:0},neighbors:[]}]));
      frame={time:game.time,dt,passages:[],groups:[]};
    },
    unit(unit,key,value) {
      const row=rows.get(unit.id);
      if (row) row[key]=value;
    },
    substep(unit,substep) { rows.get(unit.id).substeps.push(substep); },
    correction(unit,kind,x,z,other) {
      const row=rows.get(unit.id);
      if (!row) return;
      row[kind].x+=x;
      row[kind].z+=z;
      if (other!==undefined && !row.neighbors.includes(other)) row.neighbors.push(other);
    },
    crossing(pair,event,reason) { frame.passages.push({pair,event,reason}); },
    group(id,event) { frame.groups.push({id,...event}); },
    finish(game) {
      const squads=new Map(game.squads.map(squad=>[squad.id,squad]));
      for (const unit of game.units) {
        const row=rows.get(unit.id);
        if (!row) continue;
        row.final=pose(unit);
        const squad=squads.get(unit.squad);
        row.finalReforming=squad?.reforming;
        row.finalCharge=squad?.chargePhase;
        const accepted={x:(row.accepted??row.start).x-row.start.x,z:(row.accepted??row.start).z-row.start.z};
        const physical={x:unit.x-row.start.x,z:unit.z-row.start.z};
        row.acceptedDisplacement=accepted;
        const arc=row.refusal ? 0 : row.arcRefusal?.acceptedTravel??row.proposal?.travelled??0;
        if (row.intent?.kind==='drive') {
          const guided=row.navigation.after;
          assert.ok(Math.abs(row.intent.localStep*Math.sin(row.intent.bearing)-guided.x)<1e-8);
          assert.ok(Math.abs(row.intent.localStep*Math.cos(row.intent.bearing)-guided.z)<1e-8);
          assert.equal(row.intent.remaining,row.navigation.brakingDistance);
        }
        if (row.intent?.kind==='heading' && row.intent.speed===0) {
          assert.equal(row.retained.speed,0);
          assert.equal(row.retained.travelled,0);
        }
        for (const {from,to,length,speed,nextSpeed,allowed,pivot=0} of row.substeps) {
          if (!allowed) continue;
          const radius=Math.max(.7,Math.max(speed,nextSpeed)**2/6);
          assert.ok(Math.abs(angleDifference(to.heading,from.heading+pivot))<=length/radius+1e-8);
          assert.ok(Math.hypot(to.x-from.x,to.z-from.z)<=length+1e-8);
        }
        if (row.intent?.kind!=='heading' && !row.refusal && !row.arcRefusal && !row.neighbors.length
          && row.terrain.x===0 && row.terrain.z===0) {
          for (const [i,segment] of row.substeps.entries()) {
            const exit=row.substeps[i+1]?.speed??row.retained.speed;
            assert.ok(exit>=segment.speed-10*segment.dt-1e-8 && exit<=segment.speed+7*segment.dt+1e-8,
              `Vitesse transmise ${segment.speed} → ${exit} à ${frame.time}, unité ${unit.id}, sous-pas ${i+1}`);
          }
        }
        assert.ok(row.retained.speed>=0 && row.retained.speed<=(row.proposal?.speed??0)+1e-8);
        assert.ok(row.retained.travelled>=0 && row.retained.travelled<=arc+1e-8);
        const residual={x:physical.x-accepted.x-row.contact.x-row.terrain.x,
          z:physical.z-accepted.z-row.contact.z-row.terrain.z};
        assert.ok(Math.hypot(residual.x,residual.z)<1e-8,`Bilan vectoriel ${frame.time}, unité ${unit.id}`);
      }
      onTick({...frame,units:[...rows.values()]});
    }
  };
}
