import {battlefieldElevation,castleScale,forestCanopy,movementBounds,rotateBattlefieldPoint,towerScale} from './terrain.js?v=forest-zones1';
import {sunPosition} from './day-night.js?v=seasons4';

// Line of sight on generated maps. The classic field (no map) keeps everything visible.
// Distances are in tiles; heights are added to the ground height at each end of a sight line.
// Sight is physical: terrain and tree canopy block it. Only the air limits how far it reaches,
// so in clear daylight a troop sees across the whole field.
export const SIGHT_RANGE = 300;
// Precipitation and darkness shorten the far limit.
export const SIGHT_WEATHER = {clear:1, cloudy:1, rain:.6, snow:.5, thunderstorm:.45};
export const NIGHT_SIGHT = .5;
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
// Each target cell tries its last seer, the buildings, then the nearest and the highest lookouts.
const NEAREST_LOOKOUTS=6, HIGHEST_LOOKOUTS=4;

// The far limit of sight under the current weather and light, in tiles.
export function sightRange(s) {
  const weather=SIGHT_WEATHER[s?.weather?.kind]??1;
  // Full daylight down to deep night across the twilight band of the sun's height.
  const sun=s?.map ? sunPosition(s).height : 1;
  const light=NIGHT_SIGHT+(1-NIGHT_SIGHT)*Math.max(0,Math.min(1,(sun+.12)/.24));
  return SIGHT_RANGE*weather*light;
}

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

// True when a troop is in a forest concealment zone and has not given itself away by attacking.
export function concealed(s,unit) {
  return fogOfWar(s) && !(unit.revealedUntil>s.time) && terrainRecord(s.map).canopy.concealmentAt(unit.x,unit.z);
}

function observePass(s,team,lastSeers) {
  const map=s.map, record=terrainRecord(map), seen=new Set(), {surface}=record;
  const range=sightRange(s), rangeSq=range*range;
  const spotters=[], lookouts=new Map();
  for (const unit of s.units) {
    if (unit.team!==team || unit.staged || !(unit.hp>0)) continue;
    spotters.push(unit);
    const cell=cellOf(record,unit.x,unit.z);
    if (lookouts.has(cell)) continue;
    const center=cellCenter(record,cell), world=rotateBattlefieldPoint(center.x,center.z,map.angle);
    lookouts.set(cell,{cell,...center,height:surface.heightAt(world.x,world.z)});
  }
  // Buildings see from their roofs. Keys follow the cell pairs: castles 0-1, towers 2+.
  const buildings=[];
  if (s.hp[team]>0) buildings.push({slot:team,x:0,z:(map.castleDepth)*(team===1 ? -1 : 1),eye:castleEye(map)});
  s.towers.forEach((tower,index)=>{
    if (tower.owner===team) buildings.push({slot:2+index,x:tower.x,z:tower.z,eye:towerEye(map)});
  });
  const views=[...lookouts.values()], pairs=record.cells*record.cells;
  const highest=views.slice().sort((a,b)=>b.height-a.height).slice(0,HIGHEST_LOOKOUTS);
  const nextSeers=new Map(), exposedCells=new Map(), spotRange=FOREST_SPOT_RANGE**2;
  const nearest=new Array(NEAREST_LOOKOUTS), nearestDistance=new Float64Array(NEAREST_LOOKOUTS);
  const sees=(view,cell,target)=>(view.x-target.x)**2+(view.z-target.z)**2<=rangeSq
    && cachedLine(record,map,view.cell*record.cells+cell,view,target,EYE_HEIGHT);
  function exposed(cell) {
    const target=cellCenter(record,cell);
    const last=lookouts.get(lastSeers.get(cell));
    if (last && sees(last,cell,target)) return last;
    for (const building of buildings) {
      if ((building.x-target.x)**2+(building.z-target.z)**2<=rangeSq
        && cachedLine(record,map,pairs+building.slot*record.cells+cell,building,target,building.eye)) return building;
    }
    // Nearer lookouts have fewer obstacles in between; high ground looks over them.
    let count=0;
    for (const view of views) {
      const distance=(view.x-target.x)**2+(view.z-target.z)**2;
      if (distance>rangeSq || (count===NEAREST_LOOKOUTS && distance>=nearestDistance[count-1])) continue;
      let index=Math.min(count,NEAREST_LOOKOUTS-1);
      while (index>0 && nearestDistance[index-1]>distance) {
        nearest[index]=nearest[index-1];
        nearestDistance[index]=nearestDistance[index-1];
        index--;
      }
      nearest[index]=view;
      nearestDistance[index]=distance;
      if (count<NEAREST_LOOKOUTS) count++;
    }
    for (let index=0;index<count;index++) if (nearest[index]!==last && sees(nearest[index],cell,target)) return nearest[index];
    for (const view of highest) if (view!==last && sees(view,cell,target)) return view;
    return null;
  }
  for (const enemy of s.units) {
    if (enemy.team===team || enemy.staged) continue;
    if (concealed(s,enemy)) {
      if (spotters.some(unit=>(unit.x-enemy.x)**2+(unit.z-enemy.z)**2<=spotRange)
        || buildings.some(building=>(building.x-enemy.x)**2+(building.z-enemy.z)**2<=spotRange)) seen.add(enemy.id);
      continue;
    }
    const cell=cellOf(record,enemy.x,enemy.z);
    let visible=exposedCells.get(cell);
    if (visible===undefined) {
      const seer=exposed(cell);
      visible=Boolean(seer);
      exposedCells.set(cell,visible);
      if (seer?.cell!==undefined) nextSeers.set(cell,seer.cell);
    }
    if (visible) seen.add(enemy.id);
  }
  lastSeers.clear();
  for (const [cell,seer] of nextSeers) lastSeers.set(cell,seer);
  return seen;
}

const passes=new WeakMap();
function sightPass(s) {
  let pass=passes.get(s);
  if (!pass || s.phase!==pass.phase || s.time<pass.time || s.time+1e-9>=pass.time+SIGHT_INTERVAL) {
    const lastSeers=pass?.lastSeers??[new Map(),new Map()];
    pass={time:s.time,phase:s.phase,lastSeers,seen:[observePass(s,0,lastSeers[0]),observePass(s,1,lastSeers[1])]};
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
  return enemySight(s,team) ?? new Set(s.units.filter(unit=>unit.team!==team && !unit.staged).map(unit=>unit.id));
}

export function canSee(s,team,unit) {
  if (!unit || unit.team===team) return Boolean(unit);
  if (unit.staged) return false;
  const seen=enemySight(s,team);
  return !seen || seen.has(unit.id);
}

// The state as one team may see it: its own troops plus the enemies it sees.
export function teamView(s,team) {
  const seen=enemySight(s,team);
  const preparing=s.phase==='preparation';
  if (!seen && !preparing) return s;
  const units=s.units.filter(unit=>unit.team===team || (!unit.staged && (!seen || seen.has(unit.id))));
  const shown=new Set(units.map(unit=>unit.squad).filter(squad=>squad!==undefined));
  return {...s,units,squads:(s.squads??[]).filter(squad=>squad.team===team || shown.has(squad.id)),
    ...(preparing && {recruitPoints:s.recruitPoints.map((points,side)=>side===team ? points : null)})};
}
