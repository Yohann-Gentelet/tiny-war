// Solo experiment. Patch the development engine after the infantry experiments.
export function withChargeBreakthrough(source) {
  const patches=[
    ['  const impacts=[],piked=new Set();', `  const impacts=[],piked=new Set();
  const sorties=passive ? undefined : chargeGames.get(s);
  if (passive && chargeGames.has(s)) chargeGames.set(s,newChargeTrial());`],
    ['function finishCharge(s,squad,state) {', `function finishCharge(s,squad,state,expired=false) {
  if (!expired) interruptBreakthrough(s,squad,state);`],
    ['        finishCharge(s,squad,state);','        finishCharge(s,squad,state,true);'],
    ['    if (manual===undefined && (group.rallyFocus || state.attack))',`    if (sorties && state.charge && manual) group.lanes=chargeLanes(sorties,group,manual,unitsById);
    if (manual===undefined && (group.rallyFocus || state.attack))`],
    ['objective=group?.pursuit?.point;', 'objective=group?.lanes?.get(unit)?.target??group?.pursuit?.point;'],
    ['    const acquired=passive || ram ? null : enemyNearby(',`    const lane=group?.lanes?.get(u);
    const acquired=lane?.target??(passive || ram ? null : enemyNearby(`],
    ['? base.range : undefined)??nearestOpponent(u,group?.lineFight);',
      '? base.range : undefined)??nearestOpponent(u,group?.lineFight));'],
    ['    if (group && (foe || wall || (combat && inReach))) group.fighting=true;',`    if (group && (foe || wall || (combat && inReach))) group.fighting=true;
    const ride=sorties?.rides.get(group?.state)?.get(u);
    if (ride && rideOn(s,dt,u,ride,member,moves,troopSpeed,nearby)) return;`],
    ['      if (collective && pressureOrders.has(u)) pressureOrders.get(u).direct=true;',`      if (lane && target===lane.target && distance>4) {
        // Open out early enough to meet the front squarely.
        const lead=Math.min(distance-1,4);
        moveTroop(s,u,{x:target.x-lane.x*lead,z:target.z-lane.z*lead},0,distanceLimit,moves);
        return;
      }
      if (collective && pressureOrders.has(u)) pressureOrders.get(u).direct=true;`],
    ['    strike(foe.id,foe.team,4,true,true);',`    strike(foe.id,foe.team,4,true,true);
    if (sorties) breakRank(s,dt,sorties,u,foe,nearby,membership,moves);`],
    ['  const paths=5*dt>',`  if (sorties?.scattered.size) pushAside(s,dt,sorties,moves,membership);
  const paths=5*dt>`]
  ];
  for (const [before,after] of patches) {
    if (source.split(before).length!==2) throw new Error('Missing or ambiguous charge anchor: '+before);
    source=source.replace(before,()=>after);
  }
  return source+helpers;
}

