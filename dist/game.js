import {assignSlots, formations, formationColumns, formationSlots, formationSpacing, freeSpacing, isCrowdFormation,
  rankStep, supportsFormation, supportsFormationResize} from './formations.js?v=formation-cohesion1';
import {updateAlliedPassages, WEAVE_CONTACT} from './allied-passage.js?v=allied-passage4';
import {angleDifference, mountedStep, mountedSubstep} from './mounted-motion.js?v=movement2';
import {advanceColumn,columnPath} from './column-path.js?v=movement2';

import {
  barricadePreview as previewBarricade, placeBarricade as buildBarricade,
  buildRoleIndex, escortSpeed, heavyChargeHit, prepareRole, roleCanAttack, roleHit, roleMoveTarget,
  roleSearchRange, roleStops, roleTarget, shieldTarget, specializedRecruitCost,
  specializedTroopStats, towerCaptureRate
} from './specializations.js?v=cavalry1';

export {chooseSpecialization, orderEscort, setPikes} from './specializations.js?v=cavalry1';

export const W = 180, H = 120, CASTLE_Z = H/2-4;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const DEPLOY_LINE = H/6;
export const LANE_EDGE = W/6;
export const WAVE_INTERVAL = 20, WAVE_SIZE = 6;
export const TOWER_UNLOCK_TIME = 300, TOWER_CAPTURE_TIME = 5, TOWER_COOLDOWN = 20;
export const RECRUIT_RATE = 1, STARTING_RECRUIT_POINTS = 150;
export const MAX_RALLY_WAYPOINTS = 12;
export const soldier = {hp:60, attack:4, speed:1.9, range:1.05, interval:.85, cost:30, batch:4, radius:.52};
export const archer = {hp:36, attack:3, speed:1.7, range:10, holdRange:16, interval:1.2, cost:36, batch:2, radius:.50};
export const cavalry = {hp:78, attack:4, archerBonus:2, speed:3.8, range:1.35, interval:.9, cost:46, batch:1, radius:.74};
export const troops = {soldier, archer, cavalry};

const castleHalfWidth = CASTLE_WIDTH/2, castleHalfDepth = CASTLE_DEPTH/2;
const castleCenters = [CASTLE_Z,-CASTLE_Z];
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const radiusOf = unit => troops[unit.type??'soldier'].radius;
const validTeam = team => team===0 || team===1;
const validType = type => typeof type==='string' && Object.hasOwn(troops,type);
const timeTolerance = 1e-8;
const MAX_SQUAD_SIZE = 100;
const REGROUP_INTERVAL = .5;
const towerLocations = [
  {id:'west',x:-W/3,z:0,radius:5,spawnRadius:6},
  {id:'east',x:W/3,z:0,radius:5,spawnRadius:6}
];
const barricadeField = {halfWidth:W/2,halfDepth:H/2,castleCenters,castleHalfWidth,castleHalfDepth,radiusOf};

const castleBow = {range:7, damage:4, interval:1.5};
const archerAccuracy = {guaranteedRange:5, falloffPerTile:.04, cavalryFalloffPerTile:.06};
export const CASTLE_HP = 1000;
const STARTING_HOUSE_LEVEL = 1;
const BASE_UPGRADE_DAMAGE = 600;
const UPGRADE_DAMAGE_PER_LEVEL = 50;
export const MAX_LEVEL = 10;
export const UPGRADE_LIMIT = Math.floor(Object.keys(troops).length*MAX_LEVEL*2/3);

const upgrades = {
  soldier: {attack:.1, resistance:.027},
  archer: {attack:.28, resistance:.018, range:.3},
  cavalry: {attack:.5, resistance:.024}
};

