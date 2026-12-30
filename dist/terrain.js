import {onRiverbed,riverCandidates,shapeRiverTiles,submergedRiverTriangles} from './rivers.js?v=outer-relief1';

export const W = 180, H = 120;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const TOWER_RADIUS = 5, TOWER_SPAWN_RADIUS = 6;

const defaultBounds={halfWidth:W/2,halfDepth:H/2};
const fullSize={halfWidth:W,halfDepth:H};
// Generated maps include a walkable apron around the original deployment field.
export const movementMargin=(map,clearance=0)=>clearance-(map ? 48 : 0);
const movementExtents=new WeakMap();
export function movementBounds(map) {
  if (!map) return defaultBounds;
  let extents=movementExtents.get(map);
  if (!extents) {
    const local=battlefieldOutline(map,movementMargin(map)).map(({x,z})=>rotateBattlefieldPoint(x,z,-map.angle));
    extents={halfWidth:Math.max(...local.map(p=>Math.abs(p.x))),halfDepth:Math.max(...local.map(p=>Math.abs(p.z)))};
    movementExtents.set(map,extents);
  }
  return extents;
}
const profiles=new WeakMap();
const elevations=new WeakMap();
const tolerance=1e-8;
const borderLimit=1+tolerance;
const edgeStride=5;
// One-entry caches in front of the WeakMaps. The sentinel never equals a caller's map.
const noMap={};
let profileMap=noMap, cachedProfile=null;
let elevationMap=noMap, cachedElevation=null;
const castleFoundationRadius=15;

export function battlefieldBounds(map) {
  return map??defaultBounds;
}

export const battlefieldSize = map => map ? fullSize : defaultBounds;
export const castleScale = map => map ? 3.2 : 1;
export const towerScale = map => map ? 4 : 1;
export const towerBuildingX = (map,x) => x+Math.sign(x)*2.8*towerScale(map);
export const MAX_TERRAIN_HEIGHT = 20;

const elevationSpacing=2;
const elevationHalfWidth=W+64, elevationHalfDepth=H+64;
const elevationColumns=2*elevationHalfWidth/elevationSpacing+1, elevationRows=2*elevationHalfDepth/elevationSpacing+1;
const maxNeighborRise=.5;
export const CLIFF_RISE = 3;

function smoothstep(t) {
  t=Math.max(0,Math.min(1,t));
  return t*t*(3-2*t);
}

function latticeHash(seed,x,z) {
  let hash=seed^Math.imul(x,0x1b873593)^Math.imul(z,0xcc9e2d51);
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b);
  return (hash^(hash>>>13))>>>0;
}

function valueNoise(seed,x,z,scale) {
  x/=scale;
  z/=scale;
  const left=Math.floor(x), near=Math.floor(z);
  const dx=smoothstep(x-left), dz=smoothstep(z-near);
  const a=latticeHash(seed,left,near), b=latticeHash(seed,left+1,near);
  const c=latticeHash(seed,left,near+1), d=latticeHash(seed,left+1,near+1);
  return ((a+(b-a)*dx)*(1-dz)+(c+(d-c)*dx)*dz)/4294967296;
}

const diagonal=Math.SQRT1_2;
const gradientX=[1,-1,0,0,diagonal,-diagonal,diagonal,-diagonal];
const gradientZ=[0,0,1,-1,diagonal,diagonal,-diagonal,-diagonal];

function gradientDot(seed,x,z,dx,dz) {
  const gradient=latticeHash(seed,x,z)>>>29;
  return gradientX[gradient]*dx+gradientZ[gradient]*dz;
}

export function perlin(seed,x,z,scale) {
  x/=scale;
  z/=scale;
  const left=Math.floor(x), near=Math.floor(z);
  const dx=x-left, dz=z-near;
  const sx=dx**3*(dx*(dx*6-15)+10), sz=dz**3*(dz*(dz*6-15)+10);
  const a=gradientDot(seed,left,near,dx,dz), b=gradientDot(seed,left+1,near,dx-1,dz);
  const c=gradientDot(seed,left,near+1,dx,dz-1), d=gradientDot(seed,left+1,near+1,dx-1,dz-1);
  return (a+(b-a)*sx)*(1-sz)+(c+(d-c)*sx)*sz;
}

export function landform(map,x,z,minimumWidth=0) {
  const {seed}=map;
  // Warp the sampling coordinates so the long ridges break and bend across the field.
  const wx=x+29*perlin(seed^0x572a2e8b,x,z,84), wz=z+29*perlin(seed^0x74e925ad,x,z,84);
  const broad=perlin(seed,wx,wz,91);
  const hills=perlin(seed^0x6a2f88db,wx,wz,43);
  const detail=perlin(seed^0xa1c53e29,wx,wz,19);
  const referenceLevel=1.7;
  const contour=referenceLevel+3.6*(.57*broad+.31*hills+.12*detail);
  const base=Math.floor(contour);
  // A separate field varies the width of the same terrace from a scarp to a ramp.
  const softness=smoothstep((perlin(seed^0x3c6ef372,x,z,36)+.19)/.39);
  const sharper=map.relief>=4;
  const width=Math.max(minimumWidth,sharper ? .07+.81*softness : .10+.78*softness);
  const terrace=base+smoothstep((contour-base-.5)/width+.5);
  // Keep the average level, raise the risers, and quiet the relief across the shelves.
  if (sharper) {
    const height=1+4.3*referenceLevel+5.2*(terrace-referenceLevel)+.25*hills+.22*detail;
    return Math.max(0,Math.min(MAX_TERRAIN_HEIGHT,height));
  }
  return Math.max(0,Math.min(18,1+4.3*terrace+hills+.95*detail));
}

function fillLandforms(map,heights,passWidths) {
  const foundations=[-1,1].flatMap(side=>[
    {...rotateBattlefieldPoint(0,side*map.castleDepth,map.angle),radius:castleFoundationRadius},
    {...rotateBattlefieldPoint(towerBuildingX(map,side*map.towerX),side*map.towerZ,map.angle),radius:7}
  ]).map(point=>({...point,height:landform(map,point.x,point.z)}));
  for (let row=0;row<elevationRows;row++) {
    for (let column=0;column<elevationColumns;column++) {
      const index=row*elevationColumns+column;
      const minWidth=passWidths?.[index]??0;
      if (passWidths && !minWidth) continue;
      const x=column*elevationSpacing-elevationHalfWidth, z=row*elevationSpacing-elevationHalfDepth;
      let height=landform(map,x,z,minWidth);
      for (const foundation of foundations) {
        const dx=x-foundation.x, dz=z-foundation.z, radius=foundation.radius+19;
        if (dx*dx+dz*dz>=radius*radius) continue;
        const blend=smoothstep((Math.hypot(dx,dz)-foundation.radius)/19);
        height=foundation.height+(height-foundation.height)*blend;
      }
      heights[index]=height;
    }
  }
}

// Each triangle has a constant slope. Measure its steepest rise over two tiles.
export function triangleRise(height,east,south) {
  return Math.hypot(east-height,south-height);
}

function gradeLandforms(heights,pace) {
  const stride=elevationColumns-1;
  for (let row=0;row<elevationRows-1;row++) for (let column=0;column<stride;column++) {
    const index=row*elevationColumns+column;
    const a=heights[index], b=heights[index+1], c=heights[index+elevationColumns], d=heights[index+elevationColumns+1];
    const rise=Math.max(triangleRise(a,b,c),triangleRise(d,c,b));
    pace[row*stride+column]=rise>CLIFF_RISE ? 0 : rise>=2 ? .65-.20*(rise-2) : 1;
  }
}

