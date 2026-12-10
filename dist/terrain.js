import {riverCandidates,shapeRiverTiles,submergedRiverTriangles} from './rivers.js?v=river-reflections1';

export const W = 180, H = 120;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const TOWER_RADIUS = 5, TOWER_SPAWN_RADIUS = 6;

const defaultBounds={halfWidth:W/2,halfDepth:H/2};
const fullSize={halfWidth:W,halfDepth:H};
const profiles=new WeakMap();
const elevations=new WeakMap();
const tolerance=1e-8;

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

function landform(map,x,z,minimumWidth=0) {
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
  const landscape=makeProfile(baseOutline(map.seed));
  const foundations=[-1,1].flatMap(side=>[
    {...rotateBattlefieldPoint(0,side*map.castleDepth,map.angle),radius:15},
    {...rotateBattlefieldPoint(towerBuildingX(map,side*map.towerX),side*map.towerZ,map.angle),radius:7}
  ]).map(point=>({...point,height:landform(map,point.x,point.z)}));
  for (let row=0;row<elevationRows;row++) {
    for (let column=0;column<elevationColumns;column++) {
      const index=row*elevationColumns+column;
      const minWidth=passWidths?.[index]??0;
      if (passWidths && !minWidth) continue;
      const x=column*elevationSpacing-elevationHalfWidth, z=row*elevationSpacing-elevationHalfDepth;
      // Extend the relief through the forest before feathering along the organic outline.
      const backdrop=smoothstep((1.23-extent(landscape,x/W,z/H))/.14);
      if (!backdrop) continue;
      let height=landform(map,x,z,minWidth);
      for (const foundation of foundations) {
        const dx=x-foundation.x, dz=z-foundation.z, radius=foundation.radius+19;
        if (dx*dx+dz*dz>=radius*radius) continue;
        const blend=smoothstep((Math.hypot(dx,dz)-foundation.radius)/19);
        height=foundation.height+(height-foundation.height)*blend;
      }
      heights[index]=height*backdrop;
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

function keepLandformsConnected(map,heights,pace) {
  const columns=elevationColumns-1, rows=elevationRows-1;
  const inside=new Uint8Array(pace.length), queue=new Int32Array(pace.length);
  for (let row=0;row<rows;row++) for (let column=0;column<columns;column++) {
    const x=(column+.5)*elevationSpacing-elevationHalfWidth, z=(row+.5)*elevationSpacing-elevationHalfDepth;
    inside[row*columns+column]=onBattlefieldWorld(map,x,z,1.5);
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
          if (!onBattlefieldWorld(map,x,z,1.5)) continue;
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

export function battlefieldElevation(map) {
  if (!map) return null;
  if (elevations.has(map)) return elevations.get(map);
  const heights=new Float32Array(elevationColumns*elevationRows);
  if (map.relief) fillLandforms(map,heights);
  else fillLegacyTerraces(map,heights);
  const stride=elevationColumns-1;
  const pace=new Float32Array(stride*(elevationRows-1)).fill(1);
  if (map.relief) {
    gradeLandforms(heights,pace);
    keepLandformsConnected(map,heights,pace);
  }
  const surface={
    heights, pace, slowRows:map.relief ? slowRowRanges(pace) : [],
    spacing:elevationSpacing, columns:elevationColumns, rows:elevationRows,
    halfWidth:elevationHalfWidth, halfDepth:elevationHalfDepth,
    heightAt:(x,z)=>heightOnGrid(heights,x,z)
  };
  if (map.relief && map.riverbeds) fillRiverLandforms(map,surface);
  elevations.set(map,surface);
  return surface;
}

function gridPoint(map,point) {
  return worldGridPoint(rotateBattlefieldPoint(point.x,point.z,map.angle));
}

function worldGridPoint({x,z}) {
  return {x:(x+elevationHalfWidth)/elevationSpacing,z:(z+elevationHalfDepth)/elevationSpacing};
}

export function elevationPace(map,from,to=from,radius=0) {
  if (!map?.relief) return 1;
  const {pace,slowRows}=battlefieldElevation(map);
  const a=gridPoint(map,from), b=from===to ? a : gridPoint(map,to);
  return sweepPace(pace,slowRows,a,b,radius);
}

function sweepPace(pace,slowRows,a,b,radius) {
  const clearance=radius/elevationSpacing;
  const near=Math.min(a.z,b.z)-clearance, far=Math.max(a.z,b.z)+clearance;
  const start=a.z<=b.z ? a : b, end=start===a ? b : a;
  const dx=end.x-start.x, dz=end.z-start.z, stride=elevationColumns-1;
  let speed=1;
  // Sweep the clearance through each intersected row of the height grid.
  for (let row=Math.max(0,Math.floor(near));row<=Math.min(elevationRows-2,Math.floor(far));row++) {
    const enter=dz ? Math.max(0,(row-clearance-start.z)/dz) : 0;
    const exit=dz ? Math.min(1,(row+1+clearance-start.z)/dz) : 1;
    const x0=start.x+dx*enter, x1=start.x+dx*exit;
    const first=Math.max(slowRows[row].first,Math.floor(Math.min(x0,x1)-clearance));
    const last=Math.min(slowRows[row].last,Math.floor(Math.max(x0,x1)+clearance));
    for (let column=first;column<=last;column++) {
      const value=pace[row*stride+column];
      if (!value) return 0;
      speed=Math.min(speed,value);
    }
  }
  return speed;
}

export function findCliffPath(map,from,to,paceBetween) {
  const stride=elevationColumns-1, rows=elevationRows-1;
  const point=index=>rotateBattlefieldPoint((index%stride+.5)*elevationSpacing-elevationHalfWidth,
    (Math.floor(index/stride)+.5)*elevationSpacing-elevationHalfDepth,-map.angle);
  function nearest(position,connected) {
    const grid=gridPoint(map,position);
    const x=Math.floor(grid.x), z=Math.floor(grid.z);
    let best=-1, distance=Infinity;
    for (let row=Math.max(0,z-5);row<=Math.min(rows-1,z+5);row++) {
      for (let column=Math.max(0,x-5);column<=Math.min(stride-1,x+5);column++) {
        const cost=(column+.5-grid.x)**2+(row+.5-grid.z)**2;
        if (cost>=distance) continue;
        const index=row*stride+column, candidate=point(index);
        if (!paceBetween(connected ? position : candidate,candidate)) continue;
        best=index;
        distance=cost;
      }
    }
    return best;
  }
  const start=nearest(from,true), end=nearest(to,false);
  if (start<0 || end<0) return [];
  const goal=point(end), scores=new Float64Array(stride*rows).fill(Infinity);
  const parents=new Int32Array(scores.length).fill(-1);
  const open=[];
  function push(entry) {
    let index=open.length;
    open.push(entry);
    while (index>0) {
      const parent=(index-1)>>>1;
      if (open[parent].priority<=entry.priority) break;
      open[index]=open[parent];
      index=parent;
    }
    open[index]=entry;
  }
  function pop() {
    const first=open[0], last=open.pop();
    if (!open.length) return first;
    let index=0;
    while (2*index+1<open.length) {
      let child=2*index+1;
      if (open[child+1]?.priority<open[child].priority) child++;
      if (open[child].priority>=last.priority) break;
      open[index]=open[child];
      index=child;
    }
    open[index]=last;
    return first;
  }
  scores[start]=0;
  push({index:start,cost:0,priority:0});
  while (open.length) {
    const {index,cost}=pop();
    if (cost!==scores[index]) continue;
    if (index===end) {
      const path=[];
      for (let current=end;current!==-1;current=parents[current]) path.push(point(current));
      return path.reverse();
    }
    const current=point(index), row=Math.floor(index/stride), column=index%stride;
    for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
      const x=column+dx, z=row+dz;
      if ((!dx && !dz) || x<0 || x>=stride || z<0 || z>=rows) continue;
      const next=z*stride+x, step=(dx && dz ? Math.SQRT2 : 1)*elevationSpacing;
      if (cost+step>=scores[next]) continue;
      const target=point(next), pace=paceBetween(current,target);
      if (!pace) continue;
      const total=cost+step/pace;
      if (total>=scores[next]) continue;
      scores[next]=total;
      parents[next]=index;
      push({index:next,cost:total,priority:total+Math.hypot(target.x-goal.x,target.z-goal.z)});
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

function recessRim(depth) {
  return [
    [-26,-11],[-21,-8],[-17,-2],[-15,7],[-12,11],[-7,12],[-2,11],
    [5,13],[11,11],[15,8],[17,0],[21,-8],[27,-12]
  ].map(([x,offset])=>({x,z:depth+offset}));
}

function withCastleRecesses(map,outline) {
  const depth=map.castleDepth, opening={x:32,z:depth-14};
  const angleLimit=opening.x/opening.z;
  const base=makeProfile(outline);
  const rim=recessRim(depth);
  const recesses=[-1,1].flatMap(side=>{
    const shoulders=[-opening.x,opening.x].map(x=>{
      const point=normalizedPoint(map,x*side,opening.z*side,0);
      const boundary=extent(base,point.x,point.z);
      return {x:point.x/boundary,z:point.z/boundary};
    });
    return shoulders.concat(rim.map(({x,z})=>normalizedPoint(map,x*side,z*side,0)));
  });
  return outline.filter(({x,z})=>{
    const local=rotateBattlefieldPoint(x*fullSize.halfWidth,z*fullSize.halfDepth,-map.angle);
    return Math.abs(local.x)>Math.abs(local.z)*angleLimit;
  }).concat(recesses);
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
  return {ordered,edges,innerRadius,inlets};
}

function borderProfile(map) {
  if (profiles.has(map)) return profiles.get(map);
  const outline=baseOutline(map.seed);
  const profile=makeProfile(map.castleDepth ? withCastleRecesses(map,outline) : outline);
  profiles.set(map,profile);
  return profile;
}

function extent(profile,x,z) {
  if (x===0 && z===0) return 0;
  const angle=Math.atan2(z,x);
  const {ordered,edges}=profile;
  let left=0, right=ordered.length;
  while (left<right) {
    const middle=(left+right)>>>1;
    if (ordered[middle].angle<=angle) left=middle+1;
    else right=middle;
  }
  const edge=edges[(left+edges.length-1)%edges.length];
  return cross(x,z,edge.x,edge.z)/edge.cross;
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
  while (!sides.every(side=>recessRim(depth).every(({x,z})=>onBattlefield(map,x*side,z*side)))) {
    depth--;
  }
  map.castleDepth=depth;
  profiles.delete(map);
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
  return nx*nx+nz*nz<=profile.innerRadius**2 || extent(profile,nx,nz)<=1+tolerance;
}

export function onBattlefield(map,x,z,margin=0) {
  if (!map) return onBattlefieldWorld(map,x,z,margin);
  const world=rotateBattlefieldPoint(x,z,map.angle);
  return onBattlefieldWorld(map,world.x,world.z,margin);
}

export function clampToBattlefield(map,x,z,margin=0) {
  const size=battlefieldSize(map), halfWidth=size.halfWidth-margin, halfDepth=size.halfDepth-margin;
  if (!map) return {
    x:Math.max(-halfWidth,Math.min(halfWidth,x)),
    z:Math.max(-halfDepth,Math.min(halfDepth,z))
  };
  const world=rotateBattlefieldPoint(x,z,map.angle);
  const scale=1/Math.max(1,extent(borderProfile(map),world.x/halfWidth,world.z/halfDepth));
  return {x:x*scale,z:z*scale};
}

export function battlefieldOutline(map) {
  if (!map) return [{x:-W/2,z:-H/2},{x:W/2,z:-H/2},{x:W/2,z:H/2},{x:-W/2,z:H/2}];
  return borderProfile(map).ordered.map(({x,z})=>({x:x*fullSize.halfWidth,z:z*fullSize.halfDepth}));
}

function normalizedPoint(map,x,z,margin) {
  const world=rotateBattlefieldPoint(x,z,map.angle);
  return {x:world.x/(fullSize.halfWidth-margin),z:world.z/(fullSize.halfDepth-margin)};
}

function segmentFits(profile,from,to) {
  const radiusSq=profile.innerRadius**2;
  if (from.x**2+from.z**2<=radiusSq && to.x**2+to.z**2<=radiusSq) return true;
  if (extent(profile,from.x,from.z)>1+tolerance || extent(profile,to.x,to.z)>1+tolerance) return false;
  const dx=to.x-from.x, dz=to.z-from.z;
  const hits=[0,1];
  for (const edge of profile.edges) {
    const divisor=cross(dx,dz,edge.x,edge.z);
    if (Math.abs(divisor)<tolerance) continue;
    const x=edge.a.x-from.x, z=edge.a.z-from.z;
    const along=cross(x,z,edge.x,edge.z)/divisor;
    const across=cross(x,z,dx,dz)/divisor;
    if (along>0 && along<1 && across>=-tolerance && across<=1+tolerance) hits.push(along);
  }
  hits.sort((a,b)=>a-b);
  return hits.every((end,index)=>{
    if (index===0) return true;
    const t=(hits[index-1]+end)/2;
    return extent(profile,from.x+t*dx,from.z+t*dz)<=1+tolerance;
  });
}

export function battlefieldSegmentFits(map,from,to,margin=0) {
  return !map || segmentFits(borderProfile(map),normalizedPoint(map,from.x,from.z,margin),
    normalizedPoint(map,to.x,to.z,margin));
}

export function battlefieldDetour(map,from,x,z,margin) {
  if (!map) return null;
  const profile=borderProfile(map);
  const start=normalizedPoint(map,from.x,from.z,margin);
  let end=normalizedPoint(map,x,z,margin), clamped=null;
  if (segmentFits(profile,start,end)) return null;
  if (extent(profile,start.x,start.z)>1+tolerance) return clampToBattlefield(map,from.x,from.z,margin);
  const reach=extent(profile,end.x,end.z);
  if (reach>1+tolerance) {
    end={x:end.x/reach,z:end.z/reach};
    clamped={x:x/reach,z:z/reach};
    x=clamped.x;
    z=clamped.z;
    if (Math.hypot(x-from.x,z-from.z)<=tolerance) return null;
  }
  if (clamped && segmentFits(profile,start,end)) return clamped;

  // The border is star-shaped, so the center provides a clear fallback.
  let waypoint={x:0,z:0}, distance=Math.hypot(from.x,from.z)+Math.hypot(x,z);
  for (const inlet of profile.inlets) {
    const point={x:inlet.x*.96,z:inlet.z*.96};
    const local=rotateBattlefieldPoint(point.x*(fullSize.halfWidth-margin),point.z*(fullSize.halfDepth-margin),-map.angle);
    const length=Math.hypot(local.x-from.x,local.z-from.z)+Math.hypot(local.x-x,local.z-z);
    if (length<distance && segmentFits(profile,start,point) && segmentFits(profile,point,end)) {
      waypoint=local;
      distance=length;
    }
  }
  return waypoint;
}

export function rotateBattlefieldPoint(x,z,angle) {
  const cosine=Math.cos(angle), sine=Math.sin(angle);
  return {x:x*cosine+z*sine,z:z*cosine-x*sine};
}
