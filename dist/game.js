import {createPressureModel} from './front-pressure.js?v=breakthrough1';
import {assignSlots, circleDimensions, formations, formationColumns, formationSlots, formationSpacing, freeSpacing, isCrowdFormation,
  rankStep, reserveSectors, supportsFormation, supportsFormationResize} from './formations.js?v=horse-archer1';
import {updateAlliedPassages, WEAVE_CONTACT} from './allied-passage.js?v=horse-archer1';
import {W,H,CASTLE_WIDTH,CASTLE_DEPTH,TOWER_RADIUS,TOWER_SPAWN_RADIUS,battlefieldElevation,movementBounds,movementMargin,battlefieldBounds,battlefieldDetour,battlefieldSegmentFits,castleScale,clampToBattlefield,elevationPace,findCliffPath,CLIFF_PATH_CELLS,generateMap,onBattlefield,towerScale} from './terrain.js?v=forest-zones1';
import {advanceWeather,createWeather} from './weather.js?v=storm-forecast1';
import {chooseSeason} from './seasons.js?v=seasons4';
import {angleDifference, defaultMountedTurnRate, mountedHeadingError, mountedStep, mountedSubstep} from './mounted-motion.js?v=movement2';
import {advanceColumn,columnPath} from './column-path.js?v=movement2';
import {ATTACK_REVEAL_TIME,enemySight,fogOfWar,teamView} from './visibility.js?v=match-ready1';
import {launchStone,siegeCycle,stoneImpactDuration,stonePosition} from './catapult.js?v=forest-zones1';
import {isSiege,ramCycle} from './siege.js?v=battering-ram1';
import {hasBow,isMounted,mountedBowDrawTime} from './troop-types.js?v=horse-archer1';

import {
  barricadePreview as previewBarricade, placeBarricade as buildBarricade,
  heavyChargeHit, pikeGuardHeading, pikeHit, prepareRole, roleCanAttack, roleMoveTarget,
  PIKE_STAGGER,
  roleSearchRange, roleStops, shieldTarget, specializedRecruitCost,
  specializedTroopStats, towerCaptureRate
} from './specializations.js?v=horse-archer1';

export {chooseSpecialization, setPikes} from './specializations.js?v=horse-archer1';
export {ATTACK_REVEAL_TIME, canSee, concealed, FOREST_SPOT_RANGE, fogOfWar, lineOfSight, SIGHT_INTERVAL, SIGHT_RANGE,
  sightRange, teamView, visibleEnemies} from './visibility.js?v=match-ready1';

export {W,H,CASTLE_WIDTH,CASTLE_DEPTH};
export const CASTLE_Z = H/2-4;
export const DEPLOY_LINE = H/6;
export const deploymentLine = s => battlefieldBounds(s?.map).halfDepth/3;
export const LANE_EDGE = W/6;
export const laneEdge = s => LANE_EDGE*(s?.map ? 2 : 1);
export const WAVE_INTERVAL = 20, WAVE_SIZE = 6;
export const TOWER_UNLOCK_TIME = 300, TOWER_CAPTURE_TIME = 5, TOWER_COOLDOWN = 20;
export const PREPARATION_DURATION = 60, BATTLE_DURATION = 180, STARTING_RECRUIT_POINTS = 500;
export const RECRUIT_RATE = 1;
const KILL_REWARD = 3, TOWER_CAPTURE_REWARD = 100, TOWER_INCOME_RATE = 1;
export const matchTime = s => s.matchTime??s.time;
export const isPreparation = s => s.phase==='preparation';
export const recruitmentOpen = s => s.winner===null && s.phase!=='battle';
export const MAX_RALLY_WAYPOINTS = 12;
// turnRate is in rad/s. meleeArc is the full melee sector in radians.
export const soldier = {hp:60, attack:4, speed:1.9, range:1.05, interval:.85, cost:30, size:18, growth:2, radius:.52,
  turnRate:4*Math.PI/3, meleeArc:2*Math.PI/3};
export const archer = {hp:36, attack:3, speed:1.7, range:10, holdRange:16, interval:1.2, cost:40, size:10, radius:.50};
export const cavalry = {hp:78, attack:4, archerBonus:2, speed:3.8, range:1.35, interval:.9, cost:38, size:14, growth:1.5, radius:.74,
  turnRate:defaultMountedTurnRate, meleeArc:2*Math.PI/3};
export const horseArcher = {hp:48, attack:2.5, speed:4.15, range:9.5, holdRange:11, interval:1.5,
  cost:53, size:8, radius:cavalry.radius, movingMissChance:.12, skirmishSpacing:.70, arrowHeight:1.35,
  turnRate:defaultMountedTurnRate};
export const catapult = {category:'siege', hp:160, attack:26, speed:1.15, range:23, interval:5.2,
  dispersion:3.25, impactRadius:2.6, cost:65, size:1, growth:0, radius:1.75};
export const batteringRam = {category:'siege', hp:245, attack:48, speed:1.05, range:2.28, interval:3.3,
  cost:75, size:1, growth:0, radius:1.95};
export const troops = {soldier, archer, cavalry, catapult, batteringRam, horseArcher};
const maxSiegeRadius=Math.max(catapult.radius,batteringRam.radius);

const castleHalfWidth = s => CASTLE_WIDTH*castleScale(s.map)/2;
const castleHalfDepth = s => CASTLE_DEPTH*castleScale(s.map)/2;
export function castleZ(s,team=0) {
  return (s?.map?.castleDepth??CASTLE_Z)*(team===1 ? -1 : 1);
}
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const radiusOf = unit => troops[unit.type??'soldier'].radius;
const MELEE_MARGIN=.08;
const contactReach=(range,clearance)=>Math.max(range,clearance+MELEE_MARGIN);
const validTeam = team => team===0 || team===1;
const validType = type => typeof type==='string' && Object.hasOwn(troops,type);
const timeTolerance = 1e-8;
const MAX_SQUAD_SIZE = 100;
const REGROUP_INTERVAL = .5;
const towerLocations = [
  {id:'west',x:-W/3,z:0,radius:TOWER_RADIUS,spawnRadius:TOWER_SPAWN_RADIUS},
  {id:'east',x:W/3,z:0,radius:TOWER_RADIUS,spawnRadius:TOWER_SPAWN_RADIUS}
];
function barricadeField(s) {
  const {halfWidth,halfDepth}=movementBounds(s.map);
  return {halfWidth,halfDepth,castleCenters:[castleZ(s),castleZ(s,1)],castleHalfWidth:castleHalfWidth(s),castleHalfDepth:castleHalfDepth(s),radiusOf,
    contains:(x,z)=>onField(s,x,z) && elevationPace(s.map,{x,z})>0};
}

const castleBow = {range:7, damage:4, interval:1.5};
const castleArcherPosts = [-2.15,-1.65,1.65,2.15];
const archerAccuracy = {guaranteedRange:5, falloffPerTile:.04, cavalryFalloffPerTile:.06};
// Archers above their target shoot further and archers below it shoot shorter. The rule treats the
// target as `bonus` tiles closer: acquisition, advancing and holding reach and the accuracy falloff all
// shift by the same amount. One terrace of the generated relief (about five height units) is worth
// three tiles, a quarter of the advancing range, and two terraces reach the +6 cap, which keeps a
// cliff valuable without letting it outrange every flat archer. Uphill shots lose at most three tiles,
// so a holding line below a ridge can still answer. Fields without relief have no bonus.
export const ARCHER_ELEVATION = {tilesPerHeight:.6, maxDrop:10, maxClimb:5};
const elevationFrames=new WeakMap();
function elevationFrame(map) {
  let frame=elevationFrames.get(map);
  if (!frame) {
    const angle=map.angle??0;
    frame={surface:battlefieldElevation(map),cosine:Math.cos(angle),sine:Math.sin(angle)};
    elevationFrames.set(map,frame);
  }
  return frame;
}
// Ground height under a battlefield point, in height units (tiles). Zero on fields without relief.
export function groundHeight(s,point) {
  const map=s?.map;
  if (!map?.relief) return 0;
  const {surface,cosine,sine}=elevationFrame(map);
  return surface.heightAt(point.x*cosine+point.z*sine,point.z*cosine-point.x*sine);
}
function heightRangeBonus(drop) {
  const {tilesPerHeight,maxDrop,maxClimb}=ARCHER_ELEVATION;
  return tilesPerHeight*Math.max(-maxClimb,Math.min(maxDrop,drop));
}
// Range in tiles that a shooter at `from` gains on a target at `to` (negative when shooting uphill).
export function elevationRangeBonus(s,from,to) {
  if (!s?.map?.relief) return 0;
  return heightRangeBonus(groundHeight(s,from)-groundHeight(s,to));
}
// The largest gain a shooter at `from` can have on any target, since the ground never drops below zero.
// The host widens its neighbour search by it, and the squad tooltip shows it.
export function elevationReachLimit(s,from) {
  return s?.map?.relief ? Math.max(0,heightRangeBonus(groundHeight(s,from))) : 0;
}
// Effective reach of an archer standing at `shooter` against a point. `shooter` can be a unit or any
// `{x,z}` with optional `level`, `role` and `hold` fields, so the AI can value candidate positions.
export function archerReach(s,shooter,target,hold=shooter.hold===true || shooter.order==='waiting' || shooter.order==='guard') {
  const type=hasBow(shooter.type) ? shooter.type : 'archer';
  const stats=specializedTroopStats(shooter,troopStats(type,shooter.level??1));
  return (hold ? stats.holdRange : stats.range)+elevationRangeBonus(s,shooter,target);
}
export const CASTLE_HP = 1000;
const STARTING_HOUSE_LEVEL = 1;
const BASE_UPGRADE_DAMAGE = 600;
const UPGRADE_DAMAGE_PER_LEVEL = 50;
export const MAX_LEVEL = 10;
export const UPGRADE_LIMIT = 20;

const upgrades = {
  soldier: {attack:.1, resistance:.027},
  archer: {attack:.28, resistance:.018, range:.3},
  cavalry: {attack:.5, resistance:.024},
  horseArcher: {attack:.24, resistance:.015, range:.22},
  catapult: {attack:1.5, resistance:.018},
  batteringRam: {attack:3, resistance:.018}
};

const troopLevels = Object.fromEntries(Object.entries(troops).map(([type,base])=>{
  const gain=upgrades[type];
  return [type,Array.from({length:MAX_LEVEL},(_,rank)=>{
    const rangeGain=rank*(gain.range??0);
    return {
      ...base,
      size:base.size+Math.floor(rank*(base.growth??1)),
      attack:base.attack+rank*gain.attack,
      resistance:rank*gain.resistance,
      range:base.range+rangeGain,
      holdRange:hasBow(type)?base.holdRange+rangeGain:undefined
    };
  })];
}));

export function troopStats(type,level=1) {
  return troopLevels[type][level-1];
}

