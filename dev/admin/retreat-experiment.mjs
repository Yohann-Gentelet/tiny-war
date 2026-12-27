// Only the development server and the comparison harness transform their copy.
export function withRetreat(source) {
  const patches=[
    ['  const passive=s.passiveCombat===true;', `  const passive=s.passiveCombat===true;
  const retreat=retreatGames.get(s);
  if (passive && retreat) for (const [unit,goal] of retreat.active) endRetreat(retreat,unit,goal);
  const pressure=retreat && !passive && new Map();
  let rejoining;`],
    ["    const ram=u.type==='batteringRam';", `    const home=retreat && retreatHome(retreat,u,member);
    const ram=u.type==='batteringRam';`],
    ['    if (rigidAttack ? combat && distance<=reach+timeTolerance : foe && local)', `    if (pressure && inReach && foe && !wall && u.type==='soldier' && foe.type==='soldier'
      && u.hp>0 && !roleStops(u) && distance>timeTolerance && facingThreat(u,Math.atan2(foe.x-u.x,foe.z-u.z),stats)) {
      notePressure(pressure,foe,u,distance);
    }
    if (rigidAttack ? combat && distance<=reach+timeTolerance : foe && local)`],
    ['    const crowd=freeMembers>0 && !foe', `    if (home && !foe && !wall && !(combat && inReach)) {
      // Keep the accepted distance while the opponent is still at the original contact.
      if (retreat.active.has(u) || nearby.some(other=>other.team!==u.team && other.hp>0
        && withinRadius(u.x,u.z,other,stats.radius+radiusOf(other)+MELEE_MARGIN+RETREAT_DISTANCE+timeTolerance))) return;
      const [x,z]=squad.slots ? orderedSlot(squad,member.i) : [home.x,home.z];
      if (neighbors({x,z},stats.radius+maxSiegeRadius).some(other=>other!==u && other.hp>0
        && overlapsUnit(x,z,stats.radius,other))) return;
      (rejoining??=new Set()).add(u);
      if (!squad.slots) {
        moveTroop(s,u,home,0,distanceLimit,moves);
        return;
      }
    }
    const crowd=freeMembers>0 && !foe`],
    ["if (squad.reforming || group.crossings || (squad.formation==='circle' && u.hold)",
      "if (home || squad.reforming || group.crossings || (squad.formation==='circle' && u.hold)"],
    ['  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);', `  if (rejoining) for (const unit of rejoining) {
    const next=moves.get(unit);
    if (!next) continue;
    if (retreatBlocked(unit,next,next,dt,moves,neighbors)) moves.delete(unit);
    else membership.get(unit.id).retreating=true;
  }
  if (pressure) proposeRetreats(s,dt,retreat,pressure,moves,neighbors,membership);
  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);`],
    ['return member?.relieving || member?.flanking || attackingFormation(member?.group);',
      'return member?.retreating || member?.relieving || member?.flanking || attackingFormation(member?.group);'],
    ['  separateUnits(s,membership);', `  separateUnits(s,membership);
  if (retreat) resolveRetreats(s,retreat,moves,membership,blockedRanks);`]
  ];
  for (const [before,after] of patches) {
    if (source.split(before).length!==2) throw new Error('Missing or ambiguous retreat anchor: '+before);
    source=source.replace(before,()=>after);
  }
  return source+helpers;
}

