export const PIKE_SETUP = 1.25;
export const PIKE_STAGGER = 1.2;
import {isMounted} from './troop-types.js?v=horse-archer1';

const LONGBOW_SETUP = 1.4;
const LONGBOW_RANGE = 4;
const ARBALETE_RANGE = 6;
const ARBALETE_DAMAGE_BONUS = 17;
const ARBALETE_INTERVAL = 5;
const HEAVY_RECRUIT_COST = 1.25;
const BARRICADE_HP = 115;
const BARRICADE_REACH = 7;
const BARRICADE_CLEARANCE = 2;

export const SPECIALIZATIONS = {
  soldier: {
    shieldbearer: {
      name:'Shieldbearers', description:'Escort a friendly squad and intercept arrows from the front. Both squads march more slowly together.'
    },
    pikeman: {
      name:'Pikemen',
      // planting stays true after setup. The narrower arc only applies once planted.
      orientation:{planting:{turnRate:Math.PI/2},planted:{meleeArc:Math.PI/2}},
      get description() {
        const arc=this.orientation?.planted?.meleeArc;
        const width=arc===undefined ? '' : `${arc*180/Math.PI}° `;
        return `Plant pikes in ${PIKE_SETUP} s to stop cavalry in a ${width}frontal arc. While setting up or planted, pikemen pivot slowly and cannot march.`;
      }
    }
  },
  archer: {
    skirmisher: {
      name:'Skirmishers', description:'Move faster and back away between volleys. Lose two tiles of firing range.'
    },
    longbow: {
      name:'Longbow crews', description:'Gain four tiles of range after 1.4 s of setup. March more slowly.'
    },
    arbalete: {
      name:'Arbalète', description:`Crossbows deal ${ARBALETE_DAMAGE_BONUS} extra damage per bolt and reach ${ARBALETE_RANGE} tiles farther. Reloads take ${ARBALETE_INTERVAL} s.`
    }
  },
  cavalry: {
    scout: {
      name:'Scouts', description:'Capture towers 50% faster and ride faster. Deal less damage.'
    },
    heavy: {
      name:'Heavy riders', description:'A commanded charge disrupts clustered militia. Hit harder, ride more slowly and cost 25% more.'
    }
  },
  horseArcher: {},
  catapult: {},
  batteringRam: {}
};

const canOrder = (state,team) => state.winner===null && (team===0 || team===1);
const isAlive = unit => unit.hp>0;
const distanceSquared = (a,b) => (a.x-b.x)**2+(a.z-b.z)**2;

export function chooseSpecialization(state,team,type,role) {
  if (!canOrder(state,team) || typeof type!=='string' || typeof role!=='string'
    || !Object.hasOwn(SPECIALIZATIONS,type) || !Object.hasOwn(SPECIALIZATIONS[type],role)) return false;
  const house=state.villages[team][type];
  if (house.level<3 || house.specialization) return false;
  house.specialization=role;
  return true;
}

export function specializedRecruitCost(type,role,points) {
  return type==='cavalry' && role==='heavy' ? Math.ceil(points*HEAVY_RECRUIT_COST) : points;
}

export function specializedTroopStats(unit,base) {
  if (!unit.role) return base;
  const stats=roleStats(unit,base);
  const orientation=SPECIALIZATIONS[unit.type]?.[unit.role]?.orientation;
  if (!orientation) return stats;
  const planting=unit.planting ? orientation.planting : undefined;
  const planted=unit.planted ? orientation.planted : undefined;
  // Only modify a private result, never the level table shared by the whole army.
  const result=stats===base ? {...base} : stats;
  result.turnRate=planted?.turnRate??planting?.turnRate??orientation.turnRate??base.turnRate;
  result.meleeArc=planted?.meleeArc??planting?.meleeArc??orientation.meleeArc??base.meleeArc;
  return result;
}