function unitStats(unit) {
  return specializedTroopStats(unit,troopStats(unit.type??'soldier',unit.level));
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
export function create({mapSeed,season,phased=false}={}) {
  const village = () => Object.fromEntries(Object.keys(troops).map(type=>[type,newHouse()]));
  const map=mapSeed===undefined ? undefined : generateMap(mapSeed);
  const scale=towerScale(map);
  season=chooseSeason(season,map?.seed);
  const startingPoints=phased ? STARTING_RECRUIT_POINTS : 150;
  const s = {
    ...(map && {map}),
    ...(phased && {phase:'preparation',phaseEndsAt:PREPARATION_DURATION,matchTime:0,preparationReady:[false,false]}),
    season,time:0, nextWaveAt:WAVE_INTERVAL, weather:createWeather(map?.seed,season),
    hp:[CASTLE_HP,CASTLE_HP], upgradeCharge:[BASE_UPGRADE_DAMAGE,BASE_UPGRADE_DAMAGE],
    recruitPoints:[startingPoints,startingPoints],
    castleReady:[0,0], villages:[village(),village()],
    towers:towerLocations.map((tower,index)=>({
      ...tower,...(map && {x:(index===0 ? -1 : 1)*map.towerX,z:(index===0 ? -1 : 1)*map.towerZ}),
      radius:tower.radius*scale,spawnRadius:tower.spawnRadius*scale,
      owner:null,capturing:null,progress:0,readyAt:0,contested:false
    })),
    rallies:[1,-1].map(side=>({x:0,z:side*(map?.castleDepth??CASTLE_Z)*.68})),
    units:[], arrows:[], stones:[], barricades:[], squads:[], serial:0, winner:null
  };
  if (phased) s.nextWaveAt=null;
  else spawnWave(s);
  return s;
}
export function snapshot(game,viewer) {
  // Guests render physical positions and squad membership. Only the host needs ideal slots.
  let orderRoutes=runtimeOrderRoutes(game);
  let detours=activeDetours(game);
  let shown=game;
  // A viewer receives only its own troops and the enemies its team sees, and only its own routes.
  if (viewer!==undefined) {
    shown=teamView(game,viewer);
    const own=new Set(shown.squads.filter(squad=>squad.team===viewer).map(squad=>String(squad.id)));
    const ownUnits=new Set(shown.units.filter(unit=>unit.team===viewer).map(unit=>unit.id));
    orderRoutes=Object.fromEntries(Object.entries(orderRoutes).filter(([key])=>own.has(key)));
    detours=Object.fromEntries(Object.entries(detours).filter(([key,detour])=>
      detour.unit===undefined ? own.has(key) : ownUnits.has(detour.unit)));
  }
  const units=new Map(game.units.map(unit=>[unit.id,unit]));
  const state={...shown,squads:(shown.squads??[]).map(original=>{
    const {slots,...squad}=original;
    if (viewer===undefined || squad.team===viewer) {
      squad.activeOrder=activeOrder(game,original,units.get(squad.ids[0]));
    } else {
      delete squad.defendX;
      delete squad.defendZ;
      delete squad.posture;
    }
    return squad;
  }),
    ...(Object.keys(orderRoutes).length && {orderRoutes}),...(Object.keys(detours).length && {detours})};
  if (viewer!==undefined && state.pendingMerges) state.pendingMerges=state.pendingMerges.filter(order=>order.team===viewer);
  if (viewer!==undefined && state.rallyRoutes) {
    const ownRoutes=new Set(shown.units.filter(unit=>unit.team===viewer).map(rallySquadKey));
    state.rallyRoutes=Object.fromEntries(Object.entries(state.rallyRoutes).filter(([key])=>ownRoutes.has(key)));
  }
  if (viewer!==undefined && game.phase) delete state.serial;
  return state;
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
  if (isPreparation(s)) for (const unit of s.units) {
    if (unit.staged && unit.team===team && unit.type===type) unit.level=house.level;
  }
  s.upgradeCharge[team]=remaining===1 ? 0 : Math.max(0,s.upgradeCharge[team]-cost);
  return true;
}
export function squadCost(type,house) {
  return house.level>0 && house.stock.length ? 0
    : specializedRecruitCost(type,house.specialization,troops[type].cost);
}
export function canRecruit(s,team,type) {
  if (!recruitmentOpen(s) || !validTeam(team) || !validType(type)) return false;
  const house=s.villages[team][type];
  return house.level>0 && s.recruitPoints[team]+timeTolerance>=squadCost(type,house);
}
export function openGround(team,x,z,s) {
  return validTeam(team) && onBattlefield(s?.map,x,z)
    && (team===0 ? z : -z)>=deploymentLine(s) && !insideCastle(s,x,z,0)
    && elevationPace(s?.map,{x,z})>0;
}
function insideCastle(s,x,z,radius) {
  const center=castleZ(s,z<0?1:0), halfDepth=castleHalfDepth(s)+radius;
  return Math.abs(x)<castleHalfWidth(s)+radius && z>center-halfDepth && z<center+halfDepth;
}
function overlapsUnit(x,z,radius,unit) {
  const clearance=radius+radiusOf(unit);
  return (x-unit.x)**2+(z-unit.z)**2<clearance**2;
}
function insideObstacle(x,z,radius,obstacle) {
  return Math.abs(x-obstacle.x)<obstacle.halfWidth+radius
    && Math.abs(z-obstacle.z)<obstacle.halfDepth+radius;
}
function terrainBlocked(s,x,z,radius) {
  return s.barricades.some(wall=>insideObstacle(x,z,radius,wall))
    || !elevationPace(s.map,{x,z},undefined,radius);
}
function towerById(s,id) {
  return s.towers.find(tower=>tower.id===id);
}
function validDestination(s,id) {
  return id==='castle' || Boolean(towerById(s,id));
}
export function laneDestination(x,s) {
  const edge=laneEdge(s);
  return x < -edge ? 'west' : x > edge ? 'east' : 'castle';
}
function withinRadius(x,z,point,radius) {
  return (x-point.x)**2+(z-point.z)**2<=radius**2;
}
export function towersUnlocked(s) {
  return matchTime(s)+timeTolerance>=TOWER_UNLOCK_TIME;
}
export function towerContested(s,tower) {
  if (!towersUnlocked(s)) return false;
  if (tower.owner!==null) {
    return s.units.some(u=>u.hp>0 && !u.staged && u.team!==tower.owner && withinRadius(u.x,u.z,tower,tower.radius));
  }
  return [0,1].every(team=>s.units.some(u=>u.hp>0 && !u.staged && u.team===team && withinRadius(u.x,u.z,tower,tower.radius)));
}
function clearPlacement(s,x,z,radius,excluded) {
  return onField(s,x,z,radius) && !insideCastle(s,x,z,radius)
    && !terrainBlocked(s,x,z,radius)
    && !s.units.some(u=>!excluded?.has(u.id) && overlapsUnit(x,z,radius,u));
}
function spawnWave(s) {
  const spacing=2*soldier.radius+.25;
  for (const team of [0,1]) {
    const side=team===0 ? 1 : -1;
    const front=Math.abs(castleZ(s,team))-castleHalfDepth(s)-soldier.radius-.3;
    const positions=[];
    for (let row=0;row<8 && positions.length<WAVE_SIZE;row++) {
      for (const x of [-spacing,0,spacing]) {
        const z=side*(front-row*spacing);
        if (positions.length<WAVE_SIZE && onBattlefield(s.map,x,z,soldier.radius) && clearPlacement(s,x,z,soldier.radius)) positions.push({x,z});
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
  const {destination=spawn==='home' && !hold ? laneDestination(x,s) : 'castle'}=options;
  const house=s.villages[team][type], hasShields=!engineer && house.specialization==='shieldbearer';
  if (!supportsFormation(type,formation,hasShields) || !validDestination(s,destination) || typeof rally!=='boolean'
    || typeof engineer!=='boolean' || (engineer && type!=='soldier')) return null;
  if (!canRecruit(s,team,type)) return null;
  const available=house.stock.length ? squadCount(house.stock[0]) : squadSize(type,house.level);
  if (!Number.isSafeInteger(available) || available<=0) return null;
  const tower=spawn==='home' ? null : towerById(s,spawn);
  if (spawn==='home') {
    if (!openGround(team,x,z,s)) return null;
  } else if (!tower || !towersUnlocked(s) || tower.owner!==team || tower.readyAt>matchTime(s)+timeTolerance
    || towerContested(s,tower) || !withinRadius(x,z,tower,tower.spawnRadius)) return null;

  const count=engineer===true ? 3 : available;
  const {radius}=troops[type], spacing=2*radius+.12, side=team===0?1:-1;
  const offsets=formationSlots(formation,count,radius,team,undefined,hasShields ? count : 0);
  const colMargin=Math.max(...offsets.map(([x])=>Math.abs(x)));
  const rowMargin=Math.max(...offsets.map(([,z])=>Math.abs(z)));
  const {halfWidth,halfDepth}=battlefieldBounds(s.map), line=deploymentLine(s);
  if (radius+colMargin>halfWidth || (!tower && 2*(radius+rowMargin)>halfDepth-line)) return null;
  const cx=tower ? x : clamp(x,-halfWidth+radius+colMargin,halfWidth-radius-colMargin);
  const cz=tower ? z : clamp(Math.abs(z),line+radius+rowMargin,halfDepth-radius-rowMargin)*side;
  const positions=[];
  function tryPlace(px,pz) {
    if (positions.length===count) return;
    if (tower ? !withinRadius(px,pz,tower,tower.spawnRadius-radius) : pz*side<line+radius) return;
    if (!onBattlefield(s.map,px,pz,radius) || !clearPlacement(s,px,pz,radius) || positions.some(u=>overlapsUnit(px,pz,radius,u))) return;
    positions.push({x:px,z:pz,type});
  }
  for (const [dx,dz] of offsets) tryPlace(cx+dx,cz+dz);
  if (formation!=='free' && positions.length!==count) return null;
  // Fill blocked formation slots on nearby open ground before spending the squad.
  tryPlace(cx,cz);
  const maxRing=Math.ceil((tower ? 2*tower.spawnRadius : 2*halfWidth)/spacing);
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
    route.push(target ? {x:target.x,z:target.z} : {x:clamp(cx,-castleHalfWidth(s),castleHalfWidth(s)),z:castleZ(s,1-team)});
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
  if (isPreparation(s)) squad.stagingZone=spawn;
  if (house.stock.length) house.stock.shift();
  else s.recruitPoints[team]=Math.max(0,s.recruitPoints[team]-squadCost(type,house));
  if (spawn!=='home') towerById(s,spawn).readyAt=matchTime(s)+TOWER_COOLDOWN;
  for (const position of preview.positions) {
    const unit={
      id:++s.serial,squad:squad.id,type,level:house.level,team,x:position.x,z:position.z,
      hp:troops[type].hp,hit:0,heading:team?0:Math.PI,hold:holding,destination
    };
    if (role) unit.role=role;
    if (formation==='circle') unit.heading=outwardHeading(squad,unit);
    if (isPreparation(s)) unit.staged=true;
    if (role==='engineer') unit.engineerReady=true;
    if (!holding) giveOrder(unit,destination,rally);
    s.units.push(unit);
    squad.ids.push(unit.id);
  }
  runtime(s,squad).originalSize=squad.ids.length;
  return true;
}
function clearSlot(s,x,z,radius,excluded) {
  return clearPlacement(s,x,z,radius,excluded);
}

function defendAt(squad,point) {
  squad.defendX=point.x;
  squad.defendZ=point.z;
}

function createSquad(s,team,type,hold,formation,anchor,ids,slots) {
  const squad={id:++s.serial,team,type,hold,formation, ...anchor,ids,
    posture:'hold',cohesive:formation!=='free',engaged:false};
  defendAt(squad,anchor);
  if (slots) squad.slots=slots;
  (s.squads??=[]).push(squad);
  runtime(s,squad);
  return squad;
}

function giveOrder(unit,destination,rally=false) {
  if (unit.type==='batteringRam' && unit.siegeAt!==undefined) cancelSiegeCycle(unit);
  crowdRoutes.delete(unit);
  cliffRoutes.delete(unit);
  movementDetours.delete(unit);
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
  if (unit.militia && unit.order==='march') unit.orderedMarch=true;
  if (goal.destination==='squad') unit.order='focus';
  else if (goal.destination==='point') {
    unit.rallyX=goal.x;
    unit.rallyZ=goal.z;
  }
}
function onField(s,x,z,margin=0) {
  return onBattlefield(s?.map,x,z,movementMargin(s?.map,margin));
}
function rallyAttack(s,team,x,z,target) {
  if (!validTeam(team) || !onField(s,x,z) || typeof target!=='string') return null;
  const key=/^(?:\d+|wave-([01])-\d+)$/.exec(target);
  if (!key || key[1]===String(team)) return null;
  const members=s.units.filter(unit=>unit.hp>0 && rallySquadKey(unit)===target);
  if (members.some(unit=>unit.team===team)) return null;
  const seen=enemySight(s,team);
  const visible=seen ? members.filter(unit=>seen.has(unit.id)) : members;
  if (members.length && !visible.length) return null;
  // The target may be eliminated between drawing a route and submitting it.
  return {destination:'squad',target,...(visible.length ? centroid(visible) : {x,z})};
}
export function rallyWaypoint(s,x,z,team,target) {
  if (target!==undefined) return rallyAttack(s,team,x,z,target);
  const clearance=cavalry.radius;
  if (!clearTerrain(s,{x,z},clearance)) return null;
  return {destination:'point',x,z};
}
export function rallyGoal(s,team,x,z,target) {
  if (target!==undefined) return rallyAttack(s,team,x,z,target);
  if (!validTeam(team) || !onField(s,x,z)) return null;
  const tower=s.towers.find(tower=>withinRadius(x,z,tower,tower.radius));
  if (tower) return {destination:tower.id,x:tower.x,z:tower.z};
  const side=z<0 ? 1 : 0;
  if (insideCastle(s,x,z,1.8)) {
    return {destination:side===team ? 'point' : 'castle',x:0,z:castleZ(s,side)};
  }
  const barricade=s.barricades.find(wall=>wall.team!==team && wall.hp>0 && insideObstacle(x,z,0,wall));
  if (barricade) return {destination:'point',x:barricade.x,z:barricade.z,barricade:barricade.id};
  if (terrainBlocked(s,x,z,0)) return null;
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
  const unitsBySquad=indexSquadMembers(s.units);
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
  if (squads.some(squad=>squad.chargePhase || !squadEditable(s,squad))) return false;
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
  if (!selected || selected.some(squad=>!squadEditable(s,squad))) return false;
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
  if (route.some(leg=>leg.target) && s.squads.find(group=>group.id===picked.squad)?.type==='batteringRam'
    && !s.squads.some(group=>linked.includes(group.id) && group.type!=='batteringRam')) return false;
  if (linked.length && (reposition || route.some(leg=>leg.target) || goal.destination!=='castle')) {
    const squads=ownedSquads(s,team,linked);
    if (!squads) return false;
    const leader=squads.find(group=>group.id===picked.squad);
    if (reposition && (goal.destination==='castle' || goal.barricade!==undefined || route.some(leg=>leg.target))) return false;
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
    startLinkedLeg(s,plan,moving,indexSquadMembers(s.units));
    return true;
  }
  const troops=s.units.filter(unit=>unit.hp>0 && sameTroopGroup(unit,picked));
  const redirected=new Set(troops.map(unit=>unit.squad));
  const groups=s.squads.filter(group=>redirected.has(group.id));
  applyRedirect(s,first,troops,groups,remaining);
  return troops.length>0;
}

function releaseSpecialOrders(unit) {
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
  const fittedGoals=new Map(groups.map(squad=>[squad.id,fitFieldRally(s,squad,goal)]));
  for (const troop of troops) {
    setRallyLeg(troop,fittedGoals.get(troop.squad)??goal);
    troop.hold=false;
    releaseSpecialOrders(troop);
  }
  for (const group of groups) {
    group.hold=false;
    movementDetours.delete(group);
    const state=runtime(s,group);
    finishCharge(s,group,state);
    state.contactSince.clear();
    clearReaction(state);
    state.attack=state.engagement=state.join=undefined;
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
    state.arriving=true;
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

export const squadEditable = (s,squad) => Boolean(squad && (!isPreparation(s) || squad.stagingZone!==undefined));

// World units from the defended position, independent of formation and weapon range.
export const pursuitRadius=Object.freeze({hold:0,engage:4,assault:9});
const REACTION_QUIET_TIME=2, REACTION_STALL_TIME=3, TARGET_SIGHT_GRACE=1; // simulation seconds
export const isPosture=value=>typeof value==='string' && Object.hasOwn(pursuitRadius,value);

export function setPosture(s,team,ids,posture) {
  const squads=ownedSquads(s,team,ids);
  if (!squads || squads.length!==ids.length || !isPosture(posture)) return false;
  const changed=squads.filter(squad=>squad.posture!==posture);
  if (!changed.length) return true;
  cancelPostureMerges(s,changed.map(squad=>squad.id),posture);
  for (const squad of changed) {
    squad.posture=posture;
    const state=runtime(s,squad);
    // At an otherwise quiet post, only the soldiers en route need to return.
    if (state.relief) for (const [id,gap] of state.relief.assigned) {
      (state.reliefReturns??=new Map()).set(id,gap);
    }
    delete state.relief;
  }
  return true;
}

function activeOrder(s,squad,lead) {
  const state=squadRuntime.get(squad);
  if (mergePending(s,squad.id) || state?.join) return 'merge';
  if (state?.attack || state?.linkAttack || lead?.order==='focus') return 'attack';
  if (state?.reaction) return 'react';
  if (state?.returning) return 'return';
  if (state?.turning) return 'turn';
  if (squad.reforming) return 'reform';
  return lead?.order??'hold';
}

export function squadActiveOrder(s,id) {
  const squad=s.squads.find(group=>group.id===id);
  return squad && (squad.activeOrder??activeOrder(s,squad,s.units.find(unit=>unit.squad===id)));
}

function stagedFootprintFits(s,squad,positions,excluded) {
  const radius=troops[squad.type].radius, side=squad.team ? -1 : 1;
  const tower=towerById(s,squad.stagingZone);
  return positions.every(({x,z})=>onBattlefield(s.map,x,z,radius) && clearSlot(s,x,z,radius,excluded)
    && (tower ? tower.owner===squad.team && withinRadius(x,z,tower,tower.spawnRadius-radius)
      : z*side>=deploymentLine(s)+radius-timeTolerance));
}

function circleInterior(circle) {
  // Guest previews have the formation and width but no slot array.
  const slots=circle.slots??squadFormationSlots(circle);
  return slots.length>=3 ? Math.min(...slots.map(([x,z])=>Math.hypot(x,z))) : 0;
}

function stagedMovePlan(s,team,ids,dx,dz) {
  if (!isPreparation(s) || !Number.isFinite(dx) || !Number.isFinite(dz)) return null;
  const selected=ownedSquads(s,team,ids);
  if (!selected) return null;
  const groups=new Set(selected.flatMap(squad=>[squad.id,...movementSquads(s,team,squad.id)]));
  const unitsBySquad=indexSquadMembers(s.units);
  for (const circle of s.squads) if (groups.has(circle.id) && circle.formation==='circle') {
    const inner=circleInterior(circle);
    for (const ally of s.squads) {
      if (ally.team!==team || groups.has(ally.id) || !squadEditable(s,ally)) continue;
      const members=unitsBySquad.get(ally.id);
      if (members?.length && members.every(u=>withinRadius(u.x,u.z,circle,inner))) groups.add(ally.id);
    }
  }
  const squads=ownedSquads(s,team,[...groups]);
  if (!squads || squads.some(squad=>!squadEditable(s,squad))) return null;
  const excluded=new Set(squads.flatMap(squad=>squad.ids));
  const moves=squads.map(squad=>{
    const members=unitsBySquad.get(squad.id)??[];
    const positions=members.map(unit=>({x:unit.x+dx,z:unit.z+dz,type:unit.type}));
    return {squad,members,positions};
  });
  return moves.every(({squad,members,positions})=>members.length && stagedFootprintFits(s,squad,positions,excluded)) ? moves : null;
}

export function previewStagedMove(s,team,ids,dx,dz) {
  return stagedMovePlan(s,team,ids,dx,dz)?.flatMap(move=>move.positions);
}

function setStagedPosition(unit,{x,z}) {
  Object.assign(unit,{x,z});
  if (unit.originX!==undefined) Object.assign(unit,{originX:x,originZ:z});
}

function refreshStagedLinks(s,squad) {
  if (squad.moveGroup===undefined) return;
  captureLinkLayout(s,s.squads.filter(other=>other.team===squad.team && other.moveGroup===squad.moveGroup));
}

export function moveStagedSquads(s,team,ids,dx,dz) {
  const moves=stagedMovePlan(s,team,ids,dx,dz);
  if (!moves) return {ok:false,reason:'Drop the squads on clear ground in their deployment area.'};
  for (const {squad,members,positions} of moves) {
    squad.x+=dx;
    squad.z+=dz;
    defendAt(squad,squad);
    members.forEach((unit,i)=>setStagedPosition(unit,positions[i]));
  }
  const refreshed=new Set();
  for (const {squad} of moves) {
    if (refreshed.has(squad.moveGroup)) continue;
    refreshStagedLinks(s,squad);
    refreshed.add(squad.moveGroup);
  }
  return {ok:true};
}

function nearestFittingPoint(point,fits) {
  if (fits(point)) return point;
  for (let distance=1;distance<=10;distance++) {
    for (let side=0;side<8;side++) {
      const angle=side*Math.PI/4;
      const candidate={x:point.x+Math.cos(angle)*distance,z:point.z+Math.sin(angle)*distance};
      if (fits(candidate)) return candidate;
    }
  }
  return null;
}

function fitFieldRally(s,squad,goal) {
  if (!s.map || !squad?.slots || goal.destination!=='point') return goal;
  const radius=troops[squad.type].radius;
  const outside=squad.slots.some(slot=>{
    const [dx,dz]=rotateSlot(slot,squad.angle);
    return !onField(s,goal.x+dx,goal.z+dz,radius)
      || !elevationPace(s.map,{x:goal.x+dx,z:goal.z+dz},undefined,radius);
  });
  if (!outside) return goal;
  return {...goal,...nearestFittingPoint(goal,point=>rankFitsWaypoint(s,squad,point,radius))};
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
  const legs=[], {halfWidth,halfDepth}=movementBounds(s.map);
  for (const goal of goals) {
    if (goal.target || goal.destination==='castle' || goal.barricade!==undefined) {
      legs.push(goal.target ? {objective:linkedAttackObjective(s,leader.team,goal.target)} : goal);
      continue;
    }
    const x=clamp(goal.x,-halfWidth-xMin,halfWidth-xMax), z=clamp(goal.z,-halfDepth-zMin,halfDepth-zMax);
    const fits=({x,z})=>footprint.every(({radius,points})=>points.every(point=>{
      const position={x:x+point.x,z:z+point.z};
      return clearTerrain(s,position,radius) && !occupied?.(position,radius);
    }));
    // Move the entire footprint together when a requested endpoint is on an obstacle.
    const position=nearestFittingPoint({x,z},fits);
    if (!position) return null;
    legs.push(new Map(squads.map(squad=>{
      const offset=layout.get(squad.id);
      return [squad.id,{destination:'point',x:position.x+offset.x-origin.x,z:position.z+offset.z-origin.z,
        ...(towerById(s,goal.destination) && {kind:'tower'})}];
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
  if (destinations.destination==='castle' || destinations.barricade!==undefined) {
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

function groupMarchSpeed(group) {
  return Math.min(...group.members.filter(Boolean).map(unit=>unitStats(unit).speed))*formations[group.squad.formation].speed;
}

function linkedPaces(s,groups) {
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
    group.linkSpeed=groupMarchSpeed(group);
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

function finalMountedRally(group,plan) {
  return isMounted(group.squad.type) && !group.looseArea && plan && plan.index===plan.legs.length-1;
}

function finishLinkedLegs(s,movements) {
  for (const [plan,groups] of movements) {
    const attached=groups.filter(group=>group.state.linkMove===plan && group.squad.ids.length);
    if (!attached.length || !attached.every(group=>{
      const {squad,linkTarget,members,fighting,hurt}=group;
      if (fighting || hurt) return false;
      const tolerance=isMounted(squad.type) && !squad.slots ? .05 : LINK_ALIGNMENT_TOLERANCE;
      if (!withinRadius(squad.x,squad.z,linkTarget,tolerance)) return false;
      if (squad.slots) return squad.ids.length===members.length
        && members.every((unit,i)=>unit?.hp>0 && unit.id===squad.ids[i] && rankErrorSquared(squad,i,unit)<=RANK_SETTLED**2);
      const spread=linkCrowdRadius(squad.ids.length,troops[squad.type].radius);
      const finishesRally=finalMountedRally(group,plan);
      return members.every(unit=>{
        if (!unit || unit.hp<=0) return true;
        if (group.looseArea) return Math.hypot(...looseOffset(unit,group,squad))<.7;
        // The released riders must already fit inside their ordinary rally area.
        const rally=finishesRally && orderPosition(s,unit,members.length);
        return withinRadius(unit.x,unit.z,squad,spread)
          && (!rally || withinRadius(unit.x,unit.z,rally,rally.reach));
      });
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
  const squads=indexSquadMembers(s.units);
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
    if (orders.length===1 || goal.barricade!==undefined) {
      for (const entry of orders) entry.point=goal;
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
      } else if (point.barricade===undefined && !clearTerrain(s,point,troops[group.type].radius)) return false;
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
  if (!selected || !target || enemySight(s,team)?.has(target.id)===false) return false;
  const canAttackUnits=squad=>squad.type!=='batteringRam';
  if (!selected.some(canAttackUnits)) return false;
  const squads=indexSquadMembers(s.units);
  const ordered=new Set();
  for (const group of selected) {
    if (ordered.has(group.id) || !canAttackUnits(group)) continue;
    const linked=movementSquads(s,team,group.id);
    if (linked.length) {
      const members=ownedSquads(s,team,linked);
      for (const squad of members) ordered.add(squad.id);
      const objective=linkedAttackObjective(s,team,rallySquadKey(target));
      startLinkedAttack(s,{legs:[{objective}],index:0},objective,members,squads);
      continue;
    }
    const state=runtime(s,group);
    movementDetours.delete(group);
    finishCharge(s,group,state);
    clearReaction(state);
    state.attack=target;
    delete state.linkMove;
    if (s.rallyRoutes) delete s.rallyRoutes[group.id];
    state.engagement=state.join=state.facingGoal=undefined;
    state.keepHeading=false;
    state.turning=false;
    state.manualMove=false;
    state.contactSince.clear();
    for (const unit of squads.get(group.id)??[]) {
      movementDetours.delete(unit);
      if (unit.order==='focus') setRallyLeg(unit,{destination:'point',x:group.x,z:group.z});
      releaseSpecialOrders(unit);
    }
    removeMergeEligibility(s,group.id);
  }
  return true;
}

// Simulation seconds and tiles. The impulse respects the 5 tiles/s
// broad-phase bound of sweepContacts. Return uses the ordinary foot pace.
const chargeRule={
  throwSpeed:4.6,scatter:.65,disorder:3.4,exit:6,limit:4.2,
  alignment:.9,pace:.75,shoulder:.18,front:.65,depth:3
};
function newChargeState() {
  return {plans:new WeakMap(),rides:new WeakMap(),scattered:new Map()};
}
// A replacement order takes priority, even when it names the same enemy.
// The engine's natural end of the bonus window does not cancel an exit.
function interruptBreakthrough(s,squad,state) {
  const charges=combatStates.get(s)?.charges;
  if (!charges) return;
  charges.rides.delete(state);
  for (const body of charges.scattered.keys()) {
    if (body.squad===squad.id) charges.scattered.delete(body);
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

const chargeRecovery=5, chargeStall=2.5, impactWindow=1.5;

function finishCharge(s,squad,state,expired=false) {
  if (!expired) interruptBreakthrough(s,squad,state);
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
    && withinRadius(u.x,u.z,enemy,contactReach(cavalry.range,radiusOf(enemy)+cavalry.radius)))))
    return {ok:false,reason:'The riders need room to build momentum.'};
  if (!attackSquads(s,team,[id],targetId)) return {ok:false,reason:'Charge target unavailable.'};
  state.charge={key:rallySquadKey(target),riders:new Map(),progressAt:s.time,best:Infinity};
  squad.chargePhase='preparing';
  return {ok:true,squadId:id};
}

function recordChargeMotion(s,group,unit,next) {
  const action=group?.state.charge, objective=group?.lanes?.get(unit)?.target??group?.pursuit?.point;
  if (!action || !objective) return;
  let rider=action.riders.get(unit.id);
  if (!rider) {
    rider={distance:0,armed:false,spent:false};
    action.riders.set(unit.id,rider);
  }
  if (rider.spent) return;
  const angle=Math.atan2(objective.x-unit.x,objective.z-unit.z);
  const alignment=Math.cos(angleDifference(angle,unit.heading));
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
  const detour=obstacleDetour(s,center,target.center.x,target.center.z,null,null,stats.radius);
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
  const center=centroid(groups.map(group=>fightingPosition(group.members))), origin=layout.get(leader.id);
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
    const fighters=members.filter(group=>group.squad.type!=='batteringRam');
    const targets=new Map();
    let hidden=false;
    for (const {squad,visibleMembers,focusTarget} of groups) {
      if (squad.team!==objective.team || !(objective.ids.has(squad.id)
        || (objective.moveGroup!==undefined && squad.moveGroup===objective.moveGroup))) continue;
      if (!focusTarget) { hidden=true; continue; }
      const center=focusTarget.point;
      let radius;
      targets.set(String(squad.id),{center,type:squad.type,focus:focusTarget,get radius() {
        return radius??=Math.max(troops[squad.type].radius,...visibleMembers.map(unit=>
          Math.hypot(unit.x-center.x,unit.z-center.z)+radiusOf(unit)));
      }});
    }
    const wave=objective.key.startsWith('wave-') ? rallyTargets.get(objective.key) : null;
    if (wave) {
      targets.set(objective.key,{center:wave.point,type:'soldier',radius:soldier.radius,focus:{ids:wave.ids,point:wave.point}});
    }
    if (!targets.size || !fighters.length) {
      if ((hidden || wave===undefined) && waitingForSight(s,attack)) {
        for (const group of members) group.linkWaiting=true;
        continue;
      }
      recoverLinkedAttack(s,attack,members,unitsBySquad,neighbors);
      continue;
    }
    delete attack.lostAt;
    if (s.passiveCombat) {
      for (const group of members) group.linkWaiting=true;
      continue;
    }
    if (fighters.some(group=>!targets.has(attack.assignments.get(group.squad.id)))) {
      assignLinkedTargets(s,attack,fighters,targets);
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
      if (group.squad.type==='batteringRam') group.linkWaiting=attack.engaging;
      else group.battalionFocus={...targets.get(attack.assignments.get(group.squad.id)).focus,battalion:true,pursuit:true,ordered:true,range:0};
      if (!attack.engaging) group.linkApproach=attack.approach;
    }
  }
}
export function setRally(s,team,x,z) {
  if (s.winner!==null || !openGround(team,x,z,s) || terrainBlocked(s,x,z,0)) return false;
  s.rallies[team]={x,z};
  const released=new Set();
  for (const unit of s.units) {
    if (unit.team!==team || (!unit.hold && !(unit.order==='waiting' && unit.rallyX===undefined))) continue;
    unit.hold=false;
    released.add(unit.squad);
    giveOrder(unit,unit.destination??'castle',true);
  }
  for (const squad of s.squads) if (released.has(squad.id)) {
    squad.hold=false;
    clearReaction(runtime(s,squad));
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
  for (const squad of s.squads) if (ready.has(squad.id)) {
    clearReaction(runtime(s,squad));
    cancelChargePursuit(s,squad);
  }
  return true;
}
export function barricadePreview(s,team,squadId,x,z,orientation='x') {
  return previewBarricade(s,team,squadId,x,z,orientation,barricadeField(s));
}
export function placeBarricade(s,team,squadId,x,z,orientation='x') {
  return buildBarricade(s,team,squadId,x,z,orientation,barricadeField(s));
}

function keepOnGround(s,unit) {
  const radius=radiusOf(unit);
  if (!onField(s,unit.x,unit.z,radius)) Object.assign(unit,clampToBattlefield(s.map,unit.x,unit.z,movementMargin(s.map,radius)));
  if (insideCastle(s,unit.x,unit.z,radius)) {
    pushOutside(unit,0,castleZ(s,unit.z<0?1:0),castleHalfWidth(s)+radius,castleHalfDepth(s)+radius);
  }
  for (const wall of s.barricades) {
    if (insideObstacle(unit.x,unit.z,radius,wall)) {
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
  if (x===toX) {
    if (x<=minX || x>=maxX) return false;
  } else {
    const a=(minX-x)/(toX-x), b=(maxX-x)/(toX-x);
    enter=Math.max(enter,Math.min(a,b));
    leave=Math.min(leave,Math.max(a,b));
    if (enter>=leave-1e-8) return false;
  }
  if (z===toZ) return !(z<=minZ || z>=maxZ);
  const a=(minZ-z)/(toZ-z), b=(maxZ-z)/(toZ-z);
  enter=Math.max(enter,Math.min(a,b));
  leave=Math.min(leave,Math.max(a,b));
  return !(enter>=leave-1e-8);
}

function segmentCrossesBox(fromX,fromZ,toX,toZ,x,z,width,depth) {
  return Math.min(fromX,toX)<x+width && Math.max(fromX,toX)>x-width
    && Math.min(fromZ,toZ)<z+depth && Math.max(fromZ,toZ)>z-depth
    && crossesRectangle(fromX,fromZ,toX,toZ,x-width,x+width,z-depth,z+depth);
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

function obstacleDetour(s,unit,x,z,targetCastle,targetWall,radius=radiusOf(unit),routeCost) {
  const halfWidth=castleHalfWidth(s)+radius, halfDepth=castleHalfDepth(s)+radius;
  const edge=battlefieldDetour(s.map,unit,x,z,movementMargin(s.map,radius));
  const goalX=edge?.x??x, goalZ=edge?.z??z;
  let nearest=null, distance=Infinity;
  const cost=s.map ? (entryX,entryZ,exitX,exitZ)=>{
    const entry={x:entryX,z:entryZ}, exit={x:exitX,z:exitZ};
    if (!battlefieldSegmentFits(s.map,unit,entry,movementMargin(s.map,radius)) || !battlefieldSegmentFits(s.map,entry,exit,movementMargin(s.map,radius))) return Infinity;
    return routeCost?.(entryX,entryZ,exitX,exitZ)??0;
  } : routeCost;
  function consider(waypoint) {
    if (!waypoint) return;
    const approach=Math.hypot(waypoint[0]-unit.x,waypoint[1]-unit.z);
    if (approach<distance) {
      nearest=waypoint;
      distance=approach;
    }
  }
  for (const team of [0,1]) {
    const center=castleZ(s,team);
    if (team!==targetCastle || edge) consider(rectangleDetour(unit,goalX,goalZ,-halfWidth,halfWidth,center-halfDepth,center+halfDepth,cost));
  }
  for (const wall of s.barricades) {
    if (wall===targetWall && !edge) continue;
    consider(rectangleDetour(unit,goalX,goalZ,
      wall.x-wall.halfWidth-radius,wall.x+wall.halfWidth+radius,
      wall.z-wall.halfDepth-radius,wall.z+wall.halfDepth+radius,cost));
  }
  if (nearest) return nearest;
  if (!edge || routeCost?.(edge.x,edge.z,edge.x,edge.z)===Infinity) return null;
  return [edge.x,edge.z,edge.x,edge.z];
}

const squadRuntime = new WeakMap();
const mountedSpeed = new WeakMap();
const regroupSchedule = new WeakMap();
const mergeRoutes=new WeakMap();

function runtime(s,squad) {
  let state=squadRuntime.get(squad);
  if (!state) {
    state={lastCombat:s.time,originalSize:squad.ids.length,cohesionFor:0,contactSince:new Map()};
    squadRuntime.set(squad,state);
  }
  return state;
}

function clearReaction(state) {
  delete state.relief;
  delete state.reliefReturns;
  delete state.reaction;
  delete state.returning;
  delete state.rearmAt;
  delete state.lostAt;
  delete state.retaliation;
}

function rotateSlot([x,z],angle) {
  if (!angle) return [x,z];
  const cos=Math.cos(angle), sin=Math.sin(angle);
  return [x*cos+z*sin,z*cos-x*sin];
}

function outwardHeading(squad,unit) {
  return squad.slots?.length===1 || (unit.x===squad.x && unit.z===squad.z)
    ? (squad.team ? 0 : Math.PI)+(squad.angle??0) : Math.atan2(unit.x-squad.x,unit.z-squad.z);
}

export function rankHeading(squad) {
  return (squad.team ? 0 : Math.PI)+(squad.angle??0);
}

// Combat turns use the physical heading at the beginning of the step. The
// rank's angle describes the slots, even if an individual faces elsewhere.
function infantryHeading(unit,bearing,dt,turnRate) {
  if (bearing===unit.heading) return bearing;
  const limit=(turnRate??unitStats(unit).turnRate)*dt;
  const delta=angleDifference(bearing,unit.heading);
  return Math.abs(delta)<=limit ? bearing : angleDifference(unit.heading+Math.sign(delta)*limit,0);
}

function facingThreat(unit,bearing,stats) {
  return Math.abs(angleDifference(bearing,unit.heading))<=stats.meleeArc/2+timeTolerance;
}

function orderedSlot(squad,i) {
  const state=isMounted(squad.type) ? squadRuntime.get(squad) : undefined;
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
    if (!unit || roleStops(unit) || state.contactSince.has(unit.id)) continue;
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

function passageIntent(s,group) {
  const {squad,members}=group;
  const crossingCircle=group.state.crossingCircle;
  delete group.state.crossingCircle;
  // A small Circle can be entirely inside the rally tolerance while its
  // anchor is still travelling. Keep its passengers until the last step.
  const circle=squad.formation==='circle';
  const lead=members.find(unit=>unit && !unit.hold && !roleStops(unit)
    && (unit.order!=='waiting' && unit.order!=='guard'
      || (circle && unit.order==='waiting' && unit.rallyX!==undefined)));
  group.radius=troops[squad.type].radius;
  group.rigid=formations[squad.formation].rigid || members.some(unit=>unit && (
    unit.planting || (unit.role==='longbow' && stationary(unit))));
  if (!lead || squad.reforming || group.engagement || group.pursuit || group.join || group.linkWaiting) return;
  const order=group.linkPoint??group.linkTarget??orderPosition(s,lead);
  const goal=order??{x:clamp(squad.x,-castleHalfWidth(s),castleHalfWidth(s)),z:castleZ(s,1-squad.team)};
  const tolerance=circle ? timeTolerance : squad.slots ? .12 : order?.reach??0;
  if (!crossingCircle && order && withinRadius(squad.x,squad.z,order,tolerance)) {
    // Keep an active crossing open while the mounted rear ranks are still passing.
    if (!isMounted(squad.type) || !squad.slots || members.every((unit,i)=>!unit || inRank(squad,i,unit))) return;
  }
  group.goal=goal;
  group.speed=unitStats(lead).speed*formations[squad.formation].speed;
}

// Reserve the interior before searching for allied detours. This is a
// temporary movement constraint, not a persistent battalion or a new order.
function followCircles(groups,mayPass) {
  for (const ring of groups) {
    const circle=ring.squad;
    if (circle.formation!=='circle' || ring.converging || ring.circleLeader) continue;
    const inner=circleInterior(circle);
    for (const group of groups) {
      const {squad,state,members}=group;
      if ((!ring.goal && state.circleFollow?.circle!==circle) || group===ring || squad.team!==circle.team
        || group.circleLeader || state.passage || group.converging
        || !withinRadius(group.center.x,group.center.z,circle,inner)) continue;
      const shared=ring.state.linkMove && state.linkMove===ring.state.linkMove;
      const sameRally=ring.goal && state.manualMove && members.some(u=>u?.order==='rally'
        && withinRadius(u.rallyX,u.rallyZ,ring.goal,.01));
      if (!shared && !sameRally && members.some(u=>u && !u.hold && u.order!=='waiting')) continue;
      if (members.some(u=>!u || roleStops(u) || u.siegeAt!==undefined
        || !withinRadius(u.x,u.z,circle,inner)) || !mayPass(ring) || !mayPass(group)) continue;
      if (state.circleFollow?.circle!==circle || !members.every(u=>state.circleFollow.offsets.has(u.id))) {
        state.circleFollow={circle,offsets:new Map(members.map(u=>[u.id,{x:u.x-circle.x,z:u.z-circle.z}]))};
      }
      const lag=Math.max(...members.map(u=>{
        const offset=state.circleFollow.offsets.get(u.id);
        return Math.hypot(u.x-circle.x-offset.x,u.z-circle.z-offset.z);
      }));
      if (!ring.goal && lag<=RANK_SETTLED) continue;
      delete state.crowdHome;
      delete state.looseHome;
      group.circleLeader=ring;
      group.passageTargets=new Map();
      group.passageMoving=true;
      if (!ring.goal) continue;
      // Leave speed in reserve for riders turning and units slowed by terrain.
      const speed=Math.min(ring.speed,groupMarchSpeed(group))*clamp(1-lag,.35,1);
      ring.linkPace=Math.min(ring.linkPace??Infinity,speed);
      ring.speed=Math.min(ring.speed,speed);
    }
  }
  for (const group of groups) if (!group.circleLeader) delete group.state.circleFollow;
}

function clearTerrain(s,{x,z},radius) {
  return onField(s,x,z,radius) && !insideCastle(s,x,z,radius) && !terrainBlocked(s,x,z,radius);
}

function passageFits(s,from,to,radius,fixed) {
  return passagePace(s,from,to,radius,radius,fixed)>0;
}

// Terrain, field edge and castles. Only barricades change during a match.
function fixedPassagePace(s,from,to,radius,clearance) {
  const pace=elevationPace(s.map,from,to,clearance);
  if (!pace || !onField(s,to.x,to.z,radius) || insideCastle(s,to.x,to.z,radius)
    || !battlefieldSegmentFits(s.map,from,to,movementMargin(s.map,radius))) return 0;
  const width=castleHalfWidth(s)+radius, depth=castleHalfDepth(s)+radius;
  return segmentCrossesBox(from.x,from.z,to.x,to.z,0,castleZ(s),width,depth)
    || segmentCrossesBox(from.x,from.z,to.x,to.z,0,castleZ(s,1),width,depth) ? 0 : pace;
}

function crossesBarricade(s,from,to,radius) {
  for (const wall of s.barricades) {
    if (segmentCrossesBox(from.x,from.z,to.x,to.z,wall.x,wall.z,wall.halfWidth+radius,wall.halfDepth+radius)) return true;
  }
  return false;
}

function passagePace(s,from,to,radius,clearance,fixed) {
  const pace=fixedPassagePace(s,from,to,radius,clearance);
  if (!pace) return 0;
  if (fixed?.some(box=>crossesRectangle(from.x,from.z,to.x,to.z,
    box.left-radius,box.right+radius,box.near-radius,box.far+radius))) return 0;
  return crossesBarricade(s,from,to,radius) ? 0 : pace;
}

// Path searches from many units revisit the same grid edges. The fixed part of an
// edge only depends on the map, the body radius and the clearance swept along it.
const cliffEdgeTables=new WeakMap();
const CLIFF_EDGE_TABLES=8;

function cliffEdgePaces(map,radius,clearance) {
  let tables=cliffEdgeTables.get(map);
  if (!tables) cliffEdgeTables.set(map,tables=new Map());
  const key=radius+':'+clearance;
  let table=tables.get(key);
  if (table) {
    tables.delete(key);
  } else {
    if (tables.size>=CLIFF_EDGE_TABLES) tables.delete(tables.keys().next().value);
    table=new Float32Array(CLIFF_PATH_CELLS*8).fill(-1);
  }
  tables.set(key,table);
  return table;
}

function cliffPathFits(s,radius,clearance) {
  let table;
  return (start,end,index,direction)=>{
    if (index===undefined) return passagePace(s,start,end,radius,clearance);
    table??=cliffEdgePaces(s.map,radius,clearance);
    const key=index*8+(direction>4 ? direction-1 : direction);
    let pace=table[key];
    if (pace<0) {
      pace=fixedPassagePace(s,start,end,radius,clearance);
      if (Math.fround(pace)!==pace) return crossesBarricade(s,start,end,radius) ? 0 : pace;
      table[key]=pace;
    }
    return pace && s.barricades.length && crossesBarricade(s,start,end,radius) ? 0 : pace;
  };
}

const cliffRoutes=new WeakMap();
const movementDetours=new WeakMap();

function cliffClearance(s,from,goal,radius,formationRadius) {
  return formationRadius>radius && elevationPace(s.map,from,from,formationRadius)
    && elevationPace(s.map,goal,goal,formationRadius) ? formationRadius : radius;
}

function visibleCliffIndex(points,index,from,fits) {
  const last=Math.min(index+8,points.length-1);
  for (let i=last;i>index;i--) if (fits(from,points[i])) return i;
  return index;
}

function cliffWaypoint(s,from,x,z,radius,formationRadius=radius) {
  if (!s.map?.relief) return null;
  const goal={x,z};
  const clearance=cliffClearance(s,from,goal,radius,formationRadius);
  if (elevationPace(s.map,from,goal,clearance)) {
    cliffRoutes.delete(from);
    return null;
  }
  const fits=cliffPathFits(s,radius,clearance);
  let route=cliffRoutes.get(from);
  if (route?.map!==s.map || route.clearance!==clearance || !withinRadius(x,z,route.goal,1.5)
    || (route.points[route.index] && !fits(from,route.points[route.index]))
    || (!route.points.length && !withinRadius(from.x,from.z,route.start,1))) {
    const points=findCliffPath(s.map,from,goal,fits);
    route={map:s.map,goal,clearance,points,index:0,start:{x:from.x,z:from.z}};
    cliffRoutes.set(from,route);
  }
  // Follow the furthest visible point in the next few steps of the path.
  route.index=visibleCliffIndex(route.points,route.index,from,fits);
  const next=route.points[route.index]??from;
  return [next.x,next.z];
}

function movementWaypoint(s,from,x,z,radius,obstacle,formationRadius=radius) {
  const cliff=cliffWaypoint(s,from,obstacle?.[0]??x,obstacle?.[1]??z,radius,formationRadius);
  if (cliff || obstacle) {
    movementDetours.set(from,{time:s.time,goal:{x,z},obstacle,cliff:cliff && cliffRoutes.get(from)});
  } else {
    movementDetours.delete(from);
  }
  return cliff??obstacle;
}

function advanceAnchor(s,squad,members,state,dt,group) {
  const {pursuit,join,engagement}=group;
  if (engagement || group.firingPosition || (!pursuit && !join && (group.linkWaiting || state.turning==='stationary' || squad.hold || group.merging
    || (squad.reforming && (group.interrupted || (!state.turning && members.every(unit=>!unit || stationary(unit)))))))) return false;
  // Rigid ranks present their front when combat reaches them. A line can keep its free wing moving.
  if ((!pursuit || pursuit.battalion) && formations[squad.formation].rigid && state.contactSince.size>0) return false;
  const marching=members.filter(unit=>unit && (pursuit || join || !unit.hold) && !roleStops(unit));
  if (pursuit ? !marching.length : !marching.some(unit=>!state.contactSince.has(unit.id))) return false;
  const lead=marching[0], direction=squad.team ? 1 : -1;
  const stats=specializedTroopStats(lead,troopStats(lead.type,lead.level));
  const order=pursuit?.point??join?.center??group.linkPoint??group.linkTarget??orderPosition(s,lead);
  const front=Math.max(...squad.slots.map(([,dz])=>dz*direction));
  let x=order?.x??clamp(squad.x,-castleHalfWidth(s),castleHalfWidth(s));
  let z=order?.z??castleZ(s,1-squad.team)-direction*(castleHalfDepth(s)+stats.range+front);
  if (order && !join && insideCastle(s,order.x,order.z,0)) {
    const depth=Math.max(...squad.slots.map(([,dz])=>Math.abs(dz)));
    z=castleZ(s,squad.team)+direction*(castleHalfDepth(s)+stats.radius+depth);
  }
  const speed=Math.min(...marching.map(unit=>specializedTroopStats(unit,troopStats(unit.type,unit.level)).speed))
    *formations[squad.formation].speed;
  if (state.measuredSlots!==squad.slots) {
    state.measuredSlots=squad.slots;
    state.outerRadius=Math.max(.5,...squad.slots.map(([dx,dz])=>Math.hypot(dx,dz)));
  }
  const outerRadius=state.outerRadius;
  const reach=pursuit ? Math.max(stats.range,1) : 0;
  const travel=Math.min(group.pursuitLeft??Infinity,dt*Math.min(speed,(!pursuit && !join ? group.linkPace : undefined)??Infinity)
    *(state.rotationShare!==undefined ? 1-state.rotationShare : 1));
  const goalDistance=Math.hypot(x-squad.x,z-squad.z);
  const facing=state.facingGoal;
  const retargetDistance=pursuit || join ? 2 : .01;
  const skein=squad.formation==='skein';
  if ((skein || squad.formation==='line') && (!group.linkTarget || pursuit)
    && !state.keepHeading && !squad.reforming && !group.crossings && !join
    && (!facing || !withinRadius(x,z,facing,retargetDistance))) {
    state.facingGoal={x,z};
    const angle=squad.angle??0;
    const difference=Math.atan2(x-squad.x,z-squad.z)-(squad.team ? 0 : Math.PI)-angle;
    // Either end of a Line can lead. A Skein always presents its point.
    const turn=skein ? angleDifference(difference,0) : Math.atan2(Math.sin(2*difference),Math.cos(2*difference))/2;
    const rotated={...squad,angle:angle+turn};
    const shouldTurn=skein ? goalDistance-reach>RANK_SETTLED && Math.abs(turn)>1e-7
      : goalDistance-reach>Math.max(6,2*outerRadius) && Math.abs(turn)>Math.PI/4;
    if (shouldTurn && members.every(Boolean) && rankFitsWaypoint(s,rotated,{x,z},stats.radius)) {
      if (isMounted(squad.type) && (!skein || state.physicalAngle===undefined)) state.physicalAngle=angle;
      squad.angle=rotated.angle;
      if (!isMounted(squad.type)) reorderRanks(squad,members,assignSlots(members,squad.slots.map(slot=>rotateSlot(slot,squad.angle)),squad));
    }
  }
  const {halfWidth,halfDepth}=movementBounds(s.map);
  if (order && (Math.abs(x)+outerRadius+stats.radius>halfWidth || Math.abs(z)+outerRadius+stats.radius>halfDepth)) {
    // At the edge the column may still change its tangent before settling.
    const offsets=squad.formation==='column' ? [[-outerRadius,-outerRadius],[outerRadius,outerRadius]]
      : squad.slots.map(slot=>rotateSlot(slot,squad.angle));
    const xs=offsets.map(([dx])=>dx), zs=offsets.map(([,dz])=>dz), radius=stats.radius;
    x=clamp(x,-halfWidth+radius-Math.min(...xs),halfWidth-radius-Math.max(...xs));
    z=clamp(z,-halfDepth+radius-Math.min(...zs),halfDepth-radius-Math.max(...zs));
  }
  const obstacle=obstacleDetour(s,squad,x,z,order ? null : 1-squad.team,null);
  const waypoint=movementWaypoint(s,squad,x,z,stats.radius,obstacle,outerRadius+stats.radius);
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
        const offset=isMounted(unit.type) ? group.weaveOffsets?.get(unit.id) : undefined;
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
      const detour=(from,end,radius)=>obstacleDetour(s,from,end.x,end.z,null,null,radius);
      const heading=state.keepHeading ? (squad.team ? 0 : Math.PI)+(squad.angle??0) : undefined;
      const budget=travel*pace*elevationPace(s.map,squad,{x:squad.x+dx/distance*travel*pace,z:squad.z+dz/distance*travel*pace},stats.radius);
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
      const end={x:squad.x+dx*fraction,z:squad.z+dz*fraction};
      const terrainPace=elevationPace(s.map,squad,end,stats.radius);
      squad.x+=dx*fraction*terrainPace;
      squad.z+=dz*fraction*terrainPace;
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
  if (isMounted(squad.type)) {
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
    group.posture=squad.posture;
    if (squad.fromMerge) group.fromMerge=true;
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

// Keep the original pattern until a reform replaces the array. In particular,
// losing one outer guard must not renumber the Circle's remaining sectors.
const incompleteRanks=new WeakMap();

// Each vacancy watches the next rank. Its occupants may change several
// times while the same front is defended.
function openRelief(relief,slot) {
  const candidates=relief.sectors.get(slot);
  if (!candidates) return; // The back rank has no further reserve.
  const gap={slot,candidates};
  relief.gaps.set(slot,gap);
  relief.dirty.add(gap);
  for (const candidate of candidates) {
    if (!relief.watching.has(candidate.slot)) relief.watching.set(candidate.slot,new Set());
    relief.watching.get(candidate.slot).add(gap);
  }
}

function setAvailableReserve(relief,slot,unit) {
  if (relief.ready.get(slot)===unit) return;
  if (unit===undefined) relief.ready.delete(slot);
  else relief.ready.set(slot,unit);
  const watching=relief.watching.get(slot);
  if (watching) for (const gap of watching) if (!gap.departed) relief.dirty.add(gap);
}

// A late member or an ally opening the Circle still owns its place.
function recordBreaches(squad,state,survivors) {
  const relief=state.relief??={
    sectors:reserveSectors(squad,soldier.radius,incompleteRanks.get(squad.slots)),gaps:new Map(),assigned:new Map(),
    watching:new Map(),ready:new Map(),dirty:new Set(),circle:squad.formation==='circle',
    preferShields:prioritizesShields(squad.formation)
  };
  for (const [i,id] of squad.ids.entries()) {
    if (survivors.has(id)) continue;
    const slot=squad.slots[i];
    setAvailableReserve(relief,slot,undefined);
    const pending=relief.assigned.get(id);
    if (pending) {
      relief.assigned.delete(id);
      delete pending.id;
      delete pending.departed;
      relief.dirty.add(pending);
    }
    openRelief(relief,slot);
  }
}

function reliefOptions(relief,gap,adjacent) {
  const options=[];
  for (const candidate of gap.candidates) {
    if (candidate.adjacent!==adjacent) continue;
    const unit=relief.ready.get(candidate.slot);
    if (unit && !relief.assigned.has(unit.id)) options.push(candidate);
  }
  return options;
}

// A guard moving around an inner ring needs the intervening places to
// stay clear until he turns outward. New arrivals from the next ring wait.
function circleReliefLane(gap,source) {
  const bearing=([x,z])=>Math.atan2(x,z);
  const from=bearing(source), arc=angleDifference(bearing(gap.slot),from);
  const radius=Math.hypot(...source);
  const middle=from+arc/2, half=Math.abs(arc)/2+2*Math.asin(soldier.radius/radius);
  return gap.candidates.filter(c=>Math.abs(angleDifference(bearing(c.slot),middle))<=half).map(c=>c.slot);
}

function assignRelief(relief) {
  // A change one rank back can release a diagonal that was waiting for
  // the same passage. Only reconsider the files that share this place.
  for (const gap of relief.dirty) {
    const watching=relief.watching.get(gap.slot);
    if (watching) for (const ahead of watching) if (!ahead.departed) relief.dirty.add(ahead);
  }
  // A blocked reserve still at home can yield to a newly available guard.
  // Once it has left the rank its assignment survives contact and delays.
  for (const gap of relief.dirty) {
    if (gap.departed || gap.id===undefined) continue;
    relief.assigned.delete(gap.id);
    delete gap.id;
  }
  for (const adjacent of [false,true]) {
    const pending=[];
    for (const gap of relief.dirty) {
      if (gap.id!==undefined || !relief.gaps.has(gap.slot)) continue;
      // Two successive casualties leave a common entry point. Give the
      // incoming guard the lane before borrowing from a neighbouring file.
      if (adjacent && gap.candidates.some(c=>!c.adjacent && relief.gaps.get(c.slot)?.id!==undefined)) continue;
      const options=reliefOptions(relief,gap,adjacent);
      if (options.length) pending.push({gap,options});
    }
    // Let a file with only one option claim it before its neighbour borrows it.
    pending.sort((a,b)=>a.options.length-b.options.length
      || (relief.circle ? a.options[0].offset-b.options[0].offset : 0));
    for (const {gap,options} of pending) {
      // Prefer a shield at equal distance. A farther guard may be blocked
      // by the nearer file or its neighbours on a packed ring.
      let reserve;
      for (const candidate of options) {
        if (reserve && candidate.offset>reserve.offset+1e-8) break;
        const unit=relief.ready.get(candidate.slot);
        if (relief.assigned.has(unit.id)) continue;
        if (!relief.preferShields || carriesShield(unit)) {
          reserve=candidate;
          break;
        }
        reserve??=candidate;
      }
      if (!reserve) continue;
      gap.id=relief.ready.get(reserve.slot).id;
      if (relief.circle) gap.lane=circleReliefLane(gap,reserve.slot);
      relief.assigned.set(gap.id,gap);
    }
  }
  if (relief.circle) {
    // Let a transfer already in motion finish. Otherwise the guard on
    // the outer route goes first, before an inner guard can block him.
    for (const gap of relief.assigned.values()) gap.waiting=false;
    for (const ahead of relief.assigned.values()) for (const slot of ahead.lane) {
      const behind=relief.gaps.get(slot);
      if (behind?.id===undefined) continue;
      if (behind.departed) ahead.waiting=true;
      else behind.waiting=true;
    }
  }
  relief.dirty.clear();
}

function reliefTarget(squad,gap) {
  const [dx,dz]=rotateSlot(gap.slot,squad.angle);
  return {x:squad.x+dx,z:squad.z+dz};
}

function updateRelief(squad,state,unit,i,error) {
  const {relief}=state, id=unit.id, gap=relief.assigned.get(id), source=squad.slots[i];
  if (gap && (gap.departed || error>RANK_SETTLED**2)) {
    gap.departed=true;
    setAvailableReserve(relief,source,undefined);
    // Test the accepted pose after separation. inRank also accepts an entire
    // rank step behind the front, which is exactly where the reserve starts.
    if (!withinRadius(unit.x,unit.z,reliefTarget(squad,gap),RANK_SETTLED)) return;
    squad.slots[i]=gap.slot;
    delete state.measuredSlots;
    relief.assigned.delete(id);
    relief.gaps.delete(gap.slot);
    // A transfer can free a lane even if its guard is immediately in
    // melee and cannot serve as another gap's available reserve.
    if (relief.circle && relief.assigned.size) relief.dirty.add(gap);
    for (const candidate of gap.candidates) relief.watching.get(candidate.slot).delete(gap);
    // Transfer the vacancy only after the accepted arrival. A halted
    // advance must not pull the rest of the file into a blocked passage.
    openRelief(relief,source);
    error=0;
  }
  // A new vacancy can open later in this same pass, after its reserve
  // has been visited. Collect eligibility independently of member order.
  const ready=error<=RANK_SETTLED**2 && !state.contacts.has(id) && !roleStops(unit);
  setAvailableReserve(relief,squad.slots[i],ready ? unit : undefined);
}

function updateSquads(s,groups,dt) {
  const survivors=new Set(s.units.map(unit=>unit.id));
  const active=[];
  for (const {squad,members,state,fighting,hurt,engagement,pursuit,passageTargets,passageMoving,crossings,anchorSpeed,holdsRanks} of groups) {
    const alive=[];
    const ids=squad.ids.filter((id,i)=>{
      if (!survivors.has(id)) return false;
      alive.push(members[i]);
      return true;
    });
    if (alive.length && squad.slots && alive.length!==members.length) {
      if (holdsRanks) recordBreaches(squad,state,survivors);
      if (state.reliefReturns) for (const id of state.reliefReturns.keys()) {
        if (!survivors.has(id)) state.reliefReturns.delete(id);
      }
      const previous=squad.slots;
      squad.slots=previous.filter((_,i)=>survivors.has(members[i]?.id));
      if (state.relief) state.relief.slots=squad.slots;
      if (squad.formation==='skein' || squad.formation==='circle') {
        incompleteRanks.set(squad.slots,incompleteRanks.get(previous)??previous);
      }
      if (state.columnTrace) {
        delete state.columnTrace;
        delete state.columnTargets;
      }
    }
    squad.ids=ids;
    if (!alive.length) continue;
    squad.engaged=fighting || hurt;
    if (squad.engaged) state.lastCombat=s.time;
    if (squad.formation==='shield-wall' && !shieldCount(alive)) {
      delete state.relief;
      delete state.reliefReturns;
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
    const relieve=state.relief?.gaps.size && !passageTargets && !crossings;
    for (const [i,unit] of alive.entries()) {
      const error=rankErrorSquared(squad,i,unit);
      if (state.reliefReturns && error<=RANK_SETTLED**2) state.reliefReturns.delete(unit.id);
      if (relieve) updateRelief(squad,state,unit,i,error);
      if (error<=rankLimit) ranked++;
      maximumError=Math.max(maximumError,error);
    }
    if (state.reliefReturns?.size===0) delete state.reliefReturns;
    if (relieve && state.relief.dirty.size) assignRelief(state.relief);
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
      const heading=rankHeading(squad);
      const mounted=isMounted(squad.type);
      if (!mounted || alive.every(unit=>mountedHeadingError(heading,unit.heading)===0
        && (anchorSpeed>0 || (mountedSpeed.get(unit)??0)<=timeTolerance))) {
        if (!mounted && state.turning==='stationary') {
          for (const unit of alive) unit.heading=heading;
        }
        squad.reforming=false;
        state.turning=false;
        if (isCrowdFormation(squad.formation)) delete squad.slots;
      }
    }
    if (squad.formation==='circle' && !squad.engaged) {
      for (const unit of alive) {
        const outward=outwardHeading(squad,unit);
        unit.heading=unit.type==='soldier' && stationary(unit) ? infantryHeading(unit,outward,dt) : outward;
      }
    }
    const contacts=new Map();
    for (const unit of alive) {
      if (state.contacts?.has(unit.id)) contacts.set(unit.id,state.contactSince.get(unit.id)??s.time-dt);
    }
    state.contactSince=contacts;
    if (!passageTargets && !crossings && !engagement && !pursuit && !inLinkedBattle(state)
      && !state.returning && !alive.every(stationary)) splitWing(s,squad,alive,state,contacts);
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

function hasTargets(s,squad,members,nearby=()=>s.units) {
  if (s.passiveCombat) return false;
  const state=runtime(s,squad);
  for (const unit of members) {
    if (unit.siegeAt!==undefined) return true;
    const stats=specializedTroopStats(unit,troopStats(unit.type,unit.level)), hold=holdingArcher(unit);
    const range=hold ? stats.holdRange : stats.range;
    const search=roleSearchRange(unit,hold ? range : Math.max(6,range),true);
    const bowman=hasBow(unit.type);
    const anchor=orderPosition(s,unit), objective=anchor??castleTarget(s,unit);
    if (unit.type==='batteringRam') {
      if (ramTarget(s,unit,objective,range) || (objective.castle!==undefined && ramCanHit(s,unit,objective,range))) return true;
      continue;
    }
    const local=isLocal(squad) ? {stats,following:state.contactSince.has(unit.id)} : null;
    const foe=enemyNearby(s,unit,search,nearby(unit,search+(bowman ? elevationReachLimit(s,unit) : 0)),anchor,local);
    if (foe || blockingWall(unit,objective,s.barricades)
      || (objective.castle!==undefined && Math.hypot(objective.x-unit.x,objective.z-unit.z)
        <=range+(bowman ? elevationRangeBonus(s,unit,objective) : 0)+timeTolerance)) return true;
  }
  return false;
}

function indexSquadMembers(units) {
  const squads=new Map();
  for (const unit of units) {
    if (!(unit.hp>0) || !Number.isSafeInteger(unit.squad)) continue;
    if (!squads.has(unit.squad)) squads.set(unit.squad,[]);
    squads.get(unit.squad).push(unit);
  }
  return squads;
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
  if (!hasBow(type)) return true;
  const holding=holdingArcher(first[0]);
  return first.every(unit=>holdingArcher(unit)===holding) && second.every(unit=>holdingArcher(unit)===holding);
}

function nearEachOther(first,second) {
  const radius=radiusOf(first[0]), clearance=2*radius+rankStep(radius)+1e-8;
  return first.some(a=>second.some(b=>(a.x-b.x)**2+(a.z-b.z)**2<=clearance**2));
}

function neighboringPosts(a,b) {
  const radius=troops[a.type].radius;
  return Math.hypot(a.defendX-b.defendX,a.defendZ-b.defendZ)<=2*radius+rankStep(radius)+timeTolerance;
}

function updateRegrouping(s,groups) {
  // Combat and losses end an approach on the same tick, even between regroup checks.
  if (s.pendingMerges?.length) {
    const available=new Set(s.squads.filter(group=>!group.engaged).map(group=>group.id));
    s.pendingMerges=s.pendingMerges.filter(order=>order.ids.every(id=>available.has(id)));
  }
  if (s.time+timeTolerance<(regroupSchedule.get(s)??0)) return;
  regroupSchedule.set(s,s.time+REGROUP_INTERVAL);
  const calm=groups.filter(({squad})=>!squad.engaged && !squad.chargePhase && !mergePending(s,squad.id)).map(group=>{
    const state=runtime(s,group.squad);
    return {...group,state,center:centroid(group.members),residual:state.originalSize>5 && group.members.length<=5};
  });
  const changed=new Set();
  for (const source of calm) {
    const {squad,state,members}=source;
    if (incompleteRanks.has(squad.slots) && !squad.reforming && !inLinkedBattle(state)
      && s.time-state.lastCombat+timeTolerance>=2 && !hasTargets(s,squad,members)
      && !members.some(roleStops)) {
      const slots=squadFormationSlots(squad,squad.formation,members.length,undefined,shieldCount(members));
      if (formationPlacement(s,squad,slots,squad,squad.angle).fits) {
        setRanks(squad,members,slots);
        state.cohesionFor=0;
        continue;
      }
    }
    if (!source.residual || state.manualMove || state.attack || inLinkedBattle(state) || state.retaliation || squad.reforming
      || state.reaction || state.returning
      || s.time-state.lastCombat+timeTolerance<2 || members.some(roleStops)) continue;
    let target, nearest=Infinity;
    for (const candidate of calm) {
      const {squad:other,members:allies}=candidate;
      if (inLinkedBattle(candidate.state) || candidate.state.reaction || candidate.state.returning || changed.has(other.id)
        || !compatible(squad,other) || !sameStance(squad.type,members,allies)
        || squad.posture!==other.posture || members.length+allies.length>MAX_SQUAD_SIZE
        || (squad.posture!=='assault' && (candidate.state.manualMove || !neighboringPosts(squad,other)
          || !nearEachOther(members,allies)))) continue;
      // Move the smaller remnant when both candidates would otherwise follow each other.
      if (candidate.residual && (allies.length<members.length || (allies.length===members.length && other.id>squad.id))) continue;
      const distance=(candidate.center.x-source.center.x)**2+(candidate.center.z-source.center.z)**2;
      if (distance<nearest) {nearest=distance;target=candidate;}
    }
    if (changed.has(squad.id)) continue;
    // Only Assault can leave its position to reinforce a distant ally.
    state.join=squad.posture==='assault' ? target?.squad.id : undefined;
    if (target && nearEachOther(members,target.members)
      && !hasTargets(s,squad,members) && !hasTargets(s,target.squad,target.members)) {
      combineSquads(s,[target.squad,squad],[target.members,members],{keepFirst:true});
      changed.add(squad.id);
      changed.add(target.squad.id);
    }
  }
}

function removeMergeEligibility(s,...ids) {
  if (s.pendingMerges) s.pendingMerges=s.pendingMerges.filter(order=>!order.ids.some(id=>ids.includes(id)));
}

function cancelPostureMerges(s,ids,posture) {
  const selected=new Set(ids);
  if (s.pendingMerges) s.pendingMerges=s.pendingMerges.filter(order=>
    order.posture===posture || !order.ids.some(id=>selected.has(id)));
  // A remnant may already be walking towards one of the changed squads.
  for (const squad of s.squads) {
    const state=runtime(s,squad);
    if (selected.has(squad.id) || selected.has(state.join)) state.join=undefined;
  }
}

function mergePending(s,id) {
  return s.pendingMerges?.some(order=>order.ids.includes(id));
}

export function mergeSelectionIssue(s,team,groups) {
  const first=groups?.[0];
  if (!first || groups.length<2 || first.team!==team || !groups.slice(1).every(group=>compatible(first,group))) {
    return 'Select allied squads of the same troop type and stance.';
  }
  if (isPreparation(s) && groups.some(group=>!squadEditable(s,group) || group.stagingZone!==first.stagingZone)) {
    return 'Select new squads from the same deployment area.';
  }
  if (groups.some(group=>group.engaged)) return 'All selected squads must be out of combat.';
  if (groups.some(group=>group.chargePhase)) return 'Wait for the charge and recovery to finish.';
  if (groups.reduce((total,group)=>total+group.ids.length,0)>MAX_SQUAD_SIZE) {
    return 'Together those squads exceed the limit of 100 troops.';
  }
  if (groups.some(group=>mergePending(s,group.id))) return 'Those squads already have a merge order.';
  return '';
}

export function mergeSquads(s,team,firstId,secondId,posture) {
  return mergeSelectedSquads(s,team,[firstId,secondId],posture);
}

export function mergeSelectedSquads(s,team,ids,posture) {
  const groups=ownedSquads(s,team,ids), reason=mergeSelectionIssue(s,team,groups);
  if (reason) return {ok:false,reason};
  if (groups.length!==ids.length) return {ok:false,reason:'Select each squad only once.'};
  const [first]=groups, common=groups.every(group=>group.posture===first.posture);
  if (common && posture===undefined) posture=first.posture;
  if (!isPosture(posture) || (common && posture!==first.posture)) {
    return {ok:false,reason:'Choose a valid posture for the merged squad.'};
  }
  const squads=indexSquadMembers(s.units);
  const members=groups.map(group=>squads.get(group.id)??[]);
  if (members.some(list=>!list.length)) return {ok:false,reason:'One squad is no longer on the battlefield.'};
  if (isPreparation(s)) {
    const plan=planStagedFormation(s,first,members.flat(),first.formation,first.angle);
    if (!plan) return {ok:false,reason:'There is no room for the merged formation.'};
    return {ok:true,squadId:combineSquads(s,groups,members,{stagedPlan:plan,posture}).id};
  }
  if (groups.some((group,i)=>group.engaged || runtime(s,group).attack || hasTargets(s,group,members[i]))) {
    return {ok:false,reason:'All selected squads must be out of combat.'};
  }
  if (touchingGroup(members).size===groups.length) return {ok:true,squadId:combineSquads(s,groups,members,{posture}).id};
  for (const group of groups) {
    const state=runtime(s,group);
    state.join=undefined;
    clearReaction(state);
  }
  (s.pendingMerges??=[]).push({team,ids:groups.map(group=>group.id),posture});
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
  const squads=indexSquadMembers(s.units);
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
      if (groups.some((group,i)=>hasTargets(s,group,members[i]))) removeMergeEligibility(s,...order.ids);
      else combineSquads(s,groups,members,{posture:order.posture});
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
    const point={x:center.x+(ally.x-unit.x)*fraction,z:center.z+(ally.z-unit.z)*fraction};
    plans.set(group.id,{center:point});
    mergeRoutes.set(order,{id:group.id,point});
  }
  return plans;
}

function combineSquads(s,groups,memberLists,{keepFirst=false,stagedPlan,posture=groups[0].posture}) {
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
    const {halfWidth,halfDepth}=movementBounds(s.map);
    anchor={x:clamp(anchor.x,-halfWidth+marginX,halfWidth-marginX),z:clamp(anchor.z,-halfDepth+marginZ,halfDepth-marginZ)};
  }
  const merged=keepFirst ? Object.assign(first,anchor) : createSquad(s,first.team,first.type,first.hold,first.formation,stagedPlan?.anchor??anchor,[],slots);
  merged.posture=posture;
  merged.fromMerge=true;
  merged.angle=first.angle;
  if (first.formationWidths) merged.formationWidths={...first.formationWidths};
  const moveGroup=groups.find(group=>group.moveGroup!==undefined)?.moveGroup;
  if (moveGroup!==undefined) {
    const linked=new Set(groups.flatMap(group=>movementSquads(s,first.team,group.id)));
    merged.moveGroup=moveGroup;
    for (const squad of s.squads) if (linked.has(squad.id)) squad.moveGroup=moveGroup;
  }
  const excluded=new Set(members.map(unit=>unit.id));
  if (stagedPlan) {
    merged.stagingZone=first.stagingZone;
    applyStagedFormation(merged,members,stagedPlan);
  } else if (slots && (members.some(roleStops)
    || angles.some(([x,z])=>!clearSlot(s,anchor.x+x,anchor.z+z,radius,excluded)))) {
    // A wall needs a clear front for its shields. Keep the troops in place if it cannot form.
    if (merged.formation==='shield-wall') {
      merged.formation='free';
      setRanks(merged,members);
    } else {
      merged.ids=members.map(unit=>unit.id);
      merged.slots=members.map(unit=>rotateSlot([unit.x-anchor.x,unit.z-anchor.z],-(merged.angle??0)));
      if (merged.formation==='skein' || merged.formation==='circle') incompleteRanks.set(merged.slots,merged.slots);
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
  s.squads=s.squads.filter(squad=>!removed.has(squad.id));
  if (stagedPlan) refreshStagedLinks(s,merged);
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
const prioritizesShields=formation=>formation==='shield-wall' || formation==='circle';

function assignFormationRanks(squad,members,offsets) {
  if (!prioritizesShields(squad.formation)) return assignSlots(members,offsets,squad);
  const front=members.filter(carriesShield), rear=members.filter(unit=>!carriesShield(unit));
  // Both patterns list the shield positions first, even in a subset during a march.
  return [...assignSlots(front,offsets.slice(0,front.length),squad),
    ...assignSlots(rear,offsets.slice(front.length),squad)];
}

function setRanks(squad,members,slots) {
  squad.ids=slots ? assignFormationRanks(squad,members,slots.map(slot=>rotateSlot(slot,squad.angle))) : members.map(unit=>unit.id);
  squad.slots=slots;
  squad.reforming=Boolean(slots);
  squad.cohesive=false;
}

const splitKind=({type,role})=>role ? `${type}:${role}` : type;

export function splitOptions(s,team,id) {
  const [squad]=ownedSquads(s,team,[id])??[];
  if (!squadEditable(s,squad) || squad.engaged || squad.chargePhase || mergePending(s,id)) return [];
  const options=new Map();
  for (const unit of membersOf(s,squad)) {
    if (unit.hp<=0) continue;
    const key=splitKind(unit);
    if (!options.has(key)) options.set(key,{key,type:unit.type,role:unit.role,count:0});
    options.get(key).count++;
  }
  return [...options.values()];
}

export function splitSquad(s,team,id,counts) {
  const options=splitOptions(s,team,id);
  if (!options.length || !counts || typeof counts!=='object' || Array.isArray(counts)
    || Object.entries(counts).some(([key,count])=>!Number.isSafeInteger(count) || count<0
      || !options.some(option=>option.key===key && count<=option.count))) {
    return {ok:false,reason:'Choose available troops from an allied squad out of combat.'};
  }
  const squad=s.squads.find(group=>group.id===id);
  const members=membersOf(s,squad).filter(unit=>unit.hp>0);
  const total=Object.values(counts).reduce((sum,count)=>sum+count,0);
  if (!total || total>=members.length || total>MAX_SQUAD_SIZE || members.length-total>MAX_SQUAD_SIZE) {
    return {ok:false,reason:'Leave at least one troop in each squad and respect the squad size limit.'};
  }
  const staged=isPreparation(s), state=runtime(s,squad);
  if (!staged && (state.attack || inLinkedBattle(state) || hasTargets(s,squad,members))) {
    return {ok:false,reason:'This squad must be out of combat to split.'};
  }
  // Detach one side of the formation to limit crossings during reform.
  const lateral=unit=>rotateSlot([unit.x-squad.x,unit.z-squad.z],-(squad.angle??0))[0];
  const remaining=new Map(Object.entries(counts)), detached=[], kept=[];
  for (const unit of [...members].sort((a,b)=>lateral(b)-lateral(a) || a.id-b.id)) {
    const key=splitKind(unit), count=remaining.get(key)??0;
    (count ? detached : kept).push(unit);
    if (count) remaining.set(key,count-1);
  }
  const excluded=new Set(members.map(unit=>unit.id));
  function plan(list,origin,previous) {
    const type=list.some(unit=>unit.type===squad.type) ? squad.type : list[0].type;
    const shields=shieldCount(list);
    const formation=!previous && list.every(unit=>supportsFormation(unit.type,squad.formation,shields>0)) ? squad.formation : 'free';
    const shape={...squad,type,formation};
    const slots=squadFormationSlots(shape,formation,list.length,undefined,shields);
    const offsets=slots.map(slot=>rotateSlot(slot,squad.angle));
    const radius=Math.max(...list.map(radiusOf));
    const at=({x,z})=>offsets.map(([dx,dz])=>({x:x+dx,z:z+dz}));
    const anchor=nearestFittingPoint(origin,point=>{
      const positions=at(point);
      return positions.every(({x,z})=>clearSlot(s,x,z,radius,excluded)
        && (!previous || previous.positions.every(other=>Math.hypot(x-other.x,z-other.z)>=radius+previous.radius)))
        && (!staged || stagedFootprintFits(s,shape,positions,excluded));
    });
    return anchor && {anchor,slots,offsets,positions:at(anchor),type,formation,angle:squad.angle,radius};
  }
  const parentPlan=plan(kept,state.linkMove ? {x:squad.x,z:squad.z} : centroid(kept));
  const childPlan=parentPlan && plan(detached,centroid(detached),parentPlan);
  if (!childPlan) return {ok:false,reason:'There is no room for both squads to reform here.'};
  const child=createSquad(s,team,childPlan.type,squad.hold,childPlan.formation,childPlan.anchor,[],undefined);
  child.posture=squad.posture;
  if (staged) child.stagingZone=squad.stagingZone;
  for (const unit of detached) unit.squad=child.id;
  for (const [group,list,layout] of [[squad,kept,parentPlan],[child,detached,childPlan]]) {
    group.type=layout.type;
    if (staged) applyStagedFormation(group,list,layout);
    else {
      Object.assign(group,layout.anchor,{formation:layout.formation,angle:layout.angle});
      setRanks(group,list,isCrowdFormation(group.formation) ? undefined : layout.slots);
    }
    const rank=runtime(s,group);
    rank.originalSize=list.length;
    rank.cohesionFor=0;
    rank.join=undefined;
    rank.contactSince.clear();
    delete rank.columnTrace;
    delete rank.columnTargets;
    delete rank.passage;
    delete rank.passageRecovery;
    delete rank.crowdHome;
    delete rank.looseHome;
  }
  if (!state.linkMove) refreshStagedLinks(s,squad);
  if (!staged) applyRedirect(s,{...childPlan.anchor,destination:'point'},detached,[child]);
  return {ok:true,squadId:child.id};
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

function planStagedFormation(s,squad,members,formation,angle,columns) {
  if (!squadEditable(s,squad) || !members.length) return null;
  const shields=prioritizesShields(formation) ? shieldCount(members) : 0;
  if (!supportsFormation(squad.type,formation,shields>0)) return null;
  const slots=squadFormationSlots(squad,formation,members.length,columns,shields);
  const offsets=slots.map(slot=>rotateSlot(slot,angle));
  const excluded=new Set(members.map(unit=>unit.id));
  const at=({x,z})=>offsets.map(([dx,dz])=>({x:x+dx,z:z+dz}));
  const anchor=nearestFittingPoint({x:squad.x,z:squad.z},point=>stagedFootprintFits(s,squad,at(point),excluded));
  return anchor && {anchor,slots,offsets,positions:at(anchor),formation,angle};
}

function applyStagedFormation(squad,members,{anchor,slots,offsets,positions,formation,angle}) {
  Object.assign(squad,anchor,{formation,angle});
  defendAt(squad,anchor);
  squad.ids=assignFormationRanks(squad,members,offsets);
  squad.slots=isCrowdFormation(formation) ? undefined : slots;
  squad.cohesive=Boolean(squad.slots);
  squad.reforming=false;
  const byId=new Map(members.map(unit=>[unit.id,unit]));
  squad.ids.forEach((id,i)=>{
    const unit=byId.get(id);
    setStagedPosition(unit,positions[i]);
    unit.heading=formation==='circle' ? outwardHeading(squad,unit) : angleDifference((squad.team ? 0 : Math.PI)+(angle??0),0);
  });
}

export function previewFormationResize(s,team,id,dx,dz) {
  const squad=s.squads.find(group=>group.id===id && group.team===team);
  if (!squad || !supportsFormationResize(squad.formation) || !squad.ids.length
    || !Number.isFinite(dx) || !Number.isFinite(dz)) return null;
  const {formation}=squad, count=squad.ids.length, radius=troops[squad.type].radius;
  const shields=prioritizesShields(formation) ? shieldCount(membersOf(s,squad)) : 0;
  if (!supportsFormation(squad.type,formation,shields>0)) return null;
  const step=formationSpacing(formation,radius);
  const rowsFor=columns=>{
    if (formation!=='skein') return Math.ceil(count/columns);
    const depths=squadFormationSlots(squad,formation,count,columns).map(([,z])=>z);
    return 1+Math.round((Math.max(...depths)-Math.min(...depths))/step);
  };
  const [width,depth]=rotateSlot([dx,dz],-(squad.angle??0));
  const current=formationColumns(formation,count,squad.formationWidths?.[formation],shields);
  let columns=current;
  if (formation==='circle') {
    columns=formationColumns(formation,count,current+Math.round((Math.abs(dx)>=Math.abs(dz) ? dx : dz)/step));
  } else if (formation==='skein') {
    const delta=Math.abs(width)>=Math.abs(depth) ? width : team ? depth : -depth;
    const pairs=Math.round(delta/step);
    columns=formationColumns(formation,count,current+2*pairs);
    // Skip a width that would produce the same shortened leading V.
    if (pairs>0 && columns===current) columns=formationColumns(formation,count,current+2*(pairs+1));
  } else if (Math.abs(width)>=Math.abs(depth)) {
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
  const shape=formation==='circle' ? circleDimensions(count,columns,step) : {rows:rowsFor(columns)};
  if (isPreparation(s)) {
    const plan=planStagedFormation(s,squad,membersOf(s,squad),formation,squad.angle,columns);
    return {positions:plan?.positions,columns,...shape,changed:columns!==current,ok:Boolean(plan)};
  }
  const {positions,fits}=formationPlacement(s,squad,squadFormationSlots(squad,formation,count,columns,shields),squad,squad.angle);
  return {positions,columns,...shape,changed:columns!==current,ok:fits && !squad.engaged && !squad.reforming};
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
  const shields=prioritizesShields(formation) ? shieldCount(members) : 0;
  if (!supportsFormation(squad.type,formation,shields>0)) {
    return {ok:false,reason:'Choose a formation available to your squad.'};
  }
  if (isPreparation(s)) {
    if (!squadEditable(s,squad)) return {ok:false,reason:'Only newly placed squads can reform during preparation.'};
    const plan=planStagedFormation(s,squad,members,formation,angle,columns);
    if (!plan) return {ok:false,reason:'There is no room to reform here.'};
    applyStagedFormation(squad,members,plan);
    refreshStagedLinks(s,squad);
    return {ok:true,squadId:squad.id};
  }
  const state=runtime(s,squad);
  if (!members.length || squad.engaged || s.time-state.lastCombat+1e-8<2 || hasTargets(s,squad,members)) {
    return {ok:false,reason:'This squad needs two seconds out of combat.'};
  }
  if ((turning || formation!=='free') && members.some(roleStops)) {
    return {ok:false,reason:'End the pike order or wait for troops to be ready before reforming.'};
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
    defendAt(squad,anchor);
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
  if (isMounted(squad.type) && turning && columns===undefined && Math.abs(angleDifference(angle,oldAngle))>1e-7) {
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

// Separation runs up to 20 passes over every unit. The grid is kept between ticks,
// and each cell remembers when one of its bodies last moved.
let separationGrid, separationClock=0;
const separationProbe={x:0,z:0}, UNRESOLVED={};

function separationCells(columns,rows) {
  const size=(rows+4)*columns+4;
  if (separationGrid?.columns!==columns || separationGrid.size!==size) {
    separationGrid={columns,size,base:2*columns+2,cells:new Array(size),used:[],near:new Array(9),overflow:new Map()};
  }
  const grid=separationGrid;
  clearSeparationCells(grid);
  if (grid.overflow.size>256) grid.overflow.clear();
  return grid;
}

function clearSeparationCells({used}) {
  for (const cell of used) cell.entries.length=0;
  used.length=0;
}

function separationCell(grid,key) {
  const index=key+grid.base;
  const inside=index>=0 && index<grid.size;
  let cell=inside ? grid.cells[index] : grid.overflow.get(key);
  if (!cell) {
    cell={entries:[],moved:0};
    if (inside) grid.cells[index]=cell;
    else grid.overflow.set(key,cell);
  }
  return cell;
}

function separateUnits(s,membership) {
  const {units}=s;
  const {halfWidth,halfDepth}=movementBounds(s.map);
  let cellSize=3;
  for (const unit of units) if (isSiege(unit.type)) cellSize=Math.max(cellSize,2*radiusOf(unit));
  const columns=Math.ceil(2*halfWidth/cellSize)+1;
  const cellX=x=>Math.floor((x+halfWidth)/cellSize);
  const cellZ=z=>Math.floor((z+halfDepth)/cellSize);
  const grid=separationCells(columns,Math.ceil(2*halfDepth/cellSize)+1);
  const {used,near,cells,base,size,overflow}=grid;
  // Each record mirrors the pose of its unit, so the pair test reads compact objects.
  // A body that keepOnGround left in place stays there until something moves it.
  function ground(entry) {
    const {unit}=entry;
    keepOnGround(s,unit);
    entry.grounded=unit.x===entry.x && unit.z===entry.z;
    if (entry.grounded) return;
    entry.x=unit.x;
    entry.z=unit.z;
    displaced(entry);
  }
  function displaced(entry) {
    const time=++separationClock;
    entry.moved=time;
    entry.grounded=false;
    if (entry.cell) entry.cell.moved=time;
    separationCell(grid,cellZ(entry.z)*columns+cellX(entry.x)).moved=time;
  }
  const groupOf=entry=>entry.group===UNRESOLVED ? entry.group=membership.get(entry.id)?.group : entry.group;
  function holds(entry) {
    if (entry.holding===UNRESOLVED) {
      // Neither a click nor a wing entering melee keeps the separation
      // priority of the hold/guard order that preceded it.
      const unit=entry.unit;
      entry.holding=stationary(unit) && (roleStops(unit) || unit.siegeAt!==undefined
        || !attackingFormation(groupOf(entry)) && !membership.get(entry.id)?.flanking);
    }
    return entry.holding;
  }
  const entries=units.map(unit=>({unit,radius:radiusOf(unit),x:unit.x,z:unit.z,id:unit.id,team:unit.team,squad:unit.squad,
    moved:0,settled:-1,grounded:false,cell:undefined,group:UNRESOLVED,holding:UNRESOLVED}));
  for (const entry of entries) ground(entry);
  // One body against the bodies already placed in this pass. Kept as its own function
  // so the engine compiles the pair loop once instead of on every tick.
  let closeContacts;
  function resolve(entry,pass,tolerance,started) {
    const {unit,radius}=entry;
    const column=cellX(entry.x), row=cellZ(entry.z);
    // Nothing around this body moved since a pass in which it had no contact to resolve.
    // Tolerance only grows, so the same contacts would be left alone again.
    let quiet=pass!==5 && entry.settled>=0 && entry.moved<=entry.settled, count=0;
    for (let r=row-1;r<=row+1;r++) for (let c=column-1;c<=column+1;c++) {
      const key=r*columns+c, index=key+base;
      const cell=index>=0 && index<size ? cells[index] : overflow.get(key);
      if (!cell?.entries.length) continue;
      if (cell.moved>entry.settled) quiet=false;
      near[count++]=cell;
    }
    let acted=false;
    if (!quiet) for (let n=0;n<count;n++) {
      const nearby=near[n].entries;
      for (let index=0;index<nearby.length;index++) {
        const neighbor=nearby[index], otherRadius=neighbor.radius;
        let dx=entry.x-neighbor.x, dz=entry.z-neighbor.z;
        let clearance=radius+otherRadius;
        const distanceSq=dx*dx+dz*dz;
        if (distanceSq>=(clearance-tolerance)**2) continue;
        const other=neighbor.unit;
        const allies=entry.team===neighbor.team && entry.squad!==neighbor.squad;
        const group=allies && groupOf(entry);
        const otherGroup=allies && groupOf(neighbor);
        const rigid=group?.rigid===true || (allies && unit.type==='batteringRam');
        const otherRigid=otherGroup?.rigid===true || (allies && other.type==='batteringRam');
        const weaving=group?.crossings?.has(neighbor.squad) && otherGroup
          && !rigid && !otherRigid && !group.fighting && !otherGroup.fighting && !group.hurt && !otherGroup.hurt;
        const ownGroup=entry.squad!==undefined && entry.squad===neighbor.squad && entry.team===neighbor.team
          && groupOf(entry);
        // Temporarily soften internal contact while a squad is assembling its ranks.
        if ((ownGroup?.formingCrowd || ownGroup?.settlingRanks) && !ownGroup.fighting && !ownGroup.hurt) clearance*=REFORM_CONTACT;
        else if (weaving) clearance*=WEAVE_CONTACT;
        if (distanceSq>=(clearance-tolerance)**2) continue;
        const distance=Math.sqrt(distanceSq);
        if (distance<1e-8) {
          const angle=(entry.id+neighbor.id)*2.4;
          dx=Math.cos(angle);
          dz=Math.sin(angle);
        } else {
          dx/=distance;
          dz/=distance;
        }
        // A squad shares the space around its rally point as the back ranks arrive.
        const assembling=unit.rallyX!==undefined && unit.rallyX===other.rallyX && unit.rallyZ===other.rallyZ
          && sameTroopGroup(unit,other);
        const holding=holds(entry), otherHolding=holds(neighbor);
        const share=rigid!==otherRigid ? (rigid ? 0 : 1)
          : weaving && Boolean(group.goal)!==Boolean(otherGroup.goal) ? (group.goal ? .25 : .75)
          : assembling || holding===otherHolding ? .5 : holding ? 0 : 1;
        const correction=clearance-distance;
        const yielding=rigid && otherGroup?.yieldingToRanks || otherRigid && group?.yieldingToRanks;
        if (pass===5 && (weaving || yielding) && correction>.0005) {
          closeContacts??=new Set();
          for (let z=row-2;z<=row+2;z++) for (let x=column-2;x<=column+2;x++) closeContacts.add(z*columns+x);
        }
        const unitX=entry.x+dx*correction*share, unitZ=entry.z+dz*correction*share;
        const otherX=neighbor.x-dx*correction*(1-share), otherZ=neighbor.z-dz*correction*(1-share);
        separationProbe.x=unitX;
        separationProbe.z=unitZ;
        if (share && elevationPace(s.map,entry,separationProbe,radius)) {
          unit.x=entry.x=unitX;
          unit.z=entry.z=unitZ;
          displaced(entry);
          acted=true;
        }
        separationProbe.x=otherX;
        separationProbe.z=otherZ;
        if (share<1 && elevationPace(s.map,neighbor,separationProbe,otherRadius)) {
          other.x=neighbor.x=otherX;
          other.z=neighbor.z=otherZ;
          displaced(neighbor);
          acted=true;
        }
      }
    }
    if (!quiet) entry.settled=acted ? -1 : started;
    const cell=separationCell(grid,cellZ(entry.z)*columns+cellX(entry.x));
    if (!cell.entries.length) used.push(cell);
    cell.entries.push(entry);
    entry.cell=cell;
    return acted;
  }
  let candidates=entries;
  for (let pass=0;pass<20;pass++) {
    const tolerance=pass<6 ? 1e-6 : .0005, started=separationClock;
    let overlap=false;
    closeContacts=undefined;
    for (const entry of candidates) if (resolve(entry,pass,tolerance,started)) overlap=true;
    if (!overlap) break;
    for (const entry of candidates) if (!entry.grounded) ground(entry);
    if (pass===5) {
      if (!closeContacts) break;
      // Only refine the crowded part of a crossing after the usual collision passes.
      candidates=entries.filter(entry=>closeContacts.has(cellZ(entry.z)*columns+cellX(entry.x)));
    }
    clearSeparationCells(grid);
  }
  clearSeparationCells(grid);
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
    const z=castleZ(s,team), scale=castleScale(s.map);
    const width=s.map ? castleHalfWidth(s) : 0, depth=s.map ? castleHalfDepth(s) : 0;
    const targets=[];
    const seen=enemySight(s,team);
    for (const unit of s.units) {
      if (unit.team===team || unit.staged || (seen && !seen.has(unit.id))) continue;
      const distance=Math.max(0,Math.abs(unit.x)-width)**2+Math.max(0,Math.abs(unit.z-z)-depth)**2;
      if (distance<=castleBow.range**2) targets.push({unit,distance});
    }
    if (!targets.length) continue;
    targets.sort((a,b)=>a.distance-b.distance);
    const towerZ=z+(team ? 1.05 : -1.05)*scale;
    for (const [index,post] of castleArcherPosts.entries()) {
      const {unit:target}=targets[index%targets.length];
      const towerX=post*scale;
      fireArrow(s,team,target.id,towerX,towerZ,target.x,target.z,castleBow.damage,{height:3.3*scale});
    }
    s.castleReady[team]=s.time+castleBow.interval;
  }
}

function stationary(unit) {
  return unit.siegeAt!==undefined || unit.hold===true || onGuard(unit) || roleStops(unit);
}

const onGuard=unit=>unit.order==='waiting' || unit.order==='guard';

const RALLY_RADIUS=3.4, WAYPOINT_REACH=.8;
const FREE_RALLY_MARGIN=.08;
function remainingRallyRoute(s,unit) {
  return s.rallyRoutes?.[rallySquadKey(unit)];
}
function rankFitsWaypoint(s,squad,{x,z},radius) {
  return squad.slots.map(slot=>rotateSlot(slot,squad.angle))
    .every(([dx,dz])=>clearTerrain(s,{x:x+dx,z:z+dz},radius));
}
function orderPosition(s,unit,freeMembers=0,returning=false) {
  if (unit.order==='tower' || unit.order==='guard') {
    const tower=towerById(s,unit.destination);
    return {x:tower.x,z:tower.z,reach:tower.radius-.35};
  }
  if (unit.order==='rally' || unit.order==='waiting') {
    if (unit.rallyX!==undefined) {
      // The usual rally tolerance would swallow most of a short pursuit.
      const reach=returning && freeMembers ? freeSpacing(radiusOf(unit))*Math.sqrt(freeMembers-1)*.62
        : remainingRallyRoute(s,unit) ? WAYPOINT_REACH : insideCastle(s,unit.rallyX,unit.rallyZ,0) ? 4.5
        : Math.max(RALLY_RADIUS,freeSpacing(radiusOf(unit))*Math.sqrt(freeMembers)*.62);
      return {x:unit.rallyX,z:unit.rallyZ,reach};
    }
    return {...s.rallies[unit.team],reach:RALLY_RADIUS};
  }
  return null;
}

// Some orders only exist in the host's runtime. Send their remaining goals without
// exposing the simulation data used to choose them.
function runtimeOrderRoutes(s) {
  const routes={};
  for (const squad of s.squads??[]) {
    const state=squadRuntime.get(squad);
    if (!state) continue;
    const {linkMove,linkAttack,attack}=state, plan=linkAttack?.route??linkMove;
    if (plan) {
      routes[squad.id]=plan.legs.slice(plan.index).flatMap((leg,index)=>{
        if (leg.objective) {
          const assigned=index===0 && linkAttack?.assignments.get(squad.id);
          const {key,ids}=leg.objective;
          return [{target:assigned||key,fallbackTargets:[key,...Array.from(ids,String)]}];
        }
        const point=leg instanceof Map ? leg.get(squad.id) : leg;
        return point ? [point] : [];
      });
    } else if (attack) {
      routes[squad.id]=[{target:rallySquadKey(attack)}];
    }
  }
  for (const order of s.pendingMerges??[]) {
    const move=mergeRoutes.get(order);
    for (const id of order.ids) {
      routes[id]=move?.id===id ? [{...move.point,kind:'merge'}] : [];
    }
  }
  return routes;
}

function activeDetours(s) {
  const detours={};
  function record(key,mover,radius,unit) {
    const trace=movementDetours.get(mover);
    if (trace?.time!==s.time || detours[key]) return;
    const {goal,obstacle,cliff}=trace;
    const points=cliff ? visibleCliffPath(s,cliff.points,cliff.index,radius,cliff.clearance) : [];
    const end=points.at(-1)??mover;
    if (obstacle && (!cliff || points.length)) {
      const entry={x:obstacle[0],z:obstacle[1]};
      const exit=obstacle.length===4 ? {x:obstacle[2],z:obstacle[3]} : crowdRoutes.get(mover)?.points[1];
      if (elevationPace(s.map,end,entry,radius)) {
        if (!withinRadius(end.x,end.z,entry,.01)) points.push(entry);
        if (exit && !withinRadius(entry.x,entry.z,exit,.01) && elevationPace(s.map,entry,exit,radius)) points.push(exit);
      }
    }
    detours[key]={goal,points,unit,origin:{x:mover.x,z:mover.z},blocked:Boolean(cliff && !points.length)};
  }
  for (const squad of s.squads??[]) record(String(squad.id),squad,troops[squad.type].radius);
  for (const unit of s.units) {
    if (unit.hp>0 && movementDetours.has(unit)) record(rallySquadKey(unit),unit,radiusOf(unit),unit.id);
  }
  return detours;
}

function visibleCliffPath(s,path,index,radius,clearance) {
  const points=[], fits=(from,to)=>passagePace(s,from,to,radius,clearance);
  while (index<path.length) {
    const from=path[index];
    points.push(from);
    index=Math.max(index+1,visibleCliffIndex(path,index,from,fits));
  }
  return points;
}

const displayCliffPaths=new WeakMap();
function displayCliffPath(s,from,to,radius,clearance) {
  let paths=displayCliffPaths.get(s.map);
  if (!paths) displayCliffPaths.set(s.map,paths=new Map());
  const key=[from.x,from.z,to.x,to.z].map(value=>Math.round(value*2)).join(',')
    + `:${radius}:${clearance}:${s.barricades.map(wall=>wall.id).join(',')}`;
  const fits=cliffPathFits(s,radius,clearance);
  let points=paths.get(key);
  if (!points || (points.length && !fits(from,points[0]))) {
    points=findCliffPath(s.map,from,to,fits);
    if (paths.size>=128) paths.delete(paths.keys().next().value);
    paths.set(key,points);
  }
  return visibleCliffPath(s,points,0,radius,clearance);
}

export function pathToOrder(s,start,goal,radius,formationRadius=radius,detour) {
  const points=[...(detour?.points??[])];
  if (detour?.blocked) return {points,reached:false};
  let from=points.at(-1)??start;
  const castle=goal.castle??(insideCastle(s,goal.x,goal.z,0) ? (goal.z<0 ? 1 : 0) : undefined);
  const end=goal.castle!==undefined ? goal : castle!==undefined ? castleTarget(s,{...from,team:1-castle})
    : clampToBattlefield(s.map,goal.x,goal.z,movementMargin(s.map,radius));
  // The movement solver resolves the nearest obstruction first. Repeat that query
  // from each reached bend to extend the active route through later obstructions.
  for (let i=0;i<16;i++) {
    if (withinRadius(from.x,from.z,end,.01)) break;
    const obstacle=obstacleDetour(s,from,end.x,end.z,castle,null,radius);
    const next=obstacle ? {x:obstacle[0],z:obstacle[1]} : end;
    if (s.map?.relief) {
      const clearance=cliffClearance(s,from,next,radius,formationRadius);
      if (!elevationPace(s.map,from,next,clearance)) {
        const path=displayCliffPath(s,from,next,radius,clearance);
        points.push(...path);
        from=path.at(-1)??from;
        if (!path.length || !elevationPace(s.map,from,next,clearance)) break;
      }
    }
    if (withinRadius(from.x,from.z,next,.01)) break;
    points.push(next);
    from=next;
    if (!obstacle) break;
  }
  return {points,reached:withinRadius(from.x,from.z,end,.01)};
}

export function orderTrajectories(s,team,groupKeys) {
  if (s.winner!==null || groupKeys?.size===0) return [];
  const groups=new Map(), centers=new Map(), units=new Map();
  for (const unit of s.units) {
    if (unit.hp<=0) continue;
    const key=rallySquadKey(unit);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(unit);
    units.set(unit.id,unit);
  }
  function centerOf(key) {
    const members=groups.get(key);
    if (!members) return;
    if (!centers.has(key)) centers.set(key,centroid(members));
    return centers.get(key);
  }
  const overrides=s.orderRoutes??runtimeOrderRoutes(s), detours=s.detours??activeDetours(s), trajectories=[];
  const squads=new Map(s.squads.map(squad=>[String(squad.id),squad]));
  for (const [key,members] of groups) {
    if (members[0].team!==team || (groupKeys && !groupKeys.has(key))) continue;
    const start=centerOf(key);
    let goals=overrides[key];
    if (!goals) {
      const moving=members.find(unit=>!unit.hold && unit.order!=='waiting' && unit.order!=='guard');
      if (moving) {
        const {order,destination}=moving;
        const current=order==='focus' ? {target:destination}
          : order==='march' && (!moving.militia || moving.orderedMarch) ? {destination:'castle'}
          : order==='tower' ? {...towerById(s,destination),destination}
          : order==='rally' ? {...orderPosition(s,moving),destination:'point'} : null;
        goals=[current,...(s.rallyRoutes?.[key]??[])];
      } else continue;
    }
    const points=[start], radius=radiusOf(members[0]), squad=squads.get(key);
    const slots=squad && (squad.slots??(!isCrowdFormation(squad.formation) && squadFormationSlots(squad)));
    const outer=slots ? Math.max(0,...slots.map(([x,z])=>Math.hypot(x,z))) : 0;
    let activeLeg=true;
    for (const goal of goals) {
      if (!goal) continue;
      const {target,destination}=goal;
      const point=target ? centerOf(target)??centerOf(goal.fallbackTargets?.find(key=>groups.has(key)))
        : destination==='castle' ? castleTarget(s,{...points.at(-1),team}) : goal;
      if (!point) continue;
      const kind=goal.kind??(target || destination==='castle' ? 'attack' : destination==='point' ? 'move' : 'tower');
      const detour=activeLeg && detours[key] && withinRadius(point.x,point.z,detours[key].goal,8) ? detours[key] : undefined;
      if (detour) {
        const mover=units.get(detour.unit)??detour.origin;
        points[0]={x:mover.x,z:mover.z};
      }
      const path=pathToOrder(s,points.at(-1),point,radius,radius+outer,detour);
      for (const {x,z} of path.points) points.push({x,z,kind});
      if (!path.reached) break;
      activeLeg=false;
    }
    if (points.length>1) trajectories.push(points);
  }
  return trajectories;
}

function settleOrder(s,unit,formedArrival=false,freeMembers=0,returning=false) {
  if ((unit.order!=='tower' && unit.order!=='rally') || remainingRallyRoute(s,unit)) return;
  const anchor=orderPosition(s,unit,freeMembers,returning);
  const margin=freeMembers && unit.order==='rally' ? FREE_RALLY_MARGIN : 0;
  if (!formedArrival && !withinRadius(unit.x,unit.z,anchor,anchor.reach+margin+1e-7)) return;
  if (!formedArrival && !elevationPace(s.map,unit,anchor)) return;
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
    const state=squad && runtime(s,squad);
    if (state?.turning==='stationary') continue;
    const center=centroid(members);
    let formed=squad?.slots;
    if (lead.order==='focus') {
      if (liveGroups.has(lead.destination) && (state?.lostAt===undefined || waitingForSight(s,state))) continue;
      if (state) delete state.lostAt;
      if (squad && !route.length) {
        recoverPosition(s,squad,members,fightingPosition(members));
        delete routes[key];
        continue;
      }
    } else {
      const waypoint={x:lead.rallyX,z:lead.rallyZ};
      formed=formed && rankFitsWaypoint(s,squad,waypoint,radiusOf(lead));
      const reached=formed || squad?.formation==='loose'
        ? withinRadius(center.x,center.z,waypoint,WAYPOINT_REACH)
        : members.every(unit=>withinRadius(unit.x,unit.z,waypoint,Math.max(1.1,1.3*radiusOf(unit)*Math.sqrt(members.length)))
          && elevationPace(s.map,unit,waypoint)>0);
      if (!reached && rallyWaypoint(s,waypoint.x,waypoint.z)) continue;
    }
    const [next={destination:'point',...center},...rest]=route;
    const goal=fitFieldRally(s,squad,next);
    for (const unit of members) setRallyLeg(unit,goal);
    if (squad) {
      movementDetours.delete(squad);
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

// An explicit attack keeps its objective. Only a body in striking distance
// that obstructs the approach can take this blow in its place.
function meleeContact(s,unit,goal,nearby,range) {
  const radius=radiusOf(unit);
  if (goal.hp!==undefined && withinRadius(unit.x,unit.z,goal,contactReach(range,radius+radiusOf(goal))+1e-7)
    && elevationPace(s.map,unit,goal)) return;
  const dx=goal.x-unit.x, dz=goal.z-unit.z;
  let blocker, best=Infinity, direct=false, turn=false;
  const stoppedRider=isMounted(unit.type) && !mountedSpeed.get(unit);
  for (const other of nearby) {
    if (other.team===unit.team || other.hp<=0 || other===goal) continue;
    const x=other.x-unit.x, z=other.z-unit.z, distance=x*x+z*z;
    const clearance=radius+radiusOf(other);
    if (distance>(contactReach(range,clearance)+1e-7)**2) continue;
    if (!pathsCollide(unit,goal,other,other,clearance)) {
      // The rider might have stopped between the two edges of an opening.
      // Pivot before accelerating if its current heading would clip an edge.
      if (stoppedRider && !turn) {
        const ahead={x:unit.x+radius*Math.sin(unit.heading),z:unit.z+radius*Math.cos(unit.heading)};
        turn=pathsCollide(unit,ahead,other,other,clearance);
      }
      continue;
    }
    if (!elevationPace(s.map,unit,other)) continue;
    // A defender across the centerline takes precedence over a closer graze.
    const across=(x*dz-z*dx)**2<=radiusOf(other)**2*(dx*dx+dz*dz);
    if (direct && !across) continue;
    if (direct===across && (distance>best+timeTolerance
      || (Math.abs(distance-best)<=timeTolerance && other.x>=blocker.x))) continue;
    blocker=other;
    best=distance;
    direct=across;
  }
  if (!blocker) return turn && mountedHeadingError(Math.atan2(dx,dz),unit.heading) ? {step:goal} : undefined;
  if (direct) return {blocker};

  // When just the edge of our footprint clips a flank, try a short tangent
  // past it. A second body across a narrow gap must obstruct that step too.
  const x=blocker.x-unit.x, z=blocker.z-unit.z;
  const side=x*dz-z*dx;
  const scale=Math.sign(side)*radius/Math.sqrt(best);
  let step={x:unit.x-z*scale,z:unit.z+x*scale};
  for (const other of nearby) {
    if (other===unit || other===blocker || other.hp<=0 || !pathsCollide(unit,step,other,other)) continue;
    const ax=other.x-blocker.x, az=other.z-blocker.z, span=Math.hypot(ax,az);
    const width=span-radiusOf(blocker)-radiusOf(other);
    if (width<2*radius-1e-6) return {blocker};
    // The full tangent would clip the opposite edge. Align with the
    // middle of the free space before advancing between the two bodies.
    const offset=(radiusOf(blocker)+width/2)*span+x*ax+z*az;
    const along=(step.x-unit.x)*ax+(step.z-unit.z)*az;
    if (offset<=timeTolerance || along<=offset) return {blocker};
    step={x:unit.x+(step.x-unit.x)*offset/along,z:unit.z+(step.z-unit.z)*offset/along};
    if (nearby.some(body=>body!==unit && body.hp>0 && pathsCollide(unit,step,body,body))) return {blocker};
    break;
  }
  return passageFits(s,unit,step,radius) ? {blocker,step} : {blocker};
}

function enemyNearby(s,unit,range,nearby,anchor,local,focus,defenseRange) {
  let foe=null, best=(range+1e-7)**2, nearestArcher=null, archerDistance=36;
  let preferred=null, preferredDistance=focus ? Math.max(range,focus.range)**2 : 0;
  const pike=unit.planted && !focus?.ordered ? local?.stats??unitStats(unit) : null;
  let frontal=null, frontalDistance=Infinity;
  // An archer compares targets by effective distance: the ground distance less its elevation bonus,
  // squared with its sign so that targets brought inside zero still sort nearest first.
  const height=hasBow(unit.type) && s.map?.relief ? groundHeight(s,unit) : null;
  const seen=enemySight(s,unit.team);
  for (const enemy of nearby) {
    if (unit.team===enemy.team) continue;
    if (unit.militia && !anchor && !focus?.ordered && Math.abs(enemy.x)>castleHalfWidth(s)+5) continue;
    let distance=(unit.x-enemy.x)**2+(unit.z-enemy.z)**2;
    // Troops engage only enemies their team sees, except in melee contact.
    if (seen && !seen.has(enemy.id) && distance>(radiusOf(unit)+radiusOf(enemy)+.15)**2) continue;
    // A flanker cannot lure a planted pike away from an admissible front hit.
    if (pike && distance<frontalDistance && enemy.hp>0
      && distance<=(contactReach(pike.range,radiusOf(unit)+radiusOf(enemy))+1e-7)**2
      && facingThreat(unit,Math.atan2(enemy.x-unit.x,enemy.z-unit.z),pike)
      && elevationPace(s.map,unit,enemy) && !blockingWall(unit,enemy,s.barricades)) {
      frontal=enemy;
      frontalDistance=distance;
    }
    if (height!==null) {
      const effective=Math.sqrt(distance)-heightRangeBonus(height-groundHeight(s,enemy));
      distance=effective*Math.abs(effective);
    }
    if (defenseRange!==undefined && distance>(contactReach(local?.stats.range??defenseRange,radiusOf(unit)+radiusOf(enemy))+1e-7)**2) continue;
    const focused=focus && (focus.squadId!==undefined ? enemy.squad===focus.squadId : focus.ids.has(enemy.id));
    if (focused && distance<=preferredDistance) {
      preferred=enemy;
      preferredDistance=distance;
    }
    if (focus?.pursuit && !focused && (focus.ordered || distance>(radiusOf(unit)+radiusOf(enemy)+.15)**2)) continue;
    if (local && distance>(contactReach(local.stats.range,radiusOf(unit)+radiusOf(enemy))+(local.following ? rankStep(radiusOf(unit)) : 0)+1e-7)**2) continue;
    if (distance>best && distance>=archerDistance) continue;
    if (anchor && !withinOrder(unit,enemy,anchor,distance)) continue;
    if (distance<best) {
      best=distance;
      foe=enemy;
    }
    if (unit.type==='cavalry' && enemy.type==='archer' && distance<archerDistance) {
      nearestArcher=enemy;
      archerDistance=distance;
    }
  }
  return frontal ?? preferred ?? (nearestArcher && best>cavalry.range**2 ? nearestArcher : foe);
}

function withinOrder(unit,enemy,anchor,distance) {
  if (distance<=2**2 || unit.type==='horseArcher') return true;
  if (unit.order==='guard' || unit.order==='waiting') {
    return unit.type==='archer' || unit.type==='catapult'
      || (enemy.x-anchor.x)**2+(enemy.z-anchor.z)**2<=(anchor.reach+.65)**2;
  }
  const dx=anchor.x-unit.originX, dz=anchor.z-unit.originZ, length=dx*dx+dz*dz;
  const progress=length>0 ? clamp(((enemy.x-unit.originX)*dx+(enemy.z-unit.originZ)*dz)/length,0,1) : 0;
  const x=unit.originX+dx*progress, z=unit.originZ+dz*progress;
  return (enemy.x-x)**2+(enemy.z-z)**2<=6**2;
}

function unitNeighbors(s) {
  const {halfWidth,halfDepth}=movementBounds(s.map);
  const size=8, columns=Math.ceil(2*halfWidth/size)+1;
  const column=x=>Math.floor((x+halfWidth)/size), row=z=>Math.floor((z+halfDepth)/size);
  // Cells on the field live in a flat array. Any other key keeps its own entry.
  const cells=new Array((Math.ceil(2*halfDepth/size)+2)*columns);
  let outside;
  for (const unit of s.units) {
    const key=row(unit.z)*columns+column(unit.x);
    if (key>=0 && key<cells.length) {
      const cell=cells[key];
      if (cell) cell.push(unit);
      else cells[key]=[unit];
    } else {
      const cell=(outside??=new Map()).get(key);
      if (cell) cell.push(unit);
      else outside.set(key,[unit]);
    }
  }
  return (unit,range)=>{
    const nearby=[];
    const lastRow=row(unit.z+range), lastColumn=Math.min(columns-1,column(unit.x+range));
    const firstColumn=Math.max(0,column(unit.x-range));
    for (let r=Math.max(0,row(unit.z-range));r<=lastRow;r++) {
      for (let c=firstColumn;c<=lastColumn;c++) {
        const key=r*columns+c, cell=key<cells.length ? cells[key] : outside?.get(key);
        if (cell) for (let index=0;index<cell.length;index++) nearby.push(cell[index]);
      }
    }
    return nearby;
  };
}

function castleTarget(s,u) {
  const enemy=1-u.team, center=castleZ(s,enemy);
  return {x:clamp(u.x,-castleHalfWidth(s),castleHalfWidth(s)),z:clamp(u.z,center-castleHalfDepth(s),center+castleHalfDepth(s)),castle:enemy};
}

function wallTarget(u,wall) {
  return {x:clamp(u.x,wall.x-wall.halfWidth,wall.x+wall.halfWidth),
    z:clamp(u.z,wall.z-wall.halfDepth,wall.z+wall.halfDepth),wall,id:wall.id};
}

function blockingWall(u,target,barricades) {
  let nearest=null, closest=Infinity;
  for (const wall of barricades) {
    if (wall.team===u.team) continue;
    const radius=radiusOf(u)-.02;
    const halfWidth=wall.halfWidth+radius, halfDepth=wall.halfDepth+radius;
    if (!crossesRectangle(u.x,u.z,target.x,target.z,wall.x-halfWidth,wall.x+halfWidth,wall.z-halfDepth,wall.z+halfDepth)) continue;
    const contact=wallTarget(u,wall);
    const distance=(u.x-contact.x)**2+(u.z-contact.z)**2;
    if (distance<closest) {
      nearest=contact;
      closest=distance;
    }
  }
  return nearest;
}

function ramCanHit(s,unit,target,range) {
  if (!withinRadius(unit.x,unit.z,target,range+timeTolerance) || !elevationPace(s.map,unit,target)) return false;
  return !s.barricades.some(wall=>wall.id!==target.id
    && segmentCrossesBox(unit.x,unit.z,target.x,target.z,wall.x,wall.z,wall.halfWidth,wall.halfDepth));
}

function ramTarget(s,unit,objective,range) {
  const blocking=blockingWall(unit,objective,s.barricades);
  if (blocking) return blocking;
  let nearest=null, closest=Infinity;
  for (const wall of s.barricades) {
    if (wall.team===unit.team || wall.hp<=0) continue;
    const target=wallTarget(unit,wall);
    const distance=Math.hypot(unit.x-target.x,unit.z-target.z);
    if (distance<closest && ramCanHit(s,unit,target,range)) {
      nearest=target;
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
    if (crossing && (crossing.local || isMounted(unit.type))) {
      const {axis:route,direction}=crossing;
      const dx=unit.x-mate.x, dz=unit.z-mate.z;
      const along=-(dx*route.dx+dz*route.dz)*direction, across=dx*route.dz-dz*route.dx;
      const clearance=radiusOf(unit)+radiusOf(mate)+.16;
      if (along<-.65 || along>3 || Math.abs(across)>=clearance) continue;
      const mounted=isMounted(unit.type);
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
    if (ally.squad.formation==='circle' && !ally.goal) {
      const inner=circleInterior(ally.squad);
      if (withinRadius(unit.x,unit.z,ally.squad,inner) || withinRadius(target.x,target.z,ally.squad,inner)) continue;
    }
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

function faceTroop(unit,heading,moves) {
  if (!isMounted(unit.type)) unit.heading=heading;
  else if (mountedHeadingError(heading,unit.heading)!==0) {
    moves.set(unit,{remaining:0,heading,budget:0});
  }
}

function crowdDetour(s,unit,target,nearby,normal) {
  let route=crowdRoutes.get(unit);
  const radius=radiusOf(unit);
  if (!normal) {
    if (route) crowdRoutes.delete(unit);
    return null;
  }
  if (route && withinRadius(target.x,target.z,route.goal,1.3)) {
    if (route.points.length>1 && passageFits(s,unit,route.points[1],radius)) route.points.shift();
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
  const alternative=obstacleDetour(s,unit,target.x,target.z,target.castle,target.wall,radius+cornerClearance,routeCost);
  if (!alternative) return normal;
  const [x,z,exitX,exitZ]=alternative;
  route={goal:{x:target.x,z:target.z},points:[{x,z},{x:exitX,z:exitZ}]};
  crowdRoutes.set(unit,route);
  return alternative;
}

function moveTroop(s,u,target,reach,distanceLimit,moves,crowd,nearby,keepTogether=false) {
  const normal=obstacleDetour(s,u,target.x,target.z,target.castle,target.wall);
  const obstacle=crowd && (!crowd.squad.slots || crowd.formingCrowd) ? crowdDetour(s,u,target,nearby,normal) : normal;
  const radius=radiusOf(u);
  const waypoint=movementWaypoint(s,u,target.x,target.z,radius,obstacle);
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
    const pace=elevationPace(s.map,u,{x:u.x+vx,z:u.z+vz},radius);
    if (!pace) return;
    const bearing=Math.atan2(vx,vz);
    // An approaching soldier must not inherit the enemy's facing.
    const heading=u.type==='soldier' && target.hp>0 ? bearing : target.heading??(move ? bearing : u.heading);
    if (isMounted(u.type)) {
      const length=Math.hypot(vx,vz)*pace;
      // Inside the goal area crowd steering can still request a local separation step.
      const stop={x,z,reach:waypoint ? 0 : reach};
      moves.set(u,{bearing,localStep:length,remaining:Math.max(0,distance-stop.reach),stop,
        budget:Math.min(distanceLimit,move===travel ? length : travel*pace),through:reach>0 && target.hp>0});
    } else moves.set(u,{x:u.x+vx*pace,z:u.z+vz*pace,heading});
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

function attackingFormation(group) {
  return Boolean(group?.focus?.ordered || group?.lineFight);
}

// A long tick can carry a rider or an attacking soldier across an entire
// rank before separation. Compare both bodies at the same time.
function sweepContacts(units,dt,paths,moves,neighbors,membership,blockedRanks) {
  const bodies=new Map(), pairs=[];
  const attackingFoot=unit=>{
    if (unit.type!=='soldier' || !moves.has(unit)) return false;
    const member=membership.get(unit.id);
    return member?.retreating || member?.relieving || member?.flanking || attackingFormation(member?.group);
  };
  function body(unit) {
    if (!bodies.has(unit)) {
      const move=unit.stagger>0 || blockedRanks.has(membership.get(unit.id)?.group) ? undefined : moves.get(unit);
      bodies.set(unit,{unit,move,path:paths.get(unit),from:unit,to:unit,stopped:!move});
    }
    return bodies.get(unit);
  }
  for (const unit of units) {
    const mounted=isMounted(unit.type);
    if (!mounted && !attackingFoot(unit)) continue;
    // Both bodies may travel during dt. Five tiles/s bounds the current role speeds.
    const clearance=Math.max(2,radiusOf(unit)+Math.max(maxSiegeRadius,cavalry.radius,horseArcher.radius));
    for (const other of neighbors(unit,Math.min(W+H,10*dt+clearance))) {
      if (other===unit || (isMounted(other.type) && (!mounted || other.id<unit.id))) continue;
      if (!mounted) {
        if (other.team===unit.team || (other.id<unit.id && attackingFoot(other))) continue;
      } else if (other.team===unit.team) {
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
  function stopApproaching(b,other,clearance) {
    const dx=b.to.x-b.from.x, dz=b.to.z-b.from.z;
    if (dx*(other.from.x-b.from.x)+dz*(other.from.z-b.from.z)<=0) return false;
    let safe=b.from;
    if (attackingFoot(b.unit) && other.from.x===other.to.x && other.from.z===other.to.z) {
      // Stopping a whole sample short can strand a soldier just outside
      // melee reach on every tick. Refine only the last direct segment.
      let end=b.to;
      while ((end.x-safe.x)**2+(end.z-safe.z)**2>MELEE_MARGIN**2) {
        const mid={x:(safe.x+end.x)/2,z:(safe.z+end.z)/2,heading:end.heading};
        if (pathsCollide(b.from,mid,other.from,other.to,clearance)) end=mid;
        else safe=mid;
      }
    }
    b.stopped=true;
    b.to=safe;
    b.move.x=safe.x;
    b.move.z=safe.z;
    b.move.heading=safe.heading;
    if (b.path) {
      b.move.heading=Math.atan2(Math.sin(b.from.heading),Math.cos(b.from.heading));
      b.move.speed=0;
      b.move.travelled=b.from.travelled??0;
      b.move.pivot=b.from.pivot??0;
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
        if (stopApproaching(a,b,clearance)) shortened=true;
        if (stopApproaching(b,a,clearance)) shortened=true;
      }
    } while (shortened);
    for (const b of bodies.values()) b.from=b.to;
  }
}

function stopBlockedRanks(moves,neighbors,membership,dt) {
  const blocked=new Set();
  for (const [unit,target] of moves) {
    const group=membership.get(unit.id)?.group;
    // Only formation ranks refuse a step together. Role constraints still affect separation.
    if (!group?.rigid || !formations[group.squad.formation].rigid || blocked.has(group)) continue;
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
  return hasBow(u.type) && (u.hold===true || onGuard(u));
}

// Use the body of the survivors, not the last target, a detached scout or a
// theoretical anchor that may have advanced while the front was blocked.
function fightingPosition(members) {
  const living=members.filter(unit=>unit?.hp>0);
  function median(axis) {
    const values=living.map(unit=>unit[axis]).sort((a,b)=>a-b);
    const i=values.length>>1;
    return values.length%2 ? values[i] : (values[i-1]+values[i])/2;
  }
  return {x:median('x'),z:median('z')};
}

// End a reaction or a final attack through the ordinary rank/rally pipeline.
// In particular this must not issue another player order or reset an attack cycle.
function recoverPosition(s,squad,members,point) {
  const state=runtime(s,squad), goal=fitFieldRally(s,squad,{...point,destination:'point'});
  defendAt(squad,goal);
  movementDetours.delete(squad);
  squad.hold=false;
  for (const unit of members) if (unit?.hp>0) {
    unit.hold=false;
    setRallyLeg(unit,goal);
  }
  state.contactSince.clear();
  state.attack=state.reaction=state.retaliation=state.facingGoal=undefined;
  state.returning=state.manualMove=true;
  state.rearmAt=s.time+REACTION_QUIET_TIME;
  delete state.lostAt;
  delete state.looseHome;
  delete state.crowdHome;
}

function contactThreat(s,group,neighbors,opponent,front) {
  if (hasBow(group.squad.type)) return;
  for (const unit of group.members) {
    if (!unit || roleStops(unit) || (front && !nearFront(unit,front,pursuitRadius[group.squad.posture]))) continue;
    let stats;
    for (const foe of neighbors(unit,radiusOf(unit)+maxSiegeRadius+MELEE_MARGIN)) {
      if (foe.team===unit.team || foe.hp<=0 || (opponent && foe.squad!==opponent.id)) continue;
      stats??=unitStats(unit);
      const reach=contactReach(stats.range,stats.radius+radiusOf(foe));
      if (withinRadius(foe.x,foe.z,unit,reach+timeTolerance)
        && elevationPace(s.map,unit,foe) && !blockingWall(unit,foe,s.barricades)) return foe;
    }
  }
}

function nearFront(unit,front,radius) {
  const x=unit.x-front.x,z=unit.z-front.z;
  const across=Math.max(0,Math.abs(x*front.dx+z*front.dz)-front.halfWidth);
  const depth=Math.max(0,Math.abs(z*front.dx-x*front.dz)-front.halfDepth);
  return across*across+depth*depth<=(radius+timeTolerance)**2;
}

// A Line can keep fighting along its front while its marching anchor is
// stopped. Only a physical contact with the selected group releases the wings.
function lineContact(s,group,opponent,neighbors) {
  const {squad,state}=group;
  if (squad.type!=='soldier' || squad.formation!=='line' || squad.ids.length<2
    || !opponent?.visibleMembers.length || opponent.state.originalSize<2) return;
  // Fix the defended span before ranks turn or take casualties. Contact on
  // one end cannot authorize a pursuit halfway across the map on the other.
  const front=state.reaction && (state.reaction.front??={
    x:squad.defendX,z:squad.defendZ,dx:Math.cos(squad.angle??0),dz:-Math.sin(squad.angle??0),
    halfWidth:Math.max(...squad.slots.map(slot=>Math.abs(slot[0]))),
    halfDepth:Math.max(...squad.slots.map(slot=>Math.abs(slot[1])))
  });
  if (!contactThreat(s,group,neighbors,opponent.squad,front)) return;
  if (!front) return opponent.visibleMembers;
  const support=pursuitRadius[squad.posture]+2*rankStep(soldier.radius);
  const local=opponent.visibleMembers.filter(unit=>nearFront(unit,front,support));
  if (local.length) return local;
}

function nearestOpponent(unit,enemies) {
  if (!enemies) return;
  let closest, best=Infinity;
  for (const other of enemies) {
    const distance=(other.x-unit.x)**2+(other.z-unit.z)**2;
    if (distance<best) {closest=other;best=distance;}
  }
  return closest;
}

// Approach a free contact directly. Behind a friendly body, look for a
// tangent towards the outside of this wing, then curl in around the edge.
function lineApproach(s,unit,foe,reach,nearby,group,index) {
  const radius=radiusOf(unit), dx=foe.x-unit.x, dz=foe.z-unit.z, distance=Math.hypot(dx,dz);
  if (distance<=reach) return;
  const advance=Math.min(distance-reach,2*radius);
  const direct={x:unit.x+dx/distance*advance,z:unit.z+dz/distance*advance};
  const blocked=point=>nearby.some(other=>{
    if (other===unit || other.hp<=0) return false;
    const gap=radius+radiusOf(other);
    return Math.abs(other.x-unit.x)<gap+2*radius && Math.abs(other.z-unit.z)<gap+2*radius
      && pathsCollide(unit,point,other,other,gap);
  });
  if (!blocked(direct) && passageFits(s,unit,direct,radius)) return direct;
  const {squad}=group;
  const side=Math.sign(squad.slots[index][0]) || 1;
  const turn=side*(squad.team ? 1 : -1);
  const bearing=Math.atan2(dx,dz);
  // Five 20° probes allow a small backward step around a shoulder, without
  // sending the rear ranks away from the fight when the whole wing is full.
  for (let i=1;i<=5;i++) {
    const angle=bearing+turn*i*Math.PI/9;
    const point={x:unit.x+radius*Math.sin(angle),z:unit.z+radius*Math.cos(angle)};
    if (!blocked(point) && passageFits(s,unit,point,radius)) return point;
  }
}

// Contact history is private to the authoritative match. Fresh matches
// and rematches never share orders, displaced guards or mounted run-outs.
const {measurePressure,pressureAvailable,pressurePitch}=createPressureModel({
  soldier,MELEE_MARGIN,timeTolerance,unitStats,facingThreat,passageFits
});
const combatStates=new WeakMap();
function newFront() {
  return {collective:true,previous:new Map(),homes:new WeakMap(),yielded:new WeakMap(),durations:new Map()};
}
function combatState(game) {
  let state=combatStates.get(game);
  if (!state) {
    state={front:newFront(),charges:newChargeState()};
    combatStates.set(game,state);
  }
  return state;
}

function retreatPost(unit,group,collective=false) {
  const attacking=collective && group?.state.attack && group.focus?.ordered
    && !group.state.linkAttack && !group.state.manualMove && !group.rallyFocus;
  return (attacking || group?.atPost && (!group.pursuit || collective && group.state.reaction && !group.focus?.ordered)) && !group.squad.reforming && !group.passageTargets && !group.crossings
    && !group.state.turning && !group.state.relief?.assigned.has(unit.id) && !group.state.reliefReturns?.has(unit.id)
    && !group.state.relief?.clearance?.has(unit.id) && !roleStops(unit) && !unit.planted && unit.hp>0;
}

function retreatHome(state,unit,member) {
  const home=state.homes.get(unit);
  if (!home) return;
  const group=member?.group;
  if (retreatPost(unit,group,state.collective) && home.squad===group.squad) {
    // An attack anchor can follow the fight. Never refresh the budget
    // or restore an old post just because the anchor crossed this soldier.
    if (state.collective && group.state.attack) return home;
    const settled=home.squad.slots ? rankErrorSquared(home.squad,member.i,unit)<=timeTolerance**2
      : withinRadius(unit.x,unit.z,home,timeTolerance);
    if (!settled || state.active?.has(unit)) return home;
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

// The two visible guards used to be neighbours. Their unequal retreats
// have stretched that short segment by at least one rank in relative motion.
// Pick the normal pointing into the breach, independent of which guard is
// the current target. The dot product locates the attacker on either side.
function pressureOpening(homes,foe,other,x,z,width,dx,dz) {
  const a=homes.get(foe),b=homes.get(other);
  if (!a && !b) return;
  const originalX=(b??other).x-(a??foe).x,originalZ=(b??other).z-(a??foe).z;
  if (Math.hypot(originalX,originalZ)>pressurePitch+soldier.radius
    || Math.hypot(x-originalX,z-originalZ)<pressurePitch) return;
  const direction=Math.sign(x*originalZ-z*originalX)*Math.sign((a?.travel??0)-(b?.travel??0));
  if (!direction) return;
  const nx=-direction*z/width,nz=direction*x/width;
  return {x:nx,z:nz,crossed:dx*nx+dz*nz};
}

// Seconds, tiles and tiles/s. Require both a lasting contact and a positive
// filtered advantage. One weak rear rank alone only barely clears the floor.
const collectiveRule={
  threshold:.12, persistence:.15, speed:.44, limit:2*pressurePitch,
  quiet:.45, compact:pressurePitch+MELEE_MARGIN, clearance:MELEE_MARGIN
};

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
  const files=[],byBody=new Map(),attack=new Map(),follow=new Map();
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
    if (c.net>collectiveRule.threshold || byBody.has(unit)) {
      attack.set(unit,{x:Math.sin(unit.heading),z:Math.cos(unit.heading)});
    }
    // A real, resolved step of the previous tick, never a projected vacancy.
    // command has already chosen the reachable melee target, applied the
    // pursuit budget and given openings and explicit manoeuvres priority.
    const yielded=state.yielded.get(foe),member=membership.get(c.from);
    if (!yielded || byBody.has(unit) || !member?.advanceBudget || member.group.state.linkAttack) continue;
    const dx=foe.x-unit.x,dz=foe.z-unit.z,gap=Math.hypot(dx,dz);
    const axis={x:dx/gap,z:dz/gap};
    const vacated=yielded.x*axis.x+yielded.z*axis.z;
    const distance=Math.min(vacated,gap-2*soldier.radius,member.advanceBudget);
    if (distance>timeTolerance) {
      const file={kind:'advance',axis,distance,bodies:[unit]};
      files.push(file);
      follow.set(unit,file);
    }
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
    const order=orders.get(a),member=membership.get(a.id);
    if (attack.has(b) && order && member && !member.flanking) {
      const direction=attack.get(b);
      if (!compactSupport(b,a,direction)) continue;
      attack.set(a,direction);
      // During a push, a compact support tracks the soldier in front,
      // even when an enemy on the wing becomes individually closer.
      // A counterattacking support can also belong to a yielding file.
      const advance=follow.get(b);
      if (a.squad===b.squad && !member.group.state.linkAttack && member.advanceBudget
        && !order.contact && !follow.has(a) && file===byBody.get(a)
        && (!moves.has(a) || order.direct)) {
        if (order.direct) moves.delete(a);
        if (advance && advance.distance<=member.advanceBudget && compactSupport(b,a,advance.axis)) {
          advance.bodies.push(a);
          follow.set(a,advance);
        }
        continue;
      }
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
      // An attack names the objective. Only its front needs to be in
      // melee for the aligned supports to step back with it.
      if (kind==='retreat' && member?.group.state.attack && !orders.get(bodies[0])?.contact
        || kind!=='advance' && !retreatPost(unit,member?.group,true)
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
        // A refused proposal cannot pollute the real unit's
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
  const movements=state.observe && [];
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
    movements?.push(event);
  }
  state.observe?.({...state.frame,movements});
}

// A visible opening is a short path between bodies, never a claim on an
// opponent's slot. Re-evaluate the path as soon as either shoulder moves.
function assaultOpening(s,unit,foe,nearby,stats,collective) {
  let breach;
  const radius=stats.radius, step=rankStep(radius);
  const seen=enemySight(s,unit.team);
  if (seen && !seen.has(foe.id)) return;
  const dx=unit.x-foe.x, dz=unit.z-foe.z, contact=(contactReach(stats.range,2*radius)+timeTolerance)**2;
  let gap, flank, best=Infinity, allyDistance=Infinity;
  for (const other of nearby) {
    if (other===unit || other===foe || other.hp<=0 || other.type!=='soldier') continue;
    const x=other.x-foe.x, z=other.z-foe.z, span=x*x+z*z;
    if (other.team!==unit.team) {
      if (span<(4*radius-1e-6)**2 || span>(4*step+timeTolerance)**2 || seen && !seen.has(other.id)) continue;
      // Centre a narrow crossing. In a wider one keep each fighter in
      // his own file, at most a radius away from the accessible interval.
      const width=Math.sqrt(span), margin=Math.min(step,width/2);
      const along=(dx*x+dz*z)/width;
      const entry=clamp(along,margin,width-margin);
      if (Math.abs(entry-along)>radius) continue;
      const px=x*entry/width, pz=z*entry/width;
      const distance=(dx-px)**2+(dz-pz)**2;
      const torn=collective && other.squad===foe.squad
        && pressureOpening(collective.homes,foe,other,x,z,width,dx,dz);
      if (distance<best && (torn || facingThreat(unit,Math.atan2(px-dx,pz-dz),stats))) {
        breach=torn;
        gap={x:foe.x+px,z:foe.z+pz};
        best=distance;
      }
    } else if (other.squad===unit.squad && span<=contact && span<allyDistance
      && !roleStops(other) && elevationPace(s.map,other,foe) && !blockingWall(other,foe,s.barricades)) {
      // Keep the soldier facing the threat in contact. His neighbour can round the
      // exposed shoulder, even if there is no second defender.
      const lateral=dx*z-dz*x;
      if (lateral*lateral<radius*radius*span || dx*x+dz*z<=0) continue;
      if (dx*dx+dz*dz<=contact) {
        const facing=Math.abs(angleDifference(Math.atan2(-dx,-dz),unit.heading));
        const allyFacing=Math.abs(angleDifference(Math.atan2(-x,-z),other.heading));
        if (facing<allyFacing-timeTolerance || Math.abs(facing-allyFacing)<=timeTolerance && unit.id<other.id) continue;
      }
      const scale=Math.sign(lateral)*(2*radius+MELEE_MARGIN/2)/Math.sqrt(span);
      const past=radius/(2*Math.sqrt(span));
      flank={x:foe.x+scale*z-past*x,z:foe.z-scale*x-past*z};
      allyDistance=span;
    }
  }
  const point=gap??flank;
  if (!point || !breach && withinRadius(unit.x,unit.z,point,RANK_SETTLED)) return;
  const clear=(from,to)=>passageFits(s,from,to,radius)
    && !nearby.some(other=>other!==unit && other.hp>0 && pathsCollide(from,to,other,other,radius+radiusOf(other)));
  if (breach && breach.crossed>=-timeTolerance) {
    const exit={x:point.x+breach.x*step,z:point.z+breach.z*step};
    if (breach.crossed<radius && clear(unit,exit)) return exit;
    return;
  }
  if (clear(unit,point)) return point;
  if (gap && !breach || !pathsCollide(unit,point,foe,foe)) return;
  // When the chord cuts through the guard, meet the two tangents to
  // its clearance circle. Both legs must fit before taking the first.
  const from=Math.hypot(dx,dz), to=Math.hypot(point.x-foe.x,point.z-foe.z);
  const ax=dx/from, az=dz/from, bx=(point.x-foe.x)/to, bz=(point.z-foe.z)/to;
  const k=2*radius/(1+ax*bx+az*bz);
  const tangent={x:foe.x+k*(ax+bx),z:foe.z+k*(az+bz)};
  if (clear(unit,tangent) && clear(tangent,point)) return tangent;
}

// In a tightly staggered Circle a radial passage may be a fraction of a
// tile too narrow. Only an idle inner neighbour can make room, and only
// within the tolerance of its own place. The outer guard never moves.
function makeRoomInCircle(squad,relief,gap,a,b,width) {
  const radius=u=>Math.hypot(u.x-squad.x,u.z-squad.z);
  const [inner,outer]=radius(a)<radius(b) ? [a,b] : [b,a];
  if (radius(outer)-radius(inner)<RANK_SETTLED || relief.assigned.has(inner.id)) return;
  const index=squad.ids.indexOf(inner.id), slot=squad.slots[index];
  if (relief.ready.get(slot)!==inner || !gap.candidates.some(c=>c.slot===slot)) return;
  const [x,z]=orderedSlot(squad,index);
  const shift=(RANK_SETTLED-timeTolerance)/width;
  (relief.clearance??=new Map()).set(inner.id,{
    gap,id:gap.id,x:x+(inner.x-outer.x)*shift,z:z+(inner.z-outer.z)*shift
  });
}

// A diagonal from the next file often cuts through a front guard's shoulder.
// In that case line up one step behind the gap, then approach head on.
function reliefApproach(s,squad,unit,index,gap,nearby,returning,relief) {
  const front=reliefTarget(squad,gap), radius=radiusOf(unit);
  const [x,z]=orderedSlot(squad,index);
  const target=returning ? {x,z} : front;
  const clear=(from,to)=>passageFits(s,from,to,radius)
    && !nearby.some(other=>other!==unit && other.hp>0 && pathsCollide(from,to,other,other,radius+radiusOf(other)));
  const step=rankStep(radius);
  if (squad.formation==='circle') {
    // A long chord would cut through the protected center and inner rings.
    // Stay on the source ring until a short approach to the gap is possible.
    const orbit=Math.hypot(x-squad.x,z-squad.z);
    const bearing=outwardHeading(squad,unit);
    const delta=angleDifference(outwardHeading(squad,target),bearing);
    const arc=.5*step/orbit;
    if (Math.abs(delta)>(returning ? arc : 2*arc)) {
      const angle=bearing+Math.sign(delta)*arc;
      const next={x:squad.x+orbit*Math.sin(angle),z:squad.z+orbit*Math.cos(angle)};
      return clear(unit,next) ? next : undefined;
    }
  }
  if (clear(unit,target)) return target;
  if (returning && squad.formation==='circle') return;
  const heading=squad.formation==='circle' ? outwardHeading(squad,front) : rankHeading(squad);
  const entry={x:front.x-step*Math.sin(heading),z:front.z-step*Math.cos(heading)};
  if (clear(unit,entry) && clear(entry,target)) return entry;

  // Staggered rows can leave just enough room between two shoulders.
  // Cross their midpoint perpendicularly without pushing either guard.
  const mx=(x+front.x)/2, mz=(z+front.z)/2;
  let a,b,first=Infinity,second=Infinity;
  for (const other of nearby) {
    if (other===unit || other.hp<=0 || other.squad!==squad.id) continue;
    const distance=(other.x-mx)**2+(other.z-mz)**2;
    if (distance<first) {
      b=a; second=first;
      a=other; first=distance;
    } else if (distance<second) {
      b=other; second=distance;
    }
  }
  const circle=squad.formation==='circle';
  if (second>(circle ? step+RANK_SETTLED : step)**2) return;
  const dx=b.x-a.x, dz=b.z-a.z, width=Math.hypot(dx,dz);
  if (width<4*radius) {
    if (circle && !returning && width>=4*radius-RANK_SETTLED) {
      makeRoomInCircle(squad,relief,gap,a,b,width);
    }
    return;
  }
  const cx=(a.x+b.x)/2, cz=(a.z+b.z)/2;
  const scale=Math.sign((target.x-cx)*dz-(target.z-cz)*dx)*radius/(2*width);
  const exit={x:cx+dz*scale,z:cz-dx*scale};
  if (!clear(exit,target)) return;
  if (clear(unit,exit)) return exit;
  const start={x:cx-dz*scale,z:cz+dx*scale};
  if (clear(unit,start) && clear(start,exit)) return start;
}

function postReaction(s,group,neighbors,resolve,bySquad) {
  const {squad,state,members,center}=group;
  const radius=pursuitRadius[squad.posture];
  let target;
  if (!state.reaction) {
    if (!radius || isSiege(squad.type) || state.rearmAt>s.time || squad.reforming
      || members.some(unit=>unit && (unit.planting || unit.role==='longbow'))) return;
    const threat=contactThreat(s,group,neighbors)??state.retaliation;
    if (!threat) return;
    target=resolve(threat);
    if (!target) return;
    if (hasBow(squad.type) && withinRadius(center.x,center.z,target.point,archerReach(s,members.find(Boolean),target.point,true))) return;
    state.reaction={threat,progressAt:s.time,lastCenter:center};
  } else target=resolve(state.reaction.threat);
  const reaction=state.reaction;
  const post={x:squad.defendX,z:squad.defendZ};
  if (!withinRadius(center.x,center.z,reaction.lastCenter,.25)) {
    reaction.progressAt=s.time;
    reaction.lastCenter=center;
  }
  // No renewed allowance on each retreat or replacement target. A unit that
  // cannot close (including a blocked crossing) eventually regroups as well.
  const gap=Math.max(Math.hypot(center.x-post.x,center.z-post.z),Math.hypot(squad.x-post.x,squad.z-post.z));
  if (radius && target) {
    const opponent=bySquad.get(target.squadId);
    group.lineFight=lineContact(s,group,opponent,neighbors);
    if (group.lineFight && group.lineFight.length<opponent.visibleMembers.length) {
      target={point:centroid(group.lineFight),ids:new Set(group.lineFight.map(unit=>unit.id))};
    }
  }
  if (!target || (!group.lineFight && (gap>=radius-timeTolerance || s.time-reaction.progressAt>=REACTION_STALL_TIME))) {
    recoverPosition(s,squad,members,squad.posture==='assault' ? fightingPosition(members) : post);
    return;
  }
  group.pursuitLeft=Math.max(0,radius-gap);
  // A responding archer can stop and use the standing range before reaching
  // the shorter firing range used on a march.
  if (hasBow(squad.type)) group.firingPosition=withinRadius(center.x,center.z,target.point,
    archerReach(s,members.find(Boolean),target.point,true));
  return target;
}

// A hidden target yields undefined. A destroyed target yields null. Allow
// a brief interruption in sight without following the enemy through fog.
function waitingForSight(s,state) {
  state.lostAt??=s.time;
  return s.time-state.lostAt<TARGET_SIGHT_GRACE;
}

function targetGroup(s,reference,groups,unitsById,roleGroups,units) {
  if (!reference) return null;
  const unit=unitsById.get(reference.id)??reference;
  const group=groups.get(unit.squad);
  if (group?.members.length) return group.focusTarget;
  const members=unit.militia ? units.filter(other=>sameTroopGroup(unit,other))
    : roleGroups.get(unit.squad)??(unitsById.has(unit.id) ? [unit] : []);
  if (!members.length) return null;
  const seen=enemySight(s,1-unit.team);
  const visible=seen ? members.filter(member=>seen.has(member.id)) : members;
  if (visible.length) return {ids:new Set(visible.map(member=>member.id)),point:centroid(visible)};
}

function opposingFormation(group,bySquad,neighbors) {
  const {squad,state,members,center}=group;
  if (!isLocal(squad) || state.manualMove || group.atPost || state.linkAttack) return null;
  const previous=bySquad.get(state.engagement);
  if (previous?.focusTarget && previous.squad.slots && withinRadius(center.x,center.z,previous.focusTarget.point,12)) return previous;
  for (const unit of members) {
    if (!unit) continue;
    for (const foe of neighbors(unit,2)) {
      const opponent=bySquad.get(foe.squad);
      if (foe.team===unit.team || !opponent?.squad.slots || !opponent.focusTarget) continue;
      const reach=contactReach(troopStats(unit.type,unit.level).range,radiusOf(unit)+radiusOf(foe));
      if (withinRadius(foe.x,foe.z,unit,reach+timeTolerance)) return opponent;
    }
  }
  return null;
}

const siegeAttacks=new WeakMap();

function cancelSiegeCycle(unit) {
  siegeAttacks.delete(unit);
  delete unit.siegeAt;
}

function startSiegeCycle(s,unit,target) {
  unit.siegeAt=s.time;
  const {x,z,id}=target;
  siegeAttacks.set(unit,{x,z,id});
}

function advanceSiegeCycle(s,unit,stats,passive,strike,sound) {
  const ram=unit.type==='batteringRam';
  const attack=siegeAttacks.get(unit), enemy=1-unit.team;
  if (!passive && unit.hp>0 && attack) {
    let target;
    if (ram && !attack.fired) {
      const wall=attack.id===undefined ? null : s.barricades.find(wall=>wall.id===attack.id && wall.team===enemy && wall.hp>0);
      target=wall ? wallTarget(unit,wall) : attack.id===undefined && s.hp[enemy]>0 ? castleTarget(s,unit) : null;
      const aligned=target && Math.abs(angleDifference(Math.atan2(target.x-unit.x,target.z-unit.z),unit.heading))<.2;
      if (!aligned || !ramCanHit(s,unit,target,stats.range)) {
        cancelSiegeCycle(unit);
        return false;
      }
    }
    const contact=unit.siegeAt+(ram ? ramCycle.impact : siegeCycle.release);
    if (!attack.fired && s.time+timeTolerance>=contact) {
      attack.fired=true;
      if (ram) {
        strike(target.id??null,enemy,stats.attack,true,true);
        sound('melee',target.x,target.z,target.wall ? 'wood' : 'stone');
      } else {
        const stone=launchStone(s.map,unit,attack,stats,contact);
        (s.stones??=[]).push({...stone,id:++s.serial,team:unit.team,source:unit.id,sourceSquad:unit.squad,
          damage:stats.attack,impactRadius:stats.impactRadius});
      }
    }
    if (s.time+timeTolerance<unit.siegeAt+(ram ? ramCycle.end : siegeCycle.end)) return true;
  }
  cancelSiegeCycle(unit);
  return false;
}

function fight(s,dt) {
  const passive=s.passiveCombat===true;
  const combat=combatState(s);
  const collective=combat.front;
  let displacedSoldiers;
  const pressureOrders=collective && new Map();
  const mergePlans=planMerges(s);
  const firstNewArrow=s.arrows.length, firstNewStone=s.stones?.length??0;
  let sounds;
  function sound(kind,x,z,material) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    // Keep distinct locations audible without sending every contact in a crowded rank.
    const key=`${kind}:${material}:${Math.floor(x/4)}:${Math.floor(z/4)}`;
    sounds??=new Map();
    if (!sounds.has(key)) sounds.set(key,{kind,x,z,material});
  }
  function armorSound(unit) {
    if (carriesShield(unit)) return 'wood';
    return unit.militia || unit.type==='archer' || unit.role==='engineer' ? 'cloth' : 'metal';
  }
  if (!passive) defendCastles(s);
  const damage=new Map(), bases=[{total:0,qualified:0},{total:0,qualified:0}];
  const moves=new Map(), neighbors=unitNeighbors(s), unitsById=new Map();
  for (const unit of s.units) unitsById.set(unit.id,unit);
  const impacts=[],piked=new Set();
  const sorties=passive ? undefined : combat.charges;
  if (passive && combat.charges) combat.charges=newChargeState();
  const squads=indexSquadMembers(s.units);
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
    const seen=members.length && enemySight(s,1-members[0].team);
    const visible=seen ? members.filter(unit=>seen.has(unit.id)) : members;
    rallyTargets.set(key,visible.length ? {
      ids:new Set(visible.map(unit=>unit.id)),point:centroid(visible),pursuit:true,range:0,ordered:true
    } : members.length ? undefined : null);
  }
  const groups=[], bySquad=new Map(), membership=new Map(), protectedUnits=new Set();
  for (const squad of s.squads) {
    const state=runtime(s,squad), members=squad.ids.map(id=>unitsById.get(id));
    const living=members.filter(Boolean);
    if (!living.length) continue;
    const center=centroid(living);
    const group={squad,state,members,center,fighting:false,hurt:false,merging:mergePlans.has(squad.id)};
    const seen=enemySight(s,1-squad.team);
    group.visibleMembers=seen ? living.filter(unit=>seen.has(unit.id)) : living;
    if (group.visibleMembers.length) group.focusTarget={squadId:squad.id,
      point:group.visibleMembers.length===living.length ? center : centroid(group.visibleMembers)};
    groups.push(group);
    bySquad.set(squad.id,group);
  }
  updateLinkedAttacks(s,groups,rallyTargets,squads,neighbors);
  const resolve=reference=>targetGroup(s,reference,bySquad,unitsById,squads,s.units);
  for (const group of groups) {
    const {squad,state,members}=group;
    const lead=members.find(Boolean);
    group.rallyFocus=lead.order==='focus';
    const manual=passive ? null : state.charge ? rallyTargets.get(state.charge.key)
      : group.rallyFocus ? rallyTargets.get(lead.destination)
      : group.linkApproach || group.linkWaiting ? null
      : group.battalionFocus??resolve(state.attack);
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
        finishCharge(s,squad,state,true);
      }
    }
    if (sorties && state.charge && manual) group.lanes=chargeLanes(sorties,group,manual,unitsById);
    if (manual===undefined && (group.rallyFocus || state.attack)) group.linkWaiting=waitingForSight(s,state);
    else delete state.lostAt;
    if (state.attack && !manual && !group.linkWaiting) recoverPosition(s,squad,members,fightingPosition(members));
    const onStation=members.every(unit=>!unit || unit.hold || onGuard(unit));
    if (!onStation && !state.returning) state.arriving=true;
    group.atPost=!manual && !state.attack && !state.manualMove && !state.linkMove && !state.linkAttack
      && !group.merging && !state.join && onStation;
    group.holdsRanks=group.atPost && squad.posture==='hold' && isLocal(squad) && !squad.reforming && !state.returning;
    if (state.relief && (!group.holdsRanks || state.relief.slots!==squad.slots)) delete state.relief;
    if (state.reaction && (!group.atPost || members.some(unit=>unit?.planting))) delete state.reaction;
    const reaction=!passive && group.atPost ? postReaction(s,group,neighbors,resolve,bySquad) : null;
    if (state.reliefReturns && (!group.atPost || reaction || squad.reforming)) delete state.reliefReturns;
    state.retaliation=undefined;
    const previousContact=state.engagement;
    group.engagement=passive || manual || group.rallyFocus || group.linkWaiting ? null : opposingFormation(group,bySquad,neighbors);
    group.pursuit=manual??reaction;
    state.engagement=group.engagement?.squad.id;
    group.focus=group.battalionFocus??(group.pursuit ? {...group.pursuit,pursuit:true,ordered:Boolean(manual),
      range:reaction && !hasBow(squad.type) ? pursuitRadius[squad.posture]+2 : 0}
      : group.engagement ? {...group.engagement.focusTarget,range:10} : null);
    if (manual && !group.linkApproach) {
      const id=group.rallyFocus ? Number(lead.destination) : manual.squadId;
      group.lineFight=lineContact(s,group,bySquad.get(id),neighbors);
    } else if (group.engagement && squad.posture!=='hold') {
      group.lineFight=lineContact(s,group,group.engagement,neighbors);
    }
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
  const linkedMovements=linkedPaces(s,groups);
  if (groups.length>1 || groups.some(({state})=>state.passage || state.passageRecovery || state.crowdHome)) {
    const impacts=new Set(s.arrows.filter(arrow=>!arrow.missed && arrow.end<=s.time+timeTolerance).map(arrow=>arrow.target));
    for (const group of groups) passageIntent(s,group);
    const mayPass=group=>group.mayPass??=(!group.fighting && !group.squad.engaged && !group.squad.reforming
      && !group.merging && !group.join
      && (!impacts.size || !group.members.some(unit=>unit && impacts.has(unit.id)))
      && !hasTargets(s,group.squad,group.members.filter(Boolean),neighbors));
    followCircles(groups,mayPass);
    updateAlliedPassages(s,groups,bySquad,{
      fits:(from,to,radius,fixed)=>passageFits(s,from,to,radius,fixed),
      rankPosition:(squad,i)=>{
        const [x,z]=orderedSlot(squad,i);
        return {x,z};
      },
      mayPass
    });
  }
  for (const group of groups) {
    const {squad,state,members}=group;
    if (isMounted(squad.type)) group.manualMoveAtStart=state.manualMove;
    if (state.physicalAngle!==undefined && !group.interrupted && !group.passageTargets) {
      if (!group.crossings) {
        group.previousRanks={trace:state.columnTrace,slots:squad.slots,ids:squad.ids,
          positions:members.map((unit,i)=>unit && orderedSlot(squad,i))};
      }
      // |translation| + |angular speed| * outer radius bounds the speed of every rank.
      const speed=Math.min(...members.filter(Boolean).map(unit=>unitStats(unit).speed));
      const radius=Math.max(.5,...squad.slots.map(([x,z])=>Math.hypot(x,z)));
      const turn=angleDifference(squad.angle,state.physicalAngle);
      state.rotationShare=state.turning==='stationary' ? 1 : .55;
      const delta=clamp(turn,-dt*speed*state.rotationShare/radius,dt*speed*state.rotationShare/radius);
      state.physicalAngle+=delta;
      if (Math.abs(turn-delta)<1e-8) delete state.physicalAngle;
    } else delete state.rotationShare;
    if (squad.slots && !group.converging && !group.passageTargets && (!group.rallyFocus || group.pursuit)) {
      if (group.rigid || isMounted(squad.type)) group.previousAnchor={x:squad.x,z:squad.z};
      group.atCastle=advanceAnchor(s,squad,members,state,dt,group);
    } else if (state.columnTrace && (group.converging || group.passageTargets)) {
      delete state.columnTrace;
      delete state.columnTargets;
    }
    group.formingCrowd=squad.reforming && !group.interrupted && !group.fighting;
    group.aligningRanks=isMounted(squad.type) && squad.reforming && state.physicalAngle===undefined
      && !group.anchorSpeed && !group.crossings && (state.turning==='stationary'
        || members.every((unit,i)=>!unit || rankErrorSquared(squad,i,unit)<=RANK_SETTLED**2));
    // Let late riders reach their slots even when a Column finishes at the board edge.
    group.settlingRanks=isMounted(squad.type) && group.atGoal && state.columnTrace?.done && !group.crossings
      && members.some((unit,i)=>unit && rankErrorSquared(squad,i,unit)>MOUNTED_RANK_REST**2);
    if (group.formingCrowd && state.physicalAngle===undefined) rebalanceRanks(s,squad,members,state,troops[squad.type].radius);
    if (squad.formation==='loose' && !squad.slots) group.looseArea=looseBounds(squad);
    for (let i=0;i<members.length;i++) if (members[i]) membership.set(members[i].id,{group,i});
  }
  // Resolve the moving targets only once all anchors have advanced, even
  // when the sheltered squad was deployed before its circle.
  for (const group of groups) if (group.circleLeader) {
    const ring=group.circleLeader;
    const circle=ring.passageMoving ? centroid([...ring.passageTargets.values()]) : ring.squad;
    for (const [id,offset] of group.state.circleFollow.offsets) {
      group.passageTargets.set(id,{x:circle.x+offset.x,z:circle.z+offset.z});
    }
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
  function shootBow(u,target,stats,lift,speed=0) {
    const distance=Math.hypot(target.x-u.x,target.z-u.z);
    const falloff=isMounted(target.type) ? archerAccuracy.cavalryFalloffPerTile : archerAccuracy.falloffPerTile;
    const excess=distance-lift-archerAccuracy.guaranteedRange-(stats.accuracyRangeBonus??0);
    const penalty=distance>timeTolerance ? (stats.movingMissChance??0)*Math.min(1,speed/stats.speed) : 0;
    const missChance=Math.max(0,excess*falloff)+penalty;
    u.hit=stats.interval;
    if (target.hp>0 && fogOfWar(s)) u.revealedUntil=s.time+ATTACK_REVEAL_TIME;
    fireArrow(s,u.team,target.id??null,u.x,u.z,target.x,target.z,stats.attack,{
      height:stats.arrowHeight,missed:missChance>0 && Math.random()<missChance,qualified:!u.militia,source:u
    });
  }

  function aimMountedBow(u,target,stats,range) {
    const lift=target ? elevationRangeBonus(s,u,target) : 0;
    if (u.hit>mountedBowDrawTime+timeTolerance || roleStops(u) || !target
      || !withinRadius(u.x,u.z,target,Math.max(0,range+lift)+timeTolerance)) {
      delete u.bowDrawAt;
      return;
    }
    u.bowAim=Math.atan2(target.x-u.x,target.z-u.z);
    u.bowDrawAt??=s.time;
    if (u.hit<=timeTolerance && s.time+timeTolerance>=u.bowDrawAt+mountedBowDrawTime) {
      shootBow(u,target,stats,lift,mountedSpeed.get(u)??0);
      u.bowShotAt=s.time;
      delete u.bowDrawAt;
    }
  }

  // The order of one unit. Kept as its own function so the engine compiles the per-unit
  // work once instead of recompiling the loop inside this long function on every tick.
  function command(u) {
    const base=troopStats(u.type??'soldier',u.level);
    const member=membership.get(u.id), group=member?.group, squad=group?.squad;
    const ram=u.type==='batteringRam';
    const mountedBow=u.type==='horseArcher', bowman=hasBow(u.type);
    if (u.siegeAt!==undefined && advanceSiegeCycle(s,u,base,passive,strike,sound)) {
      u.hit=Math.max(0,u.hit-dt);
      if (group) group.fighting=true;
      return;
    }
    const freeMembers=squad && isCrowdFormation(squad.formation) && !squad.slots ? group.members.length : 0;
    if (!group?.merging && !group?.passageTargets && !group?.linkTarget && !group?.state.linkAttack && !group?.looseArea) {
      settleOrder(s,u,false,freeMembers,group?.state.returning);
    }
    const rallyFocus=u.order==='focus' ? rallyTargets.get(u.destination) : undefined;
    if ((u.order==='focus' && (passive || ram || !rallyFocus)) || (ram && group?.pursuit)) {
      if (mountedBow) delete u.bowDrawAt;
      return;
    }
    const pursuit=rallyFocus??group?.pursuit, focus=rallyFocus??group?.focus, join=group?.join;
    const holding=holdingArcher(u) && (!pursuit || group?.firingPosition) && !join;
    const search=roleSearchRange(u,holding ? base.holdRange : Math.max(6,base.range));
    const anchor=orderPosition(s,u,freeMembers,group?.state.returning);
    const nearby=neighbors(u,Math.max(6,search+(bowman ? elevationReachLimit(s,u) : 0),focus?.range??0));
    const local=squad && isLocal(squad)
      ? {stats:specializedTroopStats(u,base),following:group.state.contactSince.has(u.id)} : null;
    const defending=(group?.atPost || group?.state.returning || group?.linkWaiting) && !pursuit;
    const lane=group?.lanes?.get(u);
    const acquired=lane?.target??(passive || ram ? null : enemyNearby(s,u,search,nearby,anchor,local,focus,
      defending && !bowman && !isSiege(u.type) ? base.range : undefined)??nearestOpponent(u,group?.lineFight));
    // On a movement order the rider can use its bow without leaving its lane or rank.
    const followingOrder=mountedBow && !pursuit && (group?.linkTarget || group?.passageTargets
      || squad?.reforming || group?.state.manualMove || join || (anchor && !holding));
    const contact=focus?.ordered && !passive && !bowman && !isSiege(u.type)
      ? meleeContact(s,u,acquired??focus.point,nearby,local?.stats.range??base.range) : null;
    if (member && contact && isMounted(u.type)) member.blocker=contact.blocker;
    const foe=followingOrder || contact?.step ? null : contact?.blocker??acquired;
    const rigidAttack=focus?.battalion && formations[squad.formation].rigid;
    const waypoint=pursuit?.point??join?.center??group?.linkPoint??group?.linkTarget;
    const objective=group?.merging && !pursuit
      ? {x:u.x+(waypoint ? waypoint.x-group.center.x : 0),z:u.z+(waypoint ? waypoint.z-group.center.z : 0),reach:0}
      : waypoint ? {...waypoint,reach:0} : anchor??castleTarget(s,u);
    const wall=passive ? null : ram ? ramTarget(s,u,objective,base.range) : blockingWall(u,foe??objective,s.barricades);
    const target=wall??foe??objective;
    const hostileTarget=Boolean(wall || foe || target.castle!==undefined);
    const combat=!passive && hostileTarget;
    const distance=Math.hypot(target.x-u.x,target.z-u.z);
    // Height above the target lengthens an archer's reach and its accurate range alike.
    const lift=bowman && hostileTarget ? elevationRangeBonus(s,u,target) : 0;
    prepareRole(u,dt,combat && distance<=search+lift ? target : null,holding);
    const stats=specializedTroopStats(u,base);
    // Setup can complete this tick. Reuse its resolved rate for locomotion.
    if (member) member.turnRate=stats.turnRate;
    const bowRange=holding ? stats.holdRange : stats.range;
    const range=bowRange+lift;
    const reach=hostileTarget ? (foe && !wall ? contactReach(range,stats.radius+radiusOf(foe)) : range)
      : objective.reach+(freeMembers && u.order==='waiting' ? FREE_RALLY_MARGIN : 0);
    const indirect=bowman || u.type==='catapult';
    const inReach=combat && ram ? ramCanHit(s,u,target,reach)
      : distance<=reach+1e-7 && (combat && indirect || elevationPace(s.map,u,target)>0);
    if (rigidAttack ? combat && distance<=reach+timeTolerance : foe && local) group.state.contacts.add(u.id);
    const canMove=!holding && !group?.linkWaiting && !(defending && combat && !ram)
      && (!u.hold || pursuit || join) && !roleStops(u);
    if (pressureOrders && u.type==='soldier' && canMove && pursuit && !wall) {
      pressureOrders.set(u,{goal:foe??pursuit.point});
    }
    const troopSpeed=stats.speed*(squad ? formations[squad.formation].speed : 1);
    const linked=group?.linkTarget && !foe && !wall && !pursuit && !join && !group.fighting;
    const distanceLimit=Math.min(group?.pursuitLeft??Infinity,dt*Math.min(troopSpeed,linked ? group.linkLimit : Infinity));
    if (collective && member && u.type==='soldier') {
      member.pressureBudget=dt*troopSpeed;
      member.advanceBudget=distanceLimit;
      member.displaced=retreatHome(collective,u,member);
      if (member.displaced) (displacedSoldiers??=[]).push(u);
    }
    const waiting=u.order==='waiting' || u.order==='guard';
    u.hit=Math.max(0,u.hit-dt);
    if (mountedBow) {
      const aim=passive ? null : wall??acquired??(combat ? target : null);
      aimMountedBow(u,aim,stats,bowRange);
    }
    if (group && (foe || wall || (combat && inReach))) group.fighting=true;
    const ride=u.type==='cavalry' && sorties?.rides.get(group?.state)?.get(u);
    if (ride && rideOn(s,dt,u,ride,member,moves,troopSpeed,nearby)) return;
    if (u.planting && !(combat && inReach)) {
      // Outside combat the Circle already restores its radial guard in updateSquads.
      const guard=squad?.formation==='circle' ? undefined : pikeGuardHeading(u);
      if (guard!==undefined && guard!==u.heading) moves.set(u,{x:u.x,z:u.z,heading:guard});
      return;
    }
    if (contact?.step && canMove && !wall) {
      const bearing=Math.atan2(contact.step.x-u.x,contact.step.z-u.z);
      if (isMounted(u.type) && !mountedSpeed.get(u) && mountedHeadingError(bearing,u.heading)) faceTroop(u,bearing,moves);
      else moveTroop(s,u,contact.step,0,distanceLimit,moves);
      return;
    }
    const assault=canMove && pursuit && !wall && !group?.state.linkAttack && squad?.posture==='assault'
      && u.type==='soldier' && foe?.type==='soldier' && foe.hp>0;
    if (assault && distance<=2*rankStep(stats.radius)+stats.radius && distanceLimit>0 && (!inReach || u.hit>0)) {
      const opening=assaultOpening(s,u,foe,nearby,stats,collective);
      if (opening) {
        const heading=Math.atan2(opening.x-u.x,opening.z-u.z);
        if (!facingThreat(u,heading,stats)) {
          moves.set(u,{x:u.x,z:u.z,heading});
          return;
        }
        member.flanking=true;
        moveTroop(s,u,opening,0,distanceLimit,moves);
        return;
      }
    }
    const passageTarget=group?.passageTargets?.get(u.id);
    if (passageTarget && !foe && !wall && !(combat && inReach)) {
      const recovering=group.passageTargets===group.state.passageRecovery;
      if (!roleStops(u) && (!recovering || clearTerrain(s,passageTarget,stats.radius))) {
        const pace=group.circleLeader?.passageMoving ? group.circleLeader.speed : group.rigid && group.speed;
        const speed=pace ? Math.min(distanceLimit,dt*pace) : distanceLimit;
        moveTroop(s,u,passageTarget,0,speed,moves);
      }
      return;
    }
    const returning=group?.state.reliefReturns?.get(u.id);
    const relief=group?.state.relief, gap=returning??relief?.assigned.get(u.id);
    const clearance=relief?.clearance?.get(u.id);
    if ((gap || clearance) && !group.passageTargets && !group.crossings && !foe && !wall && !(combat && inReach) && !roleStops(u)) {
      if (gap) {
        if (gap.waiting && !returning) return;
        const step=reliefApproach(s,squad,u,member.i,gap,nearby,returning,relief);
        if (step) {
          member.relieving=true;
          moveTroop(s,u,step,0,distanceLimit,moves);
        }
        return;
      }
      if (relief.assigned.get(clearance.id)===clearance.gap && passageFits(s,u,clearance,stats.radius)
        && !nearby.some(other=>other!==u && other.hp>0 && pathsCollide(u,clearance,other,other))) {
        moveTroop(s,u,clearance,0,distanceLimit,moves);
        return;
      }
      relief.clearance.delete(u.id);
    }
    // Hold a displaced rank while its file is under pressure. An order,
    // a relief assignment or a role constraint already released its home.
    if (member?.displaced && !pursuit && !foe && !wall && !(combat && inReach)) return;
    const crowd=freeMembers>0 && !foe && !wall && !join && !group.merging && !group.rigid
      && !group.fighting && !squad.engaged && !(combat && inReach) && !roleStops(u) ? group : undefined;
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
        return;
      }
      if (home) {
        // A resting crowd returns to its area with loose spacing, using the same steering as a march.
        if (group.looseArea) {
          state.looseHome??=home;
          moveTroop(s,u,u,Infinity,distanceLimit,moves,crowd,nearby);
        } else moveTroop(s,u,home,spread,distanceLimit,moves,crowd,nearby);
        return;
      }
    }
    if (group?.merging && !waypoint && !foe && !wall) return;
    if (crowd?.looseArea && !hostileTarget && !pursuit && !group.linkTarget && anchor && canMove && !waiting) {
      const dx=anchor.x-group.center.x, dz=anchor.z-group.center.z;
      const point={x:u.x+dx,z:u.z+dz};
      moveTroop(s,u,clearTerrain(s,point,stats.radius) ? point : anchor,0,distanceLimit,moves,crowd,nearby);
      return;
    }
    if (crowd?.looseArea && !hostileTarget && !pursuit && !group.linkTarget && (waiting || u.hold)) {
      group.state.looseHome??=group.center;
      moveTroop(s,u,u,Infinity,distanceLimit,moves,crowd,nearby);
      return;
    }
    if (linked && freeMembers && canMove) {
      const pointOnCourse=group.linkPoint??group.linkTarget;
      const dx=pointOnCourse.x-group.center.x, dz=pointOnCourse.z-group.center.z;
      const target={x:u.x+dx,z:u.z+dz};
      const crowdRadius=linkCrowdRadius(freeMembers,stats.radius);
      const spread=finalMountedRally(group,group.state.linkMove) ? Math.min(crowdRadius,anchor?.reach??crowdRadius) : crowdRadius;
      const gathering=group.looseArea ? Math.hypot(...looseOffset(u,group,group.center))>.6
        : !withinRadius(u.x,u.z,group.center,spread);
      const point=!gathering && clearTerrain(s,target,stats.radius) ? target : group.linkTarget;
      moveTroop(s,u,point,gathering ? spread*.85 : 0,Math.min(distanceLimit,dt*group.linkPace),moves,crowd,nearby,!group.looseArea);
      return;
    }
    if (squad?.slots && !group.converging && ((!foe && !wall) || rigidAttack)
      && !(combat && inReach) && !roleStops(u)) {
      if (squad.reforming && group.interrupted && !pursuit) return;
      if (squad.reforming || group.crossings || (squad.formation==='circle' && u.hold)
        || ((!u.hold || pursuit || join) && !group.atCastle)) {
        const [x,z]=orderedSlot(squad,member.i);
        const offset=group.weaveOffsets?.get(u.id);
        const slot=clampToBattlefield(s.map,x+(offset?.x??0),z+(offset?.z??0),movementMargin(s.map,stats.radius));
        const steering=group.localCrossing || (isMounted(u.type) && group.crossings && !inRank(squad,member.i,u))
          || (group.formingCrowd && !withinRadius(u.x,u.z,slot,.18));
        if (isMounted(u.type)) {
          const restingReform=group.aligningRanks;
          const settledColumn=group.atGoal && group.state.columnTrace?.done && !group.crossings;
          if ((restingReform || settledColumn) && withinRadius(u.x,u.z,slot,restingReform ? RANK_SETTLED : MOUNTED_RANK_REST)) {
            faceTroop(u,rankHeading(squad),moves);
            return;
          }
        }
        const previous=group.previousRanks;
        const sameRank=previous && previous.slots===squad.slots && previous.trace===group.state.columnTrace
          && previous.ids[member.i]===u.id;
        const lastSlot=sameRank && previous.positions[member.i];
        const slotSpeed=lastSlot ? Math.hypot(x-lastSlot[0],z-lastSlot[1])/dt : group.anchorSpeed??0;
        const restingRank=waiting && !group.manualMoveAtStart && (!group.previousAnchor
          || withinRadius(squad.x,squad.z,group.previousAnchor,timeTolerance));
        const staticRank=isMounted(u.type) && (squad.formation==='line' || squad.formation==='skein') && slotSpeed===0
          && (squad.reforming || restingRank) && !steering && !group.crossings && !linked
          && !pursuit && !join && !group.fighting && !remainingRallyRoute(s,u);
        // A settled rank keeping its ordered heading uses the same tolerance as the completed pivot.
        const keepTurn=restingRank && group.state.keepHeading && u.order==='waiting' && u.rallyX!==undefined;
        const rankReach=staticRank ? (squad.reforming ? RANK_SETTLED-timeTolerance
          : keepTurn ? RANK_SETTLED : MOUNTED_RANK_REST) : 0;
        moveTroop(s,u,slot,rankReach,distanceLimit,moves,steering ? group : undefined,nearby);
        if (isMounted(u.type) && moves.has(u)) moves.get(u).targetSpeed=slotSpeed;
        return;
      }
    }
    if (combat && inReach) {
      if (group?.state.reaction) group.state.reaction.progressAt=s.time;
      if (mountedBow) {
        const evade=canMove && (!waiting || pursuit) && !wall ? roleMoveTarget(u,foe,range,stats.skirmishSpacing) : null;
        if (evade) {
          const point=clampToBattlefield(s.map,evade.x,evade.z,movementMargin(s.map,stats.radius));
          moveTroop(s,u,point,0,distanceLimit,moves);
        }
        return;
      }
      if (distance>timeTolerance) {
        const bearing=Math.atan2(target.x-u.x,target.z-u.z);
        const melee=!bowman && !isSiege(u.type);
        const ready=!melee || facingThreat(u,bearing,stats);
        if (melee && !isMounted(u.type)) {
          if (bearing!==u.heading) moves.set(u,{x:u.x,z:u.z,heading:bearing});
        } else faceTroop(u,bearing,moves);
        if (!ready) return;
      }
      if (pressureOrders?.has(u)) pressureOrders.get(u).contact=foe;
      const maneuver=canMove && !waiting && !wall && !rigidAttack ? roleMoveTarget(u,foe,range) : null;
      if (maneuver) moveTroop(s,u,maneuver,maneuver.reach,distanceLimit,moves);
      else if (bowman && u.hit===0 && roleCanAttack(u)) shootBow(u,target,stats,lift);
      else if (u.hit===0 && roleCanAttack(u)) {
        u.hit=stats.interval;
        if (foe && !wall && fogOfWar(s)) u.revealedUntil=s.time+ATTACK_REVEAL_TIME;
        if (isSiege(u.type)) {
          startSiegeCycle(s,u,target);
        } else {
          const bonus=u.type==='cavalry' && foe?.type==='archer' && !wall ? stats.archerBonus : 0;
          strike(target.id??null,1-u.team,stats.attack+bonus,!u.militia,true);
          sound(u.type==='cavalry' ? 'mounted' : 'melee',target.x,target.z,wall ? 'wood' : foe ? armorSound(foe) : 'stone');
          if (foe && !wall) {
            if (pikeHit(u,foe,(id,enemy,amount)=>strike(id,enemy,amount,!u.militia,true))) piked.add(foe);
            const action=group?.state.charge, rider=action?.riders.get(u.id);
            if (rider?.armed && !rider.spent && rallySquadKey(foe)===action.key
              && Math.cos(angleDifference(Math.atan2(foe.x-u.x,foe.z-u.z),u.heading))>.65)
              impacts.push({u,foe,nearby,action,rider});
          }
        }
      }
    } else if (canMove && !inReach) {
      if (!focus && waiting && anchor && combat && !withinRadius(target.x,target.z,anchor,anchor.reach+.65)) return;
      if (group?.lineFight && foe && !wall) {
        const step=lineApproach(s,u,foe,reach,nearby,group,member.i);
        // The pursuit budget limits the common advance. A local step around
        // a body still uses the soldier's usual speed, terrain and collision rules.
        if (step) moveTroop(s,u,step,0,dt*troopSpeed,moves);
        return;
      }
      if (lane && target===lane.target && distance>4) {
        // Open out early enough to meet the front squarely.
        const lead=Math.min(distance-1,4);
        moveTroop(s,u,{x:target.x-lane.x*lead,z:target.z-lane.z*lead},0,distanceLimit,moves);
        return;
      }
      if (collective && pressureOrders.has(u)) pressureOrders.get(u).direct=true;
      moveTroop(s,u,target,reach,distanceLimit,moves,crowd,nearby,true);
      // Unlike lineApproach, a direct pursuit has no shoulder test. Wait
      // behind a file already in contact. On approach the whole front
      // still needs to close on a shared target.
      if (assault) {
        const step=moves.get(u);
        if (step) {
          let engaged=false, blocked=false;
          for (const other of nearby) {
            if (other===u || other.squad!==u.squad || other.hp<=0) continue;
            engaged ||= withinRadius(other.x,other.z,foe,reach+timeTolerance);
            blocked ||= pathsCollide(u,step,other,other);
            if (engaged && blocked) {
              moves.delete(u);
              break;
            }
          }
        }
      }
    } else if (crowd && canMove && waiting && anchor && !remainingRallyRoute(s,u)) {
      moveTroop(s,u,anchor,anchor.reach,distanceLimit,moves,group,nearby);
    }
  }
  for (const u of s.units) command(u);
  if (collective) collective.frame=measurePressure(s,dt,collective,pressureOrders,neighbors,passive);
  // Resolve the charge part of the same melee blow once every pike has had
  // the opportunity to interrupt it, independent of unit iteration order.
  for (const {u,foe,nearby,action,rider} of impacts) {
    if (piked.has(u) || u.stagger>0) continue;
    rider.spent=true;
    action.closeAt??=s.time+impactWindow;
    membership.get(u.id).group.squad.chargePhase='melee';
    strike(foe.id,foe.team,4,true,true);
    if (sorties) breakRank(s,dt,sorties,u,foe,nearby,membership,moves);
    if (u.role==='heavy') heavyChargeHit(foe,nearby,(id,enemy,amount)=>strike(id,enemy,amount,true,true));
  }
  for (const unit of piked) {
    // Apply after both commands so prepareRole cannot age a fresh stun.
    unit.stagger=Math.max(unit.stagger??0,PIKE_STAGGER);
    if (unit.type==='horseArcher') delete unit.bowDrawAt;
    const rider=membership.get(unit.id)?.group.state.charge?.riders.get(unit.id);
    if (rider) { rider.spent=true; rider.armed=false; }
  }
  if (sorties?.scattered.size) pushAside(s,dt,sorties,moves,membership);
  const paths=5*dt>Math.min(cavalry.radius,horseArcher.radius) ? new Map() : undefined;
  for (const u of s.units) if (isMounted(u.type)) {
    if (roleStops(u)) {
      interruptMomentum(u,membership);
      moves.delete(u);
      continue;
    }
    const intent=moves.get(u), speed=mountedSpeed.get(u)??0;
    if (!intent && !speed) continue;
    const goal=intent??{bearing:u.heading,remaining:speed*speed/20,budget:0};
    const member=membership.get(u.id);
    goal.turnRate=member?.turnRate??unitStats(u).turnRate;
    const path=paths && [];
    if (path) paths.set(u,path);
    // Braking can carry a rider past the contact even during a short tick.
    const blocker=member?.blocker;
    const fits=(from,to)=>passageFits(s,from,to,radiusOf(u)) && (!blocker
      || !pathsCollide(from,to,blocker,blocker,radiusOf(u)+radiusOf(blocker)));
    moves.set(u,mountedStep(u,speed,goal,dt,fits,path));
  }
  const files=collective && proposeCollective(s,dt,collective,unitsById,pressureOrders,moves,neighbors,membership,displacedSoldiers);
  const blockedRanks=stopBlockedRanks(moves,neighbors,membership,dt);
  for (const group of groups) if (blockedRanks.has(group.circleLeader)) blockedRanks.add(group);
  if (paths) sweepContacts(s.units,dt,paths,moves,neighbors,membership,blockedRanks);
  if (files) checkCollective(files,moves,blockedRanks);
  let shieldDrift=0;
  for (const [unit,position] of moves) {
    const accepted=!(unit.stagger>0) && !blockedRanks.has(membership.get(unit.id)?.group);
    if (isMounted(unit.type)) {
      position.accepted=accepted;
      position.dx=accepted ? position.x-unit.x : 0;
      position.dz=accepted ? position.z-unit.z : 0;
      position.startHeading=unit.heading;
      if (!accepted) interruptMomentum(unit,membership);
    }
    if (accepted) {
      // The grid still indexes the start of the step. Include shields that crossed a cell boundary.
      if (s.arrows.length && carriesShield(unit)) {
        shieldDrift=Math.max(shieldDrift,Math.abs(position.x-unit.x),Math.abs(position.z-unit.z));
      }
      unit.x=position.x;
      unit.z=position.z;
      if (!isMounted(unit.type)) {
        const member=membership.get(unit.id), group=member?.group;
        // A marching Circle already faces outward. Keep that pose until the
        // final positions are known, including the last step before rest.
        if (unit.type==='soldier' && (unit.planting || !group || group.fighting)) {
          unit.heading=infantryHeading(unit,position.heading,dt,member?.turnRate);
        }
        else if (group?.squad.formation!=='circle') unit.heading=position.heading;
      }
    }
  }
  for (let index=firstNewArrow;index<s.arrows.length;index++) {
    const arrow=s.arrows[index];
    sound('arrowRelease',arrow.x,arrow.z);
  }
  const impactNeighbors=(point,range)=>neighbors(point,range+shieldDrift);
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time+timeTolerance<arrow.end) return true;
    let material='earth';
    // Castle volleys have no troop source. A field archer's shot keeps its source after death.
    if (!arrow.missed && arrow.source!==undefined && unitsById.get(arrow.target)?.type==='batteringRam') {
      sound('arrowLanding',arrow.toX,arrow.toZ,'metal');
      return false;
    }
    if (!arrow.missed) {
      const unit=unitsById.get(arrow.target);
      const defender=unit && shieldTarget(arrow,unit,impactNeighbors);
      const target=defender?.id??arrow.target;
      if (defender) material=armorSound(defender);
      else if (target===null) material='stone';
      else if (s.barricades.some(wall=>wall.id===target)) material='wood';
      const source=arrow.source===undefined ? undefined : {id:arrow.source,squad:arrow.sourceSquad,team:arrow.team};
      strike(target,1-arrow.team,arrow.damage,arrow.qualified!==false,false,source);
    }
    sound('arrowLanding',arrow.toX,arrow.toZ,material);
    return false;
  });
  for (let index=firstNewStone;index<s.stones?.length;index++) {
    const stone=s.stones[index];
    sound('stoneRelease',stone.x,stone.z);
  }
  if (s.stones?.length) s.stones=s.stones.filter(stone=>{
    if (s.time+timeTolerance<stone.end) return true;
    if (!stone.resolved) {
      stone.resolved=true;
      const {x,z}=stonePosition(stone,stone.end), enemy=1-stone.team;
      sound('stoneLanding',x,z);
      const source={id:stone.source,squad:stone.sourceSquad,team:stone.team};
      const blast={x,z};
      const hits=(px,pz)=>withinRadius(px,pz,blast,stone.impactRadius);
      for (const unit of s.units) {
        if (unit.team===enemy && hits(unit.x,unit.z)) strike(unit.id,enemy,stone.damage,true,false,source);
      }
      for (const wall of s.barricades) {
        if (wall.team===enemy && hits(clamp(x,wall.x-wall.halfWidth,wall.x+wall.halfWidth),
          clamp(z,wall.z-wall.halfDepth,wall.z+wall.halfDepth))) strike(wall.id,enemy,stone.damage,true,false,source);
      }
      const castle=castleTarget(s,{x,z,team:stone.team});
      if (hits(castle.x,castle.z)) strike(null,enemy,stone.damage,true,false,source);
    }
    return s.time<stone.end+stoneImpactDuration;
  });
  // Guests render behind the host. Carry recent contacts through the ordinary snapshots.
  if (sounds || s.combatSounds) {
    const history=(s.combatSounds??[]).filter(batch=>s.time-batch.time<.5);
    if (sounds) history.push({time:s.time,events:[...sounds.values()]});
    if (history.length) s.combatSounds=history;
    else delete s.combatSounds;
  }
  const dealt=[0,0];
  for (const u of s.units) {
    const impact=damage.get(u.id);
    if (!impact) continue;
    const {resistance}=troopStats(u.type??'soldier',u.level);
    const loss=Math.min(u.hp,impact.total*(1-resistance));
    u.hp-=loss;
    if (s.phase==='battle' && loss>0 && u.hp===0) s.recruitPoints[1-u.team]+=KILL_REWARD;
    const member=membership.get(u.id);
    if (member && loss>0) {
      const {group}=member, {state}=group;
      group.hurt=true;
      if (impact.source && group.atPost && group.squad.posture!=='hold' && !state.manualMove && !group.pursuit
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
  separateUnits(s,membership);
  if (files) resolveCollective(s,collective,files);
  for (const unit of s.units) {
    const member=membership.get(unit.id);
    if (isMounted(unit.type)) {
      const move=moves.get(unit);
      if (move?.accepted) {
        // Project only the correction opposing the accepted chord onto its arc.
        const chordSquared=move.dx*move.dx+move.dz*move.dz;
        const correctionX=unit.x-move.x, correctionZ=unit.z-move.z;
        const retained=chordSquared>1e-16
          ? clamp(1+(correctionX*move.dx+correctionZ*move.dz)/chordSquared,0,1) : 0;
        move.retainedSpeed=move.speed*retained;
        move.retainedTravel=move.travelled*retained;
        if (move.pivot || move.retainedTravel>0) {
          const pivoted=move.startHeading+move.pivot;
          unit.heading=angleDifference(pivoted+retained*angleDifference(move.heading,pivoted),0);
        }
        mountedSpeed.set(unit,move.retainedSpeed);
        if (member?.group.state.charge) recordChargeMotion(s,member.group,unit,move);
      }
    }
    if (!member?.group.merging && !member?.group.passageTargets && !member?.group.linkTarget
      && !member?.group.state.linkAttack && !member?.group.looseArea) {
      const group=member?.group;
      const freeMembers=group?.squad.formation==='free' ? group.members.length : 0;
      settleOrder(s,unit,group?.atGoal && inRank(group.squad,member.i,unit),freeMembers,group?.state.returning);
    }
  }
  if (groups.length) updateSquads(s,groups,dt);
  // Waiting ranks must rest at their accepted position, not march back
  // to the entry point when the Circle stops.
  for (const {circleLeader,squad,members} of groups) if (circleLeader) {
    for (const unit of members) if (unit?.order==='waiting' && unit.rallyX!==undefined) {
      unit.rallyX=squad.x;
      unit.rallyZ=squad.z;
    }
  }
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
  for (const {squad,state,members} of groups) {
    if (state.rearmAt!==undefined) {
      if (squad.engaged || state.returning) state.rearmAt=s.time+REACTION_QUIET_TIME;
      else if (s.time>=state.rearmAt) delete state.rearmAt;
    }
    if ((!state.arriving && !state.returning) || state.attack || state.linkAttack || state.linkMove || state.manualMove
      || !members.every(u=>!u || u.hp<=0 || onGuard(u))) continue;
    if (!state.returning) defendAt(squad,squad);
    delete state.arriving;
    delete state.returning;
  }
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
      if (s.phase==='battle') s.recruitPoints[team]+=TOWER_CAPTURE_REWARD;
      tower.capturing=null;
      tower.progress=0;
      tower.contested=false;
    }
  }
}

function advance(s,time) {
  const dt=time-s.time;
  if (dt<=0) return;
  advanceWeather(s,time);
  s.time=time;
  for (const team of [0,1]) s.recruitPoints[team]+=dt*RECRUIT_RATE;
  fight(s,dt);
  if (towersUnlocked(s)) {
    const captureTime=Math.max(0,Math.min(dt,time-TOWER_UNLOCK_TIME));
    updateTowers(s,captureTime);
  }
}

function startBattle(s) {
  s.phase='battle';
  s.phaseEndsAt=s.matchTime+BATTLE_DURATION;
  s.preparationReady=[false,false];
  for (const unit of s.units) delete unit.staged;
  for (const squad of s.squads) delete squad.stagingZone;
}

export function setPreparationReady(s,team,ready) {
  if (!isPreparation(s) || s.winner!==null || !validTeam(team) || typeof ready!=='boolean') return false;
  s.preparationReady[team]=ready;
  if (s.preparationReady.every(Boolean)) startBattle(s);
  return true;
}

function stepPhases(s,dt) {
  const end=s.matchTime+dt;
  while (s.winner===null && s.matchTime<end) {
    const time=end+timeTolerance>=s.phaseEndsAt ? s.phaseEndsAt : end;
    const elapsed=time-s.matchTime;
    s.matchTime=time;
    if (s.phase==='battle') {
      for (const tower of s.towers) {
        if (tower.owner!==null) s.recruitPoints[tower.owner]+=elapsed*TOWER_INCOME_RATE;
      }
      // Projectiles, movement and combat cooldowns share the simulation clock.
      const battleTime=s.time+elapsed;
      advanceWeather(s,battleTime);
      s.time=battleTime;
      fight(s,elapsed);
      if (towersUnlocked(s) && s.winner===null) {
        const captureTime=Math.max(0,Math.min(elapsed,time-TOWER_UNLOCK_TIME));
        updateTowers(s,captureTime);
      }
    }
    if (time!==s.phaseEndsAt || s.winner!==null) return;
    if (isPreparation(s)) {
      startBattle(s);
    } else {
      s.phase='preparation';
      s.phaseEndsAt+=PREPARATION_DURATION;
    }
  }
}

export function step(s,dt) {
  if (s.winner!==null || !Number.isFinite(dt) || dt<=0) return;
  if (s.phase) return stepPhases(s,dt);
  const end=s.time+dt;
  while (s.winner===null && s.nextWaveAt<=end+timeTolerance) {
    advance(s,s.nextWaveAt);
    if (s.winner!==null) return;
    spawnWave(s);
    s.nextWaveAt+=WAVE_INTERVAL;
  }
  advance(s,end);
}
