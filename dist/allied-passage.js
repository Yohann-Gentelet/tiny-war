import {assignSlots, formationSlots, isCrowdFormation} from './formations.js?v=battering-ram1';

const searchAt=new WeakMap();
const softPassages=new WeakMap();
const SEARCH_INTERVAL=.25;
const LOOK_AHEAD=3;
const GAP=.35;
const ARRIVAL=.16;
const RECOVERED=.025;
const STALL_TIME=2.5;
const WEAVE_RANGE=4;
const WEAVE_CLEARANCE=1.4;
export const WEAVE_CONTACT=.88;

function frame({x:originX,z:originZ},goal) {
  const length=Math.hypot(goal.x-originX,goal.z-originZ);
  if (length<.5) return null;
  const dx=(goal.x-originX)/length, dz=(goal.z-originZ)/length;
  return {
    x:originX,z:originZ,length,dx,dz,
    local({x,z}) {
      return {x:(x-originX)*dz-(z-originZ)*dx,z:(x-originX)*dx+(z-originZ)*dz};
    },
    world(x,z) {
      return {x:originX+x*dz+z*dx,z:originZ-x*dx+z*dz};
    }
  };
}

// With a route, members are measured in its local frame as route.local does.
function bounds(members,route,margin=0) {
  const result={left:Infinity,right:-Infinity,near:Infinity,far:-Infinity};
  for (const member of members) {
    if (!member) continue;
    let {x,z}=member;
    if (route) {
      const fromX=x-route.x, fromZ=z-route.z;
      x=fromX*route.dz-fromZ*route.dx;
      z=fromX*route.dx+fromZ*route.dz;
    }
    result.left=Math.min(result.left,x-margin);
    result.right=Math.max(result.right,x+margin);
    result.near=Math.min(result.near,z-margin);
    result.far=Math.max(result.far,z+margin);
  }
  return result;
}

function overlaps(a,b) {
  return a.left<b.right && a.right>b.left && a.near<b.far && a.far>b.near;
}

const originOf=group=>group.squad.slots ? group.squad : group.center;
const living=group=>group.members.filter(Boolean);
const isCrowd=group=>!group.rigid && !group.squad.slots && isCrowdFormation(group.squad.formation);

function distanceToTargets(group,targets) {
  let distance=0;
  for (const unit of group.members) {
    const point=unit && targets?.get(unit.id);
    if (point) distance=Math.max(distance,Math.hypot(unit.x-point.x,unit.z-point.z));
  }
  return distance;
}

function translate(points,route,x,z) {
  return new Map(points.map(point=>[point.id,route.world(point.x+x,point.z+z)]));
}

function originalSlots(group,route,rankPosition) {
  const center=route.local(originOf(group));
  return group.members.flatMap((unit,i)=>{
    if (!unit) return [];
    const point=route.local(group.squad.slots ? rankPosition(group.squad,i) : unit);
    return [{id:unit.id,x:point.x-center.x,z:point.z-center.z}];
  });
}

function lanes(members,radius,clearance,route,left,right,from,to,fits) {
  const sorted=members.map(unit=>({...route.local(unit),id:unit.id})).sort((a,b)=>a.x-b.x || a.id-b.id);
  const middle=Math.ceil(sorted.length/2);
  const allLeft=[sorted,[]], allRight=[[],sorted];
  const nearest=sorted[middle-1].x<=(left+right)/2 ? [allLeft,allRight] : [allRight,allLeft];
  const layouts=sorted.length>1 ? [[sorted.slice(0,middle),sorted.slice(middle)],...nearest] : nearest;
  // Keep the wings on their original sides. Near the edge, try the available flank alone.
  for (const wings of layouts) {
    const entry=new Map(), exit=new Map();
    let valid=true;
    for (const [i,wing] of wings.entries()) {
      if (!wing.length) continue;
      const slots=formationSlots('free',wing.length,radius,0);
      const xs=slots.map(slot=>slot[0]);
      const x=i===0 ? left-clearance-Math.max(...xs) : right+clearance-Math.min(...xs);
      if (slots.some(([sx,sz])=>!fits(route.world(x+sx,from+sz),route.world(x+sx,to+sz),radius))) {
        valid=false;
        break;
      }
      const ids=assignSlots(wing,slots,{x,z:from});
      for (const [j,[sx,sz]] of slots.entries()) {
        entry.set(ids[j],route.world(x+sx,from+sz));
        exit.set(ids[j],route.world(x+sx,to+sz));
      }
    }
    if (valid) return {entry,exit};
  }
  return null;
}

