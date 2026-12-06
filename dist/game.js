import {assignSlots, formations, formationSlots, rankStep, supportsFormation} from './formations.js?v=tactical1';

export const W = 64, H = 120, CASTLE_Z = H/2-4;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const DEPLOY_LINE = H/6;
export const soldier = {hp:20, attack:4, speed:2.1, range:1.05, interval:.85, training:15, batch:4, radius:.52};
export const archer = {hp:12, attack:3, speed:1.9, range:10, holdRange:16, interval:1.2, training:18, batch:2, radius:.50};
export const cavalry = {hp:26, attack:4, archerBonus:2, speed:4.2, range:1.35, interval:.9, training:23, batch:1, radius:.74};
export const troops = {soldier, archer, cavalry};

const castleHalfWidth = CASTLE_WIDTH/2, castleHalfDepth = CASTLE_DEPTH/2;
const castleCenters = [CASTLE_Z,-CASTLE_Z];
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const radiusOf = unit => troops[unit.type??'soldier'].radius;

const castleBow = {range:7, damage:4, interval:1.5};
const archerAccuracy = {guaranteedRange:5, falloffPerTile:.04, cavalryFalloffPerTile:.06};
export const CASTLE_HP = 1000;
const BASE_UPGRADE_DAMAGE = 600;
const UPGRADE_DAMAGE_PER_LEVEL = 50;
export const MAX_LEVEL = 10;
export const UPGRADE_LIMIT = Math.floor(Object.keys(troops).length*MAX_LEVEL*2/3);

const upgrades = {
  soldier: {training:.25, attack:.1, resistance:.027},
  archer: {training:.6, attack:.28, resistance:.018, range:.3},
  cavalry: {training:.8, attack:.5, resistance:.024}
};

const troopLevels = Object.fromEntries(Object.entries(troops).map(([type,base])=>{
  const gain=upgrades[type];
  return [type,Array.from({length:MAX_LEVEL},(_,rank)=>{
    const rangeGain=rank*(gain.range??0);
    return {
      ...base,
      size:base.batch*5+rank,
      training:base.training-rank*gain.training,
      attack:base.attack+rank*gain.attack,
      resistance:rank*gain.resistance,
      range:base.range+rangeGain,
      holdRange:type==='archer'?base.holdRange+rangeGain:undefined
    };
  })];
}));

export function troopStats(type,level=1) {
  return troopLevels[type][level-1];
}

export function squadSize(type,level) {
  return troopStats(type,level).size;
}

export function squadCount(squad) {
  return typeof squad==='number' ? squad : squad?.count??0;
}

function newHouse() {
  return {level:0, stock:[], progress:0};
}
export function create() {
  const village = () => Object.fromEntries(Object.keys(troops).map(type=>[type,newHouse()]));
  return {time:0, hp:[CASTLE_HP,CASTLE_HP], upgradeCharge:[BASE_UPGRADE_DAMAGE,BASE_UPGRADE_DAMAGE], castleReady:[0,0], villages:[village(),village()], units:[], arrows:[], serial:0, squads:[], squadSerial:0, winner:null};
}

