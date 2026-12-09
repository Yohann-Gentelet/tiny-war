import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const dist=new URL('../dist/',import.meta.url);
const source=async name=>(await readFile(new URL(name,dist),'utf8')).replaceAll('\r\n','\n');
const asModule=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');

function patch(code,before,after) {
  assert.equal(code.split(before).length,2,`Point de sonde déplacé ou ambigu : ${before}`);
  return code.replace(before,()=>after);
}

function instrumentMotion(code) {
  for (const [before,after] of [
    ['mountedStep(unit,speed,intent,dt,fits)', 'mountedStep(unit,speed,intent,dt,fits,observe)'],
    ['    heading=nextHeading;', `    const allowed=length<=1e-9 || fits({x,z},next);
    observe?.({dt:h,distance,wanted,desired,length,from:{x,z,heading},to:{...next,heading:nextHeading},allowed});
    heading=nextHeading;`],
    ['if (length>1e-9 && !fits({x,z},next))', 'if (!allowed)']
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
    ['        if (u.type===\'cavalry\') {\n          const restingTurn',`        probe?.unit(u,'rankDrive',{slot,steering});
        if (u.type==='cavalry') {
          const restingTurn`],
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
    [`    const fits=(from,to)=>passageFits(s,from,to,cavalry.radius) && swept.every(other=>
      !pathsCollide({...from,type:'cavalry'},to,other,other));
    moves.set(u,mountedStep(u,speed,goal,dt,fits));`,
      `    const fits=(from,to)=>{
      const terrain=passageFits(s,from,to,cavalry.radius);
      const blocker=terrain && swept.find(other=>pathsCollide({...from,type:'cavalry'},to,other,other));
      if (!terrain || blocker) probe?.unit(u,'arcRefusal',terrain ? {sweep:blocker.id} : 'terrain');
      return terrain && !blocker;
    };
    const capture=probe?.tracks(u.id);
    if (capture) probe.unit(u,'intent',{...goal,speed,kind:!intent ? 'brake' : intent.x===u.x && intent.z===u.z ? 'heading' : 'drive'});
    const proposal=mountedStep(u,speed,goal,dt,fits,capture ? substep=>probe.substep(u,substep) : undefined);
    if (capture) probe.unit(u,'proposal',{...proposal});
    moves.set(u,proposal);`],
    ['      blocked.add(group);',`      probe?.group(group.squad.id,{reason:'relative-rank',unit:unit.id,other:other.id});
      blocked.add(group);`],
    ['      position.accepted=accepted;',`      probe?.unit(unit,'accepted',accepted ? point(position) : point(unit));
      if (!accepted) probe?.unit(unit,'refusal',unit.stagger>0 ? 'stagger' : 'relative-rank');
      position.accepted=accepted;`],
    ['  for (const unit of units) keepOnGround(unit,barricades);','  for (const unit of units) projectGround(unit,barricades);'],
    ['    for (const unit of candidates) keepOnGround(unit,barricades);','    for (const unit of candidates) projectGround(unit,barricades);'],
    ['          unit.x+=dx*correction*share;',`          probe?.correction(unit,'contact',dx*correction*share,dz*correction*share,other.id);
          probe?.correction(other,'contact',-dx*correction*(1-share),-dz*correction*(1-share),unit.id);
          unit.x+=dx*correction*share;`],
    ['    if (!member?.group.merging && !member?.group.passageTargets && !member?.group.linkTarget',
      `    if (probe?.tracks(unit.id)) probe.unit(unit,'retained',{
      speed:mountedSpeed.get(unit)??0,travelled:moves.get(unit)?.accepted ? moves.get(unit).travelled : 0,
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
function projectGround(unit,barricades) {
  const {x,z}=unit;
  keepOnGround(unit,barricades);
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