function roleStats(unit,base) {
  switch (unit.role) {
    case 'shieldbearer': return {...base,speed:base.speed*.73};
    case 'pikeman': return {...base,range:base.range+(unit.planted?1.65:0),speed:unit.planting?0:base.speed};
    case 'skirmisher': return {...base,range:base.range-2,holdRange:base.holdRange-2,speed:base.speed*1.22};
    case 'longbow': {
      const gain=unit.setup>=LONGBOW_SETUP ? LONGBOW_RANGE : 0;
      return {...base,range:base.range+gain,holdRange:base.holdRange+gain,speed:base.speed*.86};
    }
    case 'arbalete': return {...base,attack:base.attack+ARBALETE_DAMAGE_BONUS,interval:ARBALETE_INTERVAL,
      range:base.range+ARBALETE_RANGE,holdRange:base.holdRange+ARBALETE_RANGE,accuracyRangeBonus:ARBALETE_RANGE};
    case 'scout': return {...base,attack:base.attack*.78,speed:base.speed*1.16};
    case 'heavy': return {...base,attack:base.attack+1,speed:base.speed*.88};
    default: return base;
  }
}

export function buildRoleIndex(units) {
  const squads=new Map(), escorts=new Map();
  for (const unit of units) {
    if (!isAlive(unit) || !Number.isSafeInteger(unit.squad)) continue;
    if (!squads.has(unit.squad)) squads.set(unit.squad,[]);
    squads.get(unit.squad).push(unit);
    if (unit.role!=='shieldbearer' || unit.escort===undefined) continue;
    if (!escorts.has(unit.escort)) escorts.set(unit.escort,[]);
    escorts.get(unit.escort).push(unit);
  }
  return {squads,escorts};
}

export function orderEscort(state,team,squadId,targetSquadId) {
  if (!canOrder(state,team) || !Number.isSafeInteger(squadId) || !Number.isSafeInteger(targetSquadId) || squadId===targetSquadId) return false;
  const {squads}=buildRoleIndex(state.units);
  const shields=squads.get(squadId), target=squads.get(targetSquadId);
  if (shields?.[0].team!==team || shields[0].role!=='shieldbearer' || target?.[0].team!==team) return false;
  const visited=new Set([squadId]);
  for (let next=target[0]; next; next=squads.get(next.escort)?.[0]) {
    if (visited.has(next.squad)) return false;
    visited.add(next.squad);
  }
  for (const shield of shields) shield.escort=targetSquadId;
  return true;
}

// A local reaction must not permanently turn a planted front away from
// the direction it was guarding. Only the host needs this reference.
const pikeGuards=new WeakMap();
export function pikeGuardHeading(unit) {
  return pikeGuards.get(unit);
}

export function setPikes(state,team,squadId,plant) {
  if (!canOrder(state,team) || !Number.isSafeInteger(squadId) || typeof plant!=='boolean') return false;
  const pikes=state.units.filter(unit=>unit.squad===squadId && unit.team===team && unit.role==='pikeman' && isAlive(unit));
  for (const pike of pikes) {
    if (Boolean(pike.planting)===plant) continue;
    if (plant) pikeGuards.set(pike,pike.heading);
    else pikeGuards.delete(pike);
    pike.planting=plant;
    pike.planted=false;
    pike.setup=0;
  }
  return pikes.length>0;
}

const escortFrames = new WeakMap();
// Mean resultant length of the escorted headings below which they share no facing.
const ESCORT_ALIGNMENT = .8;

// Every shield of a squad measures the same escorted squad. The frame is reused
// only while each escorted ally keeps the pose it was computed from.
function escortFrame(target,team) {
  const count=target.length, known=escortFrames.get(target);
  let same=known!==undefined && known.team===team && known.poses.length===3*count;
  for (let i=0;same && i<count;i++) {
    const ally=target[i], {poses}=known;
    same=poses[3*i]===ally.x && poses[3*i+1]===ally.z && poses[3*i+2]===ally.heading;
  }
  if (same) return known;
  const poses=[];
  let x=0, z=0, dx=0, dz=0;
  for (const ally of target) {
    poses.push(ally.x,ally.z,ally.heading);
    x+=ally.x;
    z+=ally.z;
    dx+=Math.sin(ally.heading);
    dz+=Math.cos(ally.heading);
  }
  x/=count;
  z/=count;
  // A jostled squad faces every way. Without a clear shared facing, the shields keep to the
  // team's advance, so their wall does not swing around the archers and cut across their path.
  const magnitude=Math.hypot(dx,dz), aligned=magnitude>=ESCORT_ALIGNMENT*count;
  dx=aligned ? dx/magnitude : 0;
  dz=aligned ? dz/magnitude : team===0?-1:1;

  let front=0, width=0;
  for (const ally of target) {
    front=Math.max(front,(ally.x-x)*dx+(ally.z-z)*dz);
    width=Math.max(width,Math.abs((ally.x-x)*dz-(ally.z-z)*dx));
  }
  const frame={team,poses,x,z,dx,dz,front,width};
  escortFrames.set(target,frame);
  return frame;
}

