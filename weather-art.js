const transitionSeconds=6;
const blendFields=['cloudCover','cloudShadow','overcast','rain','stormRain','snow'];

function lightningStrokeGap(random) {
 // Sample the measured lognormal spread, with a lower limit that keeps pulses visible between frames.
 const normal=Math.sqrt(-2*Math.log1p(-random()))*Math.cos(2*Math.PI*random());
 return Math.min(.27,Math.max(.05,.061*Math.exp(.9*normal)));
}

export function createLightningTimeline(seed=0) {
 let state=seed^0x73a129bf, strike=0, source, strokes=[];
 function random() {
   state=(Math.imul(state,1664525)+1013904223)>>>0;
   return state/2**32;
 }

 let nextAt=3+6*random();
 return elapsed=>{
   while (elapsed>=nextAt) {
     strike++;
     const bearing=2*Math.PI*random(), radius=.28+.94*Math.sqrt(random());
     source={x:radius*Math.cos(bearing),height:.5+.55*random(),z:radius*Math.sin(bearing)};

     const roll=random(), count=roll<.2 ? 1 : roll<.48 ? 2 : 3;
     let at=nextAt;
     strokes=[];
     for (let i=0;i<count;i++) {
       if (i>0) at+=lightningStrokeGap(random);
       strokes.push({at,duration:.055+.035*random(),peak:i===0 ? .8+.2*random() : .30+.65*random()});
     }
     nextAt+=5+Math.min(20,-7*Math.log1p(-random()));
   }
   const stroke=strokes.findLast(({at})=>at<=elapsed);
   if (!stroke) return null;
   const progress=(elapsed-stroke.at)/stroke.duration;
   return progress<1 ? {strike,source,stroke:stroke.at,intensity:stroke.peak*(1-progress)**1.5} : null;
 };
}

export function createWeatherBlend(initial) {
 let from=initial, target=initial, startedAt=0;
 const blended={...initial,haze:initial.haze.clone()};

 function sample(now) {
   if (from===target) return target;
   const elapsed=Math.max(0,now-startedAt)/transitionSeconds;
   if (elapsed>=1) {
     from=target;
     return target;
   }
   const progress=elapsed*elapsed*(3-2*elapsed);
   for (const field of blendFields) {
     const start=from[field]??0;
     blended[field]=start+((target[field]??0)-start)*progress;
   }
   blended.haze.copy(from.haze).lerp(target.haze,progress);
   return blended;
 }

 return {
   get active() { return from!==target; },
   reset(weather) { from=target=weather; },
   draw(weather,now) {
     if (weather!==target) {
       const current=sample(now);
       from=current===blended ? {...current,haze:current.haze.clone()} : current;
       target=weather;
       startedAt=now;
     }
     return sample(now);
   }
 };
}

export const overcastGLSL=`
 uniform float overcast, cloudCover, cloudShadow, cloudLight, fogTime;
 uniform vec2 cloudSun, cloudOrigin;
 uniform vec3 hazeColor;

 float cloudDensity(vec2 position) {
   vec2 drift=fogTime*vec2(1.35,-0.37);
   vec2 p=(position+cloudOrigin-drift)*vec2(0.0105,0.014);
   return 0.76*groundNoise(p)+0.19*groundNoise(p*2.15+8.0)+0.05*groundNoise(p*4.2-15.0);
 }

 vec3 paintCloudShadows(vec3 color, vec3 world) {
   const float cloudHeight=39.0;
   float gap=max(0.0,cloudHeight-world.y);
   float threshold=mix(0.68,0.44,cloudCover);
   // Project the shadow along the sun's direction onto the surface below.
   float shadow=smoothstep(threshold-0.065,threshold+0.10,cloudDensity(world.xz+cloudSun*gap));
   return color*(1.0-cloudShadow*shadow*(0.08+0.30*cloudLight));
 }

 vec3 paintOvercast(vec3 color, float perimeter) {
   float luminance=dot(color,vec3(0.2126,0.7152,0.0722));
   color=mix(color,vec3(luminance),0.27*overcast);
   return mix(color,hazeColor,overcast*(0.055+0.075*perimeter));
 }
`;
