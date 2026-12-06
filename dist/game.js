import {
  barricadePreview as previewBarricade, placeBarricade as buildBarricade,
  buildRoleIndex, escortSpeed, prepareRole, roleCanAttack, roleHit, roleMoveTarget,
  roleSearchRange, roleStops, roleTarget, shieldTarget, specializedTraining,
  specializedTroopStats, towerCaptureRate
} from './specializations.js?v=strategy1';

export {chooseSpecialization, orderEscort, setPikes} from './specializations.js?v=strategy1';

export const W = 64, H = 120, CASTLE_Z = H/2-4;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const DEPLOY_LINE = H/6;
export const LANE_EDGE = W/6;
export const WAVE_INTERVAL = 10, WAVE_SIZE = 6;
export const TOWER_CAPTURE_TIME = 5, TOWER_COOLDOWN = 20;
export const soldier = {hp:20, attack:4, speed:2.1, range:1.05, interval:.85, training:15, batch:4, radius:.52};
export const archer = {hp:12, attack:3, speed:1.9, range:10, holdRange:16, interval:1.2, training:18, batch:2, radius:.50};
export const cavalry = {hp:26, attack:4, archerBonus:2, speed:4.2, range:1.35, interval:.9, training:23, batch:1, radius:.74};
export const troops = {soldier, archer, cavalry};

