import {angleDifference} from './mounted-motion.js?v=movement2';

const pitch=.24;
const wrap=(i,n)=>(i%n+n)%n;
const center=points=>points.reduce((p,u)=>({x:p.x+u.x/points.length,z:p.z+u.z/points.length}),{x:0,z:0});

// Only the regularly spaced samples and the live tip are retained. Trials
// read the old ring plus a candidate tip; only accepted segments are appended.
export function columnPath(squad,members) {
  const sign=squad.team ? 1 : -1;
  const rows=[];
  let halfWidth=0;
  for (const [i,[x,z]] of squad.slots.entries()) {
    let row=rows.at(-1);
    if (!row || row.z!==z) rows.push(row={z,indices:[]});
    row.indices.push(i);
    halfWidth=Math.max(halfWidth,Math.abs(x));
  }
  const depth=sign*(rows[0].z-rows.at(-1).z);
  const capacity=Math.ceil((2*depth+4)/pitch)+4;
  const path={slots:squad.slots,rows,sign,depth,halfWidth,capacity,points:new Array(capacity),
    last:0,count:1,heading:(squad.team ? 0 : Math.PI)+(squad.angle??0)};
  for (const row of [...rows].reverse()) {
    const indices=row.indices.filter(i=>members[i]);
    if (!indices.length) continue;
    const point=center(indices.map(i=>members[i]));
    const offset=indices.reduce((total,i)=>total+squad.slots[i][0],0)/indices.length;
    point.x-=offset*Math.cos(path.heading)*sign;
    point.z+=offset*Math.sin(path.heading)*sign;
    if (!path.head) path.points[0]=path.head={...point,s:0};
    else append(path,point);
  }
  return path;
}

function append(path,to) {
  const from=path.head, dx=to.x-from.x, dz=to.z-from.z;
  const distance=Math.hypot(dx,dz);
  if (distance<1e-10) return;
  const end=from.s+distance;
  for (let s=path.points[path.last].s+pitch;s<=end;s+=pitch) {
    const t=(s-from.s)/distance;
    path.last=(path.last+1)%path.capacity;
    path.points[path.last]={x:from.x+t*dx,z:from.z+t*dz,s};
    path.count=Math.min(path.capacity,path.count+1);
  }
  path.head={...to,s:end};
}

function ranksAlong(path,tip,heading,radius) {
  let high=tip, low=path.head, cursor=0;
  function sample(s) {
    while ((low.s>s || high.s-low.s<1e-9) && cursor<path.count) {
      high=low;
      low=path.points[wrap(path.last-cursor++,path.capacity)];
    }
    const span=high.s-low.s;
    // At initialization the actual ranks may span less than their nominal depth.
    const t=span>1e-9 ? Math.min(1,(s-low.s)/span) : 0;
    return {x:low.x+t*(high.x-low.x),z:low.z+t*(high.z-low.z),
      angle:span>1e-9 ? Math.atan2(high.x-low.x,high.z-low.z) : heading};
  }
  const targets=[], centers=[];
  let setback=0, previousAngle=heading;
  for (const [r,row] of path.rows.entries()) {
    if (r) setback+=Math.abs(row.z-path.rows[r-1].z);
    let p=r ? sample(tip.s-setback) : {...tip,angle:heading};
    if (r && path.halfWidth) {
      // The inner file travels a shorter arc. Open longitudinal spacing in
      // the bend so consecutive ranks retain clearance on that side.
      setback+=path.halfWidth*Math.abs(angleDifference(p.angle,previousAngle));
      p=sample(tip.s-setback);
    }
    for (let extra=0;;extra++) {
      const nx=Math.cos(p.angle)*path.sign, nz=-Math.sin(p.angle)*path.sign;
      for (const i of row.indices) {
        const side=path.slots[i][0];
        targets[i]=[p.x+nx*side,p.z+nz*side];
      }
      if (!r || rowsClear(path.rows[r-1],row,targets,2*radius)) break;
      if (extra>=8) return;
      setback+=pitch;
      p=sample(tip.s-setback);
    }
    previousAngle=p.angle;
    centers.push(p);
  }
  const mid=(centers.length-1)/2, a=centers[Math.floor(mid)], b=centers[Math.ceil(mid)];
  return {targets,x:(a.x+b.x)/2,z:(a.z+b.z)/2};
}

