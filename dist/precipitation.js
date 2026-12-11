import * as T from './three.module.min.js';
import {MAX_TERRAIN_HEIGHT} from './terrain.js?v=optimization1';

const maxDrops=4600, maxImpacts=480;
const stormDensityIncrease=.65;
const maxRainDrops=Math.ceil(maxDrops*(1+stormDensityIncrease));
const cellSize=4;
const fallCeiling=45;
const rainFadeIn=.12;
const rainPace=1.3;
const nightRainColor=new T.Color(0x0b1528);

export function precipitationSurfaces() {
  const rows=new Map();
  let terrain;
  // Drops query the cells every frame, while tops change only with the scenery.
  // Index the cells in a flat grid, rebuilt on the first query after a change.
  let cells, cellHighest, firstRow, firstColumn, rowCount, columnCount;
  function indexCells() {
    let lastRow=-Infinity, lastColumn=-Infinity;
    firstRow=firstColumn=Infinity;
    for (const [row,columns] of rows) {
      firstRow=Math.min(firstRow,row);
      lastRow=Math.max(lastRow,row);
      for (const column of columns.keys()) {
        firstColumn=Math.min(firstColumn,column);
        lastColumn=Math.max(lastColumn,column);
      }
    }
    rowCount=Math.max(0,lastRow-firstRow+1);
    columnCount=Math.max(0,lastColumn-firstColumn+1);
    cells=new Array(rowCount*columnCount);
    // Empty cells keep NaN, which no height reaches.
    cellHighest=new Float64Array(cells.length).fill(NaN);
    for (const [row,columns] of rows) for (const [column,tops] of columns) {
      const cell=(row-firstRow)*columnCount+column-firstColumn;
      let highest=-Infinity;
      for (const top of tops) if (top.y>highest) highest=top.y;
      cells[cell]=tops;
      cellHighest[cell]=highest;
    }
  }
  function cellAt(x,z) {
    if (!cells) indexCells();
    const row=Math.floor(z/cellSize)-firstRow, column=Math.floor(x/cellSize)-firstColumn;
    return row>=0 && row<rowCount && column>=0 && column<columnCount ? row*columnCount+column : -1;
  }
  const waterAt=(x,z)=>terrain?.river?.depthAt(x,z)>0 ? terrain.river.level : -Infinity;
  return {
    highest:0,
    waterAt,
    reset(surface) {
      terrain=surface;
      this.highest=terrain ? MAX_TERRAIN_HEIGHT : 0;
      rows.clear();
      cells=null;
    },
    add(x,y,z,width,depth,cosine=1,sine=0) {
      const halfWidth=width/2, halfDepth=depth/2;
      const centerX=x*cosine+z*sine, centerZ=z*cosine-x*sine;
      const spanX=Math.abs(cosine)*halfWidth+Math.abs(sine)*halfDepth;
      const spanZ=Math.abs(sine)*halfWidth+Math.abs(cosine)*halfDepth;
      const top={x:centerX,y,z:centerZ,halfWidth,halfDepth,cosine,sine};
      this.highest=Math.max(this.highest,y);
      cells=null;
      const right=Math.floor((centerX+spanX)/cellSize);
      for (let row=Math.floor((centerZ-spanZ)/cellSize);row<=Math.floor((centerZ+spanZ)/cellSize);row++) {
        if (!rows.has(row)) rows.set(row,new Map());
        const cells=rows.get(row);
        for (let column=Math.floor((centerX-spanX)/cellSize);column<=right;column++) {
          if (!cells.has(column)) cells.set(column,[]);
          cells.get(column).push(top);
        }
      }
    },
    heightAt(x,z,includeWater=false) {
      let height=terrain?.heightAt(x,z)??0;
      if (includeWater && terrain?.river?.level>height) height=Math.max(height,waterAt(x,z));
      const cell=cellAt(x,z), tops=cell<0 ? undefined : cells[cell];
      if (!tops) return height;
      for (const top of tops) {
        if (top.y<=height) continue;
        const dx=x-top.x, dz=z-top.z;
        if (Math.abs(dx*top.cosine-dz*top.sine)<=top.halfWidth &&
          Math.abs(dx*top.sine+dz*top.cosine)<=top.halfDepth) height=top.y;
      }
      return height;
    },
    // Whether the surface under a point reaches y. Falling drops test this every
    // frame, and most of them are above every top in their cell.
    reaches(x,y,z,includeWater=false) {
      let height=terrain?.heightAt(x,z)??0;
      if (includeWater && terrain?.river?.level>height) height=Math.max(height,waterAt(x,z));
      if (y<=height) return true;
      const cell=cellAt(x,z);
      if (cell<0 || !(y<=cellHighest[cell])) return false;
      for (const top of cells[cell]) {
        if (!(y<=top.y)) continue;
        const dx=x-top.x, dz=z-top.z;
        if (Math.abs(dx*top.cosine-dz*top.sine)<=top.halfWidth &&
          Math.abs(dx*top.sine+dz*top.cosine)<=top.halfDepth) return true;
      }
      return false;
    }
  };
}

