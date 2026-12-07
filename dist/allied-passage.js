import {assignSlots, formationSlots} from './formations.js?v=squad-wheel4';

const searchAt=new WeakMap();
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
    length,dx,dz,
    local({x,z}) {
      return {x:(x-originX)*dz-(z-originZ)*dx,z:(x-originX)*dx+(z-originZ)*dz};
    },
    world(x,z) {
      return {x:originX+x*dz+z*dx,z:originZ-x*dx+z*dz};
    }
  };
}

function bounds(members,project,margin=0) {
  const result={left:Infinity,right:-Infinity,near:Infinity,far:-Infinity};
  for (const member of members) {
    if (!member) continue;
    const {x,z}=project(member);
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

const identity=point=>point;
const originOf=group=>group.squad.slots ? group.squad : group.center;
const living=group=>group.members.filter(Boolean);
const isCrowd=group=>!group.rigid && group.squad.formation==='free';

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

function weaveRanks(group,route,pitch,phase,direction,origin,fits) {
  const members=living(group).map(unit=>({...route.local(unit),id:unit.id}));
  const {left,right,near,far}=bounds(members,identity);
  const columns=Math.min(members.length,Math.max(1,Math.round((right-left)/pitch)+1));
  const rows=Math.ceil(members.length/columns);
  const center=(left+right)/2, z=(near+far)/2;
  const first=phase+Math.round((center-(columns-1)*pitch/2-phase)/pitch)*pitch;
  const slots=members.map((_,i)=>[
    (i%columns)*pitch,
    (Math.floor(i/columns)-(rows-1)/2)*(2*group.radius+.14)
  ]);
  if (slots.some(([sx,sz])=>!fits(route.world(first+sx,z+sz),route.world(first+sx,origin+sz),group.radius))) return null;
  const ranked=assignSlots(members,slots,{x:first,z});
  const home=new Map(members.map(unit=>[unit.id,unit]));
  const tracks=new Map(ranked.map((id,i)=>[id,{x:first+slots[i][0],z:z+slots[i][1]}]));
  const start=route.local(group.center).z;
  const limit=direction ? (route.local(group.goal).z-start)*direction : 0;
  return {home,tracks,direction,progress:0,start,limit};
}

function startWeave(mover,blocker,route,body,barrier,fits) {
  const pitch=2*((mover.radius+blocker.radius)*WEAVE_CONTACT+.14);
  const blockerCenter=route.local(blocker.center).z;
  const direction=blocker.goal ? Math.sign(route.local(blocker.goal).z-blockerCenter) : 0;
  const blockerRoute=isCrowd(blocker) && blocker.goal ? frame(blocker.center,blocker.goal) : null;
  if (blocker.goal && !direction && !blockerRoute) return null;
  for (const phase of [-pitch/4,pitch/4]) {
    const first=isCrowd(mover) ? null : weaveRanks(mover,route,pitch,phase,1,barrier.far-body.near+GAP,fits);
    const second=isCrowd(blocker) ? null : weaveRanks(blocker,route,pitch,-phase,direction,direction ? 0 : blockerCenter,fits);
    if ((first || isCrowd(mover)) && (second || isCrowd(blocker))) return {route,first,second,blockerRoute};
  }
  return null;
}

function weaveTargets(group,ranks,other,route,dt) {
  if (ranks.direction) {
    // Let each unit keep walking. Cap the distance of its moving ranks from the actual group.
    const traveled=(route.local(group.center).z-ranks.start)*ranks.direction;
    ranks.progress=Math.min(ranks.limit,ranks.progress+group.speed*dt,Math.max(ranks.progress,traveled+.55));
  }
  const targets=new Map();
  const advance=ranks.progress*ranks.direction;
  for (const member of group.members) {
    const home=member && ranks.home.get(member.id);
    if (!home) continue;
    const track=ranks.tracks.get(member.id);
    // Each row sidesteps as the opposing ranks approach it, and returns after the ranks pass.
    const z=home.z+advance;
    const sideGap=2*Math.max(other.left-home.x,home.x-other.right,0);
    const gap=Math.max(other.near-z,z-other.far,sideGap)-(ranks.direction ? 0 : .5);
    const proximity=Math.min(1,Math.max(0,(WEAVE_RANGE-gap)/(WEAVE_RANGE-WEAVE_CLEARANCE)));
    const blend=proximity*proximity*(3-2*proximity);
    targets.set(member.id,route.world(home.x+(track.x-home.x)*blend,z+(track.z-home.z)*blend));
  }
  return targets;
}

function startPassage(mover,blocker,route,body,barrier,{fits,rankPosition},fixed,mayWait,time) {
  const to=barrier.far-body.near+GAP;
  // A destination amid occupied ranks is not a through route.
  if (route.length<=to-.5) return null;
  const stationary=!blocker.goal;
  const fitsLane=(from,to,radius)=>fits(from,to,radius,fixed);
  if (!mover.rigid && !blocker.rigid && mayWait && (mover.state.weaveRetryAt??0)<=time) {
    const weave=startWeave(mover,blocker,route,body,barrier,fitsLane);
    if (weave) return {mover:mover.squad,blocker:blocker.squad,goal:mover.goal,blockerGoal:blocker.goal,weave,
      recovery:stationary && blocker.squad.slots ? recoveryPositions(blocker,rankPosition,fits) : undefined};
  }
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
  if (blocker?.state.passage!==plan) return;
  delete blocker.state.passage;
  if (plan.recovery && !blocker.goal) {
    blocker.state.passageRecovery=plan.recovery;
  }
}

function followWeave(plan,mover,blocker,time,dt) {
  const {route,first,second,blockerRoute}=plan.weave;
  const forward=bounds(mover.members,route.local,mover.radius);
  const other=bounds(blocker.members,route.local,blocker.radius);
  const progress=route.local(mover.center).z;
  if (forward.near>other.far+WEAVE_RANGE || progress>=route.length-.35) {
    clearPassage(plan,mover,blocker);
    return;
  }
  if (progress>(plan.lastAdvance??-Infinity)+.10) {
    plan.lastAdvance=progress;
    plan.progressAt=time;
  } else if (time-plan.progressAt>STALL_TIME) {
    clearPassage(plan,mover,blocker);
    mover.state.weaveRetryAt=time+STALL_TIME;
    return;
  }
  mover.weave=blocker.weave=plan;
  mover.passageMoving=true;
  if (first) mover.passageTargets=weaveTargets(mover,first,other,route,dt);
  else mover.crowdCrossing={ally:blocker.squad.id,route,direction:1};
  blocker.passageMoving=Boolean(blocker.goal);
  if (second) blocker.passageTargets=weaveTargets(blocker,second,forward,route,dt);
  else blocker.crowdCrossing={ally:mover.squad.id,route:blockerRoute??route,direction:blockerRoute ? 1 : -1};
}

function followPassage(plan,mover,blocker,time,dt) {
  if (plan.weave) return followWeave(plan,mover,blocker,time,dt);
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

// Plans are transient and authoritative. Only unit positions and ordinary ranks enter snapshots.
export function updateAlliedPassages(game,groups,bySquad,dt,options) {
  const {mayPass}=options;
  for (const group of groups) {
    const plan=group.state.passage;
    if (plan) {
      const mover=bySquad.get(plan.mover.id), blocker=bySquad.get(plan.blocker.id);
      if (!mover || !blocker || mover.state.passage!==plan || blocker.state.passage!==plan
        || !mover.goal || Math.hypot(mover.goal.x-plan.goal.x,mover.goal.z-plan.goal.z)>1.5
        || !mayPass(mover) || ((plan.waiting || plan.weave) && !mayPass(blocker))
        || (plan.weave && (mover.rigid || blocker.rigid || Boolean(blocker.goal)!==Boolean(plan.blockerGoal)
          || (blocker.goal && Math.hypot(blocker.goal.x-plan.blockerGoal.x,blocker.goal.z-plan.blockerGoal.z)>1.5)))
        || (!plan.weave && !plan.waiting && Math.hypot(blocker.center.x-plan.blockerCenter.x,blocker.center.z-plan.blockerCenter.z)>1.25)) {
        clearPassage(plan,mover,blocker);
      } else if (group===mover) followPassage(plan,mover,blocker,game.time,dt);
    }
  }
  for (const group of groups) {
    const recovery=group.state.passageRecovery;
    if (!recovery) continue;
    if (group.goal) delete group.state.passageRecovery;
    else if (!group.state.passage && !group.passageTargets) {
      if (distanceToTargets(group,recovery)<=RECOVERED) delete group.state.passageRecovery;
      else if (!group.rigid && mayPass(group)) group.passageTargets=recovery;
    }
  }
  if (game.time+1e-8<(searchAt.get(game)??0)) return;
  searchAt.set(game,game.time+SEARCH_INTERVAL);

  const available=groups.filter(group=>!group.state.passage && !group.merging && !group.converging
    && (!group.passageTargets || group.passageTargets===group.state.passageRecovery));
  if (available.length<2) return;
  for (const group of available) group.bounds=bounds(group.members,identity,group.radius);
  for (const mover of available) {
    if (!mover.goal || mover.state.passage || (mover.state.passageRetryAt??0)>game.time) continue;
    const route=frame(originOf(mover),mover.goal);
    if (!route) continue;
    const b=mover.bounds;
    const corridor={left:b.left-LOOK_AHEAD,right:b.right+LOOK_AHEAD,near:b.near-LOOK_AHEAD,far:b.far+LOOK_AHEAD};
    const body=bounds(mover.members,route.local,mover.radius);
    const candidates=[];
    for (const blocker of available) {
      if (blocker===mover || blocker.squad.team!==mover.squad.team || blocker.state.passage
        || !overlaps(corridor,blocker.bounds)) continue;
      const barrier=bounds(blocker.members,route.local,blocker.radius);
      const gap=barrier.near-body.far;
      if (gap>LOOK_AHEAD || barrier.far<=.4 || barrier.left>=body.right || barrier.right<=body.left
        || (blocker.goal && route.local(blocker.goal).z>route.local(blocker.center).z+2 && mover.speed<=blocker.speed+.05)
        || !mayPass(mover)) continue;
      candidates.push({blocker,barrier,gap});
    }
    candidates.sort((a,b)=>a.gap-b.gap);
    for (const {blocker,barrier} of candidates) {
      const mayWait=mayPass(blocker);
      // An unformed crowd can yield to intact ranks through local steering.
      if ((mover.rigid && isCrowd(blocker) && mayWait) || (isCrowd(mover) && blocker.rigid)) continue;
      const fixed=available.filter(ally=>ally!==mover && ally!==blocker && ally.squad.team===mover.squad.team
        && !ally.goal && (ally.rigid || ally.squad.engaged)).map(ally=>ally.bounds);
      const plan=startPassage(mover,blocker,route,body,barrier,options,fixed,mayWait,game.time);
      if (!plan) continue;
      mover.state.passage=blocker.state.passage=plan;
      followPassage(plan,mover,blocker,game.time,dt);
      break;
    }
  }
}