function keepLandformsConnected(map,heights,pace,margin) {
  const columns=elevationColumns-1, rows=elevationRows-1;
  const inside=new Uint8Array(pace.length), queue=new Int32Array(pace.length);
  for (let row=0;row<rows;row++) for (let column=0;column<columns;column++) {
    const x=(column+.5)*elevationSpacing-elevationHalfWidth, z=(row+.5)*elevationSpacing-elevationHalfDepth;
    inside[row*columns+column]=onBattlefieldWorld(map,x,z,margin);
  }
  const widths=new Float32Array(heights.length);
  for (const falloff of [.14,.075,.04]) {
    const seen=new Uint8Array(pace.length);
    // Start near the central crossing, where the outline is wide enough for all formations.
    const middle=(rows/2-1)*columns+columns/2;
    let start=middle;
    while (!pace[start] && start<middle+columns/4) start++;
    if (!pace[start]) return;
    let count=1;
    seen[start]=1;
    queue[0]=start;
    for (let i=0;i<count;i++) {
      const index=queue[i];
      for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
        const neighbor=index+dx+dz*columns;
        if (!inside[neighbor] || !pace[neighbor] || seen[neighbor]) continue;
        if (dx && dz && (!pace[index+dx] || !pace[index+dz*columns])) continue;
        if (dx && dz && !inside[index+dx] && !inside[index+dz*columns]) {
          const x=(index%columns+.5+dx/2)*elevationSpacing-elevationHalfWidth;
          const z=(Math.floor(index/columns)+.5+dz/2)*elevationSpacing-elevationHalfDepth;
          if (!onBattlefieldWorld(map,x,z,margin)) continue;
        }
        seen[neighbor]=1;
        queue[count++]=neighbor;
      }
    }
    const influence=new Float32Array(heights.length);
    let isolated=false;
    for (let index=0;index<pace.length;index++) {
      if (!inside[index] || !pace[index] || seen[index]) continue;
      isolated=true;
      const vertex=index+Math.floor(index/columns);
      influence[vertex]=influence[vertex+1]=influence[vertex+elevationColumns]=influence[vertex+elevationColumns+1]=1;
    }
    if (!isolated) return;
    // Feather wider ramps into the noise contours around any pocket enclosed by scarps.
    for (let i=0;i<influence.length;i++) {
      if (i%elevationColumns) influence[i]=Math.max(influence[i],influence[i-1]-falloff);
      if (i>=elevationColumns) influence[i]=Math.max(influence[i],influence[i-elevationColumns]-falloff);
    }
    for (let i=influence.length-1;i>=0;i--) {
      if (i%elevationColumns!==elevationColumns-1) influence[i]=Math.max(influence[i],influence[i+1]-falloff);
      if (i<influence.length-elevationColumns) influence[i]=Math.max(influence[i],influence[i+elevationColumns]-falloff);
      widths[i]=Math.max(widths[i],smoothstep(influence[i]));
    }
    fillLandforms(map,heights,widths);
    gradeLandforms(heights,pace);
  }
}

function fillLegacyTerraces(map,heights) {
  const profile=borderProfile(map);
  for (let row=0;row<elevationRows;row++) {
    const z=row*elevationSpacing-elevationHalfDepth;
    for (let column=0;column<elevationColumns;column++) {
      const x=column*elevationSpacing-elevationHalfWidth;
      const border=(1-extent(profile,x/W,z/H))*H;
      if (border<=4) continue;
      const local=rotateBattlefieldPoint(x,z,-map.angle);
      const castle=Math.hypot(local.x,Math.abs(local.z)-map.castleDepth);
      const tower=Math.min(Math.hypot(local.x-map.towerX,local.z-map.towerZ),
        Math.hypot(local.x+map.towerX,local.z+map.towerZ));
      const broad=valueNoise(map.seed,x,z,56);
      const detail=valueNoise(map.seed^0xa1c53e29,x,z,25);
      const hills=4.8*(.75*broad+.25*detail)-.75;
      // Limit the height around landmarks and the forest before shaping the terraces.
      const level=Math.max(0,Math.min(3,hills,(border-4)/13,(castle-13)/11,
        (tower-TOWER_SPAWN_RADIUS*towerScale(map)-3)/11));
      const base=Math.floor(level);
      heights[row*elevationColumns+column]=base+smoothstep((level-base-.23)/.54);
    }
  }
  // Two passes spread the slope limit outward from lower ground without raising it.
  for (let i=0;i<heights.length;i++) {
    if (i%elevationColumns) heights[i]=Math.min(heights[i],heights[i-1]+maxNeighborRise);
    if (i>=elevationColumns) heights[i]=Math.min(heights[i],heights[i-elevationColumns]+maxNeighborRise);
  }
  for (let i=heights.length-1;i>=0;i--) {
    if (i%elevationColumns!==elevationColumns-1) heights[i]=Math.min(heights[i],heights[i+1]+maxNeighborRise);
    if (i<heights.length-elevationColumns) heights[i]=Math.min(heights[i],heights[i+elevationColumns]+maxNeighborRise);
  }
}

function slowRowRanges(pace) {
  const stride=elevationColumns-1;
  const rows=[];
  for (let row=0;row<elevationRows-1;row++) {
    let first=stride, last=-1;
    for (let column=0;column<stride;column++) {
      if (pace[row*stride+column]===1) continue;
      first=Math.min(first,column);
      last=column;
    }
    rows.push({first,last});
  }
  return rows;
}

function heightOnGrid(heights,x,z,outside=0) {
  const gx=(x+elevationHalfWidth)/elevationSpacing, gz=(z+elevationHalfDepth)/elevationSpacing;
  const column=Math.floor(gx), row=Math.floor(gz);
  if (column<0 || row<0 || column>=elevationColumns-1 || row>=elevationRows-1) return outside;
  const dx=gx-column, dz=gz-row, index=row*elevationColumns+column;
  const a=heights[index], b=heights[index+1], c=heights[index+elevationColumns], d=heights[index+elevationColumns+1];
  // Interpolate on the same two triangles used to draw each square.
  if (dx+dz<=1) return a+(b-a)*dx+(c-a)*dz;
  return d+(c-d)*(1-dx)+(b-d)*(1-dz);
}