export function snapshot(game) {
  // Guests render physical positions and squad membership. Only the host needs ideal slots.
  return {...game,squads:(game.squads??[]).map(({slots,...squad})=>squad)};
}
export function upgradesRemaining(s,team) {
  const spent=Object.values(s.villages[team]).reduce((total,house)=>total+house.level,0);
  return Math.max(0,UPGRADE_LIMIT-spent);
}
export function upgradeCost(upgradesLeft) {
  if (upgradesLeft===0) return 0;
  return BASE_UPGRADE_DAMAGE+(UPGRADE_LIMIT-upgradesLeft)*UPGRADE_DAMAGE_PER_LEVEL;
}
export function upgrade(s,team,type) {
  if (s.winner!==null || ![0,1].includes(team) || typeof type!=='string' || !Object.hasOwn(troops,type)) return false;
  const house=s.villages[team][type];
  const cost=upgradeCost(upgradesRemaining(s,team));
  if (house.level>=MAX_LEVEL || cost===0 || s.upgradeCharge[team]<cost) return false;
  if (house.level>0) {
    house.progress*=troopStats(type,house.level+1).training/troopStats(type,house.level).training;
  }
  house.level++;
  s.upgradeCharge[team]=0;
  return true;
}
export function openGround(team,x,z) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x)<=W/2 && Math.abs(z)<=H/2
    && (team===0 ? z>=DEPLOY_LINE : z<=-DEPLOY_LINE) && !insideCastle(x,z,0);
}
function insideCastle(x,z,radius) {
  const center=castleCenters[z<0?1:0], halfDepth=castleHalfDepth+radius;
  return Math.abs(x)<castleHalfWidth+radius && z>center-halfDepth && z<center+halfDepth;
}
function overlapsUnit(x,z,radius,unit) {
  const clearance=radius+radiusOf(unit);
  return (x-unit.x)**2+(z-unit.z)**2<clearance**2;
}
export function previewDeploy(s,team,x,z,type='soldier',formation='free') {
  if (s.winner!==null) return {ok:false,reason:'The duel is over.'};
  if (![0,1].includes(team) || typeof type!=='string' || !Object.hasOwn(troops,type) || !supportsFormation(type,formation)) {
    return {ok:false,reason:'This troop cannot use that formation.'};
  }
  const house=s.villages[team][type], count=squadCount(house.stock[0]);
  if (house.level===0) return {ok:false,reason:'Unlock that troop in your village.'};
  if (!Number.isSafeInteger(count) || count<=0) return {ok:false,reason:'That house is still training.'};
  if (!openGround(team,x,z)) return {ok:false,reason:'Choose open ground in your home third.'};
  const {radius}=troops[type], spacing=rankStep(radius), side=team===0?1:-1;
  const slots=formationSlots(formation,count,radius,team);
  const colMargin=Math.max(...slots.map(([dx])=>Math.abs(dx)));
  const rowMargin=Math.max(...slots.map(([,dz])=>Math.abs(dz)));
  if (radius+colMargin>W/2 || 2*(radius+rowMargin)>H/2-DEPLOY_LINE) {
    return {ok:false,reason:'The formation is too large for your home third.'};
  }
  const cx=clamp(x,-W/2+radius+colMargin,W/2-radius-colMargin);
  const depth=clamp(Math.abs(z),DEPLOY_LINE+radius+rowMargin,H/2-radius-rowMargin);
  const anchor={x:cx,z:depth*side};
  if (formation!=='free') {
    const positions=slots.map(([dx,dz])=>({x:cx+dx,z:anchor.z+dz,type}));
    const ok=positions.every(p=>clearSlot(s,p.x,p.z,radius));
    return {ok,reason:ok ? '' : 'A castle or troop blocks this formation.',positions,anchor,slots};
  }
  const positions=[];
  function tryPlace(px,pDepth) {
    if (positions.length===count || Math.abs(px)>W/2-radius || pDepth<DEPLOY_LINE+radius || pDepth>H/2-radius) return;
    const pz=pDepth*side;
    if (insideCastle(px,pz,radius) || s.units.some(u=>overlapsUnit(px,pz,radius,u))
      || positions.some(u=>overlapsUnit(px,pz,radius,u))) return;
    positions.push({x:px,z:pz,type});
  }
  for (const [dx,dz] of slots) tryPlace(cx+dx,depth+dz*side);
  // Fill blocked formation slots on nearby open ground before spending the squad.
  tryPlace(cx,depth);
  const maxRing=Math.ceil(W/spacing);
  for (let ring=1;positions.length<count && ring<=maxRing;ring++) {
    for (let offset=-ring;offset<=ring;offset++) {
      tryPlace(cx+offset*spacing,depth-ring*spacing);
      tryPlace(cx+offset*spacing,depth+ring*spacing);
    }
    for (let offset=1-ring;offset<ring;offset++) {
      tryPlace(cx-ring*spacing,depth+offset*spacing);
      tryPlace(cx+ring*spacing,depth+offset*spacing);
    }
  }
  const ok=positions.length===count;
  return {ok,reason:ok ? '' : 'There is no room for the whole squad.',positions,anchor};
}

function clearSlot(s,x,z,radius,excluded) {
  return Math.abs(x)<=W/2-radius+1e-8 && Math.abs(z)<=H/2-radius+1e-8 && !insideCastle(x,z,radius)
    && !s.units.some(unit=>!excluded?.has(unit.id) && overlapsUnit(x,z,radius,unit));
}

function createSquad(s,team,type,hold,formation,anchor,ids,slots) {
  const squad={id:s.squadSerial=(s.squadSerial??0)+1,team,type,hold,formation, ...anchor,ids,
    cohesive:formation!=='free',engaged:false};
  if (slots) squad.slots=slots;
  (s.squads??=[]).push(squad);
  runtime(s,squad);
  return squad;
}

export function deploy(s,team,x,z,type='soldier',hold=false,formation='free') {
  const {ok,positions,anchor,slots}=previewDeploy(s,team,x,z,type,formation);
  if (!ok) return false;
  const house=s.villages[team][type];
  house.stock.shift();
  const holding=type==='archer' && hold===true;
  const ids=[];
  for (const {x:px,z:pz} of positions) {
    const id=++s.serial;
    ids.push(id);
    s.units.push({id,type,level:house.level,team,x:px,z:pz,hp:troops[type].hp,hit:0,heading:team?0:Math.PI,hold:holding});
  }
  createSquad(s,team,type,holding,formation,anchor,ids,slots);
  return true;
}