function particleGeometry(capacity) {
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage));
  geometry.setDrawRange(0,0);
  return geometry;
}

function upload(geometry,count) {
  geometry.setDrawRange(0,count);
  if (!count) return;
  for (const attribute of Object.values(geometry.attributes)) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,count*attribute.itemSize);
    attribute.needsUpdate=true;
  }
}

function createShower(scene,surfaces,isRain) {
  const floorAt=(x,z)=>surfaces.heightAt(x,z,!isRain);
  const fallColor=new T.Color(isRain ? 0x889ba9 : 0xf0f6ff);
  const impactColor=new T.Color(isRain ? 0x8c9fad : 0xf4f8ff);
  const fallOpacity=isRain ? .68 : .86;
  const fallPaint={color:fallColor,transparent:true,depthWrite:false};
  const falling=isRain
    ? new T.LineSegments(particleGeometry(2*maxRainDrops),new T.LineBasicMaterial({...fallPaint,vertexColors:true}))
    : new T.Points(particleGeometry(maxDrops),new T.PointsMaterial({...fallPaint,sizeAttenuation:false}));
  const rainColor=isRain ? new T.BufferAttribute(new Float32Array(8*maxRainDrops).fill(1),4).setUsage(T.DynamicDrawUsage) : null;
  if (rainColor) falling.geometry.setAttribute('color',rainColor);
  const splashGeometry=particleGeometry(2*maxImpacts);
  const splashColor=new T.BufferAttribute(new Float32Array(8*maxImpacts).fill(1),4).setUsage(T.DynamicDrawUsage);
  splashGeometry.setAttribute('color',splashColor);
  const splashes=new T.Points(splashGeometry,new T.PointsMaterial({
    color:impactColor,vertexColors:true,transparent:true,depthWrite:false,sizeAttenuation:false
  }));
  falling.name=isRain ? 'World rain' : 'World snow';
  splashes.name=isRain ? 'Rain impacts' : 'Snow impacts';
  for (const effect of [falling,splashes]) {
    effect.visible=false;
    effect.frustumCulled=false;
    scene.add(effect);
  }

  const capacity=isRain ? maxRainDrops : maxDrops;
  const drops=Array.from({length:capacity},()=>({x:0,y:0,z:0,speed:0,wind:0,phase:0,length:0,spawnedAt:0}));
  const impacts=Array.from({length:maxImpacts},()=>({x:0,y:0,z:0,time:-Infinity,angle:0}));
  const fallPosition=falling.geometry.attributes.position;
  const splashPosition=splashGeometry.attributes.position;
  let width=0, depth=0, active=false, lastTime=0, count=0, impactIndex=0, seed=1;

  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  }

  function spawn(drop,now,initial=false) {
    drop.spawnedAt=now;
    drop.x=(random()-.5)*width;
    drop.z=(random()-.5)*depth;
    const ceiling=Math.max(fallCeiling,surfaces.highest+12);
    const floor=initial ? floorAt(drop.x,drop.z) : ceiling;
    drop.y=floor+random()*(ceiling-floor+4);
    drop.speed=isRain ? 43+24*random() : 5+6*random();
    drop.wind=isRain ? 9+5*random() : 1+2*random();
    drop.length=1.8+1.7*random();
    drop.phase=random()*2*Math.PI;
  }

  function hit(x,y,z,now) {
    const impact=impacts[impactIndex];
    impact.x=x;
    impact.y=y;
    impact.z=z;
    impact.time=now;
    impact.angle=2*Math.PI*random();
    impactIndex=(impactIndex+1)%maxImpacts;
  }

  function drawImpacts(now) {
    const duration=isRain ? .24 : .75;
    let visible=0;
    for (const impact of impacts) {
      const elapsed=now-impact.time;
      if (elapsed>=duration) continue;
      const fade=1-elapsed/duration;
      const x=impact.x, y=impact.y+.055, z=impact.z;
      if (isRain) {
        const dx=Math.cos(impact.angle)*elapsed*2.7, dz=Math.sin(impact.angle)*elapsed*2.7;
        const rise=elapsed*(2.5-9*elapsed);
        splashPosition.setXYZ(visible,x-dx,y+rise,z-dz);
        splashColor.setW(visible++,.78*fade);
        splashPosition.setXYZ(visible,x+dx,y+rise,z+dz);
      } else {
        splashPosition.setXYZ(visible,x,y,z);
      }
      splashColor.setW(visible++,.78*fade);
    }
    upload(splashGeometry,visible);
  }

  return {
    setLight(ambientTint,daylight) {
      falling.material.color.copy(fallColor).multiply(ambientTint);
      splashes.material.color.copy(impactColor).multiply(ambientTint);
      if (isRain) {
        falling.material.color.lerp(nightRainColor,1-daylight);
        splashes.material.color.lerp(nightRainColor,1-daylight);
      }
    },
    reset(mapSeed) {
      seed=mapSeed^(isRain ? 0xe2be7e23 : 0x7d11373b);
      active=false;
    },
    resize(nextWidth,nextDepth) {
      if (width===nextWidth && depth===nextDepth) return;
      width=nextWidth;
      depth=nextDepth;
      active=false;
    },
    draw(intensity,now,pixelsPerTile,storm=0) {
      falling.visible=splashes.visible=intensity>0;
      if (!intensity) {
        active=false;
        return;
      }
      if (!active) {
        active=true;
        count=0;
        for (const impact of impacts) impact.time=-Infinity;
        lastTime=now;
      }
      const density=1+stormDensityIncrease*storm;
      const nextCount=Math.round(Math.min(maxDrops,width*depth*(isRain ? .038 : .044))*density);
      for (let i=count;i<nextCount;i++) spawn(drops[i],now,true);
      count=nextCount;
      const dt=Math.max(0,Math.min(.06,now-lastTime));
      lastTime=now;
      falling.material.opacity=(fallOpacity+.22*storm)*intensity;
      splashes.material.opacity=intensity;
      if (!isRain) falling.material.size=Math.max(1.05,Math.min(3.6,.33*pixelsPerTile));
      splashes.material.size=Math.max(1,Math.min(3,.23*pixelsPerTile));

      const depthDrift=isRain ? 3.2 : .8;
      const fallTime=isRain ? dt*rainPace : dt;
      for (let i=0;i<count;i++) {
        const drop=drops[i];
        const wind=drop.wind+(11.5-drop.wind)*.9*storm+(isRain ? 0 : 1.8*Math.sin(now*1.6+drop.phase));
        const speed=drop.speed+(55-drop.speed)*.9*storm;
        const dx=wind*fallTime, dz=depthDrift*fallTime, fall=speed*fallTime;
        const x=drop.x+dx, y=drop.y-fall, z=drop.z+dz;
        if (y<=surfaces.highest && surfaces.reaches(x,y,z,!isRain)) {
          if (i%3===0) {
            // Find the contact along the drop's path on sloped terrain and roof edges.
            let before=0, after=1;
            for (let sample=0;sample<4;sample++) {
              const time=(before+after)/2;
              if (drop.y-fall*time<=floorAt(drop.x+dx*time,drop.z+dz*time)) after=time;
              else before=time;
            }
            const impactX=drop.x+dx*after, impactZ=drop.z+dz*after;
            const impactY=floorAt(impactX,impactZ);
            if (isRain || impactY>surfaces.waterAt(impactX,impactZ)) hit(impactX,impactY,impactZ,now);
          }
          spawn(drop,now);
        } else {
          drop.x=x;
          drop.y=y;
          drop.z=z;
        }
        if (isRain) {
          const tail=drop.length/speed;
          const alpha=Math.min(1,Math.max(0,(now-drop.spawnedAt)/rainFadeIn));
          fallPosition.setXYZ(2*i,drop.x,drop.y,drop.z);
          fallPosition.setXYZ(2*i+1,drop.x-wind*tail,drop.y+drop.length,drop.z-depthDrift*tail);
          rainColor.setW(2*i,alpha);
          rainColor.setW(2*i+1,alpha);
        } else {
          fallPosition.setXYZ(i,drop.x,drop.y,drop.z);
        }
      }
      upload(falling.geometry,isRain ? 2*count : count);
      drawImpacts(now);
    }
  };
}

export function createPrecipitation(scene) {
  const surfaces=precipitationSurfaces();
  const rain=createShower(scene,surfaces,true), snow=createShower(scene,surfaces,false);
  return {
    surfaces,
    setLight(ambientTint,daylight) {
      rain.setLight(ambientTint,daylight);
      snow.setLight(ambientTint);
    },
    reset(surface,mapSeed=0) {
      surfaces.reset(surface);
      rain.reset(mapSeed);
      snow.reset(mapSeed);
    },
    resize(width,depth) {
      rain.resize(width,depth);
      snow.resize(width,depth);
    },
    draw(weather,now,pixelsPerTile) {
      rain.draw(weather.rain,now,pixelsPerTile,weather.stormRain);
      snow.draw(weather.snow,now,pixelsPerTile);
    }
  };
}