export function roleTarget(unit,squads) {
  if (unit.role!=='shieldbearer' || unit.escort===undefined) return null;
  const target=squads.get(unit.escort);
  if (!target?.length || target[0].team!==unit.team) return null;
  const {x,z,dx,dz,front,width}=escortFrame(target,unit.team);
  const shields=squads.get(unit.squad);
  const columns=Math.min(7,shields.length,Math.max(3,Math.ceil(width*2+2)));
  const index=shields.indexOf(unit), row=Math.floor(index/columns);
  const ahead=front+1.4-row*1.17;
  const across=(index%columns-(columns-1)/2)*1.17;
  return {x:x+ahead*dx+across*dz,z:z+ahead*dz-across*dx,reach:.5,heading:Math.atan2(dx,dz)};
}

export function shieldTarget(arrow,target,escorts) {
  const shields=escorts.get(target.squad);
  if (!shields?.length) return target;
  let dx=arrow.x-target.x, dz=arrow.z-target.z;
  const length=Math.hypot(dx,dz);
  if (length<.001) return target;
  dx/=length;
  dz/=length;
  let intercept=target, interceptionDistance=.1;
  for (const shield of shields) {
    const sx=shield.x-target.x, sz=shield.z-target.z;
    const along=sx*dx+sz*dz;
    const front=Math.sin(shield.heading)*dx+Math.cos(shield.heading)*dz;
    if (front<.45 || along<=interceptionDistance || along>=length || along>8 || Math.abs(sx*dz-sz*dx)>1.05) continue;
    intercept=shield;
    interceptionDistance=along;
  }
  return intercept;
}

export function escortSpeed(unit,speed,escorts) {
  const shields=escorts.get(unit.squad);
  return shields?.some(shield=>distanceSquared(unit,shield)<9**2) ? Math.min(speed,1.4) : speed;
}

export function roleSearchRange(unit,range,alreadySpecialized=false) {
  if (unit.role==='longbow') return range+LONGBOW_RANGE;
  if (unit.role==='arbalete' && !alreadySpecialized) return range+ARBALETE_RANGE;
  return range;
}

export function prepareRole(unit,dt,foe,inPosition=false) {
  if (unit.stagger>0) unit.stagger=Math.max(0,unit.stagger-dt);
  if (unit.role==='pikeman' && unit.planting) {
    unit.setup=Math.min(PIKE_SETUP,(unit.setup??0)+dt);
    unit.planted=unit.setup>=PIKE_SETUP-1e-8;
  }
  if (unit.role==='longbow') {
    unit.setup=foe || inPosition ? Math.min(LONGBOW_SETUP,(unit.setup??0)+dt+1e-10) : 0;
  }
}

export function roleCanAttack(unit) {
  return unit.role!=='pikeman' || !unit.planting || unit.planted;
}

export function roleStops(unit) {
  return unit.stagger>0 || unit.planting===true || (unit.role==='longbow' && unit.setup>0 && unit.setup<LONGBOW_SETUP);
}

export function roleMoveTarget(unit,foe,range,skirmishSpacing) {
  if (unit.hold || !foe || (skirmishSpacing===undefined && (unit.role!=='skirmisher' || unit.hit<=.2))) return null;
  const distance=Math.hypot(unit.x-foe.x,unit.z-foe.z), spacing=range*(skirmishSpacing??.7);
  if (distance<.001 || distance>=spacing) return null;
  return {x:foe.x+(unit.x-foe.x)*spacing/distance,z:foe.z+(unit.z-foe.z)*spacing/distance,reach:0};
}

