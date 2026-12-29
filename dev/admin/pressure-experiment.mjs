// Instrument the development copy only. Read the actual pursuit and target
// chosen by command, then sample before proposals or damage alter the bodies.
export function withPressure(source) {
  const patches=[
    ['  const mergePlans=planMerges(s);',`  const pressureProbe=pressureGames.get(s);
  const pressureOrders=pressureProbe && new Map();
  const mergePlans=planMerges(s);`],
    ['    const troopSpeed=stats.speed*(squad ? formations[squad.formation].speed : 1);',
      `    if (pressureOrders && u.type==='soldier' && canMove && pursuit && !wall) {
      pressureOrders.set(u,{goal:foe??pursuit.point});
    }
    const troopSpeed=stats.speed*(squad ? formations[squad.formation].speed : 1);`],
    ['      const maneuver=canMove && !waiting && !wall && !rigidAttack',
      `      if (pressureOrders?.has(u)) pressureOrders.get(u).contact=foe;
      const maneuver=canMove && !waiting && !wall && !rigidAttack`],
    ['  for (const u of s.units) command(u);',`  for (const u of s.units) command(u);
  if (pressureProbe) observePressure(s,dt,pressureProbe,pressureOrders,neighbors,passive);`]
  ];
  for (const [before,after] of patches) {
    if (source.split(before).length!==2) throw new Error('Missing or ambiguous pressure anchor: '+before);
    source=source.replace(before,()=>after);
  }
  return source+helpers;
}