function rigidLanes(slots,route,body,barrier,from,to,radius,fits,fitsLane) {
  const sides=[barrier.left-body.right-GAP,barrier.right-body.left+GAP].sort((a,b)=>Math.abs(a)-Math.abs(b));
  for (const x of sides) {
    if (slots.every(slot=>{
      const start=route.world(slot.x,slot.z), entry=route.world(slot.x+x,slot.z+from);
      const exit=route.world(slot.x+x,slot.z+to), end=route.world(slot.x,slot.z+to);
      return fits(start,entry,radius) && fitsLane(entry,exit,radius) && fits(exit,end,radius);
    })) return {entry:translate(slots,route,x,from),exit:translate(slots,route,x,to)};
  }
  return null;
}

function restorePositions(group) {
  return new Map(living(group).map(({id,x,z})=>[id,{x,z}]));
}

function recoveryPositions(group,rankPosition,fits) {
  if (group.state.passageRecovery) return group.state.passageRecovery;
  const targets=new Map();
  for (const [i,unit] of group.members.entries()) {
    if (!unit) continue;
    const rank=rankPosition(group.squad,i);
    targets.set(unit.id,fits(rank,rank,group.radius) ? rank : {x:unit.x,z:unit.z});
  }
  return targets;
}

function weaveRanks(group,route,pitch,phase,finish,{fits,rankPosition}) {
  const members=group.members.flatMap((unit,i)=>unit
    ? [{...route.local(rankPosition(group.squad,i)),id:unit.id}] : []);
  const {left,right,near,far}=bounds(members);
  const columns=Math.min(members.length,Math.max(1,Math.round((right-left)/pitch)+1));
  const rows=Math.ceil(members.length/columns);
  const center=(left+right)/2, z=(near+far)/2;
  const first=phase+Math.round((center-(columns-1)*pitch/2-phase)/pitch)*pitch;
  const slots=members.map((_,i)=>[
    (i%columns)*pitch,
    (Math.floor(i/columns)-(rows-1)/2)*(2*group.radius+.14)
  ]);
  if (slots.some(([sx,sz])=>!fits(route.world(first+sx,z+sz),route.world(first+sx,z+sz+finish),group.radius))) return null;
  const ranked=assignSlots(members,slots,{x:first,z});
  const home=new Map(members.map(unit=>[unit.id,unit]));
  const tracks=new Map(ranked.map((id,i)=>[id,{x:first+slots[i][0],z:z+slots[i][1]}]));
  return {home,tracks};
}

function startWeave(mover,blocker,route,body,barrier,options) {
  const pitch=2*((mover.radius+blocker.radius)*WEAVE_CONTACT+.14);
  const blockerRoute=blocker.goal && frame(originOf(blocker),blocker.goal);
  let first, second;
  // Shared gaps work on parallel paths. At an angle, both groups steer on their own headings.
  if (!blockerRoute || Math.abs(route.dx*blockerRoute.dz-route.dz*blockerRoute.dx)<.18) {
    const finish=barrier.far-body.near+GAP;
    const direction=blockerRoute ? Math.sign(route.dx*blockerRoute.dx+route.dz*blockerRoute.dz) : 0;
    for (const phase of [-pitch/4,pitch/4]) {
      first=mover.squad.slots ? weaveRanks(mover,route,pitch,phase,finish,options) : undefined;
      second=blocker.squad.slots ? weaveRanks(blocker,route,pitch,-phase,finish*direction,options) : undefined;
      if ((!mover.squad.slots || first) && (!blocker.squad.slots || second)) break;
      first=second=undefined;
    }
  }
  return {
    mover:mover.squad,blocker:blocker.squad,
    goal:mover.goal,blockerGoal:blocker.goal,
    moverSlots:mover.squad.slots,blockerSlots:blocker.squad.slots,
    moverAngle:mover.squad.angle,blockerAngle:blocker.squad.angle,
    route,blockerRoute,first,second
  };
}

function weaveOffsets(group,ranks,other,route,rankPosition) {
  const offsets=group.weaveOffsets??=new Map(), {members}=group;
  for (let i=0;i<members.length;i++) {
    const member=members[i], home=member && ranks.home.get(member.id);
    if (!home) continue;
    const track=ranks.tracks.get(member.id);
    // Each row sidesteps as the opposing ranks approach it, and returns after the ranks pass.
    const {x,z}=route.local(rankPosition(group.squad,i));
    const sideGap=2*Math.max(other.left-x,x-other.right,0);
    const gap=Math.max(other.near-z,z-other.far,sideGap)-(group.goal ? 0 : .5);
    const proximity=Math.min(1,Math.max(0,(WEAVE_RANGE-gap)/(WEAVE_RANGE-WEAVE_CLEARANCE)));
    const blend=proximity*proximity*(3-2*proximity);
    if (blend<=(offsets.get(member.id)?.blend??0)) continue;
    const lateral=(track.x-home.x)*blend, depth=(track.z-home.z)*blend;
    offsets.set(member.id,{x:lateral*route.dz+depth*route.dx,z:depth*route.dz-lateral*route.dx,blend});
  }
}

