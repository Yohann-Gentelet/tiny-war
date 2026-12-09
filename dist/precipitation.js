import * as T from './three.module.min.js';
import {MAX_TERRAIN_HEIGHT} from './terrain.js?v=field-growth1';

const maxDrops=4600, maxImpacts=480;
const cellSize=4;
const fallCeiling=45;

export function precipitationSurfaces() {
  const rows=new Map();
  let terrain;
  return {
    highest:0,
    reset(surface) {
      terrain=surface;
      this.highest=terrain ? MAX_TERRAIN_HEIGHT : 0;
      rows.clear();
    },
    add(x,y,z,width,depth,cosine=1,sine=0) {
      const halfWidth=width/2, halfDepth=depth/2;
      const centerX=x*cosine+z*sine, centerZ=z*cosine-x*sine;
      const spanX=Math.abs(cosine)*halfWidth+Math.abs(sine)*halfDepth;
      const spanZ=Math.abs(sine)*halfWidth+Math.abs(cosine)*halfDepth;
      const top={x:centerX,y,z:centerZ,halfWidth,halfDepth,cosine,sine};
      this.highest=Math.max(this.highest,y);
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
    heightAt(x,z) {
      let height=terrain?.heightAt(x,z)??0;
      const tops=rows.get(Math.floor(z/cellSize))?.get(Math.floor(x/cellSize));
      if (!tops) return height;
      for (const top of tops) {
        if (top.y<=height) continue;
        const dx=x-top.x, dz=z-top.z;
        if (Math.abs(dx*top.cosine-dz*top.sine)<=top.halfWidth &&
          Math.abs(dx*top.sine+dz*top.cosine)<=top.halfDepth) height=top.y;
      }
      return height;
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
  const fallColor=new T.Color(isRain ? 0xc2dfef : 0xf0f6ff);
  const impactColor=new T.Color(isRain ? 0xc0dfef : 0xf4f8ff);
  const fallOpacity=isRain ? .68 : .86;
  const fallPaint={color:fallColor,transparent:true,depthWrite:false};
  const falling=isRain
    ? new T.LineSegments(particleGeometry(2*maxDrops),new T.LineBasicMaterial(fallPaint))
    : new T.Points(particleGeometry(maxDrops),new T.PointsMaterial({...fallPaint,sizeAttenuation:false}));
  const splashGeometry=particleGeometry(2*maxImpacts);
  const splashColor=new T.BufferAttribute(new Float32Array(8*maxImpacts),4).setUsage(T.DynamicDrawUsage);
  splashGeometry.setAttribute('color',splashColor);
  const splashes=new T.Points(splashGeometry,new T.PointsMaterial({
    vertexColors:true,transparent:true,depthWrite:false,sizeAttenuation:false
  }));
  falling.name=isRain ? 'World rain' : 'World snow';
  splashes.name=isRain ? 'Rain impacts' : 'Snow impacts';
  for (const effect of [falling,splashes]) {
    effect.visible=false;
    effect.frustumCulled=false;
    scene.add(effect);
  }

  const drops=Array.from({length:maxDrops},()=>({x:0,y:0,z:0,speed:0,wind:0,phase:0,length:0}));
  const impacts=Array.from({length:maxImpacts},()=>({x:0,y:0,z:0,time:-Infinity,angle:0}));
  const fallPosition=falling.geometry.attributes.position;
  const splashPosition=splashGeometry.attributes.position;
  let width=0, depth=0, active=false, lastTime=0, count=0, impactIndex=0, seed=1;

  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  }

  function spawn(drop,initial=false) {
    drop.x=(random()-.5)*width;
    drop.z=(random()-.5)*depth;
    const ceiling=Math.max(fallCeiling,surfaces.highest+12);
    const floor=initial ? surfaces.heightAt(drop.x,drop.z) : ceiling;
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
        splashColor.setXYZW(visible++,impactColor.r,impactColor.g,impactColor.b,.78*fade);
        splashPosition.setXYZ(visible,x+dx,y+rise,z+dz);
      } else {
        splashPosition.setXYZ(visible,x,y,z);
      }
      splashColor.setXYZW(visible++,impactColor.r,impactColor.g,impactColor.b,.78*fade);
    }
    upload(splashGeometry,visible);
  }

  return {
    setLight(ambientTint) {
      falling.material.color.copy(fallColor).multiply(ambientTint);
      splashes.material.color.copy(ambientTint);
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
    draw(intensity,now,pixelsPerTile) {
      falling.visible=splashes.visible=intensity>0;
      if (!intensity) {
        active=false;
        return;
      }
      if (!active) {
        active=true;
        count=Math.min(maxDrops,Math.round(width*depth*(isRain ? .038 : .044)));
        for (let i=0;i<count;i++) spawn(drops[i],true);
        for (const impact of impacts) impact.time=-Infinity;
        lastTime=now;
      }
      const dt=Math.max(0,Math.min(.06,now-lastTime));
      lastTime=now;
      falling.material.opacity=fallOpacity*intensity;
      splashes.material.opacity=intensity;
      if (!isRain) falling.material.size=Math.max(1.05,Math.min(3.6,.33*pixelsPerTile));
      splashes.material.size=Math.max(1,Math.min(3,.23*pixelsPerTile));

      for (let i=0;i<count;i++) {
        const drop=drops[i];
        const wind=drop.wind+(isRain ? 0 : 1.8*Math.sin(now*1.6+drop.phase));
        const dx=wind*dt, dz=(isRain ? 3.2 : .8)*dt, fall=drop.speed*dt;
        const x=drop.x+dx, y=drop.y-fall, z=drop.z+dz;
        const floor=y<=surfaces.highest ? surfaces.heightAt(x,z) : -Infinity;
        if (y<=floor) {
          if (i%3===0) {
            // Find the contact along the drop's path on sloped terrain and roof edges.
            let before=0, after=1;
            for (let sample=0;sample<4;sample++) {
              const time=(before+after)/2;
              if (drop.y-fall*time<=surfaces.heightAt(drop.x+dx*time,drop.z+dz*time)) after=time;
              else before=time;
            }
            const impactX=drop.x+dx*after, impactZ=drop.z+dz*after;
            hit(impactX,surfaces.heightAt(impactX,impactZ),impactZ,now);
          }
          spawn(drop);
        } else {
          drop.x=x;
          drop.y=y;
          drop.z=z;
        }
        if (isRain) {
          const tail=drop.length/drop.speed;
          fallPosition.setXYZ(2*i,drop.x,drop.y,drop.z);
          fallPosition.setXYZ(2*i+1,drop.x-drop.wind*tail,drop.y+drop.length,drop.z-3.2*tail);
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
    setLight(ambientTint) {
      rain.setLight(ambientTint);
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
      rain.draw(weather.rain,now,pixelsPerTile);
      snow.draw(weather.snow,now,pixelsPerTile);
    }
  };
}