function fillRiverLandforms(map,surface) {
  const {heights,pace}=surface;
  const landmarks=[-1,1].flatMap(side=>[
    {...rotateBattlefieldPoint(0,side*map.castleDepth,map.angle),radius:5*castleScale(map)},
    {...rotateBattlefieldPoint(towerBuildingX(map,side*map.towerX),side*map.towerZ,map.angle),radius:2.7*towerScale(map)}
  ]);
  const candidates=riverCandidates(map.seed,{
    halfWidth:surface.halfWidth,halfDepth:surface.halfDepth,
    shoreline(heading) {
      const x=Math.cos(heading), z=Math.sin(heading);
      const scale=extent(borderProfile(map),x,z);
      return {x:x*W/scale,z:z*H/scale};
    },
    contains:(x,z,margin)=>surface.heightAt(x,z)>=1 && onBattlefieldWorld(map,x,z,margin),
    onField:(x,z)=>onBattlefieldWorld(map,x,z),
    heightAt:surface.heightAt,
    landmarks
  });
  let graded;
  for (const river of candidates) {
    const {bed,banks}=shapeRiverTiles(river,surface);
    graded??=new Float32Array(pace.length);
    gradeLandforms(bed,graded);
    const stride=elevationColumns-1;
    if (graded.some((speed,index)=>{
      if (speed || !pace[index]) return false;
      const x=(index%stride+.5)*elevationSpacing-elevationHalfWidth;
      const z=(Math.floor(index/stride)+.5)*elevationSpacing-elevationHalfDepth;
      return onBattlefieldWorld(map,x,z,1.5);
    })) continue;
    const bankAt=(x,z)=>heightOnGrid(banks,x,z,Infinity);
    if (river.paths.some(path=>path.slice(1,-1).some(({x,z})=>heightOnGrid(bed,x,z)>=river.level))) continue;
    heights.set(bed);
    pace.set(graded);
    surface.slowRows=slowRowRanges(pace);
    const triangles=submergedRiverTriangles(surface,banks,river.level);
    surface.river={...river,banks,bankAt,triangles,
      depthAt:(x,z)=>bankAt(x,z)<.7 ? Math.max(0,river.level-heightOnGrid(heights,x,z)) : 0};
    return;
  }
}

// The sweep reads the slow columns of each row from flat arrays instead of the row objects.
function elevationRecord(map) {
  if (map===elevationMap) return cachedElevation;
  let record=elevations.get(map);
  if (!record) {
    const surface=buildElevation(map), {slowRows}=surface;
    const slowFirst=new Int32Array(slowRows.length), slowLast=new Int32Array(slowRows.length);
    for (let row=0;row<slowRows.length;row++) {
      slowFirst[row]=slowRows[row].first;
      slowLast[row]=slowRows[row].last;
    }
    record={surface,pace:surface.pace,slowFirst,slowLast};
    elevations.set(map,record);
  }
  elevationMap=map;
  cachedElevation=record;
  return record;
}

export function battlefieldElevation(map) {
  if (!map) return null;
  return elevationRecord(map).surface;
}

function buildElevation(map) {
  const heights=new Float32Array(elevationColumns*elevationRows);
  if (map.relief) fillLandforms(map,heights);
  else fillLegacyTerraces(map,heights);
  const stride=elevationColumns-1;
  const pace=new Float32Array(stride*(elevationRows-1)).fill(1);
  if (map.relief) {
    gradeLandforms(heights,pace);
    keepLandformsConnected(map,heights,pace,1.5);
    keepLandformsConnected(map,heights,pace,movementMargin(map,1.5));
  }
  const surface={
    heights, pace, slowRows:map.relief ? slowRowRanges(pace) : [],
    spacing:elevationSpacing, columns:elevationColumns, rows:elevationRows,
    halfWidth:elevationHalfWidth, halfDepth:elevationHalfDepth,
    heightAt:(x,z)=>heightOnGrid(heights,x,z)
  };
  if (map.relief && map.riverbeds) fillRiverLandforms(map,surface);
  return surface;
}

export function elevationPace(map,from,to=from,radius=0) {
  if (!map?.relief) return 1;
  const {pace,slowFirst,slowLast}=elevationRecord(map);
  // Rotate into world coordinates, then into grid units, without intermediate points.
  loadRotation(map.angle);
  const cosine=rotationCosine, sine=rotationSine;
  let x=from.x, z=from.z;
  const ax=(x*cosine+z*sine+elevationHalfWidth)/elevationSpacing;
  const az=(z*cosine-x*sine+elevationHalfDepth)/elevationSpacing;
  if (from===to) return sweepPace(pace,slowFirst,slowLast,ax,az,ax,az,radius);
  x=to.x;
  z=to.z;
  return sweepPace(pace,slowFirst,slowLast,ax,az,
    (x*cosine+z*sine+elevationHalfWidth)/elevationSpacing,(z*cosine-x*sine+elevationHalfDepth)/elevationSpacing,radius);
}

function sweepPace(pace,slowFirst,slowLast,ax,az,bx,bz,radius) {
  const clearance=radius/elevationSpacing;
  const near=Math.min(az,bz)-clearance, far=Math.max(az,bz)+clearance;
  let startX=bx, startZ=bz, endX=ax, endZ=az;
  if (az<=bz) {
    startX=ax;
    startZ=az;
    endX=bx;
    endZ=bz;
  }
  const dx=endX-startX, dz=endZ-startZ, stride=elevationColumns-1;
  const firstRow=Math.max(0,Math.floor(near)), lastRow=Math.min(elevationRows-2,Math.floor(far));
  if (!(firstRow<=lastRow)) return 1;
  const bounded=dz<Infinity;
  let speed=1;
  // Sweep the clearance through each intersected row of the height grid.
  for (let row=firstRow|0, finalRow=lastRow|0;row<=finalRow;row++) {
    const slowStart=slowFirst[row], slowEnd=slowLast[row];
    // A row without slow tiles leaves the pace unchanged.
    if (slowStart>slowEnd) continue;
    let enter=0, exit=1;
    if (dz) {
      // dz is positive here. A finite quotient at or beyond its clamp needs no division.
      const before=row-clearance-startZ, after=row+1+clearance-startZ;
      if (!(bounded && before<=0)) enter=Math.max(0,before/dz);
      if (!(bounded && after>=dz)) exit=Math.min(1,after/dz);
    }
    const x0=startX+dx*enter, x1=startX+dx*exit;
    const first=Math.max(slowStart,Math.floor(Math.min(x0,x1)-clearance));
    const last=Math.min(slowEnd,Math.floor(Math.max(x0,x1)+clearance));
    if (!(first<=last)) continue;
    const offset=row*stride;
    for (let column=first|0, finalColumn=last|0;column<=finalColumn;column++) {
      const value=pace[offset+column];
      if (!value) return 0;
      speed=Math.min(speed,value);
    }
  }
  return speed;
}

// Number of tiles in the cliff path grid. A search reports each step to the pace callback
// as the tile it leaves and a direction, (dz+1)*3+(dx+1), which is never 4.
export const CLIFF_PATH_CELLS=(elevationColumns-1)*(elevationRows-1);
const diagonalStep=Math.SQRT2*elevationSpacing;
const cliffGrids=new WeakMap();
let cliffGridMap=noMap, cachedCliffGrid=null;

// Tile centers in gameplay coordinates. They depend only on the map angle.
function cliffGrid(map) {
  let grid=map===cliffGridMap ? cachedCliffGrid : cliffGrids.get(map);
  const {angle}=map;
  if (!grid || !Object.is(grid.angle,angle)) {
    const stride=elevationColumns-1;
    const xs=new Float64Array(CLIFF_PATH_CELLS), zs=new Float64Array(CLIFF_PATH_CELLS);
    loadRotation(-angle);
    const cosine=rotationCosine, sine=rotationSine;
    for (let index=0;index<CLIFF_PATH_CELLS;index++) {
      const x=(index%stride+.5)*elevationSpacing-elevationHalfWidth;
      const z=(Math.floor(index/stride)+.5)*elevationSpacing-elevationHalfDepth;
      xs[index]=x*cosine+z*sine;
      zs[index]=z*cosine-x*sine;
    }
    // Shared points are handed to the pace callback, which must only read them.
    grid={angle,xs,zs,cells:new Array(CLIFF_PATH_CELLS)};
    cliffGrids.set(map,grid);
  }
  cliffGridMap=map;
  cachedCliffGrid=grid;
  return grid;
}