function startDetour(mover,blocker,route,body,barrier,{fits,rankPosition},fixed,mayWait) {
  const to=barrier.far-body.near+GAP;
  // A destination amid occupied ranks is not a through route.
  if (route.length<=to-.5) return null;
  const fitsLane=(from,to,radius)=>fits(from,to,radius,fixed);
  if (isCrowd(mover)) return null;
  const slots=originalSlots(mover,route,rankPosition);
  const from=Math.min(0,barrier.near-body.far-GAP);
  const end=translate(slots,route,0,to);
  const flank=mover.rigid
    ? rigidLanes(slots,route,body,barrier,from,to,mover.radius,fits,fitsLane)
    : lanes(living(mover),mover.radius,mover.radius+GAP,route,barrier.left,barrier.right,from,to,fitsLane);
  if (!flank || slots.some(slot=>{
    const target=end.get(slot.id);
    return !fits(target,target,mover.radius);
  })) return null;
  const stages=[flank.entry,flank.exit,end], waiting=mayWait && !isCrowd(blocker) ? restorePositions(blocker) : undefined;
  return {mover:mover.squad,blocker:blocker.squad,goal:mover.goal,stages,waiting,
    blockerCenter:blocker.center,index:0,best:Infinity};
}

function clearPassage(plan,mover,blocker) {
  if (mover?.state.passage===plan) delete mover.state.passage;
  if (blocker?.state.passage===plan) delete blocker.state.passage;
}

function followWeave(plan,mover,blocker,{rankPosition,fits}) {
  const {route,first,second,blockerRoute}=plan;
  const forward=bounds(mover.members,route,mover.radius);
  const other=bounds(blocker.members,route,blocker.radius);
  if (forward.near>other.far+WEAVE_RANGE || other.near>forward.far+WEAVE_RANGE
    || forward.left>other.right+WEAVE_RANGE || other.left>forward.right+WEAVE_RANGE) return false;
  for (const [group,ally,axis,direction,ranks,area,startedMoving] of [
    [mover,blocker,route,1,first,other,Boolean(plan.goal)],
    [blocker,mover,blockerRoute??route,blockerRoute ? 1 : -1,second,forward,Boolean(plan.blockerGoal)]
  ]) {
    (group.crossings??=new Map()).set(ally.squad.id,{axis,direction,local:!ranks});
    if (!ranks) group.localCrossing=true;
    if (ranks) weaveOffsets(group,ranks,area,route,rankPosition);
    if (!startedMoving && !group.goal && group.squad.slots && !group.state.passageRecovery) {
      group.state.passageRecovery=recoveryPositions(group,rankPosition,fits);
    }
  }
  return true;
}

function followDetour(plan,mover,blocker,time) {
  const targets=plan.stages[plan.index];
  const remaining=Math.max(distanceToTargets(mover,targets),distanceToTargets(blocker,plan.waiting));
  if (remaining<plan.best-.04) {
    plan.best=remaining;
    plan.progressAt=time;
  } else if (time-plan.progressAt>STALL_TIME) {
    clearPassage(plan,mover,blocker);
    mover.state.passageRetryAt=time+SEARCH_INTERVAL*2;
    return;
  }
  mover.passageMoving=true;
  mover.passageTargets=targets;
  blocker.passageTargets=plan.waiting;
  if (remaining<=ARRIVAL) {
    if (plan.index===plan.stages.length-1) clearPassage(plan,mover,blocker);
    else {
      plan.index++;
      plan.best=Infinity;
    }
  }
}