export function pikeHit(unit,foe,strike) {
  if (unit.role!=='pikeman' || !unit.planted || !isMounted(foe.type)) return false;
  strike(foe.id,foe.team,5);
  return true;
}

export function heavyChargeHit(foe,nearby,strike) {
  if (!foe.militia) return;
  const cluster=[];
  for (const other of nearby) {
    if (other!==foe && other.team===foe.team && other.militia && other.hp>0 && distanceSquared(foe,other)<2.6**2) cluster.push(other);
  }
  if (cluster.length<2) return;
  strike(foe.id,foe.team,4);
  for (const other of cluster) {
    other.stagger=Math.max(other.stagger??0,.65);
    strike(other.id,other.team,6);
  }
}

export function towerCaptureRate(units) {
  return units.some(unit=>unit.role==='scout') ? 1.5 : 1;
}

function rectanglesOverlap(a,b,clearance=0) {
  return Math.abs(a.x-b.x)<a.halfWidth+b.halfWidth+clearance && Math.abs(a.z-b.z)<a.halfDepth+b.halfDepth+clearance;
}

function rectangleNearCircle(rect,circle,radius) {
  const dx=Math.max(0,Math.abs(rect.x-circle.x)-rect.halfWidth);
  const dz=Math.max(0,Math.abs(rect.z-circle.z)-rect.halfDepth);
  return dx*dx+dz*dz<radius*radius;
}

export function barricadePreview(state,team,squadId,x,z,orientation,field) {
  const rect={x,z,halfWidth:orientation==='x'?3:.65,halfDepth:orientation==='x'?.65:3,legal:false};
  if (!canOrder(state,team) || !Number.isSafeInteger(squadId) || !Number.isFinite(x) || !Number.isFinite(z) || !['x','z'].includes(orientation)) return rect;
  if (Math.abs(x)+rect.halfWidth+BARRICADE_CLEARANCE>field.halfWidth || Math.abs(z)+rect.halfDepth+BARRICADE_CLEARANCE>field.halfDepth) return rect;
  for (const side of [-1,1]) for (const end of [-1,1]) {
    if (!field.contains(x+side*(rect.halfWidth+BARRICADE_CLEARANCE),z+end*(rect.halfDepth+BARRICADE_CLEARANCE))) return rect;
  }
  if (!state.units.some(unit=>unit.squad===squadId && unit.team===team && unit.role==='engineer' && unit.engineerReady && isAlive(unit) && distanceSquared(unit,rect)<=BARRICADE_REACH**2)) return rect;
  for (const center of field.castleCenters) {
    const exit={x:0,z:center-Math.sign(center)*2,halfWidth:field.castleHalfWidth+4,halfDepth:field.castleHalfDepth+6};
    if (rectanglesOverlap(rect,exit)) return rect;
  }
  if (state.towers.some(tower=>rectangleNearCircle(rect,tower,Math.max(tower.radius,tower.spawnRadius)+BARRICADE_CLEARANCE))) return rect;
  if (state.barricades.some(wall=>rectanglesOverlap(rect,wall,BARRICADE_CLEARANCE))) return rect;
  if (state.rallies?.some(rally=>rectangleNearCircle(rect,rally,1))) return rect;
  if (state.units.some(unit=>{
    const radius=field.radiusOf(unit);
    return isAlive(unit) && Math.abs(unit.x-x)<rect.halfWidth+radius && Math.abs(unit.z-z)<rect.halfDepth+radius;
  })) return rect;
  rect.legal=true;
  return rect;
}

export function placeBarricade(state,team,squadId,x,z,orientation,field) {
  const {halfWidth,halfDepth,legal}=barricadePreview(state,team,squadId,x,z,orientation,field);
  if (!legal) return false;
  state.barricades.push({id:++state.serial,team,x,z,halfWidth,halfDepth,hp:BARRICADE_HP,maxHp:BARRICADE_HP});
  for (const unit of state.units) if (unit.squad===squadId) unit.engineerReady=false;
  return true;
}