function createCliffSearch() {
  return {
    scores:new Float64Array(CLIFF_PATH_CELLS).fill(Infinity), parents:new Int32Array(CLIFF_PATH_CELLS).fill(-1),
    touched:new Int32Array(CLIFF_PATH_CELLS), touchedCount:0, remaining:new Float64Array(CLIFF_PATH_CELLS),
    heapIndex:new Int32Array(1024), heapCost:new Float64Array(1024), heapPriority:new Float64Array(1024),
    nearCost:new Float64Array(121), nearIndex:new Int32Array(121)
  };
}

// One set of buffers serves every search. A nested or interrupted search gets its own.
let idleCliffSearch=null;

export function findCliffPath(map,from,to,paceBetween) {
  const search=idleCliffSearch??createCliffSearch();
  idleCliffSearch=null;
  try {
    return searchCliffPath(map,from,to,paceBetween,search);
  } finally {
    const {scores,parents,touched}=search;
    for (let i=0;i<search.touchedCount;i++) {
      const index=touched[i];
      scores[index]=Infinity;
      parents[index]=-1;
    }
    search.touchedCount=0;
    idleCliffSearch=search;
  }
}

// Returns the passable tile whose center is nearest to the position, preferring
// the earlier tile in row order between equal distances.
function nearestCliffTile(map,grid,search,position,connected,paceBetween) {
  const stride=elevationColumns-1, rows=elevationRows-1;
  const {xs,zs,cells}=grid, {nearCost,nearIndex}=search;
  loadRotation(map.angle);
  const px=position.x, pz=position.z;
  const gridX=(px*rotationCosine+pz*rotationSine+elevationHalfWidth)/elevationSpacing;
  const gridZ=(pz*rotationCosine-px*rotationSine+elevationHalfDepth)/elevationSpacing;
  const x=Math.floor(gridX), z=Math.floor(gridZ);
  const lastRow=Math.min(rows-1,z+5), lastColumn=Math.min(stride-1,x+5);
  let count=0;
  for (let row=Math.max(0,z-5);row<=lastRow;row++) {
    for (let column=Math.max(0,x-5);column<=lastColumn;column++) {
      nearCost[count]=(column+.5-gridX)**2+(row+.5-gridZ)**2;
      nearIndex[count++]=row*stride+column;
    }
  }
  // Test tiles from the nearest outward, so the first passable tile is the answer.
  for (;;) {
    let best=-1, distance=Infinity;
    for (let i=0;i<count;i++) {
      if (nearCost[i]<distance) {
        distance=nearCost[i];
        best=i;
      }
    }
    if (best<0) return -1;
    const index=nearIndex[best];
    const candidate=cells[index]??(cells[index]={x:xs[index],z:zs[index]});
    if (paceBetween(connected ? position : candidate,candidate)) return index;
    nearCost[best]=Infinity;
  }
}

function searchCliffPath(map,from,to,paceBetween,search) {
  const stride=elevationColumns-1, rows=elevationRows-1;
  const grid=cliffGrid(map), {xs,zs,cells}=grid;
  const start=nearestCliffTile(map,grid,search,from,true,paceBetween);
  const end=nearestCliffTile(map,grid,search,to,false,paceBetween);
  if (start<0 || end<0) return [];
  const goalX=xs[end], goalZ=zs[end];
  // remaining holds the straight distance to the goal of each tile reached in this search.
  const {scores,parents,touched,remaining}=search;
  // The open set is a binary heap stored in parallel arrays.
  let {heapIndex,heapCost,heapPriority}=search;
  let size=1;
  scores[start]=0;
  remaining[start]=Math.hypot(xs[start]-goalX,zs[start]-goalZ);
  touched[search.touchedCount++]=start;
  heapIndex[0]=start;
  heapCost[0]=0;
  heapPriority[0]=0;
  while (size) {
    const index=heapIndex[0], cost=heapCost[0];
    size--;
    if (size) {
      const lastIndex=heapIndex[size], lastCost=heapCost[size], lastPriority=heapPriority[size];
      let slot=0;
      for (;;) {
        let child=2*slot+1;
        if (child>=size) break;
        if (child+1<size && heapPriority[child+1]<heapPriority[child]) child++;
        if (heapPriority[child]>=lastPriority) break;
        heapIndex[slot]=heapIndex[child];
        heapCost[slot]=heapCost[child];
        heapPriority[slot]=heapPriority[child];
        slot=child;
      }
      heapIndex[slot]=lastIndex;
      heapCost[slot]=lastCost;
      heapPriority[slot]=lastPriority;
    }
    if (cost!==scores[index]) continue;
    if (index===end) {
      const path=[];
      for (let current=end;current!==-1;current=parents[current]) path.push({x:xs[current],z:zs[current]});
      return path.reverse();
    }
    const current=cells[index]??(cells[index]={x:xs[index],z:zs[index]});
    const row=Math.floor(index/stride), column=index%stride;
    for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
      const x=column+dx, z=row+dz;
      if ((!dx && !dz) || x<0 || x>=stride || z<0 || z>=rows) continue;
      const next=z*stride+x, step=dx && dz ? diagonalStep : elevationSpacing;
      const known=scores[next];
      if (cost+step>=known) continue;
      const target=cells[next]??(cells[next]={x:xs[next],z:zs[next]});
      // The tile and direction identify this step for callers that remember its pace.
      const pace=paceBetween(current,target,index,(dz+1)*3+(dx+1));
      if (!pace) continue;
      const total=cost+step/pace;
      if (total>=known) continue;
      if (known===Infinity) {
        touched[search.touchedCount++]=next;
        remaining[next]=Math.hypot(xs[next]-goalX,zs[next]-goalZ);
      }
      scores[next]=total;
      parents[next]=index;
      const priority=total+remaining[next];
      if (size===heapIndex.length) {
        const grownIndex=new Int32Array(2*size), grownCost=new Float64Array(2*size), grownPriority=new Float64Array(2*size);
        grownIndex.set(heapIndex);
        grownCost.set(heapCost);
        grownPriority.set(heapPriority);
        search.heapIndex=heapIndex=grownIndex;
        search.heapCost=heapCost=grownCost;
        search.heapPriority=heapPriority=grownPriority;
      }
      let slot=size++;
      while (slot>0) {
        const parent=(slot-1)>>>1;
        if (heapPriority[parent]<=priority) break;
        heapIndex[slot]=heapIndex[parent];
        heapCost[slot]=heapCost[parent];
        heapPriority[slot]=heapPriority[parent];
        slot=parent;
      }
      heapIndex[slot]=next;
      heapCost[slot]=total;
      heapPriority[slot]=priority;
    }
  }
  return [];
}

function seededRandom(seed) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}

function cross(ax,az,bx,bz) {
  return ax*bz-az*bx;
}

function blend(a,b,fraction) {
  return {x:a.x+(b.x-a.x)*fraction,z:a.z+(b.z-a.z)*fraction};
}

