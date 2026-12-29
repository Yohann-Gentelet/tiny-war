// Only instrument the development copy, after withPressure(withRetreat(...)).
// A collective game owns its pressure probe. Switching experiments discards
// that game's history, including any interrupted returns.
export function withCollectiveRetreat(source) {
  const patches=[
    ['function retreatPost(unit,group) {\n  return group?.atPost && !group.pursuit',
      `function retreatPost(unit,group,automatic=false) {
  return group?.atPost && (!group.pursuit || automatic && group.state.reaction && !group.focus?.ordered)`],
    ['  if (retreatPost(unit,group) && home.squad===group.squad) {',
      '  if (retreatPost(unit,group,state.collective) && home.squad===group.squad) {'],
    ['    if (!settled || state.active.has(unit)) return home;',
      '    if (!settled || state.active?.has(unit)) return home;'],
    ['export function setRetreatExperiment(game,enabled,observe) {',
      `export function setRetreatExperiment(game,enabled,observe) {
  if (enabled && pressureGames.get(game)?.collective) pressureGames.delete(game);`],
    ['  const pressureProbe=pressureGames.get(s);',`  const pressureProbe=pressureGames.get(s);
  const collective=pressureProbe?.collective;
  let displacedSoldiers;`],
    ["    const waiting=u.order==='waiting' || u.order==='guard';",
      `    if (collective && member && u.type==='soldier') {
      member.pressureBudget=dt*troopSpeed;
      member.advanceBudget=distanceLimit;
      member.displaced=retreatHome(collective,u,member);
      if (member.displaced) (displacedSoldiers??=[]).push(u);
    }
    const waiting=u.order==='waiting' || u.order==='guard';`],
    ['    if (home && !foe && !wall && !(combat && inReach)) {',
      `    // Hold a displaced rank while its file is under pressure. An order,
    // a relief assignment or a role constraint already released its home.
    if (member?.displaced && !pursuit && !foe && !wall && !(combat && inReach)) return;
    if (home && !foe && !wall && !(combat && inReach)) {`],
    ['  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);',
      `  const files=collective && proposeCollective(s,dt,collective,unitsById,pressureOrders,moves,neighbors,membership,displacedSoldiers);
  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);`],
    ['  let shieldDrift=0;',`  if (files) checkCollective(files,moves,blockedRanks);
  let shieldDrift=0;`],
    ['  if (retreat) resolveRetreats(s,retreat,moves,membership,blockedRanks);',
      `  if (retreat) resolveRetreats(s,retreat,moves,membership,blockedRanks);
  if (files) resolveCollective(s,collective,files);`]
  ];
  for (const [before,after] of patches) {
    if (source.split(before).length!==2) throw new Error('Missing or ambiguous collective retreat anchor: '+before);
    source=source.replace(before,()=>after);
  }
  return source+helpers;
}