// Spread only the arc facing the crossing. Every ring opens along the same
// ray. The original ranks stay assigned and become the targets on closure.
function openCircle(ring,gate,{rankPosition,fits}) {
  const {squad}=ring, targets=new Map();
  for (const [i,unit] of ring.members.entries()) {
    if (!unit) continue;
    const rank=rankPosition(squad,i);
    const x=rank.x-squad.x, z=rank.z-squad.z;
    const angle=Math.atan2(x*gate.dz-z*gate.dx,x*gate.dx+z*gate.dz);
    const radius=Math.hypot(x,z);
    const span=Math.min(Math.PI/2,5/radius);
    if (Math.abs(angle)>=span) continue;
    const weight=1-Math.abs(angle)/span;
    const shift=weight*gate.width;
    const turn=angle+(angle<0 ? -1 : 1)*shift/(radius+shift);
    const side=(radius+shift)*Math.sin(turn), along=(radius+shift)*Math.cos(turn);
    const point={x:squad.x+along*gate.dx+side*gate.dz,z:squad.z+along*gate.dz-side*gate.dx};
    if (!fits(rank,point,ring.radius)) return false;
    targets.set(unit.id,point);
  }
  ring.passageTargets=targets;
  return true;
}

function circlePassages(game,groups,options) {
  for (const ring of groups) {
    const {squad,state}=ring;
    if (squad.formation!=='circle' || squad.ids.length<3 || ring.passageTargets || state.passage || ring.converging) {
      delete state.gate;
      continue;
    }
    const radii=squad.slots.map(([x,z])=>Math.hypot(x,z));
    const inner=Math.min(...radii), outer=Math.max(...radii);
    const distance=p=>Math.hypot(p.x-squad.x,p.z-squad.z);
    let active=false;
    for (const mover of groups) {
      if (mover===ring || mover.squad.team!==squad.team || !mover.goal || mover.state.passage
        || mover.passageTargets || mover.converging || mover.squad.formation==='circle') continue;
      const clearance=ring.radius+mover.radius;
      const entering=distance(mover.goal)<inner-clearance;
      // Only a departure from the interior may pause a marching Circle.
      // Its normal anchor resumes once the last ally is clear.
      if (ring.goal && entering) continue;
      const continuing=state.gate?.id===mover.squad.id && state.gate.slots===squad.slots
        && !goalChanged(mover.goal,state.gate.goal);
      const members=mover.members.filter(Boolean);
      if (!entering && !continuing && distance(mover.center)>=inner) continue;
      const remaining=Math.max(...members.map(unit=>entering
        ? distance(unit)-inner+clearance : outer+clearance-distance(unit)));
      if (remaining<=.01 || !members.some(unit=>distance(unit)<outer+clearance+LOOK_AHEAD)
        || !options.mayPass(ring) || !options.mayPass(mover)) continue;
      let gate=state.gate;
      if (!continuing) {
        const from=entering ? mover.center : mover.goal, length=distance(from);
        if (length<.01) continue;
        gate={id:mover.squad.id,goal:{...mover.goal},slots:squad.slots,width:clearance+.8,
          dx:(from.x-squad.x)/length,dz:(from.z-squad.z)/length,best:Infinity};
      }
      if (remaining<gate.best-.04) {
        gate.best=remaining;
        gate.progressAt=game.time;
      }
      // If the center is full, close and leave the original rally in charge.
      if (game.time-gate.progressAt>STALL_TIME) { active=true; continue; }
      if (!openCircle(ring,gate,options)) continue;
      state.gate=gate;
      active=true;
      mover.state.crossingCircle=true;
      mover.passageTargets=new Map();
      mover.passageMoving=true;
      for (const unit of members) {
        const x=unit.x-squad.x, z=unit.z-squad.z;
        const side=x*gate.dz-z*gate.dx, along=x*gate.dx+z*gate.dz;
        const approach=entering ? outer+clearance : inner-clearance;
        const align=Math.abs(side)>.65 && (entering ? along>outer : along<inner);
        const target=align ? {x:squad.x+approach*gate.dx,z:squad.z+approach*gate.dz} : mover.goal;
        mover.passageTargets.set(unit.id,target);
      }
      break;
    }
    if (!active) delete state.gate;
  }
}