function baseOutline(seed) {
  const random=seededRandom(seed^0x694e6172);
  const count=13, rotation=random()*Math.PI*2;
  const control=[0,1].flatMap(side=>{
    const firstBend=Math.floor(random()*count);
    const secondBend=(firstBend+3+Math.floor(random()*3))%count;
    return Array.from({length:count},(_,index)=>{
      const angle=rotation+(side*count+index+(random()-.5)*.54)*Math.PI/count;
      const inlet=index===firstBend || index===secondBend;
      const reach=inlet ? .73+random()*.11 : .9+random()*.18;
      return {x:Math.cos(angle)*reach,z:Math.sin(angle)*reach};
    });
  });
  const detailed=control.flatMap((point,index)=>{
    const next=control[(index+1)%control.length];
    const dip=(random()-.5)*.021;
    // Keep detail along the edge shallow and taper it into each bevel.
    return [[.20,0],[.31,.45],[.43,1],[.55,.9],[.67,.4],[.80,0]].map(([fraction,weight])=>{
      const {x,z}=blend(point,next,fraction);
      const roughness=1+dip*weight;
      return {x:x*roughness,z:z*roughness};
    });
  });
  const xs=detailed.map(point=>point.x), zs=detailed.map(point=>point.z);
  const left=Math.min(...xs), right=Math.max(...xs), near=Math.min(...zs), far=Math.max(...zs);
  return detailed.map(({x,z})=>({x:2*(x-left)/(right-left)-1,z:2*(z-near)/(far-near)-1}));
}

function makeProfile(outline) {
  const ordered=outline.map(({x,z})=>({x,z,angle:Math.atan2(z,x)})).sort((a,b)=>a.angle-b.angle);
  const edges=ordered.map((a,index)=>{
    const b=ordered[(index+1)%ordered.length];
    const x=b.x-a.x, z=b.z-a.z;
    return {a,x,z,cross:cross(a.x,a.z,b.x,b.z)};
  });
  const innerRadius=Math.min(...edges.map(edge=>edge.cross/Math.hypot(edge.x,edge.z)));
  const inlets=ordered.filter((point,index)=>{
    const previous=edges.at(index-1), next=edges[index];
    return cross(previous.x,previous.z,next.x,next.z)<-tolerance;
  });
  // Flat copies for the border tests: each edge is its direction, cross product and start point.
  const count=ordered.length;
  const angles=new Float64Array(count), edgeData=new Float64Array(edgeStride*count);
  for (let index=0;index<count;index++) {
    const edge=edges[index], base=edgeStride*index;
    angles[index]=ordered[index].angle;
    edgeData[base]=edge.x;
    edgeData[base+1]=edge.z;
    edgeData[base+2]=edge.cross;
    edgeData[base+3]=edge.a.x;
    edgeData[base+4]=edge.a.z;
  }
  // Edges can be selected by heading when the outline winds once around the origin inside the unit square.
  const sectored=innerRadius>=.05 && edges.every(edge=>edge.cross>0)
    && ordered.every(({x,z})=>Math.abs(x)<=1.000001 && Math.abs(z)<=1.000001);
  return {ordered,edges,innerRadius,inlets,count,angles,edgeData,sectored,
    innerRadiusSq:innerRadius**2,hits:new Float64Array(count)};
}

function borderProfile(map) {
  if (map===profileMap) return cachedProfile;
  let profile=profiles.get(map);
  if (!profile) {
    profile=makeProfile(baseOutline(map.seed));
    profiles.set(map,profile);
  }
  profileMap=map;
  cachedProfile=profile;
  return profile;
}

// Counts the outline points at or before a heading. The edge of a heading starts at the last of them.
function headingRank(angles,count,angle) {
  let left=0, right=count;
  while (left<right) {
    const middle=(left+right)>>>1;
    if (angles[middle]<=angle) left=middle+1;
    else right=middle;
  }
  return left;
}

function extent(profile,x,z) {
  if (x===0 && z===0) return 0;
  return extentAlong(profile,x,z,Math.atan2(z,x));
}

function extentAlong(profile,x,z,angle) {
  const {edgeData,count}=profile;
  const base=edgeStride*((headingRank(profile.angles,count,angle)+count-1)%count);
  return (x*edgeData[base+1]-z*edgeData[base])/edgeData[base+2];
}

export function generateMap(seed) {
  seed=seed>>>0;
  const random=seededRandom(seed);
  // Only gameplay coordinates rotate. The field outline stays in world coordinates.
  const angle=(random()-.5)*Math.PI*.65;
  const map={seed,angle,relief:4,riverbeds:true};
  const sides=[-1,1];
  const reach=Math.hypot(2*W,2*H);
  const castleLimit=Math.min(...sides.map(side=>Math.abs(clampToBattlefield(map,0,side*reach,4).z)));
  let depth=castleLimit*(.92+random()*.08)-9;
  while (!sides.every(side=>footprintFits(map,0,side*depth,castleFoundationRadius,castleFoundationRadius))) {
    depth--;
  }
  map.castleDepth=depth;
  const local=battlefieldOutline(map).map(({x,z})=>rotateBattlefieldPoint(x,z,-angle));
  map.halfWidth=Math.max(...local.map(point=>Math.abs(point.x)));
  map.halfDepth=Math.max(...local.map(point=>Math.abs(point.z)));
  const towerClearance=TOWER_SPAWN_RADIUS*towerScale(map)+1;
  const towerZLimit=Math.min(24,map.halfDepth/3-towerClearance);
  map.towerX=72+random()*68;
  map.towerZ=(random()*2-1)*towerZLimit;
  while (!sides.every(side=>footprintFits(map,side*map.towerX,side*map.towerZ,towerClearance,towerClearance))) {
    map.towerX*=.95;
    map.towerZ*=.95;
  }
  return map;
}

function footprintFits(map,x,z,width,depth) {
  const corners=[{x:x-width,z:z-depth},{x:x+width,z:z-depth},{x:x+width,z:z+depth},{x:x-width,z:z+depth}];
  return corners.every((point,index)=>battlefieldSegmentFits(map,point,corners.at(index-1)));
}

export function onBattlefieldWorld(map,x,z,margin=0) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (!map) return Math.abs(x)<=W/2-margin+tolerance && Math.abs(z)<=H/2-margin+tolerance;
  const nx=x/(fullSize.halfWidth-margin), nz=z/(fullSize.halfDepth-margin);
  const profile=borderProfile(map);
  return nx*nx+nz*nz<=profile.innerRadiusSq || extent(profile,nx,nz)<=borderLimit;
}

export function onBattlefield(map,x,z,margin=0) {
  if (!map) return onBattlefieldWorld(map,x,z,margin);
  loadRotation(map.angle);
  return onBattlefieldWorld(map,x*rotationCosine+z*rotationSine,z*rotationCosine-x*rotationSine,margin);
}

export function clampToBattlefield(map,x,z,margin=0) {
  const size=battlefieldSize(map), halfWidth=size.halfWidth-margin, halfDepth=size.halfDepth-margin;
  if (!map) return {
    x:Math.max(-halfWidth,Math.min(halfWidth,x)),
    z:Math.max(-halfDepth,Math.min(halfDepth,z))
  };
  loadRotation(map.angle);
  const worldX=x*rotationCosine+z*rotationSine, worldZ=z*rotationCosine-x*rotationSine;
  const scale=1/Math.max(1,extent(borderProfile(map),worldX/halfWidth,worldZ/halfDepth));
  return {x:x*scale,z:z*scale};
}

export function battlefieldOutline(map,margin=0) {
  if (!map) return [{x:-W/2,z:-H/2},{x:W/2,z:-H/2},{x:W/2,z:H/2},{x:-W/2,z:H/2}];
  return borderProfile(map).ordered.map(({x,z})=>({x:x*(fullSize.halfWidth-margin),z:z*(fullSize.halfDepth-margin)}));
}

