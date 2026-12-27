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
      name:'Shieldbearers', description:'March more slowly. Face incoming arrows to intercept shots aimed at allies behind you in any formation.'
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

export const SHIELD_REACH=8, SHIELD_HALF_WIDTH=1.05, SHIELD_MIN_DEPTH=.1, SHIELD_MIN_FRONT=.45;

export function shieldTarget(arrow,target,neighbors) {
  const positioned=point=>Number.isFinite(point.x) && Number.isFinite(point.z);
  if (!isAlive(target) || !positioned(arrow) || !positioned(target)) return target;
  let dx=arrow.x-target.x, dz=arrow.z-target.z;
  const length=Math.hypot(dx,dz);
  if (!Number.isFinite(length) || length<=SHIELD_MIN_DEPTH) return target;
  dx/=length;
  dz/=length;
  // Enclose the part of the shot a shield can cover, including its lateral edges.
  const half=Math.min(length,SHIELD_REACH)/2;
  const midpoint={x:target.x+half*dx,z:target.z+half*dz};
  let intercept=target, interceptionDistance=0;
  for (const shield of neighbors(midpoint,Math.hypot(half,SHIELD_HALF_WIDTH))) {
    if (shield===target || shield.team!==target.team || shield.role!=='shieldbearer' || !isAlive(shield)) continue;
    if (!positioned(shield) || !Number.isFinite(shield.heading)) continue;
    const sx=shield.x-target.x, sz=shield.z-target.z;
    const along=sx*dx+sz*dz;
    if (along<=SHIELD_MIN_DEPTH || along>=length || along>SHIELD_REACH || Math.abs(sx*dz-sz*dx)>SHIELD_HALF_WIDTH) continue;
    // The first shield from the shooter has the largest projection from the target.
    if (along<interceptionDistance || (along===interceptionDistance && shield.id>=intercept.id)) continue;
    const front=Math.sin(shield.heading)*dx+Math.cos(shield.heading)*dz;
    if (front<SHIELD_MIN_FRONT) continue;
    intercept=shield;
    interceptionDistance=along;
  }
  return intercept;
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