// Plans are transient and authoritative. Only unit positions and ordinary ranks enter snapshots.
export function updateAlliedPassages(game,groups,bySquad,options) {
  const {mayPass}=options;
  circlePassages(game,groups,options);
  for (const group of groups) {
    const plan=group.state.passage;
    if (plan) {
      const mover=bySquad.get(plan.mover.id), blocker=bySquad.get(plan.blocker.id);
      if (!mover || !blocker || mover.state.passage!==plan || blocker.state.passage!==plan
        || !mover.goal || Math.hypot(mover.goal.x-plan.goal.x,mover.goal.z-plan.goal.z)>1.5
        || !mayPass(mover) || (plan.waiting && !mayPass(blocker))
        || (!plan.waiting && Math.hypot(blocker.center.x-plan.blockerCenter.x,blocker.center.z-plan.blockerCenter.z)>1.25)) {
        clearPassage(plan,mover,blocker);
      } else if (group===mover) followDetour(plan,mover,blocker,game.time);
    }
  }
  const crossings=softPassages.get(game)??new Map();
  softPassages.set(game,crossings);
  for (const [key,plan] of crossings) {
    const mover=bySquad.get(plan.mover.id), blocker=bySquad.get(plan.blocker.id);
    if (![mover,blocker].every(group=>group && !group.rigid && !group.state.passage && !group.converging)
      || (!mover.goal && !blocker.goal)
      || goalChanged(mover.goal,plan.goal) || goalChanged(blocker.goal,plan.blockerGoal)
      || mover.squad.slots!==plan.moverSlots || blocker.squad.slots!==plan.blockerSlots
      || mover.squad.angle!==plan.moverAngle || blocker.squad.angle!==plan.blockerAngle
      || !mayPass(mover) || !mayPass(blocker) || !followWeave(plan,mover,blocker,options)) crossings.delete(key);
  }
  if (game.time+1e-8>=(searchAt.get(game)??0)) {
    searchAt.set(game,game.time+SEARCH_INTERVAL);
    findPassages(game,groups,crossings,options);
  }
  for (const group of groups) {
    const recovery=group.state.passageRecovery;
    if (!recovery) continue;
    if (group.goal) delete group.state.passageRecovery;
    else if (!group.crossings && !group.state.passage && !group.passageTargets) {
      if (distanceToTargets(group,recovery)<=RECOVERED) delete group.state.passageRecovery;
      else if (!group.rigid && mayPass(group)) group.passageTargets=recovery;
    }
  }
}

function goalChanged(goal,previous) {
  return goal && (!previous || Math.hypot(goal.x-previous.x,goal.z-previous.z)>1.5);
}

function findPassages(game,groups,crossings,options) {
  const {mayPass}=options;
  const available=groups.filter(group=>!group.state.passage && !group.merging && !group.converging && !group.passageTargets);
  if (available.length<2) return;
  for (const group of available) group.bounds=bounds(group.members,null,group.radius);
  for (const mover of available) {
    if (!mover.goal || mover.state.passage || (mover.state.passageRetryAt??0)>game.time) continue;
    const route=frame(originOf(mover),mover.goal);
    if (!route) continue;
    const b=mover.bounds;
    const corridor={left:b.left-LOOK_AHEAD,right:b.right+LOOK_AHEAD,near:b.near-LOOK_AHEAD,far:b.far+LOOK_AHEAD};
    const body=bounds(mover.members,route,mover.radius);
    const candidates=[];
    for (const blocker of available) {
      if (blocker===mover || blocker.squad.team!==mover.squad.team || blocker.state.passage
        || !overlaps(corridor,blocker.bounds)) continue;
      const barrier=bounds(blocker.members,route,blocker.radius);
      const gap=barrier.near-body.far;
      if (gap>LOOK_AHEAD || barrier.far<=Math.max(.4,body.near) || barrier.left>=body.right || barrier.right<=body.left
        || (blocker.goal && route.local(blocker.goal).z>route.local(blocker.center).z+2 && mover.speed<=blocker.speed+.05)) continue;
      // The answer holds for the whole step, so a refused mover has no candidates.
      if (!mayPass(mover)) break;
      candidates.push({blocker,barrier,gap});
    }
    candidates.sort((a,b)=>a.gap-b.gap);
    for (const {blocker,barrier} of candidates) {
      const mayWait=mayPass(blocker);
      // An unformed crowd can yield to intact ranks through local steering.
      if ((mover.rigid && isCrowd(blocker) && mayWait) || (isCrowd(mover) && blocker.rigid)) continue;
      if (!mover.rigid && !blocker.rigid && mayWait) {
        const key=mover.squad.id<blocker.squad.id ? mover.squad.id+':'+blocker.squad.id : blocker.squad.id+':'+mover.squad.id;
        if (crossings.has(key)) continue;
        const plan=startWeave(mover,blocker,route,body,barrier,options);
        if (followWeave(plan,mover,blocker,options)) crossings.set(key,plan);
        continue;
      }
      const fixed=available.filter(ally=>ally!==mover && ally!==blocker && ally.squad.team===mover.squad.team
        && !ally.goal && (ally.rigid || ally.squad.engaged)).map(ally=>ally.bounds);
      const plan=startDetour(mover,blocker,route,body,barrier,options,fixed,mayWait);
      if (!plan) continue;
      mover.state.passage=blocker.state.passage=plan;
      followDetour(plan,mover,blocker,game.time);
      break;
    }
  }
}