function keepOnGround(unit) {
  const radius=radiusOf(unit);
  unit.x=clamp(unit.x,-W/2+radius,W/2-radius);
  unit.z=clamp(unit.z,-H/2+radius,H/2-radius);
  if (!insideCastle(unit.x,unit.z,radius)) return;
  const center=castleCenters[unit.z<0?1:0];
  const sideX=(castleHalfWidth+radius)*(unit.x<0?-1:1);
  const sideZ=center+(castleHalfDepth+radius)*(unit.z<center?-1:1);
  if (Math.abs(sideX-unit.x)<Math.abs(sideZ-unit.z)) unit.x=sideX;
  else unit.z=sideZ;
}

function crossesCastle(x,z,toX,toZ,halfWidth,minZ,maxZ) {
  let enter=0, leave=1;
  for (const [from,to,min,max] of [[x,toX,-halfWidth,halfWidth],[z,toZ,minZ,maxZ]]) {
    if (from===to) {
      if (from<=min || from>=max) return false;
      continue;
    }
    const a=(min-from)/(to-from), b=(max-from)/(to-from);
    enter=Math.max(enter,Math.min(a,b));
    leave=Math.min(leave,Math.max(a,b));
    if (enter>=leave-1e-8) return false;
  }
  return true;
}

function castleDetour(unit,x,z,targetCastle) {
  const radius=radiusOf(unit), halfWidth=castleHalfWidth+radius, halfDepth=castleHalfDepth+radius;
  for (const [team,center] of castleCenters.entries()) {
    const minZ=center-halfDepth, maxZ=center+halfDepth;
    if (team===targetCastle || Math.min(unit.z,z)>=maxZ || Math.max(unit.z,z)<=minZ
      || Math.min(unit.x,x)>=halfWidth || Math.max(unit.x,x)<=-halfWidth) continue;
    if (!crossesCastle(unit.x,unit.z,x,z,halfWidth,minZ,maxZ)) continue;
    const corners=[[-halfWidth,minZ],[halfWidth,minZ],[halfWidth,maxZ],[-halfWidth,maxZ]];
    let waypoint=null, shortest=Infinity;
    for (const [entryX,entryZ] of corners) {
      const approach=Math.hypot(entryX-unit.x,entryZ-unit.z);
      if (approach<1e-8 || crossesCastle(unit.x,unit.z,entryX,entryZ,halfWidth,minZ,maxZ)) continue;
      for (const [exitX,exitZ] of corners) {
        if (crossesCastle(exitX,exitZ,x,z,halfWidth,minZ,maxZ)) continue;
        const around=Math.abs(exitX-entryX)+Math.abs(exitZ-entryZ);
        const length=approach+around+Math.hypot(x-exitX,z-exitZ);
        if (length<shortest) {
          waypoint=[entryX,entryZ];
          shortest=length;
        }
      }
    }
    if (waypoint) return waypoint;
  }
  return null;
}

const squadRuntime = new WeakMap();
const mergeRuntime = new WeakMap();

function runtime(s,squad) {
  let state=squadRuntime.get(squad);
  if (!state) {
    state={lastCombat:s.time,cohesionFor:0,contactSince:new Map()};
    squadRuntime.set(squad,state);
  }
  return state;
}

function orderedSlot(squad,i) {
  const [dx,dz]=squad.slots[i];
  return [squad.x+dx,squad.z+dz];
}

function inRank(squad,i,unit) {
  const [x,z]=orderedSlot(squad,i);
  return (unit.x-x)**2+(unit.z-z)**2<=(rankStep(radiusOf(unit))+1e-8)**2;
}

function moveToward(unit,x,z,move,targetCastle=null) {
  const waypoint=castleDetour(unit,x,z,targetCastle);
  if (waypoint) [x,z]=waypoint;
  const dx=x-unit.x, dz=z-unit.z, distance=Math.hypot(dx,dz);
  if (distance<1e-8) return;
  const fraction=Math.min(1,move/distance);
  unit.x+=dx*fraction;
  unit.z+=dz*fraction;
  if (unit.heading!==undefined) unit.heading=Math.atan2(dx,dz);
}

