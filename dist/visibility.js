import {battlefieldElevation,castleScale,forestCanopy,movementBounds,rotateBattlefieldPoint,towerScale} from './terrain.js?v=optimization1';

// Line of sight on generated maps. The classic field (no map) keeps everything visible.
// Distances are in tiles; heights are added to the ground height at each end of a sight line.
export const SIGHT_RADIUS = {soldier:26, archer:32, cavalry:30, castle:44, tower:38};
// An enemy this close spots a troop hidden in the woods.
export const FOREST_SPOT_RANGE = 6;
// Attacking an enemy troop gives away a hidden troop for this long.
export const ATTACK_REVEAL_TIME = 4;
// The host refreshes the pass at this simulation interval (four 50 ms ticks).
export const SIGHT_INTERVAL = .2;
// Observers look out of the first EDGE_VIEW tiles of woods; a target stays exposed
// up to EDGE_EXPOSURE tiles inside the trees when it is not concealed.
const EDGE_VIEW=2, EDGE_EXPOSURE=3;
const EYE_HEIGHT=1.6, BODY_HEIGHT=1.1, SAMPLE_STEP=1, CELL=2;
const LOS_CACHE_LIMIT=400000;

export const fogOfWar = s => Boolean(s?.map);

function castleEye(map) {
  return 3.3*castleScale(map);
}
function towerEye(map) {
  return 2.4*towerScale(map);
}

// Static sight lines between cells depend only on the terrain, so they are kept per map.
const terrainRecords=new WeakMap();
function terrainRecord(map) {
  let record=terrainRecords.get(map);
  if (!record) {
    const {halfWidth,halfDepth}=movementBounds(map);
    const columns=Math.ceil(2*halfWidth/CELL)+1, rows=Math.ceil(2*halfDepth/CELL)+1;
    record={halfWidth,halfDepth,columns,rows,cells:columns*rows,lines:new Map(),
      surface:battlefieldElevation(map),canopy:forestCanopy(map)};
    terrainRecords.set(map,record);
  }
  return record;
}
function cellOf(record,x,z) {
  const column=Math.max(0,Math.min(record.columns-1,Math.floor((x+record.halfWidth)/CELL)));
  const row=Math.max(0,Math.min(record.rows-1,Math.floor((z+record.halfDepth)/CELL)));
  return row*record.columns+column;
}
function cellCenter(record,cell) {
  const row=Math.floor(cell/record.columns), column=cell-row*record.columns;
  return {x:(column+.5)*CELL-record.halfWidth,z:(row+.5)*CELL-record.halfDepth};
}

// True when nothing blocks the view from an observer to a target, both in gameplay
// coordinates: no ridge rises above the straight line between the eye and the target,
// and no woods stand between the observer's own edge of cover and the target's.
export function lineOfSight(map,from,to,eye=EYE_HEIGHT,top=BODY_HEIGHT) {
  if (!map) return true;
  const {surface,canopy}=terrainRecord(map);
  const a=rotateBattlefieldPoint(from.x,from.z,map.angle), b=rotateBattlefieldPoint(to.x,to.z,map.angle);
  const dx=b.x-a.x, dz=b.z-a.z, length=Math.hypot(dx,dz);
  const steps=Math.ceil(length/SAMPLE_STEP);
  const start=surface.heightAt(a.x,a.z)+eye, end=surface.heightAt(b.x,b.z)+top;
  for (let i=1;i<steps;i++) {
    const t=i/steps, x=a.x+dx*t, z=a.z+dz*t, along=length*t;
    if (along>EDGE_VIEW && length-along>EDGE_EXPOSURE && canopy.woodsAtWorld(x,z)) return false;
    if (along>.75 && length-along>.75 && surface.heightAt(x,z)>start+(end-start)*t) return false;
  }
  return true;
}

function cachedLine(record,map,key,from,to,eye) {
  let clear=record.lines.get(key);
  if (clear===undefined) {
    if (record.lines.size>=LOS_CACHE_LIMIT) record.lines.clear();
    clear=lineOfSight(map,from,to,eye);
    record.lines.set(key,clear);
  }
  return clear;
}