const helpers=`
const chargeGames=new WeakMap();
// Simulation seconds and tiles. The impulse respects the 5 tiles/s
// broad-phase bound of sweepContacts. Return uses the ordinary foot pace.
const chargeRule={
  throwSpeed:4.6,scatter:.65,disorder:3.4,exit:6,limit:4.2,
  alignment:.9,pace:.75,shoulder:.18,front:.65,depth:3
};
function newChargeTrial() {
  return {plans:new WeakMap(),rides:new WeakMap(),scattered:new Map()};
}
export function setChargeBreakthrough(game,enabled) {
  if (!enabled) chargeGames.delete(game);
  else if (!chargeGames.has(game)) chargeGames.set(game,newChargeTrial());
}

// A replacement order takes priority, even when it names the same enemy.
// The engine's natural end of the bonus window does not cancel an exit.
function interruptBreakthrough(s,squad,state) {
  const experiment=chargeGames.get(s);
  if (!experiment) return;
  experiment.rides.delete(state);
  for (const body of experiment.scattered.keys()) {
    if (body.squad===squad.id) experiment.scattered.delete(body);
  }
}

// Aim across the visible frontage, instead of funneling all the horses
// into the centre. Both the approach and the momentum test use that aim.
function chargeLanes(state,group,manual,units) {
  const action=group.state.charge;
  let plan=state.plans.get(action);
  if (!plan) {
    state.plans.set(action,plan=new Map());
    const dx=manual.point.x-group.center.x,dz=manual.point.z-group.center.z;
    const distance=Math.hypot(dx,dz);
    if (distance<timeTolerance) return plan;
    const x=dx/distance,z=dz/distance;
    const lateral=u=>(u.x-manual.point.x)*z-(u.z-manual.point.z)*x;
    const along=u=>(u.x-manual.point.x)*x+(u.z-manual.point.z)*z;
    const front=Array.from(manual.ids,id=>units.get(id));
    if (front.every(roleStops) || front.some(u=>u.squad===undefined || u.type!=='soldier' && u.type!=='archer')) return plan;
    const pitch=rankStep(soldier.radius);
    for (const u of group.members) if (u) {
      const offset=lateral(u);
      // Leave space for a guard on each shoulder, within the available run-up.
      const spread=clamp(offset*(3*pitch/rankStep(cavalry.radius)-1),-distance*.3,distance*.3);
      let target,best=Infinity;
      for (const body of front) {
        const cost=Math.abs(lateral(body)-offset-spread)+along(body);
        if (cost<best) { target=body; best=cost; }
      }
      if (target) plan.set(u,{x,z,target});
    }
  }
  for (const [u,lane] of plan) {
    if (action.riders.get(u.id)?.spent) plan.delete(u);
    else if (!manual.ids.has(lane.target.id)) {
      // Only a survivor still in sight can take over the original approach.
      let best=Infinity;
      for (const id of manual.ids) {
        const body=units.get(id),distance=Math.hypot(body.x-u.x,body.z-u.z);
        if (distance<best) { best=distance; lane.target=body; }
      }
    }
  }
  return plan;
}

function breakRank(s,dt,state,u,foe,nearby,membership,moves) {
  const member=membership.get(u.id),group=member.group;
  const lane=group.lanes?.get(u);
  if (!lane || foe!==lane.target || roleStops(foe)) return;
  const {x,z}=lane;
  const speed=mountedSpeed.get(u)??0;
  if (x*Math.sin(u.heading)+z*Math.cos(u.heading)<chargeRule.alignment || speed<unitStats(u).speed*chargeRule.pace) return;
  const point=(from,a,b)=>({x:from.x+x*a+z*b,z:from.z+z*a-x*b});
  const end=point(u,chargeRule.exit+1,0);
  if (!passageFits(s,u,point(u,4,0),radiusOf(u))) return;
  const bodies=[];
  for (const body of nearby) {
    if (body===u || body.hp<=0) continue;
    const forward=(body.x-foe.x)*x+(body.z-foe.z)*z;
    const across=(body.x-u.x)*z-(body.z-u.z)*x;
    const width=radiusOf(u)+radiusOf(body);
    if (Math.abs(across)>width+chargeRule.shoulder || forward< -chargeRule.front || forward>chargeRule.depth) continue;
    // A compact second rank or an interposed body closes the lane.
    const guard=membership.get(body.id)?.group;
    if (forward>chargeRule.front || body.team!==foe.team || body.squad!==foe.squad || !guard
      || guard.squad.reforming || guard.state.turning || guard.passageTargets || roleStops(body)
      || state.scattered.get(body)?.until>s.time) return;
    // The guard directly struck is carried forward. The shoulders yield
    // to either side, staggered so adjacent files can share the space.
    const side=Math.abs(across)<.06 ? 1 : Math.sign(across);
    const shift=side*Math.max(width+.12,Math.abs(across))-across;
    const depth=Math.abs(across)<soldier.radius ? 2 : Math.abs(across)<.95 ? 1.35 : -.44*side;
    const goal=point(body,depth,shift);
    if (!passageFits(s,body,goal,radiusOf(body)) || nearby.some(other=>other.hp>0
      && other.squad!==body.squad && other.squad!==u.squad && pathsCollide(body,goal,other,other))) return;
    bodies.push({body,goal,guard});
  }
  if (!bodies.some(entry=>entry.body===foe)) return;
  for (const {body,goal,guard} of bodies) {
    state.scattered.set(body,{goal,squad:body.squad,x:body.x,z:body.z,atPost:guard.atPost,
      until:s.time+chargeRule.scatter,ready:s.time+chargeRule.disorder});
  }
  let rides=state.rides.get(group.state);
  if (!rides) state.rides.set(group.state,rides=new WeakMap());
  const ride={x,z,end,until:s.time+chargeRule.limit,rides,yielding:new Set(bodies.map(entry=>entry.body))};
  rides.set(u,ride);
  rideOn(s,dt,u,ride,member,moves,unitStats(u).speed*formations[group.squad.formation].speed,nearby);
}

// Use the ordinary mounted motor through the breach, then make a wide
// turn beyond the line. The original attack regains control after the arc.
function rideOn(s,dt,u,ride,member,moves,speed,nearby) {
  const {x,z,end,rides}=ride;
  const left=(end.x-u.x)*x+(end.z-u.z)*z;
  const turn=angleDifference(u.heading,Math.atan2(x,z));
  if (s.time>=ride.until || roleStops(u) || !member.group.state.attack || turn>2.55
    || !(mountedSpeed.get(u)>.25*speed)) {
    rides.delete(u);
    return false;
  }
  const bearing=left>0 ? Math.atan2(x,z) : u.heading+.7;
  const goal={x:u.x+Math.sin(bearing)*3,z:u.z+Math.cos(bearing)*3};
  moves.delete(u);
  moveTroop(s,u,goal,0,dt*speed*(left>5 ? .68 : 1),moves);
  // Only the bodies actively parting for this rider share the departure
  // step. Keep the mounted motor's obstruction check for a fresh body.
  member.blocker=nearby.find(body=>body.team!==u.team && body.hp>0 && !ride.yielding.has(body)
    && pathsCollide(u,goal,body,body));
  return true;
}

function pushAside(s,dt,state,moves,membership) {
  for (const [body,shock] of state.scattered) {
    const member=membership.get(body.id),group=member?.group;
    if (body.hp<=0 || !member || body.squad!==shock.squad || roleStops(body)
      || group.squad.reforming || group.state.turning || group.passageTargets
      || (s.time>=shock.ready && (!shock.atPost || !group.atPost || group.pursuit))) {
      state.scattered.delete(body);
      continue;
    }
    const facing=moves.get(body)?.heading??body.heading;
    moves.delete(body);
    let goal;
    if (s.time<shock.until) goal=shock.goal;
    else if (s.time>=shock.ready) {
      if (group.squad.slots) [shock.x,shock.z]=orderedSlot(group.squad,member.i);
      if (withinRadius(body.x,body.z,shock,RANK_SETTLED)) {
        state.scattered.delete(body);
        continue;
      }
      goal=shock;
    }
    if (goal && (goal===shock || passageFits(s,body,goal,radiusOf(body)))) {
      const speed=goal===shock ? unitStats(body).speed*formations[group.squad.formation].speed : chargeRule.throwSpeed;
      moveTroop(s,body,{x:goal.x,z:goal.z,heading:facing},0,dt*speed,moves);
      member.retreating=true;
    }
    if (!moves.has(body) && facing!==body.heading) moves.set(body,{x:body.x,z:body.z,heading:facing});
  }
}
`;