// The border tests take points in world coordinates divided by the field half-size.
// A crossing lies on the segment and on its edge, so it shares a heading with both.
// The margins are far wider than the rounding of the crossing test, which moves a
// crossing by less than 1e-5 of the field half-size when both ends are within reach.
const headingMargin=.01, straightMargin=.1, sectorReachSq=2.25;

function segmentFits(profile,fromX,fromZ,toX,toZ) {
  const radiusSq=profile.innerRadiusSq;
  const fromSq=fromX**2+fromZ**2, toSq=toX**2+toZ**2;
  if (fromSq<=radiusSq && toSq<=radiusSq) return true;
  const fromAngle=Math.atan2(fromZ,fromX), toAngle=Math.atan2(toZ,toX);
  if ((fromX!==0 || fromZ!==0) && extentAlong(profile,fromX,fromZ,fromAngle)>borderLimit) return false;
  if ((toX!==0 || toZ!==0) && extentAlong(profile,toX,toZ,toAngle)>borderLimit) return false;
  const dx=toX-fromX, dz=toZ-fromZ;
  const {edgeData,hits,count:edgeCount}=profile;
  // Test every edge unless the headings swept by the segment select a shorter run.
  let firstEdge=0, lastEdge=edgeCount-1;
  if (profile.sectored && fromSq<=sectorReachSq && toSq<=sectorReachSq) {
    const low=Math.min(fromAngle,toAngle), high=Math.max(fromAngle,toAngle), span=high-low;
    let first=0, last=edgeCount;
    if (span<Math.PI-straightMargin && low-headingMargin>=-Math.PI && high+headingMargin<=Math.PI) {
      first=headingRank(profile.angles,edgeCount,low-headingMargin)-1;
      last=headingRank(profile.angles,edgeCount,high+headingMargin)-1;
    } else if (span>Math.PI+straightMargin) {
      // The segment crosses the negative x axis, where headings wrap around.
      first=headingRank(profile.angles,edgeCount,high-headingMargin)-1;
      last=headingRank(profile.angles,edgeCount,low+headingMargin)-1+edgeCount;
    }
    if (last-first<edgeCount) {
      firstEdge=first;
      lastEdge=last;
    }
  }
  let count=0;
  for (let edge=firstEdge;edge<=lastEdge;edge++) {
    const base=edgeStride*(edge<0 ? edge+edgeCount : edge>=edgeCount ? edge-edgeCount : edge);
    const edgeX=edgeData[base], edgeZ=edgeData[base+1];
    const divisor=dx*edgeZ-dz*edgeX;
    if (Math.abs(divisor)<tolerance) continue;
    const x=edgeData[base+3]-fromX, z=edgeData[base+4]-fromZ;
    const along=(x*edgeZ-z*edgeX)/divisor;
    if (!(along>0 && along<1)) continue;
    const across=(x*dz-z*dx)/divisor;
    if (across>=-tolerance && across<=borderLimit) {
      // Keep the crossings in ascending order.
      let slot=count++;
      while (slot>0 && hits[slot-1]>along) {
        hits[slot]=hits[slot-1];
        slot--;
      }
      hits[slot]=along;
    }
  }
  // The middle of each span between crossings must lie inside the border.
  let previous=0;
  for (let index=0;index<count;index++) {
    const end=hits[index], t=(previous+end)/2;
    if (!(extent(profile,fromX+t*dx,fromZ+t*dz)<=borderLimit)) return false;
    previous=end;
  }
  const t=(previous+1)/2;
  return extent(profile,fromX+t*dx,fromZ+t*dz)<=borderLimit;
}

export function battlefieldSegmentFits(map,from,to,margin=0) {
  if (!map) return true;
  const profile=borderProfile(map);
  loadRotation(map.angle);
  const cosine=rotationCosine, sine=rotationSine;
  const halfWidth=fullSize.halfWidth-margin, halfDepth=fullSize.halfDepth-margin;
  const fromX=from.x, fromZ=from.z, toX=to.x, toZ=to.z;
  return segmentFits(profile,(fromX*cosine+fromZ*sine)/halfWidth,(fromZ*cosine-fromX*sine)/halfDepth,
    (toX*cosine+toZ*sine)/halfWidth,(toZ*cosine-toX*sine)/halfDepth);
}

export function battlefieldDetour(map,from,x,z,margin) {
  if (!map) return null;
  const profile=borderProfile(map);
  loadRotation(map.angle);
  const cosine=rotationCosine, sine=rotationSine;
  const halfWidth=fullSize.halfWidth-margin, halfDepth=fullSize.halfDepth-margin;
  const fromX=from.x, fromZ=from.z;
  const startX=(fromX*cosine+fromZ*sine)/halfWidth, startZ=(fromZ*cosine-fromX*sine)/halfDepth;
  let endX=(x*cosine+z*sine)/halfWidth, endZ=(z*cosine-x*sine)/halfDepth, clamped=null;
  if (segmentFits(profile,startX,startZ,endX,endZ)) return null;
  if (extent(profile,startX,startZ)>borderLimit) return clampToBattlefield(map,fromX,fromZ,margin);
  const reach=extent(profile,endX,endZ);
  if (reach>borderLimit) {
    endX/=reach;
    endZ/=reach;
    clamped={x:x/reach,z:z/reach};
    x=clamped.x;
    z=clamped.z;
    if (Math.hypot(x-fromX,z-fromZ)<=tolerance) return null;
  }
  if (clamped && segmentFits(profile,startX,startZ,endX,endZ)) return clamped;

  // The border is star-shaped, so the center provides a clear fallback.
  let waypoint={x:0,z:0}, distance=Math.hypot(fromX,fromZ)+Math.hypot(x,z);
  loadRotation(-map.angle);
  const localCosine=rotationCosine, localSine=rotationSine;
  for (const inlet of profile.inlets) {
    const pointX=inlet.x*.96, pointZ=inlet.z*.96;
    const worldX=pointX*halfWidth, worldZ=pointZ*halfDepth;
    const localX=worldX*localCosine+worldZ*localSine, localZ=worldZ*localCosine-worldX*localSine;
    const length=Math.hypot(localX-fromX,localZ-fromZ)+Math.hypot(localX-x,localZ-z);
    if (length<distance && segmentFits(profile,startX,startZ,pointX,pointZ) && segmentFits(profile,pointX,pointZ,endX,endZ)) {
      waypoint={x:localX,z:localZ};
      distance=length;
    }
  }
  return waypoint;
}

// Gameplay rotates by the map angle and back, so the last two angles cover nearly every call.
// Zero is never cached because 0 and -0 compare equal and have sines of opposite sign.
let firstAngle=NaN, firstCosine=1, firstSine=0, secondAngle=NaN, secondCosine=1, secondSine=0;
let rotationCosine=1, rotationSine=0;
function loadRotation(angle) {
  if (angle===firstAngle) {
    rotationCosine=firstCosine;
    rotationSine=firstSine;
  } else if (angle===secondAngle) {
    rotationCosine=secondCosine;
    rotationSine=secondSine;
  } else {
    rotationCosine=Math.cos(angle);
    rotationSine=Math.sin(angle);
    if (typeof angle!=='number' || angle===0 || angle!==angle) return;
    secondAngle=firstAngle;
    secondCosine=firstCosine;
    secondSine=firstSine;
    firstAngle=angle;
    firstCosine=rotationCosine;
    firstSine=rotationSine;
  }
}