const helpers=`
const pressureGames=new WeakMap();
const pressureRanks=[1,.60,.35,.15], pressureMemory=.25;
const pressurePitch=rankStep(soldier.radius), pressureScan=3*pressurePitch+timeTolerance;
export function setPressureExperiment(game,enabled,observe) {
  if (!enabled) pressureGames.delete(game);
  else pressureGames.set(game,{observe,previous:pressureGames.get(game)?.previous??new Map()});
}

function pressureBearing(node,bearing) {
  return facingThreat(node.body,bearing,node.stats) ? Math.max(0,Math.cos(angleDifference(bearing,node.body.heading))) : 0;
}

// Each end has its own field of view. A guard may brace without pursuing.
// Only the ready melee branch identifies a target, even during cooldown.
function pressureAxis(from,to) {
  const a=from.body,b=to.body;
  const bearing=Math.atan2(b.x-a.x,b.z-a.z);
  const alignment=pressureBearing(from,bearing);
  const active=alignment>0 && from.order?.contact===b;
  const axis={from:a.id,to:b.id,bearing,x:Math.sin(bearing),z:Math.cos(bearing),alignment,active,pressure:0,brace:0};
  from.unit.rank=1;
  if (alignment>0) from.axes.push(axis);
  return axis;
}

// A route always retains its original contact normal, even at a fork.
// Record only scalar values in the public report. Each accepted link
// includes the effort reaching the contact via deeper ranks.
function addPressure(route,rank) {
  const contribution=pressureRanks[rank-1]*route.share;
  route.axis.brace+=contribution;
  if (route.active) route.axis.pressure+=contribution;
  for (let path=route;path;path=path.parent) {
    path.node.unit.effort+=contribution;
    if (path.link) path.link.weight+=contribution;
  }
  route.node.routes.push(route);
}

function pressureLink(s,from,to) {
  const dx=to.body.x-from.body.x,dz=to.body.z-from.body.z;
  const distance=Math.hypot(dx,dz);
  if (distance>pressureScan || distance<=timeTolerance) return;
  const routes=[];
  let reason,direct=false,strength=0;
  for (const parent of to.routes) {
    const {axis}=parent;
    const along=axis.x*dx+axis.z*dz,side=Math.abs(axis.z*dx-axis.x*dz);
    if (along<soldier.radius || side>pressurePitch+MELEE_MARGIN) continue;
    if (distance>Math.SQRT2*pressurePitch+timeTolerance || along>pressurePitch+soldier.radius/2) reason='gap';
    else if (from.unit.rank) reason='front';
    else if (!from.available) reason='role';
    else if (along<distance/2) reason='axis';
    else {
      const facing=pressureBearing(from,axis.bearing);
      if (!facing || !pressureBearing(from,Math.atan2(dx,dz))) reason='angle';
      else if (!passageFits(s,from.body,to.body,soldier.radius)) reason='terrain';
      else {
        const weight=facing*(along/distance)**2;
        routes.push({parent,weight});
        strength=Math.max(strength,weight);
        if (side<=soldier.radius) direct=true;
      }
    }
  }
  if (!reason && !routes.length) return;
  const link={from:from.body.id,to:to.body.id,weight:0};
  if (!routes.length) link.reason=reason;
  return {from,to,link,routes,direct,strength,distance};
}

// Expand all fronts one rank at a time. A body can join only the nearest
// connected rank. Reserve straight files first, then share remaining
// diagonal support. Cap both ends of each physical link across all routes.
function nextPressureRank(s,neighbors,nodes,front,rank,links,rejected) {
  const candidates=[],straight=new Set(),total=new Map(),next=new Set();
  for (const to of front) {
    for (const body of neighbors(to.body,pressureScan)) {
      const from=nodes.get(body);
      if (!from || body.team!==to.body.team || from===to) continue;
      const edge=pressureLink(s,from,to);
      if (!edge) continue;
      candidates.push(edge);
      if (edge.direct) {
        straight.add(from);
        straight.add(to);
      }
    }
  }
  candidates.sort((a,b)=>a.link.from-b.link.from || a.link.to-b.link.to);
  for (const {from,to,direct,strength,link} of candidates) {
    if (link.reason) continue;
    if (!direct && (straight.has(from) || straight.has(to))) {
      link.reason='axis';
      continue;
    }
    total.set(from,(total.get(from)??0)+strength);
    total.set(to,(total.get(to)??0)+strength);
  }
  for (const edge of candidates) {
    const {from,to,link,routes}=edge;
    if (link.reason) {
      if (!total.has(from) && (!rejected.has(from) || rejected.get(from).distance>edge.distance)) rejected.set(from,edge);
      continue;
    }
    const scale=Math.max(1,total.get(from),total.get(to));
    from.unit.rank=rank;
    to.unit.supports++;
    next.add(from);
    links.push(link);
    for (const {parent,weight} of routes) {
      const {axis}=parent,goal=from.order?.goal;
      const active=parent.active && !!goal && (goal.x-from.body.x)*axis.x+(goal.z-from.body.z)*axis.z>timeTolerance
        && pressureBearing(from,Math.atan2(goal.x-from.body.x,goal.z-from.body.z))>0;
      addPressure({node:from,axis,share:parent.share*weight/scale,active,parent,link},rank);
    }
  }
  return next;
}

const pressureAvailable=body=>!roleStops(body) && !body.planted;
function pressureUnit({id,team,x,z,heading},order) {
  return {id,team,x,z,heading,rank:0,supports:0,effort:0,intent:!!order};
}

// Reject separated armies before asking the local grid for neighbours.
// Contact still requires body clearance plus the engine's stopping margin.
function pressurePairs(s,infantry,neighbors) {
  const touch=2*soldier.radius+MELEE_MARGIN+1e-7;
  let left=Infinity,right=-Infinity,near=Infinity,far=-Infinity;
  for (const u of infantry) if (u.team===1) {
    left=Math.min(left,u.x);
    right=Math.max(right,u.x);
    near=Math.min(near,u.z);
    far=Math.max(far,u.z);
  }
  const pairs=[];
  for (const a of infantry) {
    if (a.team!==0 || left-a.x>touch || a.x-right>touch || near-a.z>touch || a.z-far>touch
      || !pressureAvailable(a)) continue;
    for (const b of neighbors(a,touch)) {
      if (b.team!==1 || b.type!=='soldier' || b.hp<=0 || b.staged || !pressureAvailable(b)) continue;
      const distance=Math.hypot(a.x-b.x,a.z-b.z);
      if (distance>touch || distance<=timeTolerance || !passageFits(s,a,b,soldier.radius)) continue;
      pairs.push([a,b]);
    }
  }
  return pairs;
}

function observePressure(s,dt,state,orders,neighbors,passive) {
  const infantry=s.units.filter(u=>u.type==='soldier' && u.hp>0 && !u.staged);
  const pairs=passive ? [] : pressurePairs(s,infantry,neighbors);
  if (pairs.length || !state.contactsOnly) infantry.sort((a,b)=>a.id-b.id);
  if (!pairs.length) {
    state.previous.clear();
    const units=state.contactsOnly ? [] : infantry.map(u=>pressureUnit(u,pressureAvailable(u) && orders.get(u)));
    state.observe?.({time:s.time,units,links:[],contacts:[]});
    return;
  }
  const nodes=new Map(),links=[],contacts=[],rejected=new Map();
  for (const body of infantry) {
    const available=pressureAvailable(body),order=available && orders.get(body);
    const unit=pressureUnit(body,order);
    nodes.set(body,{body,unit,available,order,stats:unitStats(body),axes:[],routes:[]});
  }
  for (const pair of pairs) {
    const a=nodes.get(pair[0]),b=nodes.get(pair[1]);
    pair[0]=pressureAxis(a,b);
    pair[1]=pressureAxis(b,a);
  }
  let row=new Set();
  for (const node of nodes.values()) if (node.axes.length) {
    row.add(node);
    node.axes.sort((a,b)=>a.to-b.to);
    for (const axis of node.axes) addPressure({node,axis,share:axis.alignment/node.axes.length,active:axis.active},1);
  }
  for (let rank=2;rank<=pressureRanks.length && row.size;rank++) {
    row=nextPressureRank(s,neighbors,nodes,row,rank,links,rejected);
  }
  // Keep the nearest explanation for an unattached body. A soldier who
  // joined via an intermediate rank is not a gap behind the first one.
  for (const {from,to,link} of rejected.values()) {
    if (link.reason==='gap' && to.unit.supports) continue;
    if (!from.unit.rank || from.unit.rank===1 && link.reason==='front') links.push(link);
  }
  const next=new Map(),gain=-Math.expm1(-dt/pressureMemory);
  function record({from,to,active,pressure},{brace:resistance}) {
    const key=from+':'+to;
    const net=Math.abs(pressure-resistance)<timeTolerance ? 0 : pressure-resistance;
    const previous=state.previous.get(key)??0;
    const sustained=previous+gain*(net-previous);
    next.set(key,sustained);
    contacts.push({from,to,active,pressure,resistance,net,sustained});
  }
  for (const [a,b] of pairs) {
    record(a,b);
    record(b,a);
  }
  state.previous=next;
  contacts.sort((a,b)=>a.from-b.from || a.to-b.to);
  const units=state.contactsOnly ? [] : Array.from(nodes.values(),node=>node.unit);
  state.observe?.({time:s.time,units,links,contacts});
}
`;
