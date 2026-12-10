const transitionSeconds=6;
const blendFields=['cloudCover','cloudShadow','overcast','rain','snow'];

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
   for (const field of blendFields) blended[field]=from[field]+(target[field]-from[field])*progress;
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