export function rotateBattlefieldPoint(x,z,angle) {
  loadRotation(angle);
  return {x:x*rotationCosine+z*rotationSine,z:z*rotationCosine-x*rotationSine};
}

// Forests. One deterministic layout per map feeds both the scenery and the rules,
// so the trees players see are the trees that hide troops.
const forestRecords=new Map();
// Rules count trees within this reach of each cell centre. Three trunks make woods.
export const FOREST_CELL=2, FOREST_REACH=3.5, FOREST_MIN_TREES=3;

// Keyed by content: guests and tests rebuild equal map objects for the same seed.
function forestRecord(map) {
  const key=map ? [map.seed,map.angle,map.relief,map.riverbeds,map.castleDepth,map.towerX,map.towerZ].join(':') : 'classic';
  let record=forestRecords.get(key);
  if (!record) {
    if (forestRecords.size>=6) forestRecords.delete(forestRecords.keys().next().value);
    forestRecords.set(key,record={trees:new Map()});
  }
  return record;
}

function rampBetween(x,min,max) {
  if (x<=min) return 0;
  if (x>=max) return 1;
  x=(x-min)/(max-min);
  return x*x*(3-2*x);
}

// Signed distance to the walkable outline on a 3-tile world grid: negative inside.
export function perimeterDistances(map) {
  const record=forestRecord(map);
  if (record.perimeter) return record.perimeter;
  const margin=movementMargin(map), outline=battlefieldOutline(map,margin), range=18, forestRange=180;
  const width=2*(Math.max(...outline.map(p=>Math.abs(p.x)))+forestRange);
  const depth=2*(Math.max(...outline.map(p=>Math.abs(p.z)))+forestRange);
  const columns=Math.ceil(width/3), rows=Math.ceil(depth/3);
  const values=new Uint8Array(columns*rows);
  const distances=new Float32Array(columns*rows).fill(NaN);
  const edges=outline.map(({x,z},index)=>{
    const end=outline[(index+1)%outline.length], dx=end.x-x, dz=end.z-z;
    return {x,z,dx,dz,lengthSq:dx*dx+dz*dz};
  });
  // Cells are measured on first use. The rules only read the cells near the field.
  function measure(index) {
    const row=Math.floor(index/columns), column=index-row*columns;
    const z=((row+.5)/rows-.5)*depth, x=((column+.5)/columns-.5)*width;
    if (onBattlefieldWorld(map,x,z,margin+3*range)) return distances[index]=-3*range;
    const inside=onBattlefieldWorld(map,x,z,margin);
    let distanceSq=forestRange*forestRange;
    for (const edge of edges) {
      const ax=x-edge.x, az=z-edge.z;
      const t=Math.max(0,Math.min(1,(ax*edge.dx+az*edge.dz)/edge.lengthSq));
      distanceSq=Math.min(distanceSq,(ax-t*edge.dx)**2+(az-t*edge.dz)**2);
    }
    distances[index]=(inside ? -1 : 1)*Math.sqrt(distanceSq);
    values[index]=Math.round(255*Math.max(0,Math.min(1,1+distances[index]/range)));
    return distances[index];
  }
  function sample(x,z) {
    const column=Math.max(0,Math.min(columns-1,Math.floor((x/width+.5)*columns)));
    const row=Math.max(0,Math.min(rows-1,Math.floor((z/depth+.5)*rows)));
    const index=row*columns+column, distance=distances[index];
    return distance===distance ? distance : measure(index);
  }
  // The renderer's mist texture needs every cell.
  function texels() {
    for (let index=0;index<distances.length;index++) if (distances[index]!==distances[index]) measure(index);
    return values;
  }
  return record.perimeter={width,depth,columns,rows,texels,sample};
}

// Woodland and scrub noise in world coordinates.
export function vegetationCover(map,x,z) {
  const noiseSeed=(map?.seed??367)^0x7d42ee6b, stretch=map ? 1 : .75;
  const drift=13*perlin(noiseSeed^0xd08ca2e7,x,z,55*stretch);
  const woodland=.78*perlin(noiseSeed,x+drift,z-drift,58*stretch)
    +.22*perlin(noiseSeed^0x609a7def,x,z,20*stretch);
  const scrub=.67*perlin(noiseSeed^0x1350d37b,x,z,27*stretch)
    +.33*perlin(noiseSeed^0x53cfe53b,x+drift,z,11*stretch);
  return {woodland,scrub};
}

// Density of the forest that surrounds the field, from the signed perimeter distance.
export function forestFringe(distance,woodland,scrub) {
  // Local bends in the fringe let small groups cross onto the field.
  const edge=distance+28*woodland+14*scrub;
  const fringe=.12*rampBetween(edge,-24,8);
  const interior=.8*rampBetween(edge,-4,150);
  const grove=rampBetween(.78*woodland+.22*scrub,-.32,.15);
  return (fringe+interior)*(.62+.38*grove);
}

// Trees in world coordinates within `radius` of the origin: {x,z,size,style,distant}.
// The renderer passes its backdrop radius; trees inside a smaller radius do not depend on it.
export function forestTrees(map,radius,{village=false}={}) {
  const {trees}=forestRecord(map), key=radius+':'+village;
  let layout=trees.get(key);
  if (!layout) {
    if (trees.size>=4) trees.delete(trees.keys().next().value);
    layout=plantForest(map,radius,village);
    trees.set(key,layout);
  }
  return layout;
}