const troopLevels = Object.fromEntries(Object.entries(troops).map(([type,base])=>{
  const gain=upgrades[type];
  return [type,Array.from({length:MAX_LEVEL},(_,rank)=>{
    const rangeGain=rank*(gain.range??0);
    return {
      ...base,
      size:base.batch*5+rank,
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
  // The local admin console can supply prebuilt squads for testing.
  return {level:STARTING_HOUSE_LEVEL, stock:[]};
}
export function create() {
  const village = () => Object.fromEntries(Object.keys(troops).map(type=>[type,newHouse()]));
  const s = {
    time:0, nextWaveAt:WAVE_INTERVAL,
    hp:[CASTLE_HP,CASTLE_HP], upgradeCharge:[BASE_UPGRADE_DAMAGE,BASE_UPGRADE_DAMAGE],
    recruitPoints:[STARTING_RECRUIT_POINTS,STARTING_RECRUIT_POINTS],
    castleReady:[0,0], villages:[village(),village()],
    towers:towerLocations.map(tower=>({...tower,owner:null,capturing:null,progress:0,readyAt:0,contested:false})),
    rallies:castleCenters.map(z=>({x:0,z:z*.68})),
    units:[], arrows:[], barricades:[], squads:[], serial:0, winner:null
  };
  spawnWave(s);
  return s;
}
export function snapshot(game) {
  // Guests render physical positions and squad membership. Only the host needs ideal slots.
  return {...game,squads:(game.squads??[]).map(({slots,...squad})=>squad)};
}
export function upgradesRemaining(s,team) {
  const spent=Object.values(s.villages[team]).reduce((total,house)=>total+Math.max(0,house.level-STARTING_HOUSE_LEVEL),0);
  return Math.max(0,UPGRADE_LIMIT-spent);
}
export function upgradeCost(upgradesLeft) {
  if (upgradesLeft===0) return 0;
  return BASE_UPGRADE_DAMAGE+(UPGRADE_LIMIT-upgradesLeft)*UPGRADE_DAMAGE_PER_LEVEL;
}
export function upgradeProgress(charge,remaining) {
  let ready=0, cost=upgradeCost(remaining);
  while (cost && charge+timeTolerance>=cost) {
    charge=Math.max(0,charge-cost);
    ready++;
    cost=upgradeCost(remaining-ready);
  }
  return {ready,cost,progress:cost ? charge : 0};
}
export function upgrade(s,team,type) {
  if (s.winner!==null || !validTeam(team) || !validType(type)) return false;
  const house=s.villages[team][type];
  const remaining=upgradesRemaining(s,team), cost=upgradeCost(remaining);
  if (house.level>=MAX_LEVEL || cost===0 || s.upgradeCharge[team]+timeTolerance<cost) return false;
  house.level++;
  s.upgradeCharge[team]=remaining===1 ? 0 : Math.max(0,s.upgradeCharge[team]-cost);
  return true;
}
export function squadCost(type,house) {
  return house.level>0 && house.stock.length ? 0
    : specializedRecruitCost(type,house.specialization,troops[type].cost);
}
export function canRecruit(s,team,type) {
  if (s.winner!==null || !validTeam(team) || !validType(type)) return false;
  const house=s.villages[team][type];
  return house.level>0 && s.recruitPoints[team]+timeTolerance>=squadCost(type,house);
}
export function openGround(team,x,z) {
  return validTeam(team) && Number.isFinite(x) && Number.isFinite(z) && Math.abs(x)<=W/2 && Math.abs(z)<=H/2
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
function insideBarricade(x,z,radius,barricade) {
  return Math.abs(x-barricade.x)<barricade.halfWidth+radius
    && Math.abs(z-barricade.z)<barricade.halfDepth+radius;
}
function towerById(s,id) {
  return s.towers.find(tower=>tower.id===id);
}
function validDestination(s,id) {
  return id==='castle' || Boolean(towerById(s,id));
}
export function laneDestination(x) {
  return x < -LANE_EDGE ? 'west' : x > LANE_EDGE ? 'east' : 'castle';
}
function withinRadius(x,z,point,radius) {
  return (x-point.x)**2+(z-point.z)**2<=radius**2;
}
export function towersUnlocked(s) {
  return s.time+timeTolerance>=TOWER_UNLOCK_TIME;
}
export function towerContested(s,tower) {
  if (!towersUnlocked(s)) return false;
  if (tower.owner!==null) {
    return s.units.some(u=>u.hp>0 && u.team!==tower.owner && withinRadius(u.x,u.z,tower,tower.radius));
  }
  return s.units.some(u=>u.hp>0 && u.team===0 && withinRadius(u.x,u.z,tower,tower.radius))
    && s.units.some(u=>u.hp>0 && u.team===1 && withinRadius(u.x,u.z,tower,tower.radius));
}
function clearPlacement(s,x,z,radius,excluded) {
  return !insideCastle(x,z,radius)
    && !s.barricades.some(b=>insideBarricade(x,z,radius,b))
    && !s.units.some(u=>!excluded?.has(u.id) && overlapsUnit(x,z,radius,u));
}
function spawnWave(s) {
  const spacing=2*soldier.radius+.25;
  for (const team of [0,1]) {
    const side=team===0 ? 1 : -1;
    const front=CASTLE_Z-castleHalfDepth-soldier.radius-.3;
    const positions=[];
    for (let row=0;row<8 && positions.length<WAVE_SIZE;row++) {
      for (const x of [-spacing,0,spacing]) {
        const z=side*(front-row*spacing);
        if (positions.length<WAVE_SIZE && clearPlacement(s,x,z,soldier.radius)) positions.push({x,z});
      }
    }
    // The automatic wave still leaves on time when an army crowds the exit.
    while (positions.length<WAVE_SIZE) {
      const index=positions.length;
      positions.push({x:(index%3-1)*spacing,z:side*(front-Math.floor(index/3)*spacing)});
    }
    for (const {x,z} of positions) {
      s.units.push({
        id:++s.serial,type:'soldier',level:1,team,x,z,hp:soldier.hp,hit:0,
        heading:team?0:Math.PI,hold:false,militia:true,wave:s.time,destination:'castle',order:'march'
      });
    }
  }
}
export function deploymentPreview(s,team,x,z,type='soldier',hold=false,options={}) {
  if (typeof options==='string') options={formation:options};
  if (s.winner!==null || !validTeam(team) || !validType(type)
    || !Number.isFinite(x) || !Number.isFinite(z) || !options || typeof options!=='object') return null;
  const {rally=false,spawn='home',engineer=false,formation='free'}=options;
  const {destination=spawn==='home' && !hold ? laneDestination(x) : 'castle'}=options;
  const house=s.villages[team][type], hasShields=!engineer && house.specialization==='shieldbearer';
  if (!supportsFormation(type,formation,hasShields) || !validDestination(s,destination) || typeof rally!=='boolean'
    || typeof engineer!=='boolean' || (engineer && type!=='soldier')) return null;
  if (!canRecruit(s,team,type)) return null;
  const available=house.stock.length ? squadCount(house.stock[0]) : squadSize(type,house.level);
  if (!Number.isSafeInteger(available) || available<=0) return null;
  const tower=spawn==='home' ? null : towerById(s,spawn);
  if (spawn==='home') {
    if (!openGround(team,x,z)) return null;
  } else if (!tower || !towersUnlocked(s) || tower.owner!==team || tower.readyAt>s.time+timeTolerance
    || towerContested(s,tower) || !withinRadius(x,z,tower,tower.spawnRadius)) return null;

  const count=engineer===true ? 3 : available;
  const {radius}=troops[type], spacing=2*radius+.12, side=team===0?1:-1;
  const offsets=formationSlots(formation,count,radius,team,undefined,hasShields ? count : 0);
  const colMargin=Math.max(...offsets.map(([x])=>Math.abs(x)));
  const rowMargin=Math.max(...offsets.map(([,z])=>Math.abs(z)));
  if (radius+colMargin>W/2 || (!tower && 2*(radius+rowMargin)>H/2-DEPLOY_LINE)) return null;
  const cx=tower ? x : clamp(x,-W/2+radius+colMargin,W/2-radius-colMargin);
  const cz=tower ? z : clamp(Math.abs(z),DEPLOY_LINE+radius+rowMargin,H/2-radius-rowMargin)*side;
  const positions=[];
  function tryPlace(px,pz) {
    if (positions.length===count || Math.abs(px)>W/2-radius || Math.abs(pz)>H/2-radius) return;
    if (tower ? !withinRadius(px,pz,tower,tower.spawnRadius-radius) : pz*side<DEPLOY_LINE+radius) return;
    if (!clearPlacement(s,px,pz,radius) || positions.some(u=>overlapsUnit(px,pz,radius,u))) return;
    positions.push({x:px,z:pz,type});
  }
  for (const [dx,dz] of offsets) tryPlace(cx+dx,cz+dz);
  if (formation!=='free' && positions.length!==count) return null;
  // Fill blocked formation slots on nearby open ground before spending the squad.
  tryPlace(cx,cz);
  const maxRing=Math.ceil((tower ? 2*tower.spawnRadius : W)/spacing);
  for (let ring=1;positions.length<count && ring<=maxRing;ring++) {
    for (let offset=-ring;offset<=ring;offset++) {
      tryPlace(cx+offset*spacing,cz-ring*spacing*side);
      tryPlace(cx+offset*spacing,cz+ring*spacing*side);
    }
    for (let offset=1-ring;offset<ring;offset++) {
      tryPlace(cx-ring*spacing,cz+offset*spacing*side);
      tryPlace(cx+ring*spacing,cz+offset*spacing*side);
    }
  }
  if (positions.length<count) return null;
  const holding=hold===true && !rally;
  const route=[{x:cx,z:cz}];
  if (rally===true) route.push({...s.rallies[team]});
  else if (!holding) {
    const target=towerById(s,destination);
    route.push(target ? {x:target.x,z:target.z} : {x:clamp(cx,-castleHalfWidth,castleHalfWidth),z:castleCenters[1-team]});
  }
  return {positions,route,destination,formation,holding};
}
export function previewDeploy(s,team,x,z,type='soldier',formation='free',hold=false,options={}) {
  const preview=deploymentPreview(s,team,x,z,type,hold,{...options,formation});
  return preview ? {ok:true,...preview} : {ok:false,reason:'The formation is blocked or the squad is unavailable.'};
}
export function deploy(s,team,x,z,type='soldier',hold=false,options={}) {
  if (typeof options==='string') options={formation:options};
  const preview=deploymentPreview(s,team,x,z,type,hold,options);
  if (!preview) return false;
  const {rally=false,spawn='home',engineer=false}=options;
  const {destination,formation,holding}=preview;
  const house=s.villages[team][type];
  const role=engineer===true ? 'engineer' : house.specialization;
  const count=preview.positions.length;
  const slots=isCrowdFormation(formation) ? undefined
    : formationSlots(formation,count,troops[type].radius,team,undefined,role==='shieldbearer' ? count : 0);
  const squad=createSquad(s,team,type,holding,formation,preview.route[0],[],slots);
  if (house.stock.length) house.stock.shift();
  else s.recruitPoints[team]=Math.max(0,s.recruitPoints[team]-squadCost(type,house));
  if (spawn!=='home') towerById(s,spawn).readyAt=s.time+TOWER_COOLDOWN;
  for (const position of preview.positions) {
    const unit={
      id:++s.serial,squad:squad.id,type,level:house.level,team,x:position.x,z:position.z,
      hp:troops[type].hp,hit:0,heading:team?0:Math.PI,hold:holding,destination
    };
    if (role) unit.role=role;
    if (role==='engineer') unit.engineerReady=true;
    if (!holding) giveOrder(unit,destination,rally);
    s.units.push(unit);
    squad.ids.push(unit.id);
  }
  runtime(s,squad).originalSize=squad.ids.length;
  return true;
}
function clearSlot(s,x,z,radius,excluded) {
  return Math.abs(x)<=W/2-radius+1e-8 && Math.abs(z)<=H/2-radius+1e-8 && clearPlacement(s,x,z,radius,excluded);
}

function createSquad(s,team,type,hold,formation,anchor,ids,slots) {
  const squad={id:++s.serial,team,type,hold,formation, ...anchor,ids,
    cohesive:formation!=='free',engaged:false};
  if (slots) squad.slots=slots;
  (s.squads??=[]).push(squad);
  runtime(s,squad);
  return squad;
}

function giveOrder(unit,destination,rally=false) {
  crowdRoutes.delete(unit);
  delete unit.rallyX;
  delete unit.rallyZ;
  unit.destination=destination;
  unit.order=rally ? 'rally' : destination==='castle' ? 'march' : 'tower';
  if (unit.order!=='march') {
    unit.originX=unit.x;
    unit.originZ=unit.z;
  } else {
    delete unit.originX;
    delete unit.originZ;
  }
}
function setRallyLeg(unit,goal) {
  giveOrder(unit,goal.target??goal.destination,goal.destination==='point');
  if (goal.destination==='squad') unit.order='focus';
  else if (goal.destination==='point') {
    unit.rallyX=goal.x;
    unit.rallyZ=goal.z;
  }
}
function onField(x,z,margin=0) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x)<=W/2-margin && Math.abs(z)<=H/2-margin;
}
function rallyAttack(s,team,x,z,target) {
  if (!validTeam(team) || !onField(x,z) || typeof target!=='string') return null;
  const key=/^(?:\d+|wave-([01])-\d+)$/.exec(target);
  if (!key || key[1]===String(team)) return null;
  const members=s.units.filter(unit=>unit.hp>0 && rallySquadKey(unit)===target);
  if (members.some(unit=>unit.team===team)) return null;
  // The target may be eliminated between drawing a route and submitting it.
  return {destination:'squad',target,...(members.length ? centroid(members) : {x,z})};
}
export function rallyWaypoint(s,x,z,team,target) {
  if (target!==undefined) return rallyAttack(s,team,x,z,target);
  const clearance=cavalry.radius;
  if (!onField(x,z,clearance) || insideCastle(x,z,clearance)
    || s.barricades.some(wall=>insideBarricade(x,z,clearance,wall))) return null;
  return {destination:'point',x,z};
}
export function rallyGoal(s,team,x,z,target) {
  if (target!==undefined) return rallyAttack(s,team,x,z,target);
  if (!validTeam(team) || !onField(x,z)) return null;
  const tower=s.towers.find(tower=>withinRadius(x,z,tower,tower.radius));
  if (tower) return {destination:tower.id,x:tower.x,z:tower.z};
  const side=z<0 ? 1 : 0;
  if (insideCastle(x,z,1.8)) {
    return {destination:side===team ? 'point' : 'castle',x:0,z:castleCenters[side]};
  }
  if (s.barricades.some(wall=>insideBarricade(x,z,0,wall))) return null;
  return {destination:'point',x,z};
}
export function sameTroopGroup(unit,other) {
  return unit.team===other.team && (unit.id===other.id
    || (unit.squad!==undefined && unit.squad===other.squad)
    || (unit.militia && other.militia && unit.wave!==undefined && unit.wave===other.wave));
}
export function movementSquads(s,team,id) {
  const squad=s.squads.find(group=>group.team===team && group.id===id);
  if (squad?.moveGroup===undefined) return [];
  const linked=s.squads.filter(group=>group.team===team && group.moveGroup===squad.moveGroup).map(group=>group.id);
  return linked.length>1 ? linked : [];
}
const linkLayouts=new WeakMap();

function captureLinkLayout(s,squads) {
  const {squads:unitsBySquad}=buildRoleIndex(s.units);
  const layout=new Map(squads.map(squad=>{
    const units=unitsBySquad.get(squad.id);
    const center=!squad.slots && units?.length ? centroid(units) : squad;
    return [squad.id,{x:center.x,z:center.z}];
  }));
  for (const squad of squads) linkLayouts.set(squad,layout);
  return layout;
}

export function linkSquads(s,team,ids) {
  const selected=ownedSquads(s,team,ids);
  if (!selected || selected.length<2) return false;
  const existing=selected.find(squad=>squad.moveGroup!==undefined)?.moveGroup;
  if (existing!==undefined && selected.every(squad=>squad.moveGroup===existing)) return false;
  const members=new Set(selected.flatMap(squad=>[squad.id,...movementSquads(s,team,squad.id)]));
  if (members.size>MAX_SQUAD_SIZE) return false;
  const squads=s.squads.filter(squad=>members.has(squad.id));
  if (squads.some(squad=>squad.chargePhase)) return false;
  const group=existing??++s.serial;
  captureLinkLayout(s,squads);
  for (const squad of squads) {
    squad.moveGroup=group;
    delete runtime(s,squad).linkMove;
    stopLinkedAttack(s,squad);
  }
  return true;
}
export function groupSquads(s,team,source,target) {
  return linkSquads(s,team,[source,target]);
}
export function ungroupSquad(s,team,id) {
  return unlinkSquads(s,team,[id]);
}
export function unlinkSquads(s,team,ids) {
  const selected=ownedSquads(s,team,ids);
  if (!selected) return false;
  const groups=new Set(selected.filter(squad=>movementSquads(s,team,squad.id).length).map(squad=>squad.moveGroup));
  if (!groups.size) return false;
  const remaining=new Map(), removed=new Set(selected);
  for (const squad of s.squads) if (groups.has(squad.moveGroup) && !removed.has(squad)) {
    remaining.set(squad.moveGroup,(remaining.get(squad.moveGroup)??0)+1);
  }
  for (const squad of s.squads) if (groups.has(squad.moveGroup)
    && (removed.has(squad) || (remaining.get(squad.moveGroup)??0)<2)) {
    delete squad.moveGroup;
    delete runtime(s,squad).linkMove;
    stopLinkedAttack(s,squad);
  }
  return true;
}
export function rallySquadKey(unit) {
  return unit.squad===undefined ? `wave-${unit.team}-${unit.wave??unit.id}` : String(unit.squad);
}
export function redirect(s,team,unitId,x,z,squad,wave,waypoints=[],target,reposition=false) {
  if (s.winner!==null || !validTeam(team) || !Number.isSafeInteger(unitId) || typeof reposition!=='boolean') return false;
  const goal=rallyGoal(s,team,x,z,target);
  if (!goal || !Array.isArray(waypoints) || waypoints.length>MAX_RALLY_WAYPOINTS) return false;
  const steps=Array.from(waypoints,point=>rallyWaypoint(s,point?.x,point?.z,team,point?.target));
  if (steps.some(point=>!point)) return false;
  const [first,...remaining]=[...steps,goal];
  const picked=s.units.find(unit=>unit.team===team && unit.hp>0 && unit.id===unitId)
    ?? {id:unitId,team,squad:Number.isSafeInteger(squad) ? squad : undefined,militia:Number.isFinite(wave),wave};
  const linked=movementSquads(s,team,picked.squad);
  const route=[...steps,goal];
  if (linked.length && (reposition || route.some(leg=>leg.target) || goal.destination!=='castle')) {
    const squads=ownedSquads(s,team,linked);
    if (!squads) return false;
    const leader=squads.find(group=>group.id===picked.squad);
    if (reposition && (goal.destination==='castle' || route.some(leg=>leg.target))) return false;
    const moving=reposition ? [leader] : squads;
    const layout=reposition ? layoutFor(s,squads,leader) : null;
    const plan=planLinkedMove(s,moving,leader,route);
    if (!plan) return false;
    if (reposition) {
      const moveGroup=leader.moveGroup, reference=layout.get(leader.id);
      const translation=linkTranslation(s,leader,layout,moveGroup)
        ?? {x:leader.x-reference.x,z:leader.z-reference.z};
      plan.reposition={layout,moveGroup,translation};
    }
    startLinkedLeg(s,plan,moving,buildRoleIndex(s.units).squads);
    return true;
  }
  const troops=s.units.filter(unit=>unit.hp>0 && sameTroopGroup(unit,picked));
  const redirected=new Set(troops.map(unit=>unit.squad));
  const groups=s.squads.filter(group=>redirected.has(group.id));
  applyRedirect(s,first,troops,groups,remaining);
  return troops.length>0;
}

function releaseSpecialOrders(unit) {
  delete unit.escort;
  if (unit.planting) {
    unit.planting=false;
    unit.planted=false;
  }
  if (unit.setup) unit.setup=0;
}

function applyRedirect(s,goal,troops,groups,remaining=[]) {
  for (const key of new Set(troops.map(rallySquadKey))) {
    if (remaining.length || goal.target) (s.rallyRoutes??={})[key]=remaining;
    else if (s.rallyRoutes) delete s.rallyRoutes[key];
  }
  for (const troop of troops) {
    setRallyLeg(troop,goal);
    troop.hold=false;
    releaseSpecialOrders(troop);
  }
  for (const group of groups) {
    group.hold=false;
    const state=runtime(s,group);
    finishCharge(s,group,state);
    state.contactSince.clear();
    state.attack=state.retaliation=state.engagement=state.join=undefined;
    state.facingGoal=undefined;
    state.keepHeading=false;
    state.turning=false;
    delete state.passage;
    delete state.passageRecovery;
    delete state.crowdHome;
    delete state.looseHome;
    delete state.linkMove;
    delete state.linkAttack;
    state.manualMove=true;
    removeMergeEligibility(s,group.id);
  }
}

function ownedSquads(s,team,ids) {
  if (s.winner!==null || !validTeam(team) || !Array.isArray(ids) || !ids.length || ids.length>MAX_SQUAD_SIZE) return null;
  const unique=new Set(ids);
  const groups=new Map(s.squads.filter(group=>group.team===team).map(group=>[group.id,group]));
  const selected=[...unique].map(id=>groups.get(id));
  return selected.every(Boolean) ? selected : null;
}

function layoutFor(s,squads,leader) {
  let layout=linkLayouts.get(leader);
  if (!layout || squads.some(squad=>linkLayouts.get(squad)!==layout || !layout.has(squad.id))) {
    layout=captureLinkLayout(s,squads);
  }
  return layout;
}

function linkTranslation(s,squad,layout,moveGroup) {
  const allies=s.squads.filter(ally=>ally!==squad && ally.team===squad.team
    && ally.moveGroup===moveGroup && linkLayouts.get(ally)===layout && !runtime(s,ally).linkMove?.reposition);
  if (!allies.length) return null;
  const current=centroid(allies), reference=centroid(allies.map(ally=>layout.get(ally.id)));
  return {x:current.x-reference.x,z:current.z-reference.z};
}

function updateLinkReference(s,squad,{layout,moveGroup,translation}) {
  if (squad.moveGroup!==moveGroup || linkLayouts.get(squad)!==layout) return;
  const {x,z}=linkTranslation(s,squad,layout,moveGroup)??translation;
  layout.set(squad.id,{x:squad.x-x,z:squad.z-z});
}

function planLinkedMove(s,squads,leader,goals,{occupied,ranks}={}) {
  const layout=layoutFor(s,squads,leader);
  const origin=layout.get(leader.id);
  const footprint=squads.map(squad=>{
    const point=layout.get(squad.id), radius=troops[squad.type].radius;
    const slots=ranks?.get(squad.id)??squad.slots??squadFormationSlots(squad);
    return {squad,radius,points:slots.map(slot=>{
      const [x,z]=rotateSlot(slot,squad.angle);
      return {x:x+point.x-origin.x,z:z+point.z-origin.z};
    })};
  });
  let xMin=Infinity, xMax=-Infinity, zMin=Infinity, zMax=-Infinity;
  for (const {radius,points} of footprint) for (const {x,z} of points) {
    xMin=Math.min(xMin,x-radius);
    xMax=Math.max(xMax,x+radius);
    zMin=Math.min(zMin,z-radius);
    zMax=Math.max(zMax,z+radius);
  }
  const legs=[];
  for (const goal of goals) {
    if (goal.target || goal.destination==='castle') {
      legs.push(goal.target ? {objective:linkedAttackObjective(s,leader.team,goal.target)} : goal);
      continue;
    }
    const x=clamp(goal.x,-W/2-xMin,W/2-xMax), z=clamp(goal.z,-H/2-zMin,H/2-zMax);
    let position={x,z};
    const fits=({x,z})=>footprint.every(({radius,points})=>points.every(point=>{
      const position={x:x+point.x,z:z+point.z};
      return clearTerrain(s,position,radius) && !occupied?.(position,radius);
    }));
    if (!fits(position)) {
      position=null;
      // Move the entire footprint together when a requested endpoint is on an obstacle.
      for (let distance=1;!position && distance<=10;distance++) {
        for (let side=0;side<8;side++) {
          const angle=side*Math.PI/4;
          const point={x:x+Math.cos(angle)*distance,z:z+Math.sin(angle)*distance};
          if (fits(point)) { position=point; break; }
        }
      }
      if (!position) return null;
    }
    legs.push(new Map(squads.map(squad=>{
      const offset=layout.get(squad.id);
      return [squad.id,{destination:'point',x:position.x+offset.x-origin.x,z:position.z+offset.z-origin.z}];
    })));
  }
  return {legs,index:0};
}

function startLinkedLeg(s,plan,squads,unitsBySquad) {
  const destinations=plan.legs[plan.index];
  if (destinations.objective) {
    startLinkedAttack(s,plan,destinations.objective,squads,unitsBySquad);
    return;
  }
  if (destinations.destination==='castle') {
    for (const squad of squads) applyRedirect(s,destinations,unitsBySquad.get(squad.id)??[],[squad]);
    return;
  }
  const start=centroid(squads), end=centroid(squads.map(squad=>destinations.get(squad.id)));
  const length=Math.hypot(end.x-start.x,end.z-start.z)||1;
  plan.dx=(end.x-start.x)/length;
  plan.dz=(end.z-start.z)/length;
  for (const squad of squads) {
    applyRedirect(s,destinations.get(squad.id),unitsBySquad.get(squad.id)??[],[squad]);
    runtime(s,squad).linkMove=plan;
  }
}

const LINK_ALIGNMENT_TOLERANCE=.16;
const LINK_RECOVERY_LOOKAHEAD=6;

function linkedPaces(s,groups,escorts) {
  const movements=new Map();
  for (const group of groups) {
    const plan=group.state.linkMove??group.linkApproach;
    if (!plan) continue;
    const target=plan.legs[plan.index].get(group.squad.id);
    group.linkTarget=target;
    const {squad}=group;
    const center=squad.slots ? squad : group.center;
    const dx=target.x-center.x, dz=target.z-center.z;
    const forward=dx*plan.dx+dz*plan.dz;
    const sideways=Math.abs(dx*plan.dz-dz*plan.dx);
    group.linkRemaining=forward;
    group.linkRecovery=sideways;
    if (sideways>LINK_ALIGNMENT_TOLERANCE && forward>LINK_RECOVERY_LOOKAHEAD) {
      // Rejoin the squad's lane progressively while advancing along the battalion's course.
      const ahead=forward-LINK_RECOVERY_LOOKAHEAD;
      const point={x:target.x-plan.dx*ahead,z:target.z-plan.dz*ahead};
      const radius=troops[squad.type].radius;
      if (passageFits(s,center,point,radius) && (!squad.slots || rankFitsWaypoint(s,squad,point,radius))) {
        group.linkPoint=point;
      }
    }
    const speed=Math.min(...group.members.filter(Boolean).map(unit=>
      escortSpeed(unit,specializedTroopStats(unit,troopStats(unit.type,unit.level)).speed,escorts)));
    group.linkSpeed=speed*formations[group.squad.formation].speed;
    if (!movements.has(plan)) movements.set(plan,[]);
    movements.get(plan).push(group);
  }
  for (const groups of movements.values()) {
    const speed=Math.min(...groups.map(group=>group.linkSpeed));
    const remaining=Math.max(...groups.map(group=>group.linkRemaining+group.linkRecovery));
    for (const group of groups) {
      group.linkLimit=speed;
      const lead=remaining-group.linkRemaining-group.linkRecovery;
      group.linkPace=speed*clamp(1-lead*.65,.2,1);
    }
  }
  return movements;
}

function linkCrowdRadius(count,radius) {
  return freeSpacing(radius)*(.65*Math.sqrt(count)+1.2);
}

function finishLinkedLegs(s,movements) {
  for (const [plan,groups] of movements) {
    const attached=groups.filter(group=>group.state.linkMove===plan && group.squad.ids.length);
    if (!attached.length || !attached.every(group=>{
      const {squad,linkTarget,members,fighting,hurt}=group;
      if (fighting || hurt) return false;
      const tolerance=squad.type==='cavalry' && !squad.slots ? .05 : LINK_ALIGNMENT_TOLERANCE;
      if (!withinRadius(squad.x,squad.z,linkTarget,tolerance)) return false;
      if (squad.slots) return squad.ids.length===members.length
        && members.every((unit,i)=>unit?.hp>0 && unit.id===squad.ids[i] && rankErrorSquared(squad,i,unit)<=RANK_SETTLED**2);
      const spread=linkCrowdRadius(squad.ids.length,troops[squad.type].radius);
      return members.every(unit=>!unit || unit.hp<=0 || (group.looseArea
        ? Math.hypot(...looseOffset(unit,group,squad))<.7
        : withinRadius(unit.x,unit.z,squad,spread)));
    })) continue;
    plan.index++;
    if (plan.index===plan.legs.length) {
      for (const {squad,state,members} of attached) {
        if (plan.reposition) updateLinkReference(s,squad,plan.reposition);
        delete state.linkMove;
        state.manualMove=false;
        for (const unit of members) if (unit?.hp>0) settleOrder(s,unit,true);
      }
    } else {
      const byId=new Map(attached.map(({squad,members})=>[squad.id,members.filter(unit=>unit?.hp>0)]));
      startLinkedLeg(s,plan,attached.map(group=>group.squad),byId);
    }
  }
}

export function rallySquads(s,team,ids,x,z) {
  const selected=ownedSquads(s,team,ids), goal=rallyGoal(s,team,x,z);
  if (!selected || !goal) return false;
  const {squads}=buildRoleIndex(s.units);
  if (goal.destination!=='castle' && selected.some(group=>movementSquads(s,team,group.id).length)) {
    const used=new Set(), orders=[];
    for (const group of selected) {
      if (used.has(group.id)) continue;
      const linked=movementSquads(s,team,group.id);
      const members=linked.length ? ownedSquads(s,team,linked) : [group];
      if (!members) return false;
      for (const member of members) used.add(member.id);
      orders.push({group,members});
    }
    if (orders.length===1) {
      orders[0].point=goal;
    } else {
      // Each battalion occupies one lane. Its full footprint sets its space in that lane.
      const center=centroid(selected), heading=Math.atan2(goal.x-center.x,goal.z-center.z);
      const sideX=Math.cos(heading), sideZ=-Math.sin(heading);
      const lateral=({x,z})=>x*sideX+z*sideZ;
      for (const entry of orders) {
        const layout=linkLayouts.get(entry.group);
        const anchor=lateral(layout?.get(entry.group.id)??entry.group);
        entry.left=Infinity;
        entry.right=-Infinity;
        for (const member of entry.members) {
          const radius=troops[member.type].radius;
          const slots=member.slots??squadFormationSlots(member);
          const offset=lateral(layout?.get(member.id)??member)-anchor;
          for (const slot of slots) {
            const [dx,dz]=rotateSlot(slot,member.angle);
            const edge=offset+dx*sideX+dz*sideZ;
            entry.left=Math.min(entry.left,edge-radius-.12);
            entry.right=Math.max(entry.right,edge+radius+.12);
          }
        }
      }
      orders.sort((a,b)=>lateral(a.group)-lateral(b.group));
      let next=-orders.reduce((width,{left,right})=>width+right-left,0)/2;
      for (const entry of orders) {
        const offset=next-entry.left;
        entry.point={destination:'point',x:goal.x+offset*sideX,z:goal.z+offset*sideZ};
        next+=entry.right-entry.left;
      }
    }
    for (const entry of orders) {
      const {group,members,point}=entry;
      if (members.length>1) {
        entry.plan=planLinkedMove(s,members,group,[point]);
        if (!entry.plan) return false;
      } else if (!clearTerrain(s,point,troops[group.type].radius)) return false;
    }
    for (const {group,members,point,plan} of orders) {
      if (plan) startLinkedLeg(s,plan,members,squads);
      else applyRedirect(s,point,squads.get(group.id)??[],[group]);
    }
    return true;
  }
  for (const group of selected) applyRedirect(s,goal,squads.get(group.id)??[],[group]);
  return true;
}

export function attackSquads(s,team,ids,targetId) {
  if (s.passiveCombat) return false;
  const selected=ownedSquads(s,team,ids);
  const target=s.units.find(unit=>unit.id===targetId && unit.team!==team && unit.hp>0);
  if (!selected || !target) return false;
  const {squads}=buildRoleIndex(s.units);
  const ordered=new Set();
  for (const group of selected) {
    if (ordered.has(group.id)) continue;
    const linked=movementSquads(s,team,group.id);
    if (linked.length) {
      const members=ownedSquads(s,team,linked);
      for (const squad of members) ordered.add(squad.id);
      const objective=linkedAttackObjective(s,team,rallySquadKey(target));
      startLinkedAttack(s,{legs:[{objective}],index:0},objective,members,squads);
      continue;
    }
    const state=runtime(s,group);
    finishCharge(s,group,state);
    state.attack=target;
    delete state.linkMove;
    if (s.rallyRoutes) delete s.rallyRoutes[group.id];
    state.retaliation=state.engagement=state.join=state.facingGoal=undefined;
    state.keepHeading=false;
    state.turning=false;
    state.manualMove=false;
    state.contactSince.clear();
    for (const unit of squads.get(group.id)??[]) {
      if (unit.order==='focus') setRallyLeg(unit,{destination:'point',x:group.x,z:group.z});
      releaseSpecialOrders(unit);
    }
    removeMergeEligibility(s,group.id);
  }
  return true;
}

const chargeRecovery=5, chargeStall=2.5, impactWindow=1.5;

function finishCharge(s,squad,state) {
  if (!state.charge) return;
  delete state.charge;
  squad.chargePhase='recovering';
  state.chargeReadyAt=s.time+chargeRecovery;
}

function cancelChargePursuit(s,squad) {
  const state=runtime(s,squad);
  if (!state.charge) return;
  finishCharge(s,squad,state);
  state.attack=undefined;
}

export function chargeSquad(s,team,id,targetId) {
  const squad=s.squads.find(g=>g.id===id && g.team===team);
  if (s.winner!==null || s.passiveCombat) return {ok:false,reason:'Charge requires an active battle.'};
  if (!squad || squad.type!=='cavalry' || movementSquads(s,team,id).length)
    return {ok:false,reason:'Choose one independent cavalry squad.'};
  const target=s.units.find(u=>u.id===targetId && u.team!==team && u.hp>0);
  if (!target) return {ok:false,reason:'Choose a living enemy troop.'};
  const state=runtime(s,squad);
  if (squad.reforming || squad.engaged || squad.chargePhase || mergePending(s,id))
    return {ok:false,reason:'The riders must be ready and out of combat.'};
  const riders=membersOf(s,squad).filter(u=>u.hp>0);
  if (!riders.length || riders.some(u=>roleStops(u) || s.units.some(enemy=>enemy.team!==team && enemy.hp>0
    && withinRadius(u.x,u.z,enemy,Math.max(cavalry.range,radiusOf(enemy)+cavalry.radius+.08)))))
    return {ok:false,reason:'The riders need room to build momentum.'};
  if (!attackSquads(s,team,[id],targetId)) return {ok:false,reason:'Charge target unavailable.'};
  state.charge={key:rallySquadKey(target),riders:new Map(),progressAt:s.time,best:Infinity};
  squad.chargePhase='preparing';
  return {ok:true,squadId:id};
}

function recordChargeMotion(s,group,unit,next) {
  const action=group?.state.charge, objective=group?.pursuit?.point;
  if (!action || !objective) return;
  let rider=action.riders.get(unit.id);
  if (!rider) {
    rider={distance:0,armed:false,spent:false};
    action.riders.set(unit.id,rider);
  }
  if (rider.spent) return;
  const angle=Math.atan2(objective.x-unit.x,objective.z-unit.z);
  const alignment=Math.cos(angleDifference(angle,next.heading));
  rider.distance+=next.retainedTravel*Math.max(0,alignment);
  const speed=specializedTroopStats(unit,troopStats(unit.type,unit.level)).speed;
  rider.armed=alignment>.65 && rider.distance>=2 && next.retainedSpeed>=.65*speed && next.retainedTravel>0;
  if (rider.armed && action.closeAt===undefined) group.squad.chargePhase='charging';
  else if (next.retainedTravel>0 && group.squad.chargePhase==='preparing') group.squad.chargePhase='accelerating';
}

function linkedAttackObjective(s,team,key) {
  const squad=s.squads.find(group=>group.team!==team && String(group.id)===key);
  const battalion=squad ? movementSquads(s,squad.team,squad.id) : [];
  return {key,team:1-team,ids:new Set(battalion.length ? battalion : squad ? [squad.id] : []),
    moveGroup:battalion.length ? squad.moveGroup : undefined};
}

function startLinkedAttack(s,route,objective,squads,unitsBySquad) {
  const attack={route,objective,assignments:new Map(),nextApproach:0,nextRecovery:0,
    sizes:new Map(squads.map(squad=>[squad.id,squad.ids.length]))};
  layoutFor(s,squads,squads[0]);
  for (const squad of squads) {
    applyRedirect(s,{destination:'point',x:squad.x,z:squad.z},unitsBySquad.get(squad.id)??[],[squad]);
    const state=runtime(s,squad);
    state.linkAttack=attack;
    state.keepHeading=true;
  }
}

function stopLinkedAttack(s,squad) {
  if (!runtime(s,squad).linkAttack) return;
  applyRedirect(s,{destination:'point',x:squad.x,z:squad.z},membersOf(s,squad),[squad]);
}

function inLinkedBattle(state) {
  const movement=state.linkMove;
  return Boolean(state.linkAttack || (movement && movement.index===movement.recoveryIndex));
}

const LINK_ATTACK_APPROACH_INTERVAL=.65;
const LINK_ATTACK_LOAD_COST=8;
const LINK_ATTACK_RECOVERY_INTERVAL=1;

function attackApproachCost(s,group,target) {
  const {squad,center,members}=group;
  const lead=members.find(Boolean);
  const stats=specializedTroopStats(lead,troopStats(squad.type,lead.level));
  const direct=Math.hypot(center.x-target.center.x,center.z-target.center.z);
  const detour=obstacleDetour(center,target.center.x,target.center.z,null,null,s.barricades,stats.radius);
  const distance=detour ? Math.hypot(center.x-detour[0],center.z-detour[1])
    +Math.hypot(detour[0]-target.center.x,detour[1]-target.center.z) : direct;
  const travel=Math.max(0,distance-stats.range-target.radius)/(stats.speed*formations[squad.formation].speed);
  return travel+(detour ? 2 : 0)-(squad.type==='cavalry' && target.type==='archer' ? 2 : 0);
}

function assignLinkedTargets(s,attack,groups,targets) {
  const load=new Map();
  const pending=[];
  for (const group of groups) {
    const key=attack.assignments.get(group.squad.id);
    if (targets.has(key)) load.set(key,(load.get(key)??0)+1);
    else {
      const costs=[...targets].map(([key,target])=>({
        key,cost:attackApproachCost(s,group,target)-(key===attack.objective.key ? .05 : 0)
      }));
      pending.push({id:group.squad.id,costs,best:Math.min(...costs.map(entry=>entry.cost))});
    }
  }
  pending.sort((a,b)=>a.best-b.best || a.id-b.id);
  for (const {id,costs} of pending) {
    let best=Infinity, chosen;
    for (const {key,cost} of costs) {
      const priority=cost+(load.get(key)??0)*LINK_ATTACK_LOAD_COST;
      if (priority<best) { best=priority; chosen=key; }
    }
    attack.assignments.set(id,chosen);
    load.set(chosen,(load.get(chosen)??0)+1);
  }
}

function planAttackApproach(s,groups,targets) {
  const squads=groups.map(group=>group.squad), leader=squads[0];
  const layout=layoutFor(s,squads,leader), layoutCenter=centroid(squads.map(squad=>layout.get(squad.id)));
  const center=centroid(groups.map(group=>group.center)), objectiveCenter=centroid(targets.map(target=>target.center));
  const dx=objectiveCenter.x-center.x, dz=objectiveCenter.z-center.z, length=Math.hypot(dx,dz)||1;
  const x=dx/length, z=dz/length;
  const front=Math.max(...groups.map(({squad})=>{
    const position=layout.get(squad.id);
    return (position.x-layoutCenter.x)*x+(position.z-layoutCenter.z)*z+troops[squad.type].radius;
  }));
  const enemyFront=Math.min(...targets.map(target=>
    (target.center.x-center.x)*x+(target.center.z-center.z)*z-target.radius));
  const advance=enemyFront-front-4;
  if (advance<=1) return null;
  const origin=layout.get(leader.id);
  const plan=planLinkedMove(s,squads,leader,[{
    x:center.x+origin.x-layoutCenter.x+advance*x,
    z:center.z+origin.z-layoutCenter.z+advance*z
  }]);
  return plan && Object.assign(plan,{dx:x,dz:z});
}

function recoverLinkedAttack(s,attack,groups,unitsBySquad,neighbors) {
  for (const group of groups) group.linkWaiting=true;
  if (s.time<attack.nextRecovery || groups.some(group=>group.squad.engaged)) return;
  attack.nextRecovery=s.time+LINK_ATTACK_RECOVERY_INTERVAL;
  const squads=groups.map(group=>group.squad), leader=squads[0], ids=new Set(squads.map(squad=>squad.id));
  const layout=layoutFor(s,squads,leader), layoutCenter=centroid(squads.map(squad=>layout.get(squad.id)));
  const center=centroid(groups.map(group=>group.center)), origin=layout.get(leader.id);
  const ranks=new Map();
  for (const {squad,members} of groups) {
    if (squad.slots && squad.formation!=='free' && !squad.reforming && squad.ids.length<attack.sizes.get(squad.id)) {
      ranks.set(squad.id,squadFormationSlots(squad,squad.formation,squad.ids.length,undefined,shieldCount(members)));
    }
  }
  const recovery=planLinkedMove(s,squads,leader,[{x:center.x+origin.x-layoutCenter.x,z:center.z+origin.z-layoutCenter.z}],{
    ranks,occupied:(point,radius)=>neighbors(point,radius+cavalry.radius).some(unit=>
      !ids.has(unit.squad) && withinRadius(unit.x,unit.z,point,radius+radiusOf(unit)))
  });
  if (!recovery) return;
  for (const group of groups) {
    const slots=ranks.get(group.squad.id);
    if (!slots) continue;
    const members=unitsBySquad.get(group.squad.id);
    setRanks(group.squad,members,slots);
    const byId=new Map(members.map(unit=>[unit.id,unit]));
    group.members=group.squad.ids.map(id=>byId.get(id));
  }
  const {route}=attack;
  route.recoveryIndex=route.index;
  route.legs[route.index]=recovery.legs[0];
  startLinkedLeg(s,route,squads,unitsBySquad);
  for (const group of groups) group.linkWaiting=false;
}

function updateLinkedAttacks(s,groups,rallyTargets,unitsBySquad,neighbors) {
  const attacks=new Map();
  for (const group of groups) {
    const attack=group.state.linkAttack;
    if (!attack) continue;
    if (!attacks.has(attack)) attacks.set(attack,[]);
    attacks.get(attack).push(group);
  }
  for (const [attack,members] of attacks) {
    const {objective}=attack;
    const targets=new Map();
    for (const {squad,center,members,focusTarget} of groups) {
      if (squad.team!==objective.team || !(objective.ids.has(squad.id)
        || (objective.moveGroup!==undefined && squad.moveGroup===objective.moveGroup))) continue;
      let radius;
      targets.set(String(squad.id),{center,type:squad.type,focus:focusTarget,get radius() {
        return radius??=Math.max(troops[squad.type].radius,...members.filter(Boolean).map(unit=>
          Math.hypot(unit.x-center.x,unit.z-center.z)+radiusOf(unit)));
      }});
    }
    const wave=objective.key.startsWith('wave-') ? rallyTargets.get(objective.key) : null;
    if (wave) {
      targets.set(objective.key,{center:wave.point,type:'soldier',radius:soldier.radius,focus:{ids:wave.ids,point:wave.point}});
    }
    if (!targets.size) {
      recoverLinkedAttack(s,attack,members,unitsBySquad,neighbors);
      continue;
    }
    if (s.passiveCombat) {
      for (const group of members) group.linkWaiting=true;
      continue;
    }
    if (members.some(group=>!targets.has(attack.assignments.get(group.squad.id)))) {
      assignLinkedTargets(s,attack,members,targets);
    }
    if (!attack.engaging) {
      const arrived=members.some(group=>{
        const point=attack.approach?.legs[0].get(group.squad.id);
        return group.squad.engaged || point && withinRadius(group.center.x,group.center.z,point,1);
      });
      if (arrived) attack.engaging=true;
      else if (s.time>=attack.nextApproach) {
        attack.nextApproach=s.time+LINK_ATTACK_APPROACH_INTERVAL;
        attack.approach=planAttackApproach(s,members,[...targets.values()]);
        if (!attack.approach) attack.engaging=true;
      }
    }
    for (const group of members) {
      group.battalionFocus={...targets.get(attack.assignments.get(group.squad.id)).focus,battalion:true,pursuit:true,range:0};
      if (!attack.engaging) group.linkApproach=attack.approach;
    }
  }
}
export function setRally(s,team,x,z) {
  if (s.winner!==null || !openGround(team,x,z) || s.barricades.some(b=>insideBarricade(x,z,0,b))) return false;
  s.rallies[team]={x,z};
  const released=new Set();
  for (const unit of s.units) {
    if (unit.team!==team || (!(unit.hold && unit.escort===undefined) && !(unit.order==='waiting' && unit.rallyX===undefined))) continue;
    unit.hold=false;
    released.add(unit.squad);
    giveOrder(unit,unit.destination??'castle',true);
  }
  for (const squad of s.squads) if (released.has(squad.id)) {
    squad.hold=false;
    cancelChargePursuit(s,squad);
  }
  return true;
}
export function march(s,team,destination='castle') {
  if (s.winner!==null || !validTeam(team) || !validDestination(s,destination)) return false;
  const ready=new Set(s.units.filter(u=>u.team===team && u.order==='waiting' && u.rallyX===undefined).map(u=>u.squad));
  if (!ready.size) return false;
  for (const unit of s.units) {
    if (unit.team===team && ready.has(unit.squad)) giveOrder(unit,destination);
  }
  for (const squad of s.squads) if (ready.has(squad.id)) cancelChargePursuit(s,squad);
  return true;
}
export function barricadePreview(s,team,squadId,x,z,orientation='x') {
  return previewBarricade(s,team,squadId,x,z,orientation,barricadeField);
}
export function placeBarricade(s,team,squadId,x,z,orientation='x') {
  return buildBarricade(s,team,squadId,x,z,orientation,barricadeField);
}

function keepOnGround(unit,barricades) {
  const radius=radiusOf(unit);
  unit.x=clamp(unit.x,-W/2+radius,W/2-radius);
  unit.z=clamp(unit.z,-H/2+radius,H/2-radius);
  if (insideCastle(unit.x,unit.z,radius)) {
    pushOutside(unit,0,castleCenters[unit.z<0?1:0],castleHalfWidth+radius,castleHalfDepth+radius);
  }
  for (const wall of barricades) {
    if (insideBarricade(unit.x,unit.z,radius,wall)) {
      pushOutside(unit,wall.x,wall.z,wall.halfWidth+radius,wall.halfDepth+radius);
    }
  }
}

function pushOutside(unit,x,z,halfWidth,halfDepth) {
  const sideX=x+halfWidth*(unit.x<x?-1:1);
  const sideZ=z+halfDepth*(unit.z<z?-1:1);
  if (Math.abs(sideX-unit.x)<Math.abs(sideZ-unit.z)) unit.x=sideX;
  else unit.z=sideZ;
}

function crossesRectangle(x,z,toX,toZ,minX,maxX,minZ,maxZ) {
  let enter=0, leave=1;
  for (const [from,to,min,max] of [[x,toX,minX,maxX],[z,toZ,minZ,maxZ]]) {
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

function rectangleDetour(unit,x,z,minX,maxX,minZ,maxZ,routeCost) {
  if (Math.min(unit.z,z)>=maxZ || Math.max(unit.z,z)<=minZ
    || Math.min(unit.x,x)>=maxX || Math.max(unit.x,x)<=minX) return null;
  // Collision resolution can leave a center on an edge to floating-point precision.
  const crosses=(ax,az,bx,bz)=>crossesRectangle(ax,az,bx,bz,minX+timeTolerance,maxX-timeTolerance,
    minZ+timeTolerance,maxZ-timeTolerance);
  if (!crosses(unit.x,unit.z,x,z)) return null;
  const corners=[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]];
  let waypoint=null, shortest=Infinity;
  for (const [entryX,entryZ] of corners) {
    const approach=Math.hypot(entryX-unit.x,entryZ-unit.z);
    if (approach<timeTolerance || crosses(unit.x,unit.z,entryX,entryZ)) continue;
    for (const [exitX,exitZ] of corners) {
      if (crosses(exitX,exitZ,x,z)) continue;
      const around=Math.abs(exitX-entryX)+Math.abs(exitZ-entryZ);
      const length=approach+around+Math.hypot(x-exitX,z-exitZ)
        +(routeCost ? routeCost(entryX,entryZ,exitX,exitZ) : 0);
      if (length<shortest) {
        waypoint=[entryX,entryZ,exitX,exitZ];
        shortest=length;
      }
    }
  }
  return waypoint;
}

function obstacleDetour(unit,x,z,targetCastle,targetWall,barricades,radius=radiusOf(unit),routeCost) {
  const halfWidth=castleHalfWidth+radius, halfDepth=castleHalfDepth+radius;
  let nearest=null, distance=Infinity;
  function consider(waypoint) {
    if (!waypoint) return;
    const approach=Math.hypot(waypoint[0]-unit.x,waypoint[1]-unit.z);
    if (approach<distance) {
      nearest=waypoint;
      distance=approach;
    }
  }
  for (const [team,center] of castleCenters.entries()) {
    if (team!==targetCastle) consider(rectangleDetour(unit,x,z,-halfWidth,halfWidth,center-halfDepth,center+halfDepth,routeCost));
  }
  for (const wall of barricades) {
    if (wall===targetWall) continue;
    consider(rectangleDetour(unit,x,z,
      wall.x-wall.halfWidth-radius,wall.x+wall.halfWidth+radius,
      wall.z-wall.halfDepth-radius,wall.z+wall.halfDepth+radius,routeCost));
  }
  return nearest;
}

const squadRuntime = new WeakMap();
const mountedSpeed = new WeakMap();
const regroupSchedule = new WeakMap();

function runtime(s,squad) {
  let state=squadRuntime.get(squad);
  if (!state) {
    state={lastCombat:s.time,originalSize:squad.ids.length,cohesionFor:0,contactSince:new Map()};
    squadRuntime.set(squad,state);
  }
  return state;
}

function rotateSlot([x,z],angle) {
  if (!angle) return [x,z];
  const cos=Math.cos(angle), sin=Math.sin(angle);
  return [x*cos+z*sin,z*cos-x*sin];
}

function orderedSlot(squad,i) {
  const state=squad.type==='cavalry' ? squadRuntime.get(squad) : undefined;
  if (state?.columnTrace?.slots===squad.slots && state?.columnTargets?.[i]) return state.columnTargets[i];
  const [dx,dz]=rotateSlot(squad.slots[i],state?.physicalAngle??squad.angle);
  return [squad.x+dx,squad.z+dz];
}

const RANK_SETTLED=.06;
const MOUNTED_RANK_REST=.006;
const REFORM_CONTACT=.65;

function rankErrorSquared(squad,i,unit,offset) {
  const [x,z]=orderedSlot(squad,i);
  return (unit.x-x-(offset?.x??0))**2+(unit.z-z-(offset?.z??0))**2;
}

function inRank(squad,i,unit) {
  return rankErrorSquared(squad,i,unit)<=(rankStep(radiusOf(unit))+1e-8)**2;
}

function reorderRanks(squad,members,ids) {
  const byId=new Map(members.filter(Boolean).map(unit=>[unit.id,unit]));
  squad.ids=ids;
  members.splice(0,members.length,...ids.map(id=>byId.get(id)));
}

function rebalanceRanks(s,squad,members,state,radius) {
  if (s.time+timeTolerance<(state.nextRankBalance??0)) return;
  state.nextRankBalance=s.time+.45;
  const spacing=rankStep(radius), available=[], eligible=[];
  const misplaced=(spacing*.8)**2;
  let displaced=false;
  for (const [i,unit] of members.entries()) {
    if (!unit || roleStops(unit) || unit.escort!==undefined || state.contactSince.has(unit.id)) continue;
    eligible.push(unit);
    available.push(i);
    if (!displaced && rankErrorSquared(squad,i,unit)>misplaced) displaced=true;
  }
  if (!displaced || eligible.length<2) return;
  const offsets=available.map(i=>{
    const [x,z]=orderedSlot(squad,i);
    return [x-squad.x,z-squad.z];
  });
  const ids=assignFormationRanks(squad,eligible,offsets);
  const byId=new Map(eligible.map(unit=>[unit.id,unit]));
  let gain=0, changed=0;
  for (const [i,id] of ids.entries()) {
    if (eligible[i].id===id) continue;
    const [x,z]=offsets[i], unit=byId.get(id);
    gain+=rankErrorSquared(squad,available[i],eligible[i])-(unit.x-squad.x-x)**2-(unit.z-squad.z-z)**2;
    changed++;
  }
  // Keep the existing assignment when an alternative would only trade near-equivalent places.
  if (gain<=changed*(spacing*.3)**2) return;
  const ranked=[...squad.ids];
  for (const [i,id] of ids.entries()) ranked[available[i]]=id;
  reorderRanks(squad,members,ranked);
}

function passageIntent(s,group,roles,escorts) {
  const {squad,members}=group;
  const lead=members.find(unit=>unit && !unit.hold && !roleStops(unit)
    && (unit.order!=='waiting' && unit.order!=='guard' || unit.escort!==undefined));
  group.radius=troops[squad.type].radius;
  group.rigid=formations[squad.formation].rigid || members.some(unit=>unit && (
    unit.escort!==undefined || unit.planting || (unit.role==='longbow' && stationary(unit))));
  if (!lead || squad.reforming || group.engagement || group.pursuit || group.join || group.linkWaiting) return;
  const order=roleTarget(lead,roles)??group.linkPoint??group.linkTarget??orderPosition(s,lead);
  const goal=order??{x:clamp(squad.x,-castleHalfWidth,castleHalfWidth),z:castleCenters[1-squad.team]};
  if (order && withinRadius(squad.x,squad.z,order,squad.slots && lead.escort===undefined ? .12 : order.reach??0)) {
    // Keep an active crossing open while the mounted rear ranks are still passing.
    if (squad.type!=='cavalry' || !squad.slots || members.every((unit,i)=>!unit || inRank(squad,i,unit))) return;
  }
  group.goal=goal;
  group.speed=escortSpeed(lead,specializedTroopStats(lead,troopStats(lead.type,lead.level)).speed,escorts)
    *formations[squad.formation].speed;
}

function clearTerrain(s,{x,z},radius) {
  return onField(x,z,radius) && !insideCastle(x,z,radius)
    && !s.barricades.some(wall=>insideBarricade(x,z,radius,wall));
}

function passageFits(s,from,to,radius,fixed) {
  if (!clearTerrain(s,to,radius)) return false;
  if (fixed?.some(box=>crossesRectangle(from.x,from.z,to.x,to.z,
    box.left-radius,box.right+radius,box.near-radius,box.far+radius))) return false;
  const crosses=(x,z,width,depth)=>Math.min(from.x,to.x)<x+width
    && Math.max(from.x,to.x)>x-width && Math.min(from.z,to.z)<z+depth && Math.max(from.z,to.z)>z-depth
    && crossesRectangle(from.x,from.z,to.x,to.z,x-width,x+width,z-depth,z+depth);
  return !castleCenters.some(z=>crosses(0,z,castleHalfWidth+radius,castleHalfDepth+radius))
    && !s.barricades.some(wall=>crosses(wall.x,wall.z,wall.halfWidth+radius,wall.halfDepth+radius));
}

function advanceAnchor(s,squad,members,state,dt,group) {
  const {pursuit,join,engagement}=group;
  if (engagement || (!pursuit && !join && (group.linkWaiting || state.turning==='stationary' || squad.hold || group.merging
    || (squad.reforming && (group.interrupted || (!state.turning && members.every(unit=>!unit || stationary(unit)))))))) return false;
  // Rigid ranks present their front when combat reaches them. A line can keep its free wing moving.
  if ((!pursuit || pursuit.battalion) && formations[squad.formation].rigid && state.contactSince.size>0) return false;
  const marching=members.filter(unit=>unit && (pursuit || join || !unit.hold) && !roleStops(unit) && unit.escort===undefined);
  if (pursuit ? !marching.length : !marching.some(unit=>!state.contactSince.has(unit.id))) return false;
  const lead=marching[0], direction=squad.team ? 1 : -1;
  const stats=specializedTroopStats(lead,troopStats(lead.type,lead.level));
  const order=pursuit?.point??join?.center??group.linkPoint??group.linkTarget??orderPosition(s,lead);
  const front=Math.max(...squad.slots.map(([,dz])=>dz*direction));
  let x=order?.x??clamp(squad.x,-castleHalfWidth,castleHalfWidth);
  let z=order?.z??castleCenters[1-squad.team]-direction*(castleHalfDepth+stats.range+front);
  if (order && !join && insideCastle(order.x,order.z,0)) {
    const depth=Math.max(...squad.slots.map(([,dz])=>Math.abs(dz)));
    z=castleCenters[squad.team]+direction*(castleHalfDepth+stats.radius+depth);
  }
  const speed=Math.min(...marching.map(unit=>specializedTroopStats(unit,troopStats(unit.type,unit.level)).speed))
    *formations[squad.formation].speed;
  if (state.measuredSlots!==squad.slots) {
    state.measuredSlots=squad.slots;
    state.outerRadius=Math.max(.5,...squad.slots.map(([dx,dz])=>Math.hypot(dx,dz)));
  }
  const outerRadius=state.outerRadius;
  const reach=pursuit ? Math.max(stats.range,1) : 0;
  const travel=dt*Math.min(speed,(!pursuit && !join ? group.linkPace : undefined)??Infinity)*(state.rotationShare!==undefined ? 1-state.rotationShare : 1);
  const goalDistance=Math.hypot(x-squad.x,z-squad.z);
  const facing=state.facingGoal;
  const retargetDistance=pursuit || join ? 2 : .01;
  if (squad.formation==='line' && (!group.linkTarget || pursuit)
    && !state.keepHeading && !squad.reforming && !group.crossings && !join
    && (!facing || !withinRadius(x,z,facing,retargetDistance))) {
    state.facingGoal={x,z};
    const angle=squad.angle??0;
    const difference=Math.atan2(x-squad.x,z-squad.z)-(squad.team ? 0 : Math.PI)-angle;
    // Either end can lead. Turn only for a sustained, mostly lateral move.
    const turn=Math.atan2(Math.sin(2*difference),Math.cos(2*difference))/2;
    const rotated={...squad,angle:angle+turn};
    if (goalDistance-reach>Math.max(6,2*outerRadius) && Math.abs(turn)>Math.PI/4
      && members.every(Boolean) && rankFitsWaypoint(s,rotated,{x,z},stats.radius)) {
      if (squad.type==='cavalry') state.physicalAngle=angle;
      squad.angle=rotated.angle;
      if (squad.type!=='cavalry') reorderRanks(squad,members,assignSlots(members,squad.slots.map(slot=>rotateSlot(slot,squad.angle)),squad));
    }
  }
  if (order && (Math.abs(x)+outerRadius+stats.radius>W/2 || Math.abs(z)+outerRadius+stats.radius>H/2)) {
    // At the edge the column may still change its tangent before settling.
    const offsets=squad.formation==='column' ? [[-outerRadius,-outerRadius],[outerRadius,outerRadius]]
      : squad.slots.map(slot=>rotateSlot(slot,squad.angle));
    const xs=offsets.map(([dx])=>dx), zs=offsets.map(([,dz])=>dz), radius=stats.radius;
    x=clamp(x,-W/2+radius-Math.min(...xs),W/2-radius-Math.max(...xs));
    z=clamp(z,-H/2+radius-Math.min(...zs),H/2-radius-Math.max(...zs));
  }
  const waypoint=obstacleDetour(squad,x,z,order ? null : 1-squad.team,null,s.barricades);
  const [toX,toZ]=waypoint??[x,z], dx=toX-squad.x, dz=toZ-squad.z;
  const distance=Math.hypot(dx,dz);
  if (distance>timeTolerance || (state.columnTrace && !state.columnTrace.done)) {
    const spacing=rankStep(stats.radius);
    const tacticalPace=waypoint || group.crossings || pursuit || join || state.contactSince.size;
    if (!tacticalPace && !group.interrupted && !squad.engaged && state.physicalAngle===undefined && !state.columnTargets) {
      rebalanceRanks(s,squad,members,state,stats.radius);
    }
    const saturated=(tacticalPace ? spacing : RANK_SETTLED/2+.35/.85*spacing)**2;
    let error=0;
    for (const [i,unit] of members.entries()) {
      if (unit && !state.contactSince.has(unit.id) && !roleStops(unit)) {
        // A rider following its planned lane is still keeping pace with its rank.
        const offset=unit.type==='cavalry' ? group.weaveOffsets?.get(unit.id) : undefined;
        error=Math.max(error,rankErrorSquared(squad,i,unit,offset));
      }
      if (error>saturated) break;
    }
    // Let outlying members close on moving ranks at their ordinary speed.
    const pace=tacticalPace
      ? (error>spacing**2 ? .65 : 1)
      : 1-clamp((Math.sqrt(error)-RANK_SETTLED/2)/spacing*.85,0,.35);
    if (squad.formation==='column' && !squad.reforming && !pursuit && !join) {
      if (state.columnTrace?.slots!==squad.slots) state.columnTrace=columnPath(squad,members);
      const path=state.columnTrace;
      const fits=(from,to)=>passageFits(s,from,to,stats.radius);
      const detour=(from,end,radius)=>obstacleDetour(from,end.x,end.z,null,null,s.barricades,radius);
      const heading=state.keepHeading ? (squad.team ? 0 : Math.PI)+(squad.angle??0) : undefined;
      const budget=travel*pace;
      for (let left=budget;left>1e-8;left-=.24) {
        const next=advanceColumn(path,squad,members,{x,z,heading},Math.min(.24,left),{fits,detour,radius:stats.radius});
        if (!next) break;
        squad.x=next.x;
        squad.z=next.z;
        state.columnTargets=next.targets;
        if (next.angle!==undefined && !group.crossings) squad.angle=next.angle;
        if (path.done) break;
      }
    } else {
      delete state.columnTrace;
      delete state.columnTargets;
      const fraction=Math.min(Math.max(0,distance-(waypoint ? 0 : reach)),travel*pace)/distance;
      squad.x+=dx*fraction;
      squad.z+=dz*fraction;
    }
  }
  if (state.columnTrace?.done && !group.crossings) {
    squad.angle=state.columnTrace.finalHeading-(squad.team ? 0 : Math.PI);
  }
  const distanceToGoal=Math.hypot(x-squad.x,z-squad.z);
  const arrived=distanceToGoal<=.12 && (!state.columnTrace || state.columnTrace.done);
  group.atGoal=Boolean(order && !pursuit && !join && arrived);
  const finalRally=group.atGoal && !group.linkTarget && !remainingRallyRoute(s,lead);
  if (finalRally) state.manualMove=false;
  if (squad.type==='cavalry') {
    group.anchorSpeed=finalRally && distanceToGoal<=timeTolerance ? 0
      : Math.hypot(squad.x-group.previousAnchor.x,squad.z-group.previousAnchor.z)/dt;
  }
  return !order && arrived;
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
    if (squad.moveGroup!==undefined) group.moveGroup=squad.moveGroup;
    if (s.rallyRoutes?.[squad.id]) s.rallyRoutes[group.id]=s.rallyRoutes[squad.id];
    group.angle=squad.angle;
    if (squad.formationWidths) group.formationWidths={...squad.formationWidths};
    for (const i of wing) members[i].squad=group.id;
    group.engaged=true;
    group.cohesive=wing.filter((member,i)=>inRank(group,i,members[member])).length/wing.length>=.75;
    const detachedState=runtime(s,group);
    detachedState.originalSize=state.originalSize;
    detachedState.contactSince=new Map(ids.map(id=>[id,began.get(id)]));
    for (const i of wing) detached.add(i);
  }
  if (!detached.size) return;
  const marching=members.map((_,i)=>i).filter(i=>!detached.has(i));
  const main=center(marching);
  const [dx,dz]=rotateSlot([main.dx,main.dz],squad.angle);
  squad.x+=dx;
  squad.z+=dz;
  squad.slots=main.slots;
  squad.ids=marching.map(i=>members[i].id);
  state.contactSince=new Map(squad.ids.filter(id=>began.has(id)).map(id=>[id,began.get(id)]));
  squad.engaged=state.contactSince.size>0;
}

function updateSquads(s,groups,dt) {
  const survivors=new Set(s.units.map(unit=>unit.id));
  const active=[];
  for (const {squad,members,state,fighting,hurt,engagement,pursuit,passageTargets,passageMoving,crossings} of groups) {
    const alive=[];
    squad.ids=squad.ids.filter((id,i)=>{
      if (!survivors.has(id)) return false;
      alive.push(members[i]);
      return true;
    });
    if (!alive.length) continue;
    if (squad.slots && alive.length!==members.length) {
      squad.slots=squad.slots.filter((_,i)=>survivors.has(members[i]?.id));
      if (state.columnTrace) {
        delete state.columnTrace;
        delete state.columnTargets;
      }
    }
    squad.engaged=fighting || hurt;
    if (squad.engaged) state.lastCombat=s.time;
    if (squad.formation==='shield-wall' && !shieldCount(alive)) {
      squad.formation='free';
      setRanks(squad,alive);
      state.turning=false;
    }
    if (!squad.slots) {
      const {x,z}=centroid(alive);
      squad.x=x;
      squad.z=z;
      if (state.manualMove && alive.every(unit=>unit.order==='waiting' || unit.order==='guard')) state.manualMove=false;
      if (!passageTargets && !crossings) active.push({squad,members:alive});
      continue;
    }
    if (passageMoving) {
      // Follow the moving ranks even while the two wings are taking different paths.
      const center=centroid(alive);
      let x=0, z=0;
      for (const slot of squad.slots) {
        const [dx,dz]=rotateSlot(slot,squad.angle);
        x+=dx;
        z+=dz;
      }
      squad.x=center.x-x/alive.length;
      squad.z=center.z-z/alive.length;
    }
    let ranked=0, maximumError=0;
    const rankLimit=(rankStep(radiusOf(alive[0]))+1e-8)**2;
    for (const [i,unit] of alive.entries()) {
      const error=rankErrorSquared(squad,i,unit);
      if (error<=rankLimit) ranked++;
      maximumError=Math.max(maximumError,error);
    }
    const fraction=ranked/alive.length;
    let cohesion=fraction;
    if (fraction<.75 && squad.formation==='line' && (engagement || pursuit)) {
      // Combatants may close their ranks around the target while the line holds together.
      const center=centroid(alive);
      const radius=Math.max(...squad.slots.map(([x,z])=>Math.hypot(x,z)))+2*rankStep(troops[squad.type].radius);
      cohesion=alive.filter(unit=>withinRadius(unit.x,unit.z,center,radius)).length/alive.length;
    }
    const change=squad.cohesive ? cohesion<.50 : cohesion>=.75;
    state.cohesionFor=change ? state.cohesionFor+dt : 0;
    if (state.cohesionFor+1e-8>=.5) {
      squad.cohesive=!squad.cohesive;
      state.cohesionFor=0;
    }
    if (squad.reforming && !squad.engaged && state.physicalAngle===undefined && maximumError<=RANK_SETTLED**2) {
      if (state.turning==='stationary' && squad.type==='cavalry') {
        const heading=(squad.team ? 0 : Math.PI)+(squad.angle??0);
        if (alive.some(unit=>Math.abs(angleDifference(heading,unit.heading))>1e-6)) continue;
      }
      squad.reforming=false;
      if (state.turning==='stationary') {
        const heading=(squad.team ? 0 : Math.PI)+(squad.angle??0);
        for (const unit of alive) unit.heading=heading;
      }
      state.turning=false;
      if (isCrowdFormation(squad.formation)) delete squad.slots;
    }
    const contacts=new Map();
    for (const unit of alive) {
      if (state.contacts?.has(unit.id)) contacts.set(unit.id,state.contactSince.get(unit.id)??s.time-dt);
    }
    state.contactSince=contacts;
    if (!passageTargets && !crossings && !engagement && !pursuit && !inLinkedBattle(state)) splitWing(s,squad,alive,state,contacts);
    if (!passageTargets && !crossings && !squad.engaged) active.push({squad,members:alive.filter(unit=>unit.squad===squad.id)});
  }
  s.squads=s.squads.filter(squad=>squad.ids.some(id=>survivors.has(id)));
  updateRegrouping(s,active);
}

function centroid(units) {
  let x=0, z=0;
  for (const unit of units) {
    x+=unit.x;
    z+=unit.z;
  }
  return {x:x/units.length,z:z/units.length};
}

function hasTargets(s,squad,members,nearby=()=>s.units,squads=buildRoleIndex(s.units).squads) {
  if (s.passiveCombat) return false;
  const state=runtime(s,squad);
  for (const unit of members) {
    const stats=specializedTroopStats(unit,troopStats(unit.type,unit.level)), hold=holdingArcher(unit);
    const range=hold ? stats.holdRange : stats.range;
    const search=roleSearchRange(unit,hold ? range : Math.max(6,range));
    const anchor=orderPosition(s,unit), escort=roleTarget(unit,squads);
    const local=isLocal(squad) ? {range,following:state.contactSince.has(unit.id)} : null;
    const foe=enemyNearby(unit,search,nearby(unit,search),anchor,escort,local);
    const objective=escort??anchor??castleTarget(unit);
    if (foe || blockingWall(unit,objective,s.barricades)
      || (objective.castle!==undefined && Math.hypot(objective.x-unit.x,objective.z-unit.z)<=range+timeTolerance)) return true;
  }
  return false;
}

function membersOf(s,squad) {
  const byId=new Map(s.units.map(unit=>[unit.id,unit]));
  return squad.ids.map(id=>byId.get(id)).filter(Boolean);
}

function compatible(first,second) {
  return first!==second && first.team===second.team && first.type===second.type
    && first.hold===second.hold;
}

function sameStance(type,first,second) {
  if (type!=='archer') return true;
  const holding=holdingArcher(first[0]);
  return first.every(unit=>holdingArcher(unit)===holding) && second.every(unit=>holdingArcher(unit)===holding);
}

function nearEachOther(first,second) {
  const radius=radiusOf(first[0]), clearance=2*radius+rankStep(radius)+1e-8;
  return first.some(a=>second.some(b=>(a.x-b.x)**2+(a.z-b.z)**2<=clearance**2));
}

function updateRegrouping(s,groups) {
  if (s.time+timeTolerance<(regroupSchedule.get(s)??0)) return;
  regroupSchedule.set(s,s.time+REGROUP_INTERVAL);
  const calm=groups.filter(({squad})=>!squad.engaged && !squad.chargePhase && !mergePending(s,squad.id)).map(group=>{
    const state=runtime(s,group.squad);
    return {...group,state,center:centroid(group.members),residual:state.originalSize>5 && group.members.length<=5};
  });
  const changed=new Set();
  for (const source of calm) {
    const {squad,state,members}=source;
    if (!source.residual || state.manualMove || state.attack || inLinkedBattle(state) || state.retaliation || squad.reforming
      || s.time-state.lastCombat+timeTolerance<2 || members.some(unit=>roleStops(unit) || unit.escort!==undefined)) continue;
    let target, nearest=Infinity;
    for (const candidate of calm) {
      const {squad:other,members:allies}=candidate;
      if (inLinkedBattle(candidate.state) || changed.has(other.id) || !compatible(squad,other) || !sameStance(squad.type,members,allies)
        || members.length+allies.length>MAX_SQUAD_SIZE) continue;
      // Move the smaller remnant when both candidates would otherwise follow each other.
      if (candidate.residual && (allies.length<members.length || (allies.length===members.length && other.id>squad.id))) continue;
      const distance=(candidate.center.x-source.center.x)**2+(candidate.center.z-source.center.z)**2;
      if (distance<nearest) {nearest=distance;target=candidate;}
    }
    if (changed.has(squad.id)) continue;
    state.join=target?.squad.id;
    if (target && nearEachOther(members,target.members)
      && !hasTargets(s,squad,members) && !hasTargets(s,target.squad,target.members)) {
      combineSquads(s,[target.squad,squad],[target.members,members],true);
      changed.add(squad.id);
      changed.add(target.squad.id);
    }
  }
}

function removeMergeEligibility(s,...ids) {
  if (s.pendingMerges) s.pendingMerges=s.pendingMerges.filter(order=>!order.ids.some(id=>ids.includes(id)));
}

function mergePending(s,id) {
  return s.pendingMerges?.some(order=>order.ids.includes(id));
}

export function mergeSelectionIssue(s,team,groups) {
  const first=groups?.[0];
  if (!first || groups.length<2 || first.team!==team || !groups.slice(1).every(group=>compatible(first,group))) {
    return 'Select allied squads of the same troop type and stance.';
  }
  if (groups.some(group=>group.engaged)) return 'All selected squads must be out of combat.';
  if (groups.some(group=>group.chargePhase)) return 'Wait for the charge and recovery to finish.';
  if (groups.reduce((total,group)=>total+group.ids.length,0)>MAX_SQUAD_SIZE) {
    return 'Together those squads exceed the limit of 100 troops.';
  }
  if (groups.some(group=>mergePending(s,group.id))) return 'Those squads already have a merge order.';
  return '';
}

export function mergeSquads(s,team,firstId,secondId) {
  return mergeSelectedSquads(s,team,[firstId,secondId]);
}

export function mergeSelectedSquads(s,team,ids) {
  const groups=ownedSquads(s,team,ids), reason=mergeSelectionIssue(s,team,groups);
  if (reason) return {ok:false,reason};
  const {squads}=buildRoleIndex(s.units);
  const members=groups.map(group=>squads.get(group.id)??[]);
  if (members.some(list=>!list.length)) return {ok:false,reason:'One squad is no longer on the battlefield.'};
  if (groups.some((group,i)=>group.engaged || runtime(s,group).attack || hasTargets(s,group,members[i]))) {
    return {ok:false,reason:'All selected squads must be out of combat.'};
  }
  if (touchingGroup(members).size===groups.length) return {ok:true,squadId:combineSquads(s,groups,members).id};
  (s.pendingMerges??=[]).push({team,ids:groups.map(group=>group.id)});
  return {ok:true,reason:'Squads are moving together to merge.'};
}

function touchingGroup(members) {
  const connected=new Set([0]);
  for (const i of connected) for (const [j,list] of members.entries()) {
    if (!connected.has(j) && nearEachOther(members[i],list)) connected.add(j);
  }
  return connected;
}

function planMerges(s) {
  const plans=new Map();
  if (!s.pendingMerges?.length) return plans;
  const {squads}=buildRoleIndex(s.units);
  for (const order of s.pendingMerges) {
    const groups=ownedSquads(s,order.team,order.ids);
    const members=order.ids.map(id=>squads.get(id)??[]);
    if (!groups || groups.some((group,i)=>!members[i].length || group.engaged || runtime(s,group).attack || inLinkedBattle(runtime(s,group))
      || (i>0 && !compatible(groups[0],group)))) {
      removeMergeEligibility(s,...order.ids);
      continue;
    }
    const connected=touchingGroup(members);
    if (connected.size===groups.length) {
      combineSquads(s,groups,members);
      continue;
    }
    let nearest;
    for (const [i,list] of members.entries()) {
      if (connected.has(i)) continue;
      for (const unit of list) for (const j of connected) for (const ally of members[j]) {
        const distance=Math.hypot(unit.x-ally.x,unit.z-ally.z);
        if (!nearest || distance<nearest.distance) nearest={i,unit,ally,distance};
      }
    }
    const {i,unit,ally,distance}=nearest;
    const group=groups[i], center=group.slots ? group : centroid(members[i]);
    const clearance=2*radiusOf(unit)+rankStep(radiusOf(unit));
    const fraction=(distance-clearance+.15)/distance;
    for (const id of order.ids) plans.set(id,{});
    plans.set(group.id,{center:{x:center.x+(ally.x-unit.x)*fraction,z:center.z+(ally.z-unit.z)*fraction}});
  }
  return plans;
}

function combineSquads(s,groups,memberLists,keepFirst=false) {
  const [first]=groups, members=memberLists.flat(), lead=memberLists[0][0];
  const oldIds=groups.map(group=>group.id), removed=new Set(keepFirst ? oldIds.slice(1) : oldIds);
  const named=!isCrowdFormation(first.formation);
  const radius=radiusOf(members[0]);
  const slots=named ? squadFormationSlots(first,first.formation,members.length,undefined,shieldCount(members)) : undefined;
  const angles=slots?.map(slot=>rotateSlot(slot,first.angle));
  let anchor=keepFirst && named ? {x:first.x,z:first.z} : centroid(members);
  if (slots) {
    const marginX=radius+Math.max(...angles.map(([x])=>Math.abs(x)));
    const marginZ=radius+Math.max(...angles.map(([,z])=>Math.abs(z)));
    anchor={x:clamp(anchor.x,-W/2+marginX,W/2-marginX),z:clamp(anchor.z,-H/2+marginZ,H/2-marginZ)};
  }
  const merged=keepFirst ? Object.assign(first,anchor) : createSquad(s,first.team,first.type,first.hold,first.formation,anchor,[],slots);
  merged.angle=first.angle;
  if (first.formationWidths) merged.formationWidths={...first.formationWidths};
  const moveGroup=groups.find(group=>group.moveGroup!==undefined)?.moveGroup;
  if (moveGroup!==undefined) {
    const linked=new Set(groups.flatMap(group=>movementSquads(s,first.team,group.id)));
    merged.moveGroup=moveGroup;
    for (const squad of s.squads) if (linked.has(squad.id)) squad.moveGroup=moveGroup;
  }
  const excluded=new Set(members.map(unit=>unit.id));
  if (slots && (members.some(unit=>roleStops(unit) || unit.escort!==undefined)
    || angles.some(([x,z])=>!clearSlot(s,anchor.x+x,anchor.z+z,radius,excluded)))) {
    // A wall needs a clear front for its shields. Keep the troops in place if it cannot form.
    if (merged.formation==='shield-wall') {
      merged.formation='free';
      setRanks(merged,members);
    } else {
      merged.ids=members.map(unit=>unit.id);
      merged.slots=members.map(unit=>rotateSlot([unit.x-anchor.x,unit.z-anchor.z],-(merged.angle??0)));
      merged.reforming=false;
      merged.cohesive=false;
    }
  } else {
    setRanks(merged,members,slots);
  }
  const pendingRoute=s.rallyRoutes?.[first.id];
  if (s.rallyRoutes) {
    for (const id of oldIds) delete s.rallyRoutes[id];
    if (pendingRoute) s.rallyRoutes[merged.id]=pendingRoute;
  }
  for (const unit of members) {
    unit.squad=merged.id;
    if (pendingRoute) setRallyLeg(unit,lead.order==='focus'
      ? {destination:'squad',target:lead.destination} : {destination:'point',x:lead.rallyX,z:lead.rallyZ});
    else if (unit.destination!==lead.destination || unit.rallyX!==lead.rallyX || unit.rallyZ!==lead.rallyZ || unit.order!==lead.order) {
      giveOrder(unit,lead.destination,lead.order==='rally');
      unit.order=lead.order;
      if (lead.rallyX!==undefined) {
        unit.rallyX=lead.rallyX;
        unit.rallyZ=lead.rallyZ;
      }
    }
  }
  for (const unit of s.units) {
    if (!removed.has(unit.escort)) continue;
    if (unit.squad===merged.id) delete unit.escort;
    else unit.escort=merged.id;
  }
  s.squads=s.squads.filter(squad=>!removed.has(squad.id));
  const state=runtime(s,merged);
  state.manualMove=runtime(s,first).manualMove;
  state.originalSize=Math.max(members.length,...groups.map(group=>runtime(s,group).originalSize));
  state.join=undefined;
  delete state.passage;
  delete state.passageRecovery;
  delete state.crowdHome;
  delete state.looseHome;
  removeMergeEligibility(s,...oldIds);
  return merged;
}

const carriesShield=unit=>unit?.role==='shieldbearer' && unit.hp>0;
const shieldCount=members=>members.filter(carriesShield).length;

function assignFormationRanks(squad,members,offsets) {
  if (squad.formation!=='shield-wall') return assignSlots(members,offsets,squad);
  const front=members.filter(carriesShield), rear=members.filter(unit=>!carriesShield(unit));
  // Slots are ordered from front to rear, including the subset available during a march.
  return [...assignSlots(front,offsets.slice(0,front.length),squad),
    ...assignSlots(rear,offsets.slice(front.length),squad)];
}

function setRanks(squad,members,slots) {
  squad.ids=slots ? assignFormationRanks(squad,members,slots.map(slot=>rotateSlot(slot,squad.angle))) : members.map(unit=>unit.id);
  squad.slots=slots;
  squad.reforming=Boolean(slots);
  squad.cohesive=false;
}

export function reform(s,team,id,formation) {
  const squad=s.squads?.find(g=>g.id===id);
  if (s.winner!==null || !squad || squad.team!==team || !supportsFormation(squad.type,formation,true)) {
    return {ok:false,reason:'Choose a formation available to your squad.'};
  }
  if (squad.formation===formation || squad.reforming) {
    return {ok:false,reason:squad.reforming ? 'This squad is already regrouping.' : 'This squad already uses that formation.'};
  }
  return beginFormation(s,squad,formation,squad.angle,false);
}

export function turnSquad(s,team,id,heading) {
  const squad=s.squads?.find(g=>g.id===id);
  if (s.winner!==null || !squad || squad.team!==team || !Number.isFinite(heading) || Math.abs(heading)>Math.PI) {
    return {ok:false,reason:'Choose a friendly squad and a direction.'};
  }
  if (squad.reforming) return {ok:false,reason:'This squad is already regrouping.'};
  return beginFormation(s,squad,squad.formation,heading-(team ? 0 : Math.PI),true);
}

function squadFormationSlots(squad,formation=squad.formation,count=squad.ids.length,columns=squad.formationWidths?.[formation],shields=0) {
  return formationSlots(formation,count,troops[squad.type].radius,squad.team,columns,shields);
}

function formationPlacement(s,squad,slots,anchor,angle) {
  const radius=troops[squad.type].radius, excluded=new Set(squad.ids);
  const positions=slots.map(slot=>{
    const [x,z]=rotateSlot(slot,angle);
    return {x:anchor.x+x,z:anchor.z+z};
  });
  const fits=positions.every(({x,z})=>clearSlot(s,x,z,radius,excluded));
  return {positions,fits};
}

export function previewFormationResize(s,team,id,dx,dz) {
  const squad=s.squads.find(group=>group.id===id && group.team===team);
  if (!squad || !supportsFormationResize(squad.formation) || !squad.ids.length
    || !Number.isFinite(dx) || !Number.isFinite(dz)) return null;
  const {formation}=squad, count=squad.ids.length, radius=troops[squad.type].radius;
  const shields=formation==='shield-wall' ? shieldCount(membersOf(s,squad)) : 0;
  if (!supportsFormation(squad.type,formation,shields>0)) return null;
  const step=formationSpacing(formation,radius);
  const rowsFor=columns=>Math.ceil(count/columns);
  const [width,depth]=rotateSlot([dx,dz],-(squad.angle??0));
  const current=formationColumns(formation,count,squad.formationWidths?.[formation],shields);
  let columns=current;
  if (Math.abs(width)>=Math.abs(depth)) {
    columns=formationColumns(formation,count,current+Math.round(width/step),shields);
  } else {
    const desired=rowsFor(current)+Math.round((team ? -depth : depth)/step);
    const min=formationColumns(formation,count,1,shields), max=formationColumns(formation,count,count,shields);
    let best=Infinity;
    for (let candidate=min;candidate<=max;candidate++) {
      const score=Math.abs(rowsFor(candidate)-desired)*(count+1)+Math.abs(candidate-current);
      if (score<best) { best=score; columns=candidate; }
    }
  }
  const {positions,fits}=formationPlacement(s,squad,squadFormationSlots(squad,formation,count,columns,shields),squad,squad.angle);
  return {positions,columns,rows:rowsFor(columns),changed:columns!==current,ok:fits && !squad.engaged && !squad.reforming};
}

export function resizeSquad(s,team,id,columns) {
  const squad=s.squads.find(group=>group.id===id && group.team===team);
  const shields=squad?.formation==='shield-wall' ? shieldCount(membersOf(s,squad)) : 0;
  if (s.winner!==null || !squad || !supportsFormationResize(squad.formation) || !Number.isSafeInteger(columns) || !squad.ids.length
    || formationColumns(squad.formation,squad.ids.length,columns,shields)!==columns) {
    return {ok:false,reason:'Choose a size available to your squad.'};
  }
  if (squad.reforming) return {ok:false,reason:'This squad is already regrouping.'};
  if (columns===formationColumns(squad.formation,squad.ids.length,squad.formationWidths?.[squad.formation],shields)) {
    return {ok:false,reason:'This squad already uses those dimensions.'};
  }
  const result=beginFormation(s,squad,squad.formation,squad.angle,true,columns);
  if (result.ok) squad.formationWidths={...squad.formationWidths,[squad.formation]:columns};
  return result;
}

function beginFormation(s,squad,formation,angle,turning,columns) {
  const members=membersOf(s,squad);
  const shields=formation==='shield-wall' ? shieldCount(members) : 0;
  if (!supportsFormation(squad.type,formation,shields>0)) {
    return {ok:false,reason:'Choose a formation available to your squad.'};
  }
  const state=runtime(s,squad);
  if (!members.length || squad.engaged || s.time-state.lastCombat+1e-8<2 || hasTargets(s,squad,members)) {
    return {ok:false,reason:'This squad needs two seconds out of combat.'};
  }
  if ((turning || formation!=='free') && members.some(unit=>roleStops(unit) || unit.escort!==undefined)) {
    return {ok:false,reason:'End the pike or escort order before reforming.'};
  }
  const resting=turning && (squad.hold || (!state.manualMove && members.every(stationary)));
  const anchor=resting && columns===undefined ? centroid(members) : squad;
  let slots=formation==='free' && !turning ? undefined
    : squadFormationSlots(squad,formation,members.length,columns,shields);
  if (turning && columns===undefined) {
    const center=centroid(slots.map(([x,z])=>({x,z})));
    slots=slots.map(([x,z])=>[x-center.x,z-center.z]);
  }
  if (slots && !formationPlacement(s,squad,slots,anchor,angle).fits) {
    return {ok:false,reason:'There is no room to reform here.'};
  }
  const oldAngle=state.physicalAngle??squad.angle??0;
  finishCharge(s,squad,state);
  delete state.columnTrace;
  delete state.columnTargets;
  delete state.physicalAngle;
  Object.assign(squad,{x:anchor.x,z:anchor.z,angle});
  if (resting && columns===undefined && !state.linkMove && !state.linkAttack) {
    // Keep a completed point rally at the center chosen for the stationary pivot.
    for (const unit of members) {
      if (unit.order!=='waiting' || unit.rallyX===undefined || remainingRallyRoute(s,unit)) continue;
      unit.rallyX=anchor.x;
      unit.rallyZ=anchor.z;
      crowdRoutes.delete(unit);
    }
  }
  squad.formation=formation;
  setRanks(squad,members,slots);
  if (squad.type==='cavalry' && turning && columns===undefined && Math.abs(angleDifference(angle,oldAngle))>1e-7) {
    state.physicalAngle=oldAngle;
    squad.ids=assignFormationRanks(squad,members,slots.map(slot=>rotateSlot(slot,oldAngle)));
  }
  state.cohesionFor=0;
  state.turning=turning && (resting ? 'stationary' : 'moving');
  state.join=undefined;
  if (turning) state.keepHeading=true;
  state.contactSince.clear();
  delete state.passage;
  delete state.passageRecovery;
  delete state.crowdHome;
  delete state.looseHome;
  if (!slots && members.every(stationary)) state.crowdHome=centroid(members);
  removeMergeEligibility(s,squad.id);
  return {ok:true,squadId:squad.id};
}

function separateUnits(units,barricades,membership) {
  for (const unit of units) keepOnGround(unit,barricades);
  const cellSize=3, columns=Math.ceil(W/cellSize)+1;
  const cellX=x=>Math.floor((x+W/2)/cellSize);
  const cellZ=z=>Math.floor((z+H/2)/cellSize);
  let candidates=units;
  for (let pass=0;pass<20;pass++) {
    const cells=new Map();
    const tolerance=pass<6 ? 1e-6 : .0005;
    let overlap=false, closeContacts;
    for (const unit of candidates) {
      const column=cellX(unit.x), row=cellZ(unit.z), radius=radiusOf(unit);
      for (let r=row-1;r<=row+1;r++) for (let c=column-1;c<=column+1;c++) {
        const nearby=cells.get(r*columns+c);
        if (!nearby) continue;
        for (const other of nearby) {
          let dx=unit.x-other.x, dz=unit.z-other.z;
          let clearance=radius+radiusOf(other);
          const distanceSq=dx*dx+dz*dz;
          if (distanceSq>=(clearance-tolerance)**2) continue;
          const allies=unit.team===other.team && unit.squad!==other.squad;
          const group=allies && membership.get(unit.id)?.group;
          const otherGroup=allies && membership.get(other.id)?.group;
          const rigid=group?.rigid===true, otherRigid=otherGroup?.rigid===true;
          const weaving=group?.crossings?.has(other.squad) && otherGroup
            && !rigid && !otherRigid && !group.fighting && !otherGroup.fighting && !group.hurt && !otherGroup.hurt;
          const ownGroup=unit.squad!==undefined && unit.squad===other.squad && unit.team===other.team
            && membership.get(unit.id)?.group;
          // Temporarily soften contact inside the reforming squad only.
          if (ownGroup?.formingCrowd && !ownGroup.fighting && !ownGroup.hurt) clearance*=REFORM_CONTACT;
          else if (weaving) clearance*=WEAVE_CONTACT;
          if (distanceSq>=(clearance-tolerance)**2) continue;
          const distance=Math.sqrt(distanceSq);
          if (distance<1e-8) {
            const angle=(unit.id+other.id)*2.4;
            dx=Math.cos(angle);
            dz=Math.sin(angle);
          } else {
            dx/=distance;
            dz/=distance;
          }
          // A squad shares the space around its rally point as the back ranks arrive.
          const assembling=unit.rallyX!==undefined && unit.rallyX===other.rallyX && unit.rallyZ===other.rallyZ
            && sameTroopGroup(unit,other);
          const holding=stationary(unit), otherHolding=stationary(other);
          const share=rigid!==otherRigid ? (rigid ? 0 : 1)
            : weaving && Boolean(group.goal)!==Boolean(otherGroup.goal) ? (group.goal ? .25 : .75)
            : assembling || holding===otherHolding ? .5 : holding ? 0 : 1;
          const correction=clearance-distance;
          const yielding=rigid && otherGroup?.yieldingToRanks || otherRigid && group?.yieldingToRanks;
          if (pass===5 && (weaving || yielding) && correction>.0005) {
            closeContacts??=new Set();
            for (let z=row-2;z<=row+2;z++) for (let x=column-2;x<=column+2;x++) closeContacts.add(z*columns+x);
          }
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
    for (const unit of candidates) keepOnGround(unit,barricades);
    if (pass===5) {
      if (!closeContacts) break;
      // Only refine the crowded part of a crossing after the usual collision passes.
      candidates=units.filter(unit=>closeContacts.has(cellZ(unit.z)*columns+cellX(unit.x)));
    }
  }
}

function interruptMomentum(unit,membership) {
  mountedSpeed.delete(unit);
  const rider=membership.get(unit.id)?.group.state.charge?.riders.get(unit.id);
  if (rider) rider.armed=false;
}

function fireArrow(s,team,target,x,z,toX,toZ,damage,{height=1,missed=false,qualified=true,source}={}) {
  if (missed) {
    const dx=toX-x, dz=toZ-z;
    const offset=(Math.random()<.5 ? -2 : 2)/Math.hypot(dx,dz);
    toX+=dz*offset;
    toZ-=dx*offset;
  }
  const flight=Math.max(.18,Math.hypot(toX-x,toZ-z)/14);
  s.arrows.push({id:++s.serial,team,target,x,z,toX,toZ,damage,height,missed,qualified,start:s.time,end:s.time+flight,
    source:source?.id,sourceSquad:source?.squad});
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

function stationary(unit) {
  return (unit.hold===true && unit.escort===undefined) || unit.order==='waiting' || unit.order==='guard' || roleStops(unit);
}

const RALLY_RADIUS=3.4, WAYPOINT_REACH=.8;
const FREE_RALLY_MARGIN=.08;
function remainingRallyRoute(s,unit) {
  return s.rallyRoutes?.[rallySquadKey(unit)];
}
function rankFitsWaypoint(s,squad,{x,z},radius) {
  return squad.slots.map(slot=>rotateSlot(slot,squad.angle)).every(([dx,dz])=>onField(x+dx,z+dz,radius)
    && !insideCastle(x+dx,z+dz,radius)
    && !s.barricades.some(wall=>insideBarricade(x+dx,z+dz,radius,wall)));
}
function orderPosition(s,unit,freeMembers=0) {
  if (unit.order==='tower' || unit.order==='guard') {
    const tower=towerById(s,unit.destination);
    return {x:tower.x,z:tower.z,reach:tower.radius-.35};
  }
  if (unit.order==='rally' || unit.order==='waiting') {
    if (unit.rallyX!==undefined) {
      const reach=remainingRallyRoute(s,unit) ? WAYPOINT_REACH : insideCastle(unit.rallyX,unit.rallyZ,0) ? 4.5
        : Math.max(RALLY_RADIUS,freeSpacing(radiusOf(unit))*Math.sqrt(freeMembers)*.62);
      return {x:unit.rallyX,z:unit.rallyZ,reach};
    }
    return {...s.rallies[unit.team],reach:RALLY_RADIUS};
  }
  return null;
}
function settleOrder(s,unit,formedArrival=false,freeMembers=0) {
  if ((unit.order!=='tower' && unit.order!=='rally') || remainingRallyRoute(s,unit)) return;
  const anchor=orderPosition(s,unit,freeMembers);
  const margin=freeMembers && unit.order==='rally' ? FREE_RALLY_MARGIN : 0;
  if (!formedArrival && !withinRadius(unit.x,unit.z,anchor,anchor.reach+margin+1e-7)) return;
  unit.order=unit.order==='tower' ? 'guard' : 'waiting';
  delete unit.originX;
  delete unit.originZ;
}

function advanceRallyRoutes(s) {
  const routes=s.rallyRoutes;
  if (!routes) return;
  const unitsByRoute=new Map();
  const liveGroups=new Set();
  for (const unit of s.units) {
    const key=rallySquadKey(unit);
    liveGroups.add(key);
    if (!routes[key]) continue;
    if (!unitsByRoute.has(key)) unitsByRoute.set(key,[]);
    unitsByRoute.get(key).push(unit);
  }
  const squadsById=new Map(s.squads.map(squad=>[squad.id,squad]));
  for (const [key,route] of Object.entries(routes)) {
    const members=unitsByRoute.get(key);
    if (!members) {
      delete routes[key];
      continue;
    }
    const lead=members[0], squad=squadsById.get(lead.squad);
    if (squad && runtime(s,squad).turning==='stationary') continue;
    const center=centroid(members);
    let formed=squad?.slots;
    if (lead.order==='focus') {
      if (liveGroups.has(lead.destination)) continue;
    } else {
      const waypoint={x:lead.rallyX,z:lead.rallyZ};
      formed=formed && rankFitsWaypoint(s,squad,waypoint,radiusOf(lead));
      const reached=formed || squad?.formation==='loose'
        ? withinRadius(center.x,center.z,waypoint,WAYPOINT_REACH)
        : members.every(unit=>withinRadius(unit.x,unit.z,waypoint,Math.max(1.1,1.3*radiusOf(unit)*Math.sqrt(members.length))));
      if (!reached && rallyWaypoint(s,waypoint.x,waypoint.z)) continue;
    }
    const [next={destination:'point',...center},...rest]=route;
    for (const unit of members) setRallyLeg(unit,next);
    if (squad) {
      const state=runtime(s,squad);
      state.facingGoal=undefined;
      if (!state.turning) state.keepHeading=false;
      delete state.looseHome;
    }
    if (squad?.slots && !formed) Object.assign(squad,center);
    if (rest.length || next.target) routes[key]=rest;
    else delete routes[key];
  }
  if (!Object.keys(routes).length) delete s.rallyRoutes;
}

function enemyNearby(unit,range,nearby,anchor,escort,local,focus) {
  let foe=null, best=(range+1e-7)**2, nearestArcher=null, archerDistance=36;
  let preferred=null, preferredDistance=focus ? Math.max(range,focus.range)**2 : 0;
  for (const enemy of nearby) {
    if (unit.team===enemy.team) continue;
    if (unit.militia && !anchor && !focus?.rally && Math.abs(enemy.x)>castleHalfWidth+5) continue;
    const distance=(unit.x-enemy.x)**2+(unit.z-enemy.z)**2;
    const focused=focus && (focus.squadId!==undefined ? enemy.squad===focus.squadId : focus.ids.has(enemy.id));
    if (focused && distance<=preferredDistance) {
      preferred=enemy;
      preferredDistance=distance;
    }
    if (focus?.pursuit && !focused && (focus.rally || distance>(radiusOf(unit)+radiusOf(enemy)+.15)**2)) continue;
    if (local && distance>(Math.max(local.range,radiusOf(unit)+radiusOf(enemy)+.08)+(local.following ? rankStep(radiusOf(unit)) : 0)+1e-7)**2) continue;
    if (distance>best && distance>=archerDistance) continue;
    if (escort) {
      if (distance>2**2 && (enemy.x-escort.x)**2+(enemy.z-escort.z)**2>5**2) continue;
    } else if (anchor && !withinOrder(unit,enemy,anchor,distance)) continue;
    if (distance<best) {
      best=distance;
      foe=enemy;
    }
    if (unit.type==='cavalry' && enemy.type==='archer' && distance<archerDistance) {
      nearestArcher=enemy;
      archerDistance=distance;
    }
  }
  // A rider can pursue a bowman until another enemy engages it in melee.
  if (focus?.battalion && preferred && foe && unit.type!=='archer'
    && best<=(radiusOf(unit)+radiusOf(foe)+.15)**2
    && preferredDistance>Math.max(troopStats(unit.type,unit.level).range,radiusOf(unit)+radiusOf(preferred)+.08)**2) {
    return foe;
  }
  return preferred ?? (nearestArcher && best>cavalry.range**2 ? nearestArcher : foe);
}

function withinOrder(unit,enemy,anchor,distance) {
  if (distance<=2**2) return true;
  if (unit.order==='guard' || unit.order==='waiting') {
    return unit.type==='archer' || (enemy.x-anchor.x)**2+(enemy.z-anchor.z)**2<=(anchor.reach+.65)**2;
  }
  const dx=anchor.x-unit.originX, dz=anchor.z-unit.originZ, length=dx*dx+dz*dz;
  const progress=length>0 ? clamp(((enemy.x-unit.originX)*dx+(enemy.z-unit.originZ)*dz)/length,0,1) : 0;
  const x=unit.originX+dx*progress, z=unit.originZ+dz*progress;
  return (enemy.x-x)**2+(enemy.z-z)**2<=6**2;
}

function unitNeighbors(units) {
  const size=8, columns=Math.ceil(W/size)+1, grid=new Map();
  const column=x=>Math.floor((x+W/2)/size), row=z=>Math.floor((z+H/2)/size);
  for (const unit of units) {
    const key=row(unit.z)*columns+column(unit.x);
    const cell=grid.get(key);
    if (cell) cell.push(unit);
    else grid.set(key,[unit]);
  }
  return (unit,range)=>{
    const nearby=[];
    for (let r=Math.max(0,row(unit.z-range));r<=row(unit.z+range);r++) {
      for (let c=Math.max(0,column(unit.x-range));c<=Math.min(columns-1,column(unit.x+range));c++) {
        const cell=grid.get(r*columns+c);
        if (cell) nearby.push(...cell);
      }
    }
    return nearby;
  };
}

function castleTarget(u) {
  const enemy=1-u.team, center=castleCenters[enemy];
  return {x:clamp(u.x,-castleHalfWidth,castleHalfWidth),z:clamp(u.z,center-castleHalfDepth,center+castleHalfDepth),castle:enemy};
}

function blockingWall(u,target,barricades) {
  let nearest=null, closest=Infinity;
  for (const wall of barricades) {
    if (wall.team===u.team) continue;
    const radius=radiusOf(u)-.02;
    const halfWidth=wall.halfWidth+radius, halfDepth=wall.halfDepth+radius;
    if (!crossesRectangle(u.x,u.z,target.x,target.z,wall.x-halfWidth,wall.x+halfWidth,wall.z-halfDepth,wall.z+halfDepth)) continue;
    const x=clamp(u.x,wall.x-wall.halfWidth,wall.x+wall.halfWidth);
    const z=clamp(u.z,wall.z-wall.halfDepth,wall.z+wall.halfDepth);
    const distance=(u.x-x)**2+(u.z-z)**2;
    if (distance<closest) {
      nearest={x,z,wall,id:wall.id};
      closest=distance;
    }
  }
  return nearest;
}

function looseBounds(squad) {
  const columns=formationColumns('loose',squad.ids.length,squad.formationWidths?.loose);
  const spacing=formationSpacing('loose',troops[squad.type].radius);
  return {x:(columns/2+.24)*spacing,z:(Math.ceil(squad.ids.length/columns)/2+.24)*spacing};
}

function looseOffset(unit,group,center) {
  const [x,z]=rotateSlot([unit.x-center.x,unit.z-center.z],-(group.squad.angle??0));
  const bounds=group.looseArea;
  return rotateSlot([x-clamp(x,-bounds.x,bounds.x),z-clamp(z,-bounds.z,bounds.z)],group.squad.angle);
}

function crowdSteering(unit,group,nearby,waypoint,travelX,travelZ) {
  const radius=radiusOf(unit);
  const spacing=group.looseArea ? formationSpacing('loose',radius)*.87
    : group.formingCrowd ? 2*radius*REFORM_CONTACT : freeSpacing(radius);
  const comfortable=spacing+.08, free=!group.squad.slots;
  let x=0, z=0, sidestep=0, nearest=Infinity;
  for (const mate of nearby) {
    const crossing=group.crossings?.get(mate.squad);
    if (crossing && (crossing.local || unit.type==='cavalry')) {
      const {axis:route,direction}=crossing;
      const dx=unit.x-mate.x, dz=unit.z-mate.z;
      const along=-(dx*route.dx+dz*route.dz)*direction, across=dx*route.dz-dz*route.dx;
      const clearance=radiusOf(unit)+radiusOf(mate)+.16;
      if (along<-.65 || along>3 || Math.abs(across)>=clearance) continue;
      const mounted=unit.type==='cavalry';
      // Smooth the side change and the trailing edge of mounted avoidance.
      const side=mounted ? clamp(across/.18,-1,1) : Math.abs(across)>.18 ? Math.sign(across) : direction;
      const rearFade=mounted ? clamp((along+.65)/.65,0,1) : 1;
      const pressure=side*rearFade*(1-Math.abs(across)/clearance)*(1-Math.max(along,0)/3);
      x+=route.dz*pressure;
      z-=route.dx*pressure;
      continue;
    }
    if ((!free && !group.formingCrowd) || mate===unit || mate.squad!==unit.squad) continue;
    const dx=unit.x-mate.x, dz=unit.z-mate.z;
    const distanceSq=dx*dx+dz*dz;
    if (group.formingCrowd && distanceSq<nearest && distanceSq<(comfortable+.16)**2) {
      const ahead=-dx*travelX-dz*travelZ, side=dx*travelZ-dz*travelX;
      if (ahead>radius*.35 && Math.abs(side)<comfortable) {
        nearest=distanceSq;
        // Move around the nearest blocker. Pass on the right when meeting face to face.
        sidestep=(Math.abs(side)>.06 ? Math.sign(side) : 1)*.92;
      }
    }
    if (distanceSq>=comfortable**2 || distanceSq<timeTolerance) continue;
    const distance=Math.sqrt(distanceSq);
    const push=(comfortable-distance)/(distance*.5);
    x+=dx*push;
    z+=dz*push;
  }
  if (group.looseArea && !waypoint) {
    const center=(!group.pursuit && group.state.looseHome) || group.center;
    const [dx,dz]=looseOffset(unit,group,center);
    x-=clamp(dx*.23,-.52,.52);
    z-=clamp(dz*.23,-.52,.52);
  } else if (free && !waypoint) {
    const dx=group.center.x-unit.x, dz=group.center.z-unit.z;
    const limit=spacing*(.65*Math.sqrt(group.members.length)+1.2);
    const distanceSq=dx*dx+dz*dz;
    if (distanceSq>limit**2) {
      const distance=Math.sqrt(distanceSq), pull=Math.min(.65,(distance-limit)*.25)/distance;
      x+=dx*pull;
      z+=dz*pull;
    }
  }
  return {x:x+travelZ*sidestep,z:z-travelX*sidestep};
}

function rigidFootprint(group) {
  const {center,goal,radius,members,previousAnchor,squad}=group;
  const distance=goal ? Math.hypot(goal.x-center.x,goal.z-center.z) : 0;
  const anchorDx=previousAnchor ? squad.x-previousAnchor.x : 0, anchorDz=previousAnchor ? squad.z-previousAnchor.z : 0;
  const travel=Math.hypot(anchorDx,anchorDz);
  const dx=travel>.01 ? anchorDx/travel : distance>.2 ? (goal.x-center.x)/distance : 0;
  const dz=travel>.01 ? anchorDz/travel : distance>.2 ? (goal.z-center.z)/distance : 1;
  let left=Infinity, right=-Infinity, rear=Infinity, front=-Infinity;
  for (const unit of members) {
    if (!unit) continue;
    const x=unit.x-center.x, z=unit.z-center.z;
    const side=x*dz-z*dx, forward=x*dx+z*dz;
    left=Math.min(left,side-radius);
    right=Math.max(right,side+radius);
    rear=Math.min(rear,forward-radius);
    front=Math.max(front,forward+radius);
  }
  const lead=distance>.2 || travel>.01 ? Math.min(distance||2.2,5.5,2.2+(right-left)*.55) : 0;
  return {center,dx,dz,left,right,rear,front,lead};
}

function yieldToRanks(s,unit,group,neighborGroups,target,reach) {
  const radius=radiusOf(unit);
  let waypoint=null, priority=Infinity;
  for (const ally of neighborGroups) {
    const field=ally.rigidArea??=rigidFootprint(ally);
    const {center,dx,dz,lead}=field;
    const x=unit.x-center.x, z=unit.z-center.z;
    const side=x*dz-z*dx, forward=x*dx+z*dz;
    const left=field.left-radius-.18, right=field.right+radius+.18;
    const rear=field.rear-radius-.22, front=field.front+radius+.22;
    const toX=target.x-center.x, toZ=target.z-center.z;
    const goalSide=toX*dz-toZ*dx, goalForward=toX*dx+toZ*dz;
    const world=(across,along)=>({x:center.x+across*dz+along*dx,z:center.z-across*dx+along*dz});
    const approach=Math.max(0,forward-front,rear-forward);
    if (approach>=priority) continue;
    if (side>left+1e-6 && side<right-1e-6 && forward>rear && forward<front+lead) {
      // Choose the closest open flank. The closest side stays the same as the unit moves away.
      const sides=side-left<right-side ? [left-.05,right+.05] : [right+.05,left-.05];
      for (const edge of sides) {
        const exit=world(edge,forward);
        if (!passageFits(s,unit,exit,radius)) continue;
        waypoint=exit;
        priority=approach;
        break;
      }
    } else if (target!==unit && !withinRadius(unit.x,unit.z,target,reach)) {
      const insideGoal=goalSide>left && goalSide<right && goalForward>rear && goalForward<front+lead;
      if (!group.goal && (lead || insideGoal)
        && crossesRectangle(side,forward,goalSide,goalForward,left+1e-6,right-1e-6,rear,front+lead)) {
        waypoint=unit;
        priority=approach;
        continue;
      }
      const detour=rectangleDetour({x:side,z:forward},goalSide,goalForward,left,right,rear,front+lead,
        (entryX,entryZ,exitX,exitZ)=>passageFits(s,unit,world(entryX,entryZ),radius)
          && passageFits(s,world(entryX,entryZ),world(exitX,exitZ),radius) ? 0 : Infinity);
      if (!detour) continue;
      waypoint=world(detour[0],detour[1]);
      priority=approach;
    }
  }
  return waypoint;
}

const crowdRoutes=new WeakMap();

function crowdDetour(s,unit,target,nearby,normal) {
  let route=crowdRoutes.get(unit);
  const radius=radiusOf(unit);
  if (!normal) {
    if (route) crowdRoutes.delete(unit);
    return null;
  }
  if (route && withinRadius(target.x,target.z,route.goal,1.3)) {
    if (route.points.length>1 && withinRadius(unit.x,unit.z,route.points[0],.10)
      && passageFits(s,unit,route.points[1],radius)) route.points.shift();
    const point=route.points[0];
    if (withinRadius(unit.x,unit.z,point,.01)) crowdRoutes.delete(unit);
    else if (passageFits(s,unit,point,radius)) return [point.x,point.z];
  }
  const cornerPressure=new Map();
  function routeCost(entryX,entryZ,exitX,exitZ) {
    const entry={x:entryX,z:entryZ}, exit={x:exitX,z:exitZ};
    if (!passageFits(s,unit,entry,radius) || !passageFits(s,entry,exit,radius)) return Infinity;
    const corner=entryX+':'+entryZ;
    if (!cornerPressure.has(corner)) {
      let pressure=0;
      for (const mate of nearby) {
        if (mate===unit || mate.squad!==unit.squad) continue;
        const distanceSq=(mate.x-entryX)**2+(mate.z-entryZ)**2;
        if (distanceSq<5**2) pressure+=3*(1-Math.sqrt(distanceSq)/5);
      }
      cornerPressure.set(corner,pressure);
    }
    return cornerPressure.get(corner);
  }
  // Leave clearance at the corners so troop separation cannot pin a soldier on the wall.
  const cornerClearance=.025;
  const alternative=obstacleDetour(unit,target.x,target.z,target.castle,target.wall,s.barricades,radius+cornerClearance,routeCost);
  if (!alternative) return normal;
  const [x,z,exitX,exitZ]=alternative;
  route={goal:{x:target.x,z:target.z},points:[{x,z},{x:exitX,z:exitZ}]};
  crowdRoutes.set(unit,route);
  return alternative;
}

function moveTroop(s,u,target,reach,distanceLimit,moves,crowd,nearby,keepTogether=false) {
  const normal=obstacleDetour(u,target.x,target.z,target.castle,target.wall,s.barricades);
  const waypoint=crowd && (!crowd.squad.slots || crowd.formingCrowd) ? crowdDetour(s,u,target,nearby,normal) : normal;
  const x=waypoint?.[0]??target.x, z=waypoint?.[1]??target.z;
  const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
  let travel=distanceLimit;
  if (keepTogether && crowd?.members.length>1 && !waypoint && !crowd.crossings && distance>reach) {
    const axis=crowd.marchAxis??=crowdMarchAxis(crowd,target);
    if (axis) {
      const gap=(u.x-axis.rear.x)*axis.x+(u.z-axis.rear.z)*axis.z;
      const span=freeSpacing(radiusOf(u))*(Math.sqrt(crowd.members.length)+.6);
      travel*=1-clamp((gap-span)/span,0,.30);
    }
  }
  const move=Math.min(travel,Math.max(0,distance-(waypoint ? 0 : reach)));
  let vx=move ? dx/distance*move : 0, vz=move ? dz/distance*move : 0;
  if (crowd) {
    const steer=crowdSteering(u,crowd,nearby,waypoint,move ? dx/distance : 0,move ? dz/distance : 0);
    if (move) {
      const along=(steer.x*dx+steer.z*dz)/distance;
      // Keep approaching the rally even when its nearest ranks have already stopped.
      const reverse=distance<=reach+.5 && !waypoint ? 0 : -.35;
      if (along<reverse) {
        steer.x+=(reverse-along)*dx/distance;
        steer.z+=(reverse-along)*dz/distance;
      }
    }
    const strength=Math.hypot(steer.x,steer.z);
    if (strength>.02 && (!waypoint || distance>.25)) {
      const blend=distanceLimit*Math.min(1,.55/strength);
      let nextX=vx+steer.x*blend, nextZ=vz+steer.z*blend;
      const length=Math.hypot(nextX,nextZ);
      if (length>distanceLimit) {
        nextX*=distanceLimit/length;
        nextZ*=distanceLimit/length;
      }
      const next={x:u.x+nextX,z:u.z+nextZ};
      if ((move || crowd.localCrossing || withinRadius(next.x,next.z,target,reach)) && passageFits(s,u,next,radiusOf(u))) {
        vx=nextX;
        vz=nextZ;
      }
    }
  }
  if (vx*vx+vz*vz>timeTolerance**2) {
    const bearing=Math.atan2(vx,vz);
    const heading=target.heading??(move ? bearing : u.heading);
    if (u.type==='cavalry') {
      const length=Math.hypot(vx,vz);
      // Inside the goal area crowd steering can still request a local separation step.
      const stop={x,z,reach:waypoint ? 0 : reach};
      moves.set(u,{bearing,localStep:length,remaining:Math.max(0,distance-stop.reach),stop,heading,
        budget:Math.min(distanceLimit,move===travel ? length : travel),through:reach>0 && target.hp>0});
    } else moves.set(u,{x:u.x+vx,z:u.z+vz,heading});
  }
}

function crowdMarchAxis(group,target) {
  const goal=group.goal??target;
  const dx=goal.x-group.center.x, dz=goal.z-group.center.z, distance=Math.hypot(dx,dz);
  if (distance<1) return null;
  const x=dx/distance, z=dz/distance;
  let rear, trailing=Infinity;
  for (const unit of group.members) {
    if (!unit) continue;
    const projection=unit.x*x+unit.z*z;
    if (projection<trailing) {rear=unit;trailing=projection;}
  }
  return {x,z,rear};
}

function pathsCollide(unit,target,other,destination,clearance=radiusOf(unit)+radiusOf(other)) {
  const x=unit.x-other.x, z=unit.z-other.z;
  const dx=target.x-unit.x-(destination.x-other.x), dz=target.z-unit.z-(destination.z-other.z);
  const approaching=-(x*dx+z*dz);
  if (approaching<=0) return false;
  const closest=Math.min(1,approaching/(dx*dx+dz*dz));
  return (x+dx*closest)**2+(z+dz*closest)**2<(clearance-1e-6)**2;
}

// For long public ticks, compare the actual mounted segments at the same time
// as the other body's motion. The ordinary tick uses final separation.
function sweepMountedContacts(units,dt,paths,moves,neighbors,membership,blockedRanks) {
  const bodies=new Map(), pairs=[];
  function body(unit) {
    if (!bodies.has(unit)) {
      const move=unit.stagger>0 || blockedRanks.has(membership.get(unit.id)?.group) ? undefined : moves.get(unit);
      bodies.set(unit,{unit,move,path:paths.get(unit),from:unit,to:unit,stopped:!move});
    }
    return bodies.get(unit);
  }
  for (const unit of units) {
    if (unit.type!=='cavalry') continue;
    // Both bodies may travel during dt. Five tiles/s bounds the current role speeds.
    for (const other of neighbors(unit,Math.min(W+H,10*dt+2))) {
      if (other===unit || (other.type==='cavalry' && other.id<unit.id)) continue;
      if (other.team===unit.team) {
        if (other.squad===unit.squad) continue;
        const ally=membership.get(other.id)?.group, own=membership.get(unit.id)?.group;
        if (!(ally?.rigid || ally?.fighting || own?.rigid || own?.fighting)) continue;
      }
      if (!moves.has(unit) && !moves.has(other)) continue;
      pairs.push([body(unit),body(other),radiusOf(unit)+radiusOf(other)]);
    }
  }
  if (!pairs.length) return;
  let samples=0, directTravel=0;
  for (const b of bodies.values()) {
    if (b.path) samples=Math.max(samples,b.path.length);
    else if (!b.stopped) directTravel=Math.max(directTravel,Math.hypot(b.move.x-b.unit.x,b.move.z-b.unit.z));
  }
  // After the last mounted sample, a direct mover can still approach an idle
  // rider. Retain its safe prefix too, with at most 0.25 tile per interval.
  const tailStep=dt/Math.max(1,Math.ceil(directTravel/(5*mountedSubstep)));
  function stopApproaching(b,other) {
    const dx=b.to.x-b.from.x, dz=b.to.z-b.from.z;
    if (dx*(other.from.x-b.from.x)+dz*(other.from.z-b.from.z)<=0) return false;
    b.stopped=true;
    b.to=b.from;
    b.move.x=b.from.x;
    b.move.z=b.from.z;
    b.move.heading=b.from.heading;
    if (b.path) {
      b.move.heading=Math.atan2(Math.sin(b.from.heading),Math.cos(b.from.heading));
      b.move.speed=0;
      b.move.travelled=b.from.travelled??0;
    }
    return true;
  }
  let time=0;
  for (let i=0;time<dt;i++) {
    time=Math.min(dt,i<samples ? (i+1)*mountedSubstep : time+tailStep);
    for (const b of bodies.values()) {
      if (b.stopped) continue;
      if (b.path) b.to=b.path[i]??b.move;
      else b.to={x:b.unit.x+(b.move.x-b.unit.x)*time/dt,z:b.unit.z+(b.move.z-b.unit.z)*time/dt,heading:b.move.heading};
    }
    // Shortening one prefix can expose a contact with a third body in this interval.
    let shortened;
    do {
      shortened=false;
      for (const [a,b,clearance] of pairs) {
        if (!pathsCollide(a.from,a.to,b.from,b.to,clearance)) continue;
        if (stopApproaching(a,b)) shortened=true;
        if (stopApproaching(b,a)) shortened=true;
      }
    } while (shortened);
    for (const b of bodies.values()) b.from=b.to;
  }
}

function stopBlockedRanks(moves,neighbors,membership,dt) {
  const blocked=new Set();
  for (const [unit,target] of moves) {
    const group=membership.get(unit.id)?.group;
    if (!group?.rigid || blocked.has(group)) continue;
    const range=Math.hypot(target.x-unit.x,target.z-unit.z)+1.5+5*dt;
    for (const other of neighbors(unit,range)) {
      if (other.team!==unit.team || other.squad===unit.squad) continue;
      const ally=membership.get(other.id)?.group;
      if ((!ally?.rigid && !ally?.fighting) || !pathsCollide(unit,target,other,moves.get(other)??other)) continue;
      blocked.add(group);
      break;
    }
  }
  for (const group of blocked) if (group.previousAnchor) Object.assign(group.squad,group.previousAnchor);
  return blocked;
}

function holdingArcher(u) {
  return u.type==='archer' && (u.hold===true || u.order==='waiting' || u.order==='guard');
}

function targetGroup(reference,groups,unitsById,roleGroups,units) {
  if (!reference) return null;
  const unit=unitsById.get(reference.id)??reference;
  const group=groups.get(unit.squad);
  if (group?.members.length) return group.focusTarget;
  const members=unit.militia ? units.filter(other=>sameTroopGroup(unit,other))
    : roleGroups.get(unit.squad)??(unitsById.has(unit.id) ? [unit] : []);
  return members.length ? {ids:new Set(members.map(member=>member.id)),point:centroid(members)} : null;
}

function opposingFormation(group,bySquad,neighbors) {
  const {squad,state,members,center}=group;
  if (!isLocal(squad) || state.manualMove) return null;
  const previous=bySquad.get(state.engagement);
  if (previous?.squad.slots && withinRadius(center.x,center.z,previous.center,12)) return previous;
  for (const unit of members) {
    if (!unit) continue;
    for (const foe of neighbors(unit,2)) {
      const opponent=bySquad.get(foe.squad);
      if (foe.team===unit.team || !opponent?.squad.slots) continue;
      const reach=Math.max(troopStats(unit.type,unit.level).range,radiusOf(unit)+radiusOf(foe)+.08);
      if (withinRadius(foe.x,foe.z,unit,reach+timeTolerance)) return opponent;
    }
  }
  return null;
}

function fight(s,dt) {
  const passive=s.passiveCombat===true;
  const mergePlans=planMerges(s);
  if (!passive) defendCastles(s);
  const damage=new Map(), bases=[{total:0,qualified:0},{total:0,qualified:0}];
  const moves=new Map(), neighbors=unitNeighbors(s.units), unitsById=new Map(s.units.map(unit=>[unit.id,unit]));
  const impacts=[],piked=new Set();
  const {squads,escorts}=buildRoleIndex(s.units);
  const rallyTargets=new Map();
  for (const unit of s.units) if (unit.order==='focus') rallyTargets.set(unit.destination,[]);
  for (const squad of s.squads) {
    const state=runtime(s,squad);
    const key=state.linkAttack?.objective.key;
    if (key?.startsWith('wave-')) rallyTargets.set(key,[]);
    if (state.charge) rallyTargets.set(state.charge.key,[]);
  }
  if (rallyTargets.size) for (const unit of s.units) if (unit.hp>0) rallyTargets.get(rallySquadKey(unit))?.push(unit);
  for (const [key,members] of rallyTargets) {
    rallyTargets.set(key,members.length ? {
      ids:new Set(members.map(unit=>unit.id)),point:centroid(members),pursuit:true,range:0,rally:true
    } : null);
  }
  const groups=[], bySquad=new Map(), membership=new Map(), protectedUnits=new Set();
  for (const squad of s.squads) {
    const state=runtime(s,squad), members=squad.ids.map(id=>unitsById.get(id));
    const living=members.filter(Boolean);
    if (!living.length) continue;
    const center=centroid(living);
    const group={squad,state,members,center,fighting:false,hurt:false,merging:mergePlans.has(squad.id)};
    group.focusTarget={squadId:squad.id,point:center};
    groups.push(group);
    bySquad.set(squad.id,group);
  }
  updateLinkedAttacks(s,groups,rallyTargets,squads,neighbors);
  for (const group of groups) {
    const {squad,state,members}=group;
    const lead=members.find(Boolean);
    group.rallyFocus=lead.order==='focus';
    const manual=passive ? null : state.charge ? rallyTargets.get(state.charge.key)
      : group.rallyFocus ? rallyTargets.get(lead.destination)
      : group.linkApproach || group.linkWaiting ? null
      : group.battalionFocus??targetGroup(state.attack,bySquad,unitsById,squads,s.units);
    if (squad.chargePhase==='recovering' && s.time+timeTolerance>=state.chargeReadyAt) {
      delete squad.chargePhase;
      delete state.chargeReadyAt;
    }
    if (state.charge) {
      const action=state.charge;
      const distance=manual ? Math.hypot(group.center.x-manual.point.x,group.center.z-manual.point.z) : Infinity;
      if (distance<action.best-.08) {
        action.best=distance;
        action.progressAt=s.time;
      }
      if (!manual || (action.closeAt===undefined ? s.time-action.progressAt>chargeStall : s.time>=action.closeAt)) {
        finishCharge(s,squad,state);
      }
    }
    const retaliation=passive ? null : targetGroup(state.retaliation,bySquad,unitsById,squads,s.units);
    if (!manual) state.attack=undefined;
    if (!retaliation) state.retaliation=undefined;
    const previousContact=state.engagement;
    group.engagement=passive || manual || group.rallyFocus ? null : opposingFormation(group,bySquad,neighbors);
    group.pursuit=group.rallyFocus ? manual : manual??(group.engagement ? null : retaliation);
    state.engagement=group.engagement?.squad.id;
    group.focus=group.battalionFocus??(group.pursuit ? {...group.pursuit,pursuit:true,rally:group.rallyFocus,range:0}
      : group.engagement ? {...group.engagement.focusTarget,range:10} : null);
    if (previousContact!==undefined && state.engagement===undefined) state.contactSince.clear();
    group.fighting=Boolean(group.pursuit || group.engagement);
    const mergePlan=mergePlans.get(squad.id);
    if (mergePlan?.center) group.join=mergePlan;
    const join=bySquad.get(state.join);
    if (!group.merging && !group.fighting && !squad.engaged && !state.manualMove && join && !join.squad.engaged
      && compatible(squad,join.squad) && sameStance(squad.type,members.filter(Boolean),join.members.filter(Boolean))) group.join=join;
    if (squad.slots) {
      if (squad.formation==='block' && squad.cohesive && !squad.reforming && members.filter(Boolean).length>=3) {
        for (const [i,unit] of members.entries()) if (unit && inRank(squad,i,unit)) protectedUnits.add(unit.id);
      }
      // Converge at tight waypoints, then reform on the next leg.
      group.converging=!group.merging && !group.rallyFocus && remainingRallyRoute(s,lead)
        && !rankFitsWaypoint(s,squad,{x:lead.rallyX,z:lead.rallyZ},radiusOf(lead));
      group.interrupted=squad.reforming && (s.arrows.some(arrow=>!arrow.missed && arrow.end<=s.time+timeTolerance && squad.ids.includes(arrow.target))
        || hasTargets(s,squad,members.filter(Boolean)));
      state.contacts=new Set();
    }
  }
  const linkedMovements=linkedPaces(s,groups,escorts);
  if (groups.length>1 || groups.some(({state})=>state.passage || state.passageRecovery || state.crowdHome)) {
    const impacts=new Set(s.arrows.filter(arrow=>!arrow.missed && arrow.end<=s.time+timeTolerance).map(arrow=>arrow.target));
    for (const group of groups) passageIntent(s,group,squads,escorts);
    updateAlliedPassages(s,groups,bySquad,{
      fits:(from,to,radius,fixed)=>passageFits(s,from,to,radius,fixed),
      rankPosition:(squad,i)=>{
        const [x,z]=orderedSlot(squad,i);
        return {x,z};
      },
      mayPass:group=>group.mayPass??=(!group.fighting && !group.squad.engaged && !group.squad.reforming
        && !group.merging && !group.join
        && (!impacts.size || !group.members.some(unit=>unit && impacts.has(unit.id)))
        && !hasTargets(s,group.squad,group.members.filter(Boolean),neighbors,squads))
    });
  }
  for (const group of groups) {
    const {squad,state,members}=group;
    if (squad.type==='cavalry') group.manualMoveAtStart=state.manualMove;
    if (state.physicalAngle!==undefined && !group.interrupted && !group.passageTargets) {
      if (!group.crossings) {
        group.previousRanks={trace:state.columnTrace,slots:squad.slots,ids:squad.ids,
          positions:members.map((unit,i)=>unit && orderedSlot(squad,i))};
      }
      // |translation| + |angular speed| * outer radius bounds the speed of every rank.
      const speed=Math.min(...members.filter(Boolean).map(u=>escortSpeed(u,specializedTroopStats(u,troopStats(u.type,u.level)).speed,escorts)));
      const radius=Math.max(.5,...squad.slots.map(([x,z])=>Math.hypot(x,z)));
      const turn=angleDifference(squad.angle,state.physicalAngle);
      state.rotationShare=state.turning==='stationary' ? 1 : .55;
      const delta=clamp(turn,-dt*speed*state.rotationShare/radius,dt*speed*state.rotationShare/radius);
      state.physicalAngle+=delta;
      if (Math.abs(turn-delta)<1e-8) delete state.physicalAngle;
    } else delete state.rotationShare;
    if (squad.slots && !group.converging && !group.passageTargets && (!group.rallyFocus || group.pursuit)) {
      if (group.rigid || squad.type==='cavalry') group.previousAnchor={x:squad.x,z:squad.z};
      group.atCastle=advanceAnchor(s,squad,members,state,dt,group);
    } else if (state.columnTrace && (group.converging || group.passageTargets)) {
      delete state.columnTrace;
      delete state.columnTargets;
    }
    group.formingCrowd=squad.reforming && !group.interrupted && !group.fighting;
    if (group.formingCrowd && state.physicalAngle===undefined) rebalanceRanks(s,squad,members,state,troops[squad.type].radius);
    if (squad.formation==='loose' && !squad.slots) group.looseArea=looseBounds(squad);
    for (const [i,unit] of members.entries()) if (unit) membership.set(unit.id,{group,i});
  }
  const teamsWithRanks=new Set(), nearbyRanks=new Set();
  for (const group of groups) if (group.rigid) teamsWithRanks.add(group.squad.team);
  function strike(target,enemy,amount,qualified,melee=false,source) {
    if (melee && protectedUnits.has(target)) amount*=.90;
    let impact=target===null ? bases[enemy] : damage.get(target);
    if (!impact) {
      impact={total:0,qualified:0};
      damage.set(target,impact);
    }
    impact.total+=amount;
    if (qualified) impact.qualified+=amount;
    if (source && (!impact.source || amount>impact.sourceDamage)) {
      impact.source=source;
      impact.sourceDamage=amount;
    }
  }
  for (const u of s.units) {
    const base=troopStats(u.type??'soldier',u.level);
    const member=membership.get(u.id), group=member?.group, squad=group?.squad;
    const freeMembers=squad && isCrowdFormation(squad.formation) && !squad.slots ? group.members.length : 0;
    if (!group?.merging && !group?.passageTargets && !group?.linkTarget && !group?.state.linkAttack && !group?.looseArea) {
      settleOrder(s,u,false,freeMembers);
    }
    const rallyFocus=u.order==='focus' ? rallyTargets.get(u.destination) : undefined;
    if (u.order==='focus' && (passive || rallyFocus===null)) continue;
    const pursuit=rallyFocus??group?.pursuit, focus=rallyFocus??group?.focus, join=group?.join;
    const holding=holdingArcher(u) && !pursuit && !join;
    const search=roleSearchRange(u,holding ? base.holdRange : Math.max(6,base.range));
    const anchor=orderPosition(s,u,freeMembers), escort=roleTarget(u,squads);
    const nearby=neighbors(u,Math.max(6,search,focus?.range??0));
    const local=squad && isLocal(squad)
      ? {range:specializedTroopStats(u,base).range,following:group.state.contactSince.has(u.id)} : null;
    const foe=passive ? null : enemyNearby(u,search,nearby,anchor,escort,local,focus);
    const rigidAttack=focus?.battalion && formations[squad.formation].rigid;
    const waypoint=pursuit?.point??join?.center??group?.linkPoint??group?.linkTarget;
    const objective=group?.merging && !pursuit
      ? {x:u.x+(waypoint ? waypoint.x-group.center.x : 0),z:u.z+(waypoint ? waypoint.z-group.center.z : 0),reach:0}
      : waypoint ? {...waypoint,reach:0} : escort??anchor??castleTarget(u);
    const wall=passive ? null : blockingWall(u,foe??objective,s.barricades);
    const target=wall??foe??objective;
    const hostileTarget=Boolean(wall || foe || target.castle!==undefined);
    const combat=!passive && hostileTarget;
    const distance=Math.hypot(target.x-u.x,target.z-u.z);
    prepareRole(u,dt,combat && distance<=search ? target : null,holding);
    const stats=specializedTroopStats(u,base);
    const range=holding ? stats.holdRange : stats.range;
    const reach=hostileTarget ? (foe && !wall ? Math.max(range,stats.radius+radiusOf(foe)+.08) : range)
      : objective.reach+(freeMembers && u.order==='waiting' ? FREE_RALLY_MARGIN : 0);
    if (rigidAttack ? combat && distance<=reach+timeTolerance : foe && local) group.state.contacts.add(u.id);
    const canMove=!holding && !group?.linkWaiting && (!u.hold || pursuit || join || escort) && !roleStops(u);
    const troopSpeed=escortSpeed(u,stats.speed,escorts)*(squad ? formations[squad.formation].speed : 1);
    const linked=group?.linkTarget && !foe && !wall && !pursuit && !join && !group.fighting;
    const distanceLimit=dt*Math.min(troopSpeed,linked ? group.linkLimit : Infinity);
    const waiting=u.order==='waiting' || u.order==='guard';
    u.hit=Math.max(0,u.hit-dt);
    if (group && (foe || wall || (combat && distance<=reach+1e-7))) group.fighting=true;
    const passageTarget=group?.passageTargets?.get(u.id);
    if (passageTarget && !foe && !wall && !(combat && distance<=reach+1e-7)) {
      const recovering=group.passageTargets===group.state.passageRecovery;
      if (!roleStops(u) && (!recovering || clearTerrain(s,passageTarget,stats.radius))) {
        const speed=group.rigid && group.speed ? Math.min(distanceLimit,dt*group.speed) : distanceLimit;
        moveTroop(s,u,passageTarget,0,speed,moves);
      }
      continue;
    }
    const crowd=freeMembers>0 && !foe && !wall && !escort && !join && !group.merging && !group.rigid
      && !group.fighting && !squad.engaged && !(combat && distance<=reach+1e-7) && !roleStops(u) ? group : undefined;
    if (crowd && (teamsWithRanks.has(u.team) || group.state.crowdHome || group.localCrossing)) {
      const {state}=group;
      if (group.goal) delete state.crowdHome;
      else if (group.localCrossing) state.crowdHome??=group.center;
      const home=!group.goal ? state.crowdHome : undefined;
      const spread=home ? freeSpacing(stats.radius)*Math.sqrt(freeMembers)*.48 : reach;
      nearbyRanks.clear();
      if (teamsWithRanks.has(u.team)) for (const ally of nearby) {
        if (ally.team!==u.team || ally.squad===u.squad) continue;
        const rank=bySquad.get(ally.squad);
        if (rank?.rigid) nearbyRanks.add(rank);
      }
      const escape=nearbyRanks.size ? yieldToRanks(s,u,group,nearbyRanks,home??(group.goal ? target : u),spread) : null;
      if (escape) {
        group.yieldingToRanks=true;
        if (!group.goal) state.crowdHome??=group.center;
        moveTroop(s,u,escape,0,distanceLimit,moves,crowd,nearby);
        continue;
      }
      if (home) {
        // A resting crowd returns to its area with loose spacing, using the same steering as a march.
        if (group.looseArea) {
          state.looseHome??=home;
          moveTroop(s,u,u,Infinity,distanceLimit,moves,crowd,nearby);
        } else moveTroop(s,u,home,spread,distanceLimit,moves,crowd,nearby);
        continue;
      }
    }
    if (group?.merging && !waypoint && !foe && !wall) continue;
    if (crowd?.looseArea && !hostileTarget && !pursuit && !group.linkTarget && anchor && canMove && !waiting) {
      const dx=anchor.x-group.center.x, dz=anchor.z-group.center.z;
      const point={x:u.x+dx,z:u.z+dz};
      moveTroop(s,u,clearTerrain(s,point,stats.radius) ? point : anchor,0,distanceLimit,moves,crowd,nearby);
      continue;
    }
    if (crowd?.looseArea && !hostileTarget && !pursuit && !group.linkTarget && (waiting || u.hold)) {
      group.state.looseHome??=group.center;
      moveTroop(s,u,u,Infinity,distanceLimit,moves,crowd,nearby);
      continue;
    }
    if (linked && freeMembers && canMove) {
      const pointOnCourse=group.linkPoint??group.linkTarget;
      const dx=pointOnCourse.x-group.center.x, dz=pointOnCourse.z-group.center.z;
      const target={x:u.x+dx,z:u.z+dz};
      const spread=linkCrowdRadius(freeMembers,stats.radius);
      const gathering=group.looseArea ? Math.hypot(...looseOffset(u,group,group.center))>.6
        : !withinRadius(u.x,u.z,group.center,spread);
      const point=!gathering && clearTerrain(s,target,stats.radius) ? target : group.linkTarget;
      moveTroop(s,u,point,gathering ? spread*.85 : 0,Math.min(distanceLimit,dt*group.linkPace),moves,crowd,nearby,!group.looseArea);
      continue;
    }
    if (squad?.slots && !group.converging && ((!foe && !wall) || rigidAttack)
      && !(combat && distance<=reach+1e-7) && !escort && !roleStops(u)) {
      if (squad.reforming && group.interrupted && !pursuit) continue;
      if (squad.reforming || group.crossings || ((!u.hold || pursuit || join) && !group.atCastle)) {
        const [x,z]=orderedSlot(squad,member.i);
        const offset=group.weaveOffsets?.get(u.id);
        const slot={x:clamp(x+(offset?.x??0),-W/2+stats.radius,W/2-stats.radius),
          z:clamp(z+(offset?.z??0),-H/2+stats.radius,H/2-stats.radius)};
        const steering=group.localCrossing || (u.type==='cavalry' && group.crossings && !inRank(squad,member.i,u))
          || (group.formingCrowd && !withinRadius(u.x,u.z,slot,.18));
        if (u.type==='cavalry') {
          const restingTurn=group.state.turning==='stationary' && group.state.physicalAngle===undefined;
          const settledColumn=group.atGoal && group.state.columnTrace?.done && !group.crossings;
          if ((restingTurn || settledColumn) && withinRadius(u.x,u.z,slot,restingTurn ? RANK_SETTLED : MOUNTED_RANK_REST)) {
            moves.set(u,{remaining:0,heading:(squad.team ? 0 : Math.PI)+(squad.angle??0),budget:0});
            continue;
          }
        }
        const previous=group.previousRanks;
        const sameRank=previous && previous.slots===squad.slots && previous.trace===group.state.columnTrace
          && previous.ids[member.i]===u.id;
        const lastSlot=sameRank && previous.positions[member.i];
        const slotSpeed=lastSlot ? Math.hypot(x-lastSlot[0],z-lastSlot[1])/dt : group.anchorSpeed??0;
        const restingRank=waiting && !group.manualMoveAtStart && (!group.previousAnchor
          || withinRadius(squad.x,squad.z,group.previousAnchor,timeTolerance));
        const staticLine=u.type==='cavalry' && squad.formation==='line' && slotSpeed===0
          && (squad.reforming || restingRank) && !steering && !group.crossings && !linked
          && !pursuit && !join && !group.fighting && !remainingRallyRoute(s,u);
        // A settled rank keeping its ordered heading uses the same tolerance as the completed pivot.
        const keepTurn=restingRank && group.state.keepHeading && u.order==='waiting' && u.rallyX!==undefined;
        const rankReach=staticLine ? (squad.reforming ? RANK_SETTLED-timeTolerance
          : keepTurn ? RANK_SETTLED : MOUNTED_RANK_REST) : 0;
        moveTroop(s,u,slot,rankReach,distanceLimit,moves,steering ? group : undefined,nearby);
        if (u.type==='cavalry' && moves.has(u)) moves.get(u).targetSpeed=slotSpeed;
        continue;
      }
    }
    if (combat && distance<=reach+1e-7) {
      if (distance>timeTolerance) {
        const heading=Math.atan2(target.x-u.x,target.z-u.z);
        if (u.type==='cavalry') moves.set(u,{remaining:0,heading,budget:0});
        else u.heading=heading;
      }
      const maneuver=canMove && !waiting && !wall && !rigidAttack ? roleMoveTarget(u,foe,range) : null;
      if (maneuver) moveTroop(s,u,maneuver,maneuver.reach,distanceLimit,moves);
      else if (u.hit===0 && roleCanAttack(u)) {
        u.hit=stats.interval;
        if (u.type==='archer') {
          const falloff=foe?.type==='cavalry' && !wall ? archerAccuracy.cavalryFalloffPerTile : archerAccuracy.falloffPerTile;
          const missChance=(distance-archerAccuracy.guaranteedRange)*falloff;
          fireArrow(s,u.team,target.id??null,u.x,u.z,target.x,target.z,stats.attack,{
            missed:missChance>0 && Math.random()<missChance,qualified:!u.militia,source:u
          });
        } else {
          const bonus=u.type==='cavalry' && foe?.type==='archer' && !wall ? stats.archerBonus : 0;
          strike(target.id??null,1-u.team,stats.attack+bonus,!u.militia,true);
          if (foe && !wall) {
            roleHit(s,u,foe,nearby,(id,enemy,amount)=>strike(id,enemy,amount,!u.militia,true));
            if (u.role==='pikeman' && u.planted && foe.type==='cavalry') piked.add(foe);
            const action=group?.state.charge, rider=action?.riders.get(u.id);
            if (rider?.armed && !rider.spent && rallySquadKey(foe)===action.key
              && Math.cos(angleDifference(Math.atan2(foe.x-u.x,foe.z-u.z),u.heading))>.65)
              impacts.push({u,foe,nearby,action,rider});
          }
        }
      }
    } else if (canMove && distance>reach+1e-7) {
      if (!focus && waiting && anchor && combat && !withinRadius(target.x,target.z,anchor,anchor.reach+.65)) continue;
      moveTroop(s,u,target,reach,distanceLimit,moves,crowd,nearby,true);
    } else if (crowd && canMove && waiting && anchor && !remainingRallyRoute(s,u)) {
      moveTroop(s,u,anchor,anchor.reach,distanceLimit,moves,group,nearby);
    } else if (target===escort && target.heading!==undefined) {
      if (u.type==='cavalry') moves.set(u,{remaining:0,heading:target.heading,budget:0});
      else u.heading=target.heading;
    }
  }
  // Resolve the charge part of the same melee blow once every pike has had
  // the opportunity to interrupt it, independent of unit iteration order.
  for (const {u,foe,nearby,action,rider} of impacts) {
    if (piked.has(u) || u.stagger>0) continue;
    rider.spent=true;
    action.closeAt??=s.time+impactWindow;
    membership.get(u.id).group.squad.chargePhase='melee';
    strike(foe.id,foe.team,4,true,true);
    if (u.role==='heavy') heavyChargeHit(foe,nearby,(id,enemy,amount)=>strike(id,enemy,amount,true,true));
  }
  for (const unit of piked) {
    const rider=membership.get(unit.id)?.group.state.charge?.riders.get(unit.id);
    if (rider) { rider.spent=true; rider.armed=false; }
  }
  const paths=5*dt>cavalry.radius ? new Map() : undefined;
  for (const u of s.units) if (u.type==='cavalry') {
    if (roleStops(u)) {
      interruptMomentum(u,membership);
      moves.delete(u);
      continue;
    }
    const intent=moves.get(u), speed=mountedSpeed.get(u)??0;
    if (!intent && !speed) continue;
    const goal=intent??{bearing:u.heading,remaining:speed*speed/20,budget:0};
    const path=paths && [];
    if (path) paths.set(u,path);
    const fits=(from,to)=>passageFits(s,from,to,cavalry.radius);
    moves.set(u,mountedStep(u,speed,goal,dt,fits,path));
  }
  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);
  if (paths) sweepMountedContacts(s.units,dt,paths,moves,neighbors,membership,blockedRanks);
  for (const [unit,position] of moves) {
    const accepted=!(unit.stagger>0) && !blockedRanks.has(membership.get(unit.id)?.group);
    if (unit.type==='cavalry') {
      position.accepted=accepted;
      position.dx=accepted ? position.x-unit.x : 0;
      position.dz=accepted ? position.z-unit.z : 0;
      if (!accepted) interruptMomentum(unit,membership);
    }
    if (accepted) {
      unit.x=position.x;
      unit.z=position.z;
      unit.heading=position.heading;
    }
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time+timeTolerance<arrow.end) return true;
    if (!arrow.missed) {
      const unit=unitsById.get(arrow.target);
      const target=unit ? shieldTarget(arrow,unit,escorts).id : arrow.target;
      const source=arrow.source===undefined ? undefined : {id:arrow.source,squad:arrow.sourceSquad,team:arrow.team};
      strike(target,1-arrow.team,arrow.damage,arrow.qualified!==false,false,source);
    }
    return false;
  });
  const dealt=[0,0];
  for (const u of s.units) {
    const impact=damage.get(u.id);
    if (!impact) continue;
    const {resistance}=troopStats(u.type??'soldier',u.level);
    const loss=Math.min(u.hp,impact.total*(1-resistance));
    u.hp-=loss;
    const member=membership.get(u.id);
    if (member && loss>0) {
      const {group}=member, {state}=group;
      group.hurt=true;
      if (impact.source && !state.attack && !state.manualMove && !group.pursuit
        && (!group.shotFrom || impact.sourceDamage>group.shotFrom.sourceDamage)) group.shotFrom=impact;
    }
    dealt[1-u.team]+=loss*impact.qualified/impact.total;
  }
  for (const group of groups) if (group.shotFrom) {
    group.state.retaliation=group.shotFrom.source;
    group.state.join=undefined;
  }
  for (const wall of s.barricades) wall.hp-=damage.get(wall.id)?.total??0;
  s.barricades=s.barricades.filter(wall=>wall.hp>0);
  for (const team of [0,1]) {
    if (upgradesRemaining(s,team)===0) {
      s.upgradeCharge[team]=0;
      continue;
    }
    const enemy=1-team, impact=bases[enemy];
    if (impact.total) dealt[team]+=Math.min(s.hp[enemy],impact.total)*impact.qualified/impact.total;
    s.upgradeCharge[team]+=dealt[team];
  }
  s.units=s.units.filter(u=>u.hp>0);
  separateUnits(s.units,s.barricades,membership);
  for (const unit of s.units) {
    const member=membership.get(unit.id);
    if (unit.type==='cavalry') {
      const move=moves.get(unit);
      if (move?.accepted) {
        // Project only the correction opposing the accepted chord onto its arc.
        const chordSquared=move.dx*move.dx+move.dz*move.dz;
        const correctionX=unit.x-move.x, correctionZ=unit.z-move.z;
        const retained=chordSquared>1e-16
          ? clamp(1+(correctionX*move.dx+correctionZ*move.dz)/chordSquared,0,1) : 0;
        move.retainedSpeed=move.speed*retained;
        move.retainedTravel=move.travelled*retained;
        mountedSpeed.set(unit,move.retainedSpeed);
        if (member?.group.state.charge) recordChargeMotion(s,member.group,unit,move);
      }
    }
    if (!member?.group.merging && !member?.group.passageTargets && !member?.group.linkTarget
      && !member?.group.state.linkAttack && !member?.group.looseArea) {
      const group=member?.group;
      const freeMembers=group?.squad.formation==='free' ? group.members.length : 0;
      settleOrder(s,unit,group?.atGoal && inRank(group.squad,member.i,unit),freeMembers);
    }
  }
  if (groups.length) updateSquads(s,groups,dt);
  for (const group of groups) {
    if (!group.looseArea || group.linkTarget || group.passageTargets || group.fighting || group.hurt || group.merging) continue;
    const {squad}=group, lead=group.members.find(unit=>unit?.hp>0);
    if (!lead || (lead.order!=='rally' && lead.order!=='tower')) continue;
    const goal=orderPosition(s,lead);
    if (withinRadius(squad.x,squad.z,goal,lead.order==='tower' ? goal.reach : .22)) {
      for (const unit of group.members) if (unit?.hp>0) settleOrder(s,unit,true);
    }
  }
  finishLinkedLegs(s,linkedMovements);
  advanceRallyRoutes(s);
  s.hp=s.hp.map((hp,team)=>Math.max(0,Math.round((hp-bases[team].total)*100)/100));
  if (s.hp.includes(0)) {
    s.winner=s.hp.every(hp=>hp===0)?2:(s.hp[0]===0?1:0);
    for (const squad of s.squads) if (squad.chargePhase) {
      delete runtime(s,squad).charge;
      delete squad.chargePhase;
    }
  }
}

function updateTowers(s,dt) {
  for (const tower of s.towers) {
    const present=[false,false], claiming=[[],[]];
    for (const unit of s.units) {
      if (!withinRadius(unit.x,unit.z,tower,tower.radius)) continue;
      present[unit.team]=true;
      if (!unit.militia) claiming[unit.team].push(unit);
    }
    tower.contested=tower.owner!==null ? present[1-tower.owner] : present.every(Boolean);
    if (tower.capturing!==null && !claiming[tower.capturing].length) {
      tower.capturing=null;
      tower.progress=0;
    }
    if (present.every(Boolean)) continue;
    const team=present[0] ? 0 : 1;
    if (tower.owner===team || !claiming[team].length) continue;
    tower.capturing=team;
    tower.progress=Math.min(TOWER_CAPTURE_TIME,tower.progress+dt*towerCaptureRate(claiming[team]));
    if (tower.progress+timeTolerance>=TOWER_CAPTURE_TIME) {
      tower.owner=team;
      tower.capturing=null;
      tower.progress=0;
      tower.contested=false;
    }
  }
}

function advance(s,time) {
  const dt=time-s.time;
  if (dt<=0) return;
  s.time=time;
  for (const team of [0,1]) s.recruitPoints[team]+=dt*RECRUIT_RATE;
  fight(s,dt);
  if (towersUnlocked(s)) {
    const captureTime=Math.max(0,Math.min(dt,time-TOWER_UNLOCK_TIME));
    updateTowers(s,captureTime);
  }
}

export function step(s,dt) {
  if (s.winner!==null || !Number.isFinite(dt) || dt<=0) return;
  const end=s.time+dt;
  while (s.winner===null && s.nextWaveAt<=end+timeTolerance) {
    advance(s,s.nextWaveAt);
    if (s.winner!==null) return;
    spawnWave(s);
    s.nextWaveAt+=WAVE_INTERVAL;
  }
  advance(s,end);
}