const helpers=`
const retreatGames=new WeakMap();
const RETREAT_DISTANCE=soldier.radius/2, RETREAT_REST=2;
export function setRetreatExperiment(game,enabled,observe) {
  if (!enabled) retreatGames.delete(game);
  else {
    const state=retreatGames.get(game)??{active:new Map(),readyAt:new WeakMap(),homes:new WeakMap()};
    state.observe=observe;
    retreatGames.set(game,state);
  }
}

// Each attacker contributes only to its own reachable, unobstructed melee target.
function notePressure(pressure,unit,attacker,distance) {
  let front=pressure.get(unit);
  if (!front) pressure.set(unit,front={x:0,z:0,enemies:0});
  front.x+=(attacker.x-unit.x)/distance;
  front.z+=(attacker.z-unit.z)/distance;
  front.enemies++;
}

function retreatGoal(s,unit,{x,z,enemies},neighbors) {
  const length=Math.hypot(x,z);
  // Opposite forces have no common rear. Two attackers can span at most 120°.
  if (length<enemies/2) return;
  x/=length;
  z/=length;
  const range=Math.SQRT2*rankStep(soldier.radius),bearing=Math.atan2(x,z);
  let supports=0;
  for (const ally of neighbors(unit,range)) {
    if (ally===unit || ally.team!==unit.team || ally.type!=='soldier' || ally.hp<=0 || roleStops(ally)) continue;
    const dx=unit.x-ally.x,dz=unit.z-ally.z,distance=Math.hypot(dx,dz);
    if (distance>range || dx*x+dz*z<distance/2) continue;
    // Cover both the pressure axis and the point of contact on the defender's front.
    const stats=unitStats(ally),contact=Math.atan2(dx+x*soldier.radius,dz+z*soldier.radius);
    if (facingThreat(ally,bearing,stats) && facingThreat(ally,contact,stats)
      && passageFits(s,ally,unit,soldier.radius)) supports++;
    if (1+supports>=enemies) return;
  }
  return {x:unit.x-x*RETREAT_DISTANCE,z:unit.z-z*RETREAT_DISTANCE,
    event:{id:unit.id,team:unit.team,x:unit.x,z:unit.z,enemies,supports}};
}

function endRetreat(state,unit,goal) {
  state.active.delete(unit);
  if (goal.event.time===undefined) return;
  state.readyAt.set(unit,goal.event.time+RETREAT_REST);
  state.observe?.(goal.event);
}

function retreatPost(unit,group) {
  return group?.atPost && !group.pursuit && !group.squad.reforming && !group.passageTargets && !group.crossings
    && !group.state.turning && !group.state.relief?.assigned.has(unit.id) && !group.state.reliefReturns?.has(unit.id)
    && !group.state.relief?.clearance?.has(unit.id) && !roleStops(unit) && !unit.planted && unit.hp>0;
}

function retreatHome(state,unit,member) {
  const home=state.homes.get(unit);
  if (!home) return;
  const group=member?.group;
  if (retreatPost(unit,group) && home.squad===group.squad) {
    const settled=home.squad.slots ? rankErrorSquared(home.squad,member.i,unit)<=timeTolerance**2
      : withinRadius(unit.x,unit.z,home,timeTolerance);
    if (!settled || state.active.has(unit)) return home;
  }
  state.homes.delete(unit);
}

// Reserve the whole backward step, then each ordinary segment on the way home.
// Check moving bodies even on the short ticks without an arc sweep.
function retreatBlocked(unit,end,next,dt,moves,neighbors) {
  const reach=Math.hypot(end.x-unit.x,end.z-unit.z)+soldier.radius+maxSiegeRadius+Math.min(W+H,5*dt);
  return neighbors(unit,reach).some(other=>other!==unit && other.hp>0
    && (pathsCollide(unit,end,other,other) || moves.has(other) && pathsCollide(unit,next,other,moves.get(other))));
}

function proposeRetreats(s,dt,state,pressure,moves,neighbors,membership) {
  for (const [unit,front] of pressure) {
    if (front.enemies<2 || !membership.get(unit.id)?.group.atPost || state.active.has(unit)
      || state.readyAt.get(unit)>s.time+timeTolerance) continue;
    const goal=retreatGoal(s,unit,front,neighbors);
    if (goal) state.active.set(unit,goal);
  }
  for (const [unit,goal] of state.active) {
    const member=membership.get(unit.id),group=member?.group,previous=moves.get(unit);
    // A turn towards the opponent may continue. Never override another displacement.
    if (!retreatPost(unit,group)
      || goal.event.time!==undefined && (unit.x!==goal.event.toX || unit.z!==goal.event.toZ)
      || previous && (previous.x!==unit.x || previous.z!==unit.z)
      || !passageFits(s,unit,goal,soldier.radius)) {
      endRetreat(state,unit,goal);
      continue;
    }
    const speed=unitStats(unit).speed*formations[group.squad.formation].speed;
    goal.heading=previous?.heading??unit.heading;
    // Route caches are keyed by identity. A rejected proposal must leave both
    // movementDetours and cliffRoutes of the real soldier intact.
    const from={...unit},proposal=new Map();
    moveTroop(s,from,goal,0,dt*speed,proposal);
    const next=proposal.get(from);
    if (!next || movementDetours.has(from) || retreatBlocked(unit,goal,next,dt,moves,neighbors)) {
      endRetreat(state,unit,goal);
      continue;
    }
    member.retreating=true;
    moves.set(unit,next);
  }
}

function resolveRetreats(s,state,moves,membership,blockedRanks) {
  for (const [unit,goal] of state.active) {
    const event=goal.event,move=moves.get(unit);
    const x=event.toX??event.x,z=event.toZ??event.z;
    if (unit.hp<=0 || unit.stagger>0 || blockedRanks.has(membership.get(unit.id).group)
      || withinRadius(x,z,move,timeTolerance) || withinRadius(x,z,unit,timeTolerance)) {
      endRetreat(state,unit,goal);
      continue;
    }
    event.toX=unit.x;
    event.toZ=unit.z;
    event.time=s.time;
    if (!state.homes.has(unit)) state.homes.set(unit,{squad:membership.get(unit.id).group.squad,x:event.x,z:event.z});
    if (withinRadius(unit.x,unit.z,goal,timeTolerance) || !withinRadius(unit.x,unit.z,move,timeTolerance)) {
      endRetreat(state,unit,goal);
    }
  }
}
`;