function rowsClear(first,second,targets,diameter) {
  for (const i of first.indices) for (const j of second.indices) {
    const [x,z]=targets[i], [nextX,nextZ]=targets[j];
    if ((x-nextX)**2+(z-nextZ)**2<(diameter-1e-6)**2) return false;
  }
  return true;
}

export function advanceColumn(path,squad,members,goal,travel,{fits,detour,radius}) {
  const head=path.head;
  if (!head || travel<=0) return;
  if (!path.goal || goal.heading!==path.goal.heading || Math.hypot(goal.x-path.goal.x,goal.z-path.goal.z)>.1) {
    path.goal={...goal};
    const dx=goal.x-squad.x,dz=goal.z-squad.z;
    path.finalHeading=goal.heading??(Math.hypot(dx,dz)>.1 ? Math.atan2(dx,dz) : path.heading);
    path.arriving=false;
    path.done=false;
  }
  const offset=path.rows[0].z*path.sign, a=path.finalHeading;
  const end={x:goal.x+offset*Math.sin(a),z:goal.z+offset*Math.cos(a)};
  const waypoint=detour(head,end,radius+path.halfWidth);
  const dx=(waypoint?.[0]??end.x)-head.x,dz=(waypoint?.[1]??end.z)-head.z;
  const distance=Math.hypot(dx,dz);
  if (!waypoint && (path.arriving || distance<.12 || Math.hypot(squad.x-goal.x,squad.z-goal.z)<.2)) {
    // A very short final leg can leave the tail in the last bend.
    // Unwind to the nominal footprint at walking speed, including the anchor.
    const angle=a-(squad.team ? 0 : Math.PI), c=Math.cos(angle), s=Math.sin(angle);
    const old=path.targets??members.map(u=>[u.x,u.z]);
    const targets=[];
    let done=true;
    for (const [i,[x,z]] of path.slots.entries()) {
      const [px,pz]=old[i], dx=goal.x+c*x+s*z-px,dz=goal.z+c*z-s*x-pz;
      const t=Math.min(1,travel/(Math.hypot(dx,dz)||1));
      if (Math.hypot(dx,dz)>travel+1e-8) done=false;
      const next={x:px+t*dx,z:pz+t*dz};
      if (!fits({x:px,z:pz},next)) return;
      targets[i]=[next.x,next.z];
    }
    path.arriving=true;
    const t=Math.min(1,travel/(Math.hypot(goal.x-squad.x,goal.z-squad.z)||1));
    path.targets=targets;
    path.done=done && Math.hypot(goal.x-squad.x,goal.z-squad.z)<=travel+1e-8;
    return {x:squad.x+(goal.x-squad.x)*t,z:squad.z+(goal.z-squad.z)*t,targets,angle};
  }
  const desired=Math.atan2(dx,dz), length=Math.min(distance,travel,pitch);
  const maxTurn=length/Math.max(.85,path.halfWidth*2+radius);
  const delta=Math.max(-maxTurn,Math.min(maxTurn,angleDifference(desired,path.heading)));
  const old=path.targets??members.map(u=>[u.x,u.z]);
  // Try the preferred tangent, straight ahead, then the open flank. Reject
  // the complete proposal before touching the ring if any file cuts terrain.
  for (const turn of new Set([delta,0,-maxTurn,maxTurn])) {
    const angle=path.heading+turn;
    const tip={x:head.x+length*Math.sin(angle),z:head.z+length*Math.cos(angle),s:head.s+length};
    const result=ranksAlong(path,tip,angle,radius);
    if (!result) continue;
    if (!result.targets.every(([x,z],i)=>fits({x:old[i][0],z:old[i][1]},{x,z}))) continue;
    append(path,tip);
    path.heading=angle;
    path.targets=result.targets;
    return result;
  }
}