// True when a troop stands in woods and has not given itself away by attacking.
export function concealed(s,unit) {
  return fogOfWar(s) && !(unit.revealedUntil>s.time) && terrainRecord(s.map).canopy.woodsAt(unit.x,unit.z);
}

function observePass(s,team) {
  const map=s.map, record=terrainRecord(map), seen=new Set();
  const spotters=[], lookouts=new Map();
  for (const unit of s.units) {
    if (unit.team!==team || !(unit.hp>0)) continue;
    spotters.push(unit);
    const cell=cellOf(record,unit.x,unit.z), radius=SIGHT_RADIUS[unit.type]??SIGHT_RADIUS.soldier;
    const lookout=lookouts.get(cell);
    if (!lookout) lookouts.set(cell,{cell,radius,...cellCenter(record,cell)});
    else if (lookout.radius<radius) lookout.radius=radius;
  }
  // Buildings see from their roofs. Keys follow the cell pairs: castles 0-1, towers 2+.
  const buildings=[];
  if (s.hp[team]>0) buildings.push({slot:team,x:0,z:(map.castleDepth)*(team===1 ? -1 : 1),
    radius:SIGHT_RADIUS.castle,eye:castleEye(map)});
  s.towers.forEach((tower,index)=>{
    if (tower.owner===team) buildings.push({slot:2+index,x:tower.x,z:tower.z,radius:SIGHT_RADIUS.tower,eye:towerEye(map)});
  });
  const views=[...lookouts.values()], pairs=record.cells*record.cells;
  const exposedCells=new Map(), spotRange=FOREST_SPOT_RANGE**2;
  for (const enemy of s.units) {
    if (enemy.team===team) continue;
    if (concealed(s,enemy)) {
      if (spotters.some(unit=>(unit.x-enemy.x)**2+(unit.z-enemy.z)**2<=spotRange)
        || buildings.some(building=>(building.x-enemy.x)**2+(building.z-enemy.z)**2<=spotRange)) seen.add(enemy.id);
      continue;
    }
    const cell=cellOf(record,enemy.x,enemy.z);
    let visible=exposedCells.get(cell);
    if (visible===undefined) {
      const target=cellCenter(record,cell);
      visible=views.some(view=>(view.x-target.x)**2+(view.z-target.z)**2<=view.radius**2
        && cachedLine(record,map,view.cell*record.cells+cell,view,target,EYE_HEIGHT))
        || buildings.some(building=>(building.x-target.x)**2+(building.z-target.z)**2<=building.radius**2
          && cachedLine(record,map,pairs+building.slot*record.cells+cell,building,target,building.eye));
      exposedCells.set(cell,visible);
    }
    if (visible) seen.add(enemy.id);
  }
  return seen;
}

const passes=new WeakMap();
function sightPass(s) {
  let pass=passes.get(s);
  if (!pass || s.time<pass.time || s.time+1e-9>=pass.time+SIGHT_INTERVAL) {
    pass={time:s.time,seen:[observePass(s,0),observePass(s,1)]};
    passes.set(s,pass);
  }
  return pass;
}

// Ids of the enemy troops a team currently sees, or null when nothing is hidden.
export function enemySight(s,team) {
  return fogOfWar(s) ? sightPass(s).seen[team] : null;
}

// Ids of the enemy troops `team` sees. On the classic field that is every enemy.
export function visibleEnemies(s,team) {
  return enemySight(s,team) ?? new Set(s.units.filter(unit=>unit.team!==team).map(unit=>unit.id));
}

export function canSee(s,team,unit) {
  if (!unit || unit.team===team) return Boolean(unit);
  const seen=enemySight(s,team);
  return !seen || seen.has(unit.id);
}

// The state as one team may see it: its own troops plus the enemies it sees.
export function teamView(s,team) {
  const seen=enemySight(s,team);
  if (!seen) return s;
  const units=s.units.filter(unit=>unit.team===team || seen.has(unit.id));
  const shown=new Set(units.map(unit=>unit.squad).filter(squad=>squad!==undefined));
  return {...s,units,squads:(s.squads??[]).filter(squad=>squad.team===team || shown.has(squad.id))};
}