const castleHalfWidth = CASTLE_WIDTH/2, castleHalfDepth = CASTLE_DEPTH/2;
const castleCenters = [CASTLE_Z,-CASTLE_Z];
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const radiusOf = unit => troops[unit.type??'soldier'].radius;
const validTeam = team => team===0 || team===1;
const validType = type => typeof type==='string' && Object.hasOwn(troops,type);
const timeTolerance = 1e-8;
const towerLocations = [
  {id:'west',x:-22,z:0,radius:5,spawnRadius:6},
  {id:'east',x:22,z:0,radius:5,spawnRadius:6}
];
const barricadeField = {halfWidth:W/2,halfDepth:H/2,castleCenters,castleHalfWidth,castleHalfDepth,radiusOf};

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
  const s = {
    time:0, nextWaveAt:WAVE_INTERVAL,
    hp:[CASTLE_HP,CASTLE_HP], upgradeCharge:[BASE_UPGRADE_DAMAGE,BASE_UPGRADE_DAMAGE],
    castleReady:[0,0], villages:[village(),village()],
    towers:towerLocations.map(tower=>({...tower,owner:null,capturing:null,progress:0,readyAt:0,contested:false})),
    rallies:castleCenters.map(z=>({x:0,z:z*.68})),
    units:[], arrows:[], barricades:[], serial:0, winner:null
  };
  spawnWave(s);
  return s;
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
  if (s.winner!==null || !validTeam(team) || !validType(type)) return false;
  const house=s.villages[team][type];
  const cost=upgradeCost(upgradesRemaining(s,team));
  if (house.level>=MAX_LEVEL || cost===0 || s.upgradeCharge[team]<cost) return false;
  const oldTraining=house.level>0 ? trainingTime(type,house) : null;
  house.level++;
  if (oldTraining) house.progress*=trainingTime(type,house)/oldTraining;
  s.upgradeCharge[team]=0;
  return true;
}
export function trainingTime(type,house) {
  return specializedTraining(type,house.specialization,troopStats(type,house.level).training);
}
export function rushTrainingPreview(s,team,type) {
  if (s.winner!==null || !validTeam(team) || !validType(type)) return null;
  const house=s.villages[team][type];
  const remainingUpgrades=upgradesRemaining(s,team), cost=upgradeCost(remainingUpgrades);
  if (!house.level || !cost || house.progress<=0 || s.upgradeCharge[team]<cost) return null;
  return {count:squadSize(type,house.level),secondsSaved:trainingTime(type,house)-house.progress,cost,remainingUpgrades};
}
export function rushTraining(s,team,type) {
  const rush=rushTrainingPreview(s,team,type);
  if (!rush) return false;
  const house=s.villages[team][type];
  house.stock.push({count:rush.count,trainedAt:s.time});
  house.progress=0;
  s.upgradeCharge[team]=0;
  return true;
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
export function towerContested(s,tower) {
  if (tower.owner!==null) {
    return s.units.some(u=>u.hp>0 && u.team!==tower.owner && withinRadius(u.x,u.z,tower,tower.radius));
  }
  return s.units.some(u=>u.hp>0 && u.team===0 && withinRadius(u.x,u.z,tower,tower.radius))
    && s.units.some(u=>u.hp>0 && u.team===1 && withinRadius(u.x,u.z,tower,tower.radius));
}
function clearPlacement(s,x,z,radius) {
  return !insideCastle(x,z,radius)
    && !s.barricades.some(b=>insideBarricade(x,z,radius,b))
    && !s.units.some(u=>overlapsUnit(x,z,radius,u));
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
  if (s.winner!==null || !validTeam(team) || !validType(type)
    || !Number.isFinite(x) || !Number.isFinite(z) || !options || typeof options!=='object') return null;
  const {rally=false,spawn='home',engineer=false}=options;
  const {destination=spawn==='home' && !hold ? laneDestination(x) : 'castle'}=options;
  if (!validDestination(s,destination) || typeof rally!=='boolean'
    || typeof engineer!=='boolean' || (engineer && type!=='soldier')) return null;
  const house=s.villages[team][type], available=squadCount(house.stock[0]);
  if (!house.level || !available) return null;
  const tower=spawn==='home' ? null : towerById(s,spawn);
  if (spawn==='home') {
    if (!openGround(team,x,z)) return null;
  } else if (!tower || tower.owner!==team || tower.readyAt>s.time+timeTolerance
    || towerContested(s,tower) || !withinRadius(x,z,tower,tower.spawnRadius)) return null;

  const count=engineer===true ? 3 : available;
  const {radius}=troops[type], spacing=2*radius+.12, side=team===0?1:-1;
  const cols=Math.ceil(Math.sqrt(count)), rows=Math.ceil(count/cols);
  const colMargin=(cols-1)*spacing/2, rowMargin=(rows-1)*spacing/2;
  const cx=tower ? x : clamp(x,-W/2+radius+colMargin,W/2-radius-colMargin);
  const cz=tower ? z : clamp(Math.abs(z),DEPLOY_LINE+radius+rowMargin,H/2-radius-rowMargin)*side;
  const positions=[];
  function tryPlace(px,pz) {
    if (positions.length===count || Math.abs(px)>W/2-radius || Math.abs(pz)>H/2-radius) return;
    if (tower ? !withinRadius(px,pz,tower,tower.spawnRadius-radius) : pz*side<DEPLOY_LINE+radius) return;
    if (!clearPlacement(s,px,pz,radius) || positions.some(u=>overlapsUnit(px,pz,radius,u))) return;
    positions.push({x:px,z:pz,type});
  }
  for (let i=0;i<count;i++) {
    const row=Math.floor(i/cols), rowSize=Math.min(cols,count-row*cols);
    tryPlace(cx+(i%cols-(rowSize-1)/2)*spacing,cz+(row-(rows-1)/2)*spacing*side);
  }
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
  const route=[{x:cx,z:cz}];
  const target=towerById(s,destination);
  if (rally===true) route.push({...s.rallies[team]});
  else if (target) route.push({x:target.x,z:target.z});
  else if (type!=='archer' || hold!==true) route.push({x:clamp(cx,-castleHalfWidth,castleHalfWidth),z:castleCenters[1-team]});
  return {positions,route,destination};
}
export function deploy(s,team,x,z,type='soldier',hold=false,options={}) {
  const preview=deploymentPreview(s,team,x,z,type,hold,options);
  if (!preview) return false;
  const {rally=false,spawn='home',engineer=false}=options;
  const {destination}=preview;
  const house=s.villages[team][type], squad=++s.serial;
  const holding=type==='archer' && hold===true && rally!==true && destination==='castle';
  const role=engineer===true ? 'engineer' : house.specialization;
  house.stock.shift();
  if (spawn!=='home') towerById(s,spawn).readyAt=s.time+TOWER_COOLDOWN;
  for (const position of preview.positions) {
    const unit={
      id:++s.serial,squad,type,level:house.level,team,x:position.x,z:position.z,
      hp:troops[type].hp,hit:0,heading:team?0:Math.PI,hold:holding
    };
    if (role) unit.role=role;
    if (role==='engineer') unit.engineerReady=true;
    giveOrder(unit,destination,rally===true);
    s.units.push(unit);
  }
  return true;
}
function giveOrder(unit,destination,rally=false) {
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
export function rallyGoal(s,team,x,z) {
  if (!validTeam(team) || !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x)>W/2 || Math.abs(z)>H/2) return null;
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
export function redirect(s,team,unitId,x,z,squad,wave) {
  if (s.winner!==null || !validTeam(team) || !Number.isSafeInteger(unitId)) return false;
  const goal=rallyGoal(s,team,x,z);
  if (!goal) return false;
  const picked=s.units.find(unit=>unit.team===team && unit.hp>0 && unit.id===unitId)
    ?? {id:unitId,team,squad:Number.isSafeInteger(squad) ? squad : undefined,militia:Number.isFinite(wave),wave};
  const troops=s.units.filter(unit=>unit.hp>0 && sameTroopGroup(unit,picked));
  for (const troop of troops) {
    giveOrder(troop,goal.destination,goal.destination==='point');
    troop.hold=false;
    delete troop.escort;
    if (troop.planting) {
      troop.planting=false;
      troop.planted=false;
    }
    if (troop.setup) troop.setup=0;
    if (goal.destination==='point') {
      troop.rallyX=goal.x;
      troop.rallyZ=goal.z;
    }
  }
  return troops.length>0;
}
export function setRally(s,team,x,z) {
  if (s.winner!==null || !openGround(team,x,z) || s.barricades.some(b=>insideBarricade(x,z,0,b))) return false;
  s.rallies[team]={x,z};
  for (const unit of s.units) {
    if (unit.team===team && unit.order==='waiting' && unit.rallyX===undefined) giveOrder(unit,unit.destination,true);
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

function rectangleDetour(unit,x,z,minX,maxX,minZ,maxZ) {
  if (Math.min(unit.z,z)>=maxZ || Math.max(unit.z,z)<=minZ
    || Math.min(unit.x,x)>=maxX || Math.max(unit.x,x)<=minX) return null;
  if (!crossesRectangle(unit.x,unit.z,x,z,minX,maxX,minZ,maxZ)) return null;
  const corners=[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]];
  let waypoint=null, shortest=Infinity;
  for (const [entryX,entryZ] of corners) {
    const approach=Math.hypot(entryX-unit.x,entryZ-unit.z);
    if (approach<timeTolerance || crossesRectangle(unit.x,unit.z,entryX,entryZ,minX,maxX,minZ,maxZ)) continue;
    for (const [exitX,exitZ] of corners) {
      if (crossesRectangle(exitX,exitZ,x,z,minX,maxX,minZ,maxZ)) continue;
      const around=Math.abs(exitX-entryX)+Math.abs(exitZ-entryZ);
      const length=approach+around+Math.hypot(x-exitX,z-exitZ);
      if (length<shortest) {
        waypoint=[entryX,entryZ];
        shortest=length;
      }
    }
  }
  return waypoint;
}

function obstacleDetour(unit,x,z,targetCastle,targetWall,barricades) {
  const radius=radiusOf(unit);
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
    if (team!==targetCastle) consider(rectangleDetour(unit,x,z,-halfWidth,halfWidth,center-halfDepth,center+halfDepth));
  }
  for (const wall of barricades) {
    if (wall===targetWall) continue;
    consider(rectangleDetour(unit,x,z,
      wall.x-wall.halfWidth-radius,wall.x+wall.halfWidth+radius,
      wall.z-wall.halfDepth-radius,wall.z+wall.halfDepth+radius));
  }
  return nearest;
}

function separateUnits(units,barricades) {
  for (const unit of units) keepOnGround(unit,barricades);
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
          // A squad shares the space around its rally point as the back ranks arrive.
          const assembling=unit.rallyX!==undefined && unit.rallyX===other.rallyX && unit.rallyZ===other.rallyZ
            && sameTroopGroup(unit,other);
          const holding=stationary(unit), otherHolding=stationary(other);
          const share=assembling || holding===otherHolding ? .5 : holding ? 0 : 1;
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
    for (const unit of units) keepOnGround(unit,barricades);
  }
}

function fireArrow(s,team,target,x,z,toX,toZ,damage,{height=1,missed=false,qualified=true}={}) {
  if (missed) {
    const dx=toX-x, dz=toZ-z;
    const offset=(Math.random()<.5 ? -2 : 2)/Math.hypot(dx,dz);
    toX+=dz*offset;
    toZ-=dx*offset;
  }
  const flight=Math.max(.18,Math.hypot(toX-x,toZ-z)/14);
  s.arrows.push({id:++s.serial,team,target,x,z,toX,toZ,damage,height,missed,qualified,start:s.time,end:s.time+flight});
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

function trainSquads(s,dt) {
  for (const village of s.villages) for (const [type,house] of Object.entries(village)) {
    if (house.level===0) continue;
    const size=squadSize(type,house.level), training=trainingTime(type,house);
    house.progress+=dt;
    while (house.progress+timeTolerance>=training) {
      house.progress=Math.max(0,house.progress-training);
      house.stock.push({count:size,trainedAt:s.time-house.progress});
    }
  }
}

function stationary(unit) {
  return unit.hold===true || unit.order==='waiting' || unit.order==='guard' || roleStops(unit);
}

const RALLY_RADIUS=3.4;
function orderPosition(s,unit) {
  if (unit.order==='tower' || unit.order==='guard') {
    const tower=towerById(s,unit.destination);
    return {x:tower.x,z:tower.z,reach:tower.radius-.35};
  }
  if (unit.order==='rally' || unit.order==='waiting') {
    if (unit.rallyX!==undefined) {
      const reach=insideCastle(unit.rallyX,unit.rallyZ,0) ? 4.5 : RALLY_RADIUS;
      return {x:unit.rallyX,z:unit.rallyZ,reach};
    }
    return {...s.rallies[unit.team],reach:RALLY_RADIUS};
  }
  return null;
}
function settleOrder(s,unit) {
  if (unit.order!=='tower' && unit.order!=='rally') return;
  const anchor=orderPosition(s,unit);
  if (Math.hypot(unit.x-anchor.x,unit.z-anchor.z)>anchor.reach+1e-7) return;
  unit.order=unit.order==='tower' ? 'guard' : 'waiting';
  delete unit.originX;
  delete unit.originZ;
}

function enemyNearby(unit,range,nearby,anchor,escort) {
  let foe=null, best=(range+1e-7)**2, nearestArcher=null, archerDistance=36;
  for (const enemy of nearby) {
    if (unit.team===enemy.team) continue;
    if (unit.militia && !anchor && Math.abs(enemy.x)>castleHalfWidth+5) continue;
    const distance=(unit.x-enemy.x)**2+(unit.z-enemy.z)**2;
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
  return nearestArcher && best>cavalry.range**2 ? nearestArcher : foe;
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

function moveTroop(s,u,target,reach,distanceLimit,moves) {
  const waypoint=obstacleDetour(u,target.x,target.z,target.castle,target.wall,s.barricades);
  const x=waypoint?.[0]??target.x, z=waypoint?.[1]??target.z;
  const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
  if (distance<=timeTolerance) return;
  const move=Math.min(distanceLimit,Math.max(0,distance-(waypoint ? 0 : reach)));
  if (move>0) moves.set(u,{x:u.x+dx/distance*move,z:u.z+dz/distance*move,heading:target.heading??Math.atan2(dx,dz)});
}

function fight(s,dt) {
  defendCastles(s);
  const damage=new Map(), bases=[{total:0,qualified:0},{total:0,qualified:0}];
  const moves=new Map(), neighbors=unitNeighbors(s.units), unitsById=new Map(s.units.map(unit=>[unit.id,unit]));
  const {squads,escorts}=buildRoleIndex(s.units);
  function strike(target,enemy,amount,qualified) {
    let impact=target===null ? bases[enemy] : damage.get(target);
    if (!impact) {
      impact={total:0,qualified:0};
      damage.set(target,impact);
    }
    impact.total+=amount;
    if (qualified) impact.qualified+=amount;
  }
  for (const u of s.units) {
    settleOrder(s,u);
    const base=troopStats(u.type??'soldier',u.level);
    const holding=u.type==='archer' && (u.hold===true || u.order==='waiting' || u.order==='guard');
    const search=roleSearchRange(u,holding ? base.holdRange : Math.max(6,base.range));
    const anchor=orderPosition(s,u), escort=roleTarget(u,squads);
    const nearby=neighbors(u,Math.max(6,search));
    const foe=enemyNearby(u,search,nearby,anchor,escort);
    const objective=escort??anchor??castleTarget(u);
    const wall=blockingWall(u,foe??objective,s.barricades);
    const target=wall??foe??objective;
    const combat=Boolean(wall || foe || target.castle!==undefined);
    const distance=Math.hypot(target.x-u.x,target.z-u.z);
    prepareRole(u,dt,combat && distance<=search ? target : null,holding);
    const stats=specializedTroopStats(u,base);
    const range=holding ? stats.holdRange : stats.range;
    const reach=combat ? (foe && !wall ? Math.max(range,stats.radius+radiusOf(foe)+.08) : range) : objective.reach;
    const canMove=!holding && !roleStops(u);
    const distanceLimit=dt*escortSpeed(u,stats.speed,escorts);
    const waiting=u.order==='waiting' || u.order==='guard';
    u.hit=Math.max(0,u.hit-dt);
    if (combat && distance<=reach+1e-7) {
      if (distance>timeTolerance) u.heading=Math.atan2(target.x-u.x,target.z-u.z);
      const maneuver=canMove && !waiting && !wall ? roleMoveTarget(u,foe,range) : null;
      if (maneuver) moveTroop(s,u,maneuver,maneuver.reach,distanceLimit,moves);
      else if (u.hit===0 && roleCanAttack(u)) {
        u.hit=stats.interval;
        if (u.type==='archer') {
          const falloff=foe?.type==='cavalry' && !wall ? archerAccuracy.cavalryFalloffPerTile : archerAccuracy.falloffPerTile;
          const missChance=(distance-archerAccuracy.guaranteedRange)*falloff;
          fireArrow(s,u.team,target.id??null,u.x,u.z,target.x,target.z,stats.attack,{
            missed:missChance>0 && Math.random()<missChance,qualified:!u.militia
          });
        } else {
          const bonus=u.type==='cavalry' && foe?.type==='archer' && !wall ? stats.archerBonus : 0;
          strike(target.id??null,1-u.team,stats.attack+bonus,!u.militia);
          if (foe && !wall) roleHit(s,u,foe,nearby,(id,enemy,amount)=>strike(id,enemy,amount,!u.militia));
        }
      }
    } else if (canMove && distance>reach+1e-7) {
      if (waiting && anchor && combat && !withinRadius(target.x,target.z,anchor,anchor.reach+.65)) continue;
      moveTroop(s,u,target,reach,distanceLimit,moves);
    } else if (target===escort && target.heading!==undefined) {
      u.heading=target.heading;
    }
  }
  for (const [unit,position] of moves) {
    if (!(unit.stagger>0)) Object.assign(unit,position);
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time+timeTolerance<arrow.end) return true;
    if (!arrow.missed) {
      const unit=unitsById.get(arrow.target);
      const target=unit ? shieldTarget(arrow,unit,escorts).id : arrow.target;
      strike(target,1-arrow.team,arrow.damage,arrow.qualified!==false);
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
    dealt[1-u.team]+=loss*impact.qualified/impact.total;
  }
  for (const wall of s.barricades) wall.hp-=damage.get(wall.id)?.total??0;
  s.barricades=s.barricades.filter(wall=>wall.hp>0);
  for (const team of [0,1]) {
    const cost=upgradeCost(upgradesRemaining(s,team));
    if (cost===0) {
      s.upgradeCharge[team]=0;
      continue;
    }
    const enemy=1-team, impact=bases[enemy];
    if (impact.total) dealt[team]+=Math.min(s.hp[enemy],impact.total)*impact.qualified/impact.total;
    const earned=s.upgradeCharge[team]+dealt[team];
    s.upgradeCharge[team]=earned+timeTolerance>=cost ? cost : earned;
  }
  s.units=s.units.filter(u=>u.hp>0);
  separateUnits(s.units,s.barricades);
  for (const u of s.units) settleOrder(s,u);
  s.hp=s.hp.map((hp,team)=>Math.max(0,Math.round((hp-bases[team].total)*100)/100));
  if (s.hp.includes(0)) s.winner=s.hp.every(hp=>hp===0)?2:(s.hp[0]===0?1:0);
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
  trainSquads(s,dt);
  fight(s,dt);
  updateTowers(s,dt);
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