function advanceAnchor(squad,members,state,dt) {
  if (squad.hold || squad.reforming) return false;
  // A block presents its front when combat reaches it. A line can keep its free wing moving.
  if (squad.formation==='block' && state.contactSince.size>0) return false;
  if (members.every(unit=>!unit || state.contactSince.has(unit.id))) return false;
  const stats=troops[squad.type], direction=squad.team ? 1 : -1;
  const front=Math.max(...squad.slots.map(([,dz])=>dz*direction));
  const x=clamp(squad.x,-castleHalfWidth,castleHalfWidth);
  const z=castleCenters[1-squad.team]-direction*(castleHalfDepth+stats.range+front);
  const lagging=members.some((unit,i)=>unit && !state.contactSince.has(unit.id) && !inRank(squad,i,unit));
  moveToward(squad,x,z,dt*stats.speed*formations[squad.formation].speed*(lagging ? .65 : 1),1-squad.team);
  return Math.hypot(x-squad.x,z-squad.z)<1e-7;
}

function reachAgainst(range,stats,foe) {
  return Math.max(range,stats.radius+radiusOf(foe)+.08);
}

function acquire(units,u,stats,range,holding,local,following) {
  let foe=null, best=(holding ? range+1e-7 : Math.max(6,range+1e-7))**2, nearestArcher=null, archerDistance=36;
  for (const v of units) {
    if (u.team===v.team) continue;
    const d=(u.x-v.x)**2+(u.z-v.z)**2;
    if (local && d>(reachAgainst(range,stats,v)+(following ? rankStep(stats.radius) : 0)+1e-7)**2) continue;
    if (u.type==='cavalry' && v.type==='archer' && d<archerDistance) {nearestArcher=v; archerDistance=d;}
    if (d<best) {best=d; foe=v;}
  }
  // A rider can pursue a bowman until another enemy engages it in melee.
  return nearestArcher && best>stats.range**2 ? nearestArcher : foe;
}

function isLocal(squad) {
  return squad.type==='soldier' && squad.formation!=='free';
}

function splitWing(s,squad,members,state,began) {
  if (squad.formation!=='line' || squad.type!=='soldier' || squad.reforming) return;
  if (!began.size || began.size===members.length) return;
  const engaged=members.map((unit,i)=>began.has(unit.id) ? i : -1).filter(i=>i>=0);
  if (!engaged.some(i=>s.time-began.get(members[i].id)+1e-8>=3)) return;
  const close=(i,j)=>Math.hypot(members[i].x-members[j].x,members[i].z-members[j].z)<3-1e-8;
  const unassigned=new Set(engaged), detached=new Set();
  function center(indices) {
    let dx=0, dz=0;
    for (const i of indices) {
      dx+=squad.slots[i][0]/indices.length;
      dz+=squad.slots[i][1]/indices.length;
    }
    return {dx,dz,slots:indices.map(i=>[squad.slots[i][0]-dx,squad.slots[i][1]-dz])};
  }
  for (const start of unassigned) {
    const wing=[start];
    unassigned.delete(start);
    for (const i of wing) for (const j of unassigned) {
      if (!close(i,j)) continue;
      wing.push(j);
      unassigned.delete(j);
    }
    const ids=wing.map(i=>members[i].id);
    if (!ids.some(id=>s.time-began.get(id)+1e-8>=3)) continue;
    if (wing.some(i=>members.some((unit,j)=>!began.has(unit.id) && close(i,j)))) continue;
    const anchor=centroid(wing.map(i=>members[i]));
    const group=createSquad(s,squad.team,squad.type,squad.hold,squad.formation,anchor,ids,center(wing).slots);
    group.engaged=true;
    group.cohesive=wing.filter((member,i)=>inRank(group,i,members[member])).length/wing.length>=.75;
    runtime(s,group).contactSince=new Map(ids.map(id=>[id,began.get(id)]));
    for (const i of wing) detached.add(i);
  }
  if (!detached.size) return;
  const marching=members.map((_,i)=>i).filter(i=>!detached.has(i));
  const main=center(marching);
  squad.x+=main.dx;
  squad.z+=main.dz;
  squad.slots=main.slots;
  squad.ids=marching.map(i=>members[i].id);
  state.contactSince=new Map(squad.ids.filter(id=>began.has(id)).map(id=>[id,began.get(id)]));
  squad.engaged=state.contactSince.size>0;
}