function plantForest(map,radius,village) {
  const angle=map?.angle??0, cosine=Math.cos(angle), sine=Math.sin(angle), cellSize=4;
  const noiseSeed=(map?.seed??367)^0x7d42ee6b;
  const {halfWidth,halfDepth}=battlefieldSize(map);
  const castleDepth=map?.castleDepth??H/2-4, scale=castleScale(map);
  const towers=map ? [{x:-map.towerX,z:-map.towerZ},{x:map.towerX,z:map.towerZ}] : [{x:-W/3,z:0},{x:W/3,z:0}];
  // Home scenery is clipped to the current settlement by the renderer.
  const clearings=village ? [] : [castleDepth,-castleDepth].map(z=>({x:0,z,radius:5.4*scale+8}))
    .concat(towers.map(tower=>({...tower,radius:TOWER_SPAWN_RADIUS*towerScale(map)+4})));
  const surface=battlefieldElevation(map), river=surface?.river;
  const borderDistanceAt=perimeterDistances(map).sample;
  const layout=[];
  let seed=0;
  const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  function riverbed(x,z,padding) {
    if (!river) return false;
    // The outer scenery continues the cross-section at the nearest grid edge.
    const sx=Math.max(-surface.halfWidth,Math.min(surface.halfWidth-1e-6,x));
    const sz=Math.max(-surface.halfDepth,Math.min(surface.halfDepth-1e-6,z));
    return onRiverbed(river,sx,sz,padding);
  }
  function clearOf(x,z,padding) {
    const site=rotateBattlefieldPoint(x,z,-angle);
    return !clearings.some(area=>(site.x-area.x)**2+(site.z-area.z)**2<area.radius**2)
      && elevationPace(map,site,site,padding)>0;
  }
  const occupied=new Map();
  function occupiedNear(x,z,reach) {
    const column=Math.floor(x/cellSize), row=Math.floor(z/cellSize), reachSq=reach*reach;
    for (let j=row-1;j<=row+1;j++) {
      const columns=occupied.get(j);
      if (!columns) continue;
      for (let i=column-1;i<=column+1;i++) {
        const plants=columns.get(i);
        if (plants) for (const plant of plants) if ((x-plant.x)**2+(z-plant.z)**2<reachSq) return true;
      }
    }
    return false;
  }
  function plant(x,z,size,style,distant) {
    const column=Math.floor(x/cellSize), row=Math.floor(z/cellSize);
    if (!occupied.has(row)) occupied.set(row,new Map());
    const columns=occupied.get(row);
    if (!columns.has(column)) columns.set(column,[]);
    columns.get(column).push({x,z});
    layout.push({x,z,size,style,distant});
  }
  // Follow the contour by distance so short polygon edges don't bunch up the trees,
  // with a wandering inner edge on the visible side of the perimeter mist.
  const outline=battlefieldOutline(map,movementMargin(map));
  seed=noiseSeed^0x3f896ea1;
  let nextTree=rand()*3;
  for (let i=0;i<outline.length;i++) {
    const a=outline[i], b=outline[(i+1)%outline.length];
    const dx=b.x-a.x, dz=b.z-a.z, length=Math.hypot(dx,dz);
    if (!length) continue;
    const inward=(a.x*dz-a.z*dx>=0 ? 1 : -1)/length;
    while (nextTree<length) {
      const t=nextTree/length, x=a.x+t*dx, z=a.z+t*dz;
      const bend=perlin(noiseSeed^0xa6194c7b,x,z,19);
      const inset=11+6*bend+3*(rand()-.5);
      const tx=x-dz*inward*inset, tz=z+dx*inward*inset;
      nextTree+=2.6+2.1*rand();
      if (occupiedNear(tx,tz,2) || riverbed(tx,tz,1.8) || !clearOf(tx,tz,1)) continue;
      const size=.9+.58*rand();
      plant(tx,tz,size,rand(),false);
    }
    nextTree-=length;
  }
  // Anchor cells to the world origin and space them farther apart beyond the field,
  // keeping the dense fringe while the backdrop forest thins out.
  function cells(spacing,extent,maxSpacing,limit) {
    const centers=[];
    for (let edge=0;edge<limit;) {
      const beyondField=Math.max(0,edge-extent);
      const spacingLimit=maxSpacing+Math.max(0,beyondField-105)/8;
      const width=Math.min(spacingLimit,spacing*(1+beyondField/48));
      centers.push({center:edge+width/2,width});
      edge+=width;
    }
    return centers;
  }
  const xs=cells(3,halfWidth,5.2,radius), zs=cells(3,halfDepth,5.2,radius);
  for (let row=-zs.length;row<zs.length;row++) for (let col=-xs.length;col<xs.length;col++) {
    const cx=xs[col<0 ? ~col : col], cz=zs[row<0 ? ~row : row];
    seed=(noiseSeed^4^Math.imul(col,0x1b873593)^Math.imul(row,0xcc9e2d51))>>>0;
    seed=Math.imul(seed^(seed>>>16),0x85ebca6b)>>>0;
    const x=(col<0 ? -cx.center : cx.center)+(rand()-.5)*cx.width*.87;
    const z=(row<0 ? -cz.center : cz.center)+(rand()-.5)*cz.width*.87;
    if (Math.max(Math.abs(x),Math.abs(z))>radius) continue;
    const {woodland,scrub}=vegetationCover(map,x,z), openLane=village ? 1 : rampBetween(Math.abs(x*cosine-z*sine),9,23);
    const canopy=rampBetween(woodland,.128,.274);
    const distance=borderDistanceAt(x,z), forest=forestFringe(distance,woodland,scrub);
    if (rand()>=Math.max(canopy**2*openLane,forest) || occupiedNear(x,z,2.3) || !clearOf(x,z,1.4)
      || riverbed(x,z,1.5)) continue;
    const scale=.72+rand()*.62;
    const size=scale*(1+forest*(.18+.28*rand()));
    plant(x,z,size,rand(),distance>=70);
  }
  return layout;
}

function spreadCanopyCells(grid,columns,value) {
  const result=grid.slice();
  for (let row=1;row<columns-1;row++) for (let column=1;column<columns-1;column++) {
    const index=row*columns+column;
    if (grid[index]===value) continue;
    for (let dz=-1;dz<=1;dz++) {
      const neighbor=index+dz*columns;
      if (grid[neighbor-1]===value || grid[neighbor]===value || grid[neighbor+1]===value) {
        result[index]=value;
        break;
      }
    }
  }
  return result;
}

// Woods for the rules: a world grid of FOREST_CELL tiles where at least FOREST_MIN_TREES
// trunks stand within FOREST_REACH of the cell centre. Takes gameplay coordinates.
export function forestCanopy(map) {
  if (!map) return null;
  const record=forestRecord(map);
  if (record.canopy) return record.canopy;
  const outline=battlefieldOutline(map,movementMargin(map));
  const extent=Math.ceil(Math.max(...outline.map(p=>Math.max(Math.abs(p.x),Math.abs(p.z))))+2*FOREST_REACH);
  // Reuse a wider scenery layout when the renderer already planted one: trees well
  // inside its radius are the same.
  const radius=extent+8;
  let trees;
  for (const [key,layout] of record.trees) {
    const [wider,castle]=key.split(':').map(Number);
    if (wider>=radius+16 && castle===5.4) {
      trees=layout.filter(({x,z})=>Math.max(Math.abs(x),Math.abs(z))<=radius);
      break;
    }
  }
  trees??=forestTrees(map,radius);
  const columns=Math.ceil(2*extent/FOREST_CELL), size=columns*columns;
  const counts=new Uint8Array(size);
  const span=Math.ceil(FOREST_REACH/FOREST_CELL);
  for (const {x,z} of trees) {
    const column=Math.floor((x+extent)/FOREST_CELL), row=Math.floor((z+extent)/FOREST_CELL);
    for (let r=row-span;r<=row+span;r++) for (let c=column-span;c<=column+span;c++) {
      if (r<0 || c<0 || r>=columns || c>=columns) continue;
      const cx=(c+.5)*FOREST_CELL-extent, cz=(r+.5)*FOREST_CELL-extent;
      if ((cx-x)**2+(cz-z)**2<=FOREST_REACH**2 && counts[r*columns+c]<255) counts[r*columns+c]++;
    }
  }
  const woods=counts.map(count=>count>=FOREST_MIN_TREES ? 1 : 0);
  // Expand by one cell, then shrink by one to close short gaps inside a grove.
  const concealment=spreadCanopyCells(spreadCanopyCells(woods,columns,1),columns,0);
  // Keep the original woodland at the edge of the sampled grid.
  for (let index=0;index<size;index++) concealment[index]|=woods[index];
  function worldCell(x,z) {
    const column=Math.floor((x+extent)/FOREST_CELL), row=Math.floor((z+extent)/FOREST_CELL);
    return column>=0 && row>=0 && column<columns && row<columns ? row*columns+column : -1;
  }
  const angle=map.angle;
  function gameplayCell(x,z) {
    const point=rotateBattlefieldPoint(x,z,angle);
    return worldCell(point.x,point.z);
  }
  return record.canopy={trees,woods,columns,extent,cell:FOREST_CELL,
    woodsAtWorld:(x,z)=>woods[worldCell(x,z)]===1,
    woodsAt:(x,z)=>woods[gameplayCell(x,z)]===1,
    concealmentAt:(x,z)=>concealment[gameplayCell(x,z)]===1};
}