const helpers=`
// Seconds, tiles and tiles/s. Require both a lasting contact and a positive
// filtered advantage. One weak rear rank alone only barely clears the floor.
const collectiveRule={
  threshold:.12, persistence:.15, speed:.44, limit:2*pressurePitch,
  quiet:.45, compact:pressurePitch+MELEE_MARGIN, clearance:MELEE_MARGIN
};

export function setCollectiveRetreat(game,enabled,observe) {
  let state=pressureGames.get(game)?.collective;
  if (!enabled) {
    if (state) pressureGames.delete(game);
    return;
  }
  if (!state) {
    retreatGames.delete(game);
    state={collective:true,homes:new WeakMap(),yielded:new WeakMap(),durations:new Map()};
    pressureGames.set(game,{collective:state,previous:new Map(),observe:frame=>{state.frame=frame;}});
  }
  state.observe=observe;
  pressureGames.get(game).contactsOnly=!observe;
}

// Combine each directed pair once, in the stable order of the pressure
// report. A stale advantage cannot drive another step after loss of support.
function collectiveForces(state,dt,units) {
  const durations=new Map(),forces=new Map();
  for (const {from,to,active,net,sustained} of state.frame.contacts) {
    if (!active || net<=collectiveRule.threshold) continue;
    const key=from+':'+to;
    const prior=state.durations.get(key)??0,duration=prior+dt;
    durations.set(key,duration);
    // Even one unusually long tick cannot establish persistence by itself.
    if (!prior || duration+timeTolerance<collectiveRule.persistence || sustained<=collectiveRule.threshold) continue;
    const a=units.get(from),b=units.get(to);
    const dx=b.x-a.x,dz=b.z-a.z,weight=Math.min(net,sustained);
    const scale=weight/Math.hypot(dx,dz);
    let force=forces.get(b);
    if (!force) forces.set(b,force={x:0,z:0,total:0});
    force.x+=dx*scale;
    force.z+=dz*scale;
    force.total+=weight;
  }
  state.durations=durations;
  return forces;
}

// Only a connected, compact file can step together. The measured links
// already bound the depth. Diagonal assistance need not move a neighbour.
function compactSupport(a,b,axis) {
  const dx=a.x-b.x,dz=a.z-b.z;
  return dx*axis.x+dz*axis.z>0 && Math.abs(dx*axis.z-dz*axis.x)<=soldier.radius
    && Math.hypot(dx,dz)<=collectiveRule.compact+timeTolerance;
}

function collectiveFiles(state,dt,units,orders,moves,membership,displaced) {
  if (!state.frame.contacts.length && !displaced) {
    state.durations.clear();
    return [];
  }
  const files=[],byBody=new Map(),attack=new Set();
  for (const [unit,force] of collectiveForces(state,dt,units)) {
    const length=Math.hypot(force.x,force.z);
    if (length<force.total/2 || length<=collectiveRule.threshold) continue;
    // A full extra front soldier's effort reaches the existing speed cap.
    // Keep the dead zone for weak, oblique support and scale the rest to fit.
    const response=(length-collectiveRule.threshold)/(1-collectiveRule.threshold);
    const distance=dt*collectiveRule.speed*Math.min(1,response);
    const file={kind:'retreat',axis:{x:force.x/length,z:force.z/length},distance,bodies:[unit]};
    files.push(file);
    byBody.set(unit,file);
  }
  for (const c of state.frame.contacts) {
    if (!c.active) continue;
    const unit=units.get(c.from),foe=units.get(c.to);
    if (c.net>collectiveRule.threshold) attack.add(unit);
    // A real, resolved step of the previous tick, never a projected vacancy.
    // command has already chosen the reachable melee target, applied the
    // pursuit budget and given openings and explicit manoeuvres priority.
    const yielded=state.yielded.get(foe),member=membership.get(c.from);
    if (!yielded || byBody.has(unit) || !member?.advanceBudget || member.group.state.linkAttack) continue;
    const dx=foe.x-unit.x,dz=foe.z-unit.z,gap=Math.hypot(dx,dz);
    const axis={x:dx/gap,z:dz/gap};
    const vacated=yielded.x*axis.x+yielded.z*axis.z;
    const distance=Math.min(vacated,gap-2*soldier.radius,member.advanceBudget);
    if (distance>timeTolerance) files.push({kind:'advance',axis,distance,bodies:[unit]});
  }
  // Links are emitted in increasing order of rank. A rear guard may
  // contribute to two contacts but can only join one movement proposal.
  for (const link of state.frame.links) {
    if (!link.weight) continue;
    const a=units.get(link.from),b=units.get(link.to);
    const file=byBody.get(b);
    if (file && !byBody.has(a) && compactSupport(a,b,file.axis)) {
      file.bodies.push(a);
      byBody.set(a,file);
    }
    // Separate squads can try to walk through their own attacking front.
    // Don't let a direct support's collision correction propel that front.
    const goal=orders.get(a)?.goal;
    if (attack.has(b) && goal && !membership.get(a.id)?.flanking) {
      const bearing=Math.atan2(a.x-goal.x,a.z-goal.z);
      if (!compactSupport(a,b,{x:Math.sin(bearing),z:Math.cos(bearing)})) continue;
      attack.add(a);
      const next=moves.get(a);
      if (next && pathsCollide(a,next,b,moves.get(b)??b)) moves.delete(a);
    }
  }
  // A step can briefly open a gap at the edge of melee. A close pursuer
  // still targeting this guard delays its return, but cannot create force
  // or preserve the contact's history through the gap.
  if (displaced) for (const [other,{goal}] of orders) {
    const home=state.homes.get(goal);
    if (home && other.hp>0 && !other.staged && other.team!==goal.team && pressureAvailable(other)
      && withinRadius(other.x,other.z,goal,2*soldier.radius+2*MELEE_MARGIN)) {
      home.pursuedAt=state.frame.time;
    }
  }
  if (displaced) for (const unit of displaced) {
    const member=membership.get(unit.id),home=member.displaced;
    // Only the last accepted file waits together. If the front yields
    // again without this support, it cannot prolong the support's wait.
    const front=membership.get(home.front)?.displaced;
    if (home.pursuedAt===state.frame.time ||
      front?.pursuedAt===state.frame.time && front.lastYield===home.lastYield) {
      home.quietAt=state.frame.time+collectiveRule.quiet;
    }
    if (byBody.has(unit) || member.group.pursuit || state.frame.time+timeTolerance<home.quietAt) continue;
    const [x,z]=home.squad.slots ? orderedSlot(home.squad,member.i) : [home.x,home.z];
    const dx=x-unit.x,dz=z-unit.z,distance=Math.hypot(dx,dz);
    if (distance>timeTolerance) {
      files.push({kind:'return',axis:{x:dx/distance,z:dz/distance},distance,look:distance,bodies:[unit]});
    }
  }
  return files;
}

function proposeCollective(s,dt,state,units,orders,moves,neighbors,membership,displaced) {
  const files=collectiveFiles(state,dt,units,orders,moves,membership,displaced);
  if (!files.length) return files;
  const proposals=new Map(moves);
  for (const file of files) {
    const {bodies,kind,axis}=file;
    let available=Infinity;
    for (const unit of bodies) {
      const member=membership.get(unit.id),prior=moves.get(unit);
      if (kind!=='advance' && !retreatPost(unit,member?.group,true)
        || prior && !withinRadius(unit.x,unit.z,prior,timeTolerance)) {
        file.reason='order';
        continue;
      }
      file.distance=Math.min(file.distance,member.pressureBudget);
      if (kind==='retreat' && member.displaced) {
        member.displaced.quietAt=s.time+collectiveRule.quiet;
        available=Math.min(available,collectiveRule.limit-member.displaced.travel);
      }
    }
    if (available<=timeTolerance) file.reason??='limit';
    else file.distance=Math.min(file.distance,available,collectiveRule.limit);
    file.steps=bodies.map(unit=>{
      const {x,z,id}=unit,prior=moves.get(unit),member=membership.get(id);
      const event={id,kind,x,z,requested:file.distance};
      const step={unit,member,prior,event};
      if (file.reason) return step;
      // Check a small reserve of space even on short ticks. The actual
      // proposal still uses only the step's own speed and terrain budget.
      const look=kind==='retreat' ? Math.max(collectiveRule.clearance,file.distance) : file.look??file.distance;
      const goal={x:x+axis.x*look,z:z+axis.z*look,heading:prior?.heading??unit.heading};
      if (!passageFits(s,unit,goal,soldier.radius)) file.reason='terrain';
      else {
        // As in 7B.1, a refused proposal cannot pollute the real unit's
        // detours or consume the turn towards its melee target.
        const from={...unit},candidate=new Map();
        moveTroop(s,from,goal,0,file.distance,candidate);
        const next=candidate.get(from);
        if (!next || movementDetours.has(from)) file.reason='terrain';
        else Object.assign(step,{goal,next,end:{x:next.x,z:next.z}});
      }
      return step;
    });
    if (!file.reason) for (const {unit,next} of file.steps) proposals.set(unit,next);
  }
  // Test all files against the same set of proposals. Outside the file,
  // reserve clearance both against a stopped neighbour and along its path.
  for (const file of files) {
    if (file.reason) continue;
    const outside=(u,r)=>neighbors(u,r).filter(other=>!file.bodies.includes(other));
    for (const {unit,goal,next} of file.steps) {
      if (retreatBlocked(unit,goal,next,dt,proposals,outside)
        || file.bodies.some(other=>other!==unit && pathsCollide(unit,next,other,proposals.get(other)))) {
        file.reason='body';
        break;
      }
    }
    if (!file.reason) for (const {unit,member,next} of file.steps) {
      member.retreating=true;
      moves.set(unit,next);
    }
  }
  return files;
}

// A rank refusal or a shortened sweep must not leave the rest of a compact
// file marching into its stopped rear. Preserve any pre-existing pivot.
function checkCollective(files,moves,blockedRanks) {
  for (const file of files) {
    if (file.reason || !file.steps.some(({member,unit,end,next})=>unit.stagger>0
      || blockedRanks.has(member.group) || !withinRadius(end.x,end.z,next,timeTolerance))) continue;
    file.reason='blocked';
    for (const {unit,prior} of file.steps) {
      if (prior) moves.set(unit,prior);
      else moves.delete(unit);
    }
  }
}

function resolveCollective(s,state,files) {
  const movements=[];
  state.yielded=new WeakMap();
  for (const {steps,axis,reason} of files) for (const {unit,member,event,next} of steps) {
    const {x,z}=event;
    event.toX=unit.x;
    event.toZ=unit.z;
    // Only the retained part of the requested step counts. A correction
    // on its own cannot yield credit for retreat or pursuit.
    event.accepted=reason ? 0 : clamp((unit.x-x)*axis.x+(unit.z-z)*axis.z,0,
      Math.min(event.requested,Math.hypot(next.x-x,next.z-z)));
    if (event.accepted<=timeTolerance) {
      event.accepted=0;
      event.reason=reason??'blocked';
    } else if (event.kind==='retreat' && unit.hp>0) {
      const home=member.displaced??{squad:member.group.squad,x,z,travel:0};
      home.travel+=event.accepted;
      home.front=steps[0].unit.id;
      home.lastYield=s.time;
      home.quietAt=s.time+collectiveRule.quiet;
      state.homes.set(unit,home);
      state.yielded.set(unit,{x:axis.x*event.accepted,z:axis.z*event.accepted});
    }
    movements.push(event);
  }
  state.observe?.({...state.frame,movements});
}
`;