function updateSquads(s,groups,dt,previousPositions) {
  const survivors=new Set(s.units.map(unit=>unit.id));
  const active=[];
  for (const {squad,members,state,fighting,hurt,wasEngaged} of groups) {
    const alive=[];
    squad.ids=squad.ids.filter((id,i)=>{
      if (!survivors.has(id)) return false;
      alive.push(members[i]);
      return true;
    });
    if (!alive.length) continue;
    if (squad.slots && alive.length!==members.length) {
      squad.slots=squad.slots.filter((_,i)=>survivors.has(members[i]?.id));
    }
    squad.engaged=fighting || hurt;
    if (squad.engaged) state.lastCombat=s.time;
    if (!squad.slots) {
      const {x,z}=centroid(alive);
      squad.x=x;
      squad.z=z;
      active.push({squad,members:alive,wasEngaged});
      continue;
    }
    const fraction=alive.filter((unit,i)=>inRank(squad,i,unit)).length/alive.length;
    const change=squad.cohesive ? fraction<.50 : fraction>=.75;
    state.cohesionFor=change ? state.cohesionFor+dt : 0;
    if (state.cohesionFor+1e-8>=.5) {
      squad.cohesive=!squad.cohesive;
      state.cohesionFor=0;
    }
    if (squad.reforming && !squad.engaged && fraction===1) {
      squad.reforming=false;
    }
    const contacts=new Map();
    for (const unit of alive) {
      if (state.contacts?.has(unit.id)) contacts.set(unit.id,state.contactSince.get(unit.id)??s.time-dt);
    }
    state.contactSince=contacts;
    splitWing(s,squad,alive,state,contacts);
    if (!squad.engaged) active.push({squad,members:alive.filter(unit=>squad.ids.includes(unit.id)),wasEngaged});
  }
  s.squads=s.squads.filter(squad=>squad.ids.some(id=>survivors.has(id)));
  updateNeighbors(s,active,dt,previousPositions);
}

function centroid(units) {
  let x=0, z=0;
  for (const unit of units) {
    x+=unit.x;
    z+=unit.z;
  }
  return {x:x/units.length,z:z/units.length};
}

function hasTargets(s,squad,members) {
  const state=runtime(s,squad), enemyZ=castleCenters[1-squad.team];
  for (const unit of members) {
    const stats=troopStats(unit.type,unit.level);
    const range=squad.hold ? stats.holdRange : stats.range;
    if (acquire(s.units,unit,stats,range,squad.hold,isLocal(squad),state.contactSince.has(unit.id))) return true;
    const dx=Math.max(0,Math.abs(unit.x)-castleHalfWidth);
    const dz=Math.max(0,Math.abs(unit.z-enemyZ)-castleHalfDepth);
    if (Math.hypot(dx,dz)<=range+1e-7) return true;
  }
  return false;
}

function membersOf(s,squad) {
  const byId=new Map(s.units.map(unit=>[unit.id,unit]));
  return squad.ids.map(id=>byId.get(id)).filter(Boolean);
}

function pairKey(first,second) {
  return first.id<second.id ? `${first.id}:${second.id}` : `${second.id}:${first.id}`;
}

function compatible(first,second) {
  return first!==second && first.team===second.team && first.type===second.type
    && first.formation===second.formation && first.hold===second.hold;
}

function nearEachOther(first,second,previous) {
  const radius=radiusOf(first[0]), clearance=2*radius+rankStep(radius)+1e-8;
  return first.some(a=>{
    const position=previous ? previous.get(a.id) : a;
    return second.some(b=>{
      const other=previous ? previous.get(b.id) : b;
      return (position.x-other.x)**2+(position.z-other.z)**2<=clearance**2;
    });
  });
}

function updateNeighbors(s,groups,dt,previousPositions) {
  const before=mergeRuntime.get(s);
  const next=new Map(), ready=[];
  const calm=groups.filter(({squad})=>!squad.engaged);
  for (const group of calm) {
    const xs=group.members.map(unit=>unit.x), zs=group.members.map(unit=>unit.z);
    group.bounds=[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
  }
  for (let i=0;i<calm.length;i++) {
    const a=calm[i];
    for (let j=i+1;j<calm.length;j++) {
      const b=calm[j];
      if (!compatible(a.squad,b.squad)) continue;
      const radius=radiusOf(a.members[0]), gap=2*radius+rankStep(radius)+1e-8;
      if (a.bounds[0]-b.bounds[1]>gap || b.bounds[0]-a.bounds[1]>gap
        || a.bounds[2]-b.bounds[3]>gap || b.bounds[2]-a.bounds[3]>gap) continue;
      if (!nearEachOther(a.members,b.members)) continue;
      const key=pairKey(a.squad,b.squad);
      let since=before?.get(key);
      if (since===undefined) {
        const alreadyNear=!a.wasEngaged && !b.wasEngaged && nearEachOther(a.members,b.members,previousPositions);
        since=alreadyNear ? s.time-dt : s.time;
      }
      next.set(key,since);
      if (s.time-since+1e-8>=2 && withinMergeLimit(a.squad.type,a.members,b.members)) {
        ready.push([a.squad.id,b.squad.id]);
      }
    }
  }
  mergeRuntime.set(s,next);
  if (ready.length || s.mergeable) s.mergeable=ready;
}

function withinMergeLimit(type,first,second) {
  const level=Math.max(...first.map(unit=>unit.level),...second.map(unit=>unit.level));
  return first.length+second.length<=2*squadSize(type,level);
}

function removeMergeEligibility(s,...ids) {
  const neighbors=mergeRuntime.get(s);
  for (const key of neighbors?.keys()??[]) {
    if (key.split(':').some(id=>ids.includes(Number(id)))) neighbors.delete(key);
  }
  if (s.mergeable) s.mergeable=s.mergeable.filter(pair=>!pair.some(id=>ids.includes(id)));
}

export function mergeSquads(s,team,firstId,secondId) {
  const first=s.squads?.find(g=>g.id===firstId), second=s.squads?.find(g=>g.id===secondId);
  if (s.winner!==null || !first || !second || first.team!==team || !compatible(first,second)) {
    return {ok:false,reason:'Select two allied squads with the same troop, formation and stance.'};
  }
  const a=membersOf(s,first), b=membersOf(s,second);
  if (!a.length || !b.length) return {ok:false,reason:'One squad is no longer on the battlefield.'};
  if (first.engaged || second.engaged || hasTargets(s,first,a) || hasTargets(s,second,b)) {
    return {ok:false,reason:'Both squads must be out of combat.'};
  }
  if (!withinMergeLimit(first.type,a,b)) return {ok:false,reason:'Together those squads exceed the size limit.'};
  const since=mergeRuntime.get(s)?.get(pairKey(first,second));
  if (since===undefined || s.time-since+1e-8<2 || !nearEachOther(a,b)) {
    return {ok:false,reason:'The squads must stay side by side for two seconds.'};
  }
  const members=[...a,...b], named=first.formation!=='free';
  const radius=radiusOf(members[0]);
  const slots=named ? formationSlots(first.formation,members.length,radius,team) : undefined;
  let anchor=centroid(members);
  if (slots) {
    const marginX=radius+Math.max(...slots.map(([x])=>Math.abs(x)));
    const marginZ=radius+Math.max(...slots.map(([,z])=>Math.abs(z)));
    anchor={x:clamp(anchor.x,-W/2+marginX,W/2-marginX),z:clamp(anchor.z,-H/2+marginZ,H/2-marginZ)};
  }
  const merged=createSquad(s,team,first.type,first.hold,first.formation,anchor,[],slots);
  const excluded=new Set(members.map(unit=>unit.id));
  if (slots?.some(([x,z])=>!clearSlot(s,anchor.x+x,anchor.z+z,radius,excluded))) {
    // Fusion is allowed beside obstacles. Keep valid physical positions as its initial ranks.
    merged.ids=members.map(unit=>unit.id);
    merged.slots=members.map(unit=>[unit.x-anchor.x,unit.z-anchor.z]);
    merged.cohesive=false;
  } else {
    setRanks(merged,members,slots);
  }
  s.squads=s.squads.filter(squad=>squad!==first && squad!==second);
  removeMergeEligibility(s,firstId,secondId);
  return {ok:true,squadId:merged.id};
}

function setRanks(squad,members,slots) {
  squad.ids=slots ? assignSlots(members,slots,squad) : members.map(unit=>unit.id);
  squad.slots=slots;
  squad.reforming=Boolean(slots);
  squad.cohesive=false;
}

export function reform(s,team,id,formation) {
  const squad=s.squads?.find(g=>g.id===id);
  if (s.winner!==null || !squad || squad.team!==team || !supportsFormation(squad.type,formation)) {
    return {ok:false,reason:'Choose a formation available to your squad.'};
  }
  if (squad.formation===formation || squad.reforming) {
    return {ok:false,reason:squad.reforming ? 'This squad is already regrouping.' : 'This squad already uses that formation.'};
  }
  const members=membersOf(s,squad);
  if (!members.length || squad.engaged || s.time-runtime(s,squad).lastCombat+1e-8<2 || hasTargets(s,squad,members)) {
    return {ok:false,reason:'This squad needs two seconds out of combat.'};
  }
  const radius=troops[squad.type].radius;
  const slots=formation==='free' ? undefined : formationSlots(formation,members.length,radius,team);
  const excluded=new Set(squad.ids);
  if (slots?.some(([x,z])=>!clearSlot(s,squad.x+x,squad.z+z,radius,excluded))) {
    return {ok:false,reason:'There is no room to reform here.'};
  }
  squad.formation=formation;
  setRanks(squad,members,slots);
  const state=runtime(s,squad);
  state.cohesionFor=0;
  state.contactSince.clear();
  removeMergeEligibility(s,id);
  return {ok:true,squadId:id};
}

function separateUnits(units) {
  for (const unit of units) keepOnGround(unit);
  const cellSize=3, columns=Math.ceil(W/cellSize)+1;
  const cellX=x=>Math.floor((x+W/2)/cellSize);
  const cellZ=z=>Math.floor((z+H/2)/cellSize);
  for (let pass=0;pass<6;pass++) {
    const cells=new Map();
    let overlap=false;
    for (const unit of units) {
      const column=cellX(unit.x), row=cellZ(unit.z), radius=radiusOf(unit);
      for (let r=row-1;r<=row+1;r++) for (let c=column-1;c<=column+1;c++) {
        const nearby=cells.get(r*columns+c);
        if (!nearby) continue;
        for (const other of nearby) {
          let dx=unit.x-other.x, dz=unit.z-other.z;
          const clearance=radius+radiusOf(other);
          const distanceSq=dx*dx+dz*dz;
          if (distanceSq>=(clearance-1e-6)**2) continue;
          const distance=Math.sqrt(distanceSq);
          if (distance<1e-8) {
            const angle=(unit.id+other.id)*2.4;
            dx=Math.cos(angle);
            dz=Math.sin(angle);
          } else {
            dx/=distance;
            dz/=distance;
          }
          // A holding archer yields only to another holding archer.
          const holding=unit.hold===true, otherHolding=other.hold===true;
          const share=holding===otherHolding ? .5 : holding ? 0 : 1;
          const correction=clearance-distance;
          unit.x+=dx*correction*share;
          unit.z+=dz*correction*share;
          other.x-=dx*correction*(1-share);
          other.z-=dz*correction*(1-share);
          overlap=true;
        }
      }
      const key=cellZ(unit.z)*columns+cellX(unit.x);
      const cell=cells.get(key);
      if (cell) cell.push(unit);
      else cells.set(key,[unit]);
    }
    if (!overlap) break;
    for (const unit of units) keepOnGround(unit);
  }
}

function fireArrow(s,team,target,x,z,toX,toZ,damage,{height=1,missed=false}={}) {
  if (missed) {
    const dx=toX-x, dz=toZ-z;
    const offset=(Math.random()<.5 ? -2 : 2)/Math.hypot(dx,dz);
    toX+=dz*offset;
    toZ-=dx*offset;
  }
  const flight=Math.max(.18,Math.hypot(toX-x,toZ-z)/14);
  s.arrows.push({id:++s.serial,team,target,x,z,toX,toZ,damage,height,missed,start:s.time,end:s.time+flight});
}

function defendCastles(s) {
  for (const team of [0,1]) {
    if (s.time+1e-8<s.castleReady[team] || s.hp[team]<=0) continue;
    const z=castleCenters[team];
    let target=null, nearest=castleBow.range**2;
    for (const unit of s.units) {
      if (unit.team===team) continue;
      const distance=unit.x**2+(unit.z-z)**2;
      if (distance<=nearest) {target=unit;nearest=distance;}
    }
    if (!target) continue;
    const towerX=target.x<0?-1.9:1.9;
    const towerZ=z+(target.z<z?-1.05:1.05);
    fireArrow(s,team,target.id,towerX,towerZ,target.x,target.z,castleBow.damage,{height:3.3});
    s.castleReady[team]=s.time+castleBow.interval;
  }
}

export function step(s, dt) {
  if (s.winner!==null) return;
  s.time += dt;
  for (const village of s.villages) for (const [type,house] of Object.entries(village)) {
    if (house.level===0) continue;
    const {size,training}=troopStats(type,house.level);
    house.progress+=dt;
    while (house.progress+1e-8>=training) {
      house.progress=Math.max(0,house.progress-training);
      house.stock.push({count:size,trainedAt:s.time-house.progress});
    }
  }
  defendCastles(s);
  const damage = new Map(), bases = [0,0];
  const groups=[], membership=new Map(), protectedUnits=new Set();
  if (s.squads?.length) {
    const units=new Map(s.units.map(unit=>[unit.id,unit]));
    const impacts=new Set(s.arrows.filter(arrow=>!arrow.missed && arrow.end<=s.time).map(arrow=>arrow.target));
    for (const squad of s.squads) {
      const state=runtime(s,squad), members=squad.ids.map(id=>units.get(id));
      const group={squad,state,members,fighting:false,hurt:false,wasEngaged:squad.engaged};
      groups.push(group);
      if (squad.slots) {
        if (squad.formation==='block' && squad.cohesive && !squad.reforming && members.length>=3) {
          for (const [i,unit] of members.entries()) if (unit && inRank(squad,i,unit)) protectedUnits.add(unit.id);
        }
        group.atCastle=advanceAnchor(squad,members,state,dt);
        group.interrupted=squad.reforming && (squad.ids.some(id=>impacts.has(id)) || hasTargets(s,squad,members.filter(Boolean)));
        state.contacts=new Set();
      }
      for (const [i,id] of squad.ids.entries()) {
        const unit=members[i];
        if (unit) membership.set(id,{group,i,x:unit.x,z:unit.z});
      }
    }
  }
  function strike(target, enemy, amount) {
    if (target===null) bases[enemy] += amount;
    else damage.set(target,(damage.get(target)||0)+amount);
  }
  for (const u of s.units) {
    const stats = troopStats(u.type??'soldier',u.level);
    const holding=u.type==='archer' && u.hold===true;
    const range=holding ? stats.holdRange : stats.range;
    const member=membership.get(u.id), group=member?.group, squad=group?.squad;
    const foe=acquire(s.units,u,stats,range,holding,squad && isLocal(squad),group?.state.contactSince.has(u.id));
    if (foe && group) {
      group.fighting=true;
      if (isLocal(squad)) group.state.contacts.add(u.id);
    }
    const enemy=1-u.team, center=castleCenters[enemy];
    const x=foe?.x??clamp(u.x,-castleHalfWidth,castleHalfWidth);
    const z=foe?.z??clamp(u.z,center-castleHalfDepth,center+castleHalfDepth);
    const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
    const reach=foe ? reachAgainst(range,stats,foe) : range;
    const speed=stats.speed*(squad ? formations[squad.formation].speed : 1);
    u.heading=Math.atan2(dx,dz);
    u.hit=Math.max(0,u.hit-dt);
    if (distance>reach+1e-7) {
      if (squad?.slots && !foe && squad.reforming && group.interrupted) continue;
      if (squad?.slots && !foe && ((squad.reforming && !group.interrupted) || (!holding && !group.atCastle))) {
        const [slotX,slotZ]=orderedSlot(squad,member.i);
        moveToward(u,slotX,slotZ,dt*speed);
        continue;
      }
      if (holding) continue;
      const waypoint=castleDetour(u,x,z,foe ? null : enemy);
      if (waypoint) {
        const wx=waypoint[0]-u.x, wz=waypoint[1]-u.z;
        const fraction=Math.min(1,dt*speed/Math.hypot(wx,wz));
        u.heading=Math.atan2(wx,wz);
        u.x=waypoint[0]-wx*(1-fraction);
        u.z=waypoint[1]-wz*(1-fraction);
      } else {
        const move=Math.min(dt*speed,distance-reach);
        u.x+=dx/distance*move;
        u.z+=dz/distance*move;
      }
    } else if (u.hit===0) {
      u.hit=stats.interval;
      if (u.type==='archer') {
        const falloff=foe?.type==='cavalry' ? archerAccuracy.cavalryFalloffPerTile : archerAccuracy.falloffPerTile;
        const missChance=(distance-archerAccuracy.guaranteedRange)*falloff;
        const missed=missChance>0 && Math.random()<missChance;
        fireArrow(s,u.team,foe?.id??null,u.x,u.z,x,z,stats.attack,{missed});
      } else {
        const bonus=u.type==='cavalry' && foe?.type==='archer' ? stats.archerBonus : 0;
        strike(foe?.id??null,enemy,(stats.attack+bonus)*(protectedUnits.has(foe?.id) ? .90 : 1));
      }
    }
    if (group && distance<=reach+1e-7) group.fighting=true;
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time<arrow.end) return true;
    if (!arrow.missed) strike(arrow.target,1-arrow.team,arrow.damage);
    return false;
  });
  const dealt = [0,0];
  for (const u of s.units) {
    const incoming=damage.get(u.id);
    if (!incoming) continue;
    const {resistance}=troopStats(u.type??'soldier',u.level);
    const loss=Math.min(u.hp,incoming*(1-resistance));
    u.hp-=loss;
    const member=membership.get(u.id);
    if (member && loss>0) member.group.hurt=true;
    dealt[1-u.team]+=loss;
  }
  for (const team of [0,1]) {
    const cost=upgradeCost(upgradesRemaining(s,team));
    if (cost===0) {
      s.upgradeCharge[team]=0;
      continue;
    }
    const enemy=1-team;
    dealt[team]+=Math.min(s.hp[enemy],bases[enemy]);
    const earned=s.upgradeCharge[team]+dealt[team];
    s.upgradeCharge[team]=earned+1e-8>=cost ? cost : earned;
  }
  s.units=s.units.filter(u=>u.hp>0);
  separateUnits(s.units);
  if (groups.length) updateSquads(s,groups,dt,membership);
  s.hp=s.hp.map((v,i)=>Math.max(0,Math.round((v-bases[i])*100)/100));
  if (s.hp.includes(0)) s.winner=s.hp.every(v=>v===0)?2:(s.hp[0]===0?1:0);
}
