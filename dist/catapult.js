import {battlefieldElevation,rotateBattlefieldPoint} from './terrain.js?v=river-reflections1';

export const siegeCycle = {placed:.76, cut:.94, release:1.10, recoil:1.32, end:1.95};
export const siegeArm = {pivotHeight:1.03, pivotZ:.20, stoneY:.20, stoneZ:-1.17, releaseAngle:1.14};
export const stoneRadius = .22;
export const stoneImpactDuration = .35;
const gravity=16;

export function stonePosition(stone,time) {
  const age=time-stone.start;
  return {
    x:stone.x+stone.vx*age,
    y:stone.y+stone.vy*age-gravity*age*age/2,
    z:stone.z+stone.vz*age
  };
}

function firstContact(surface,map,stone,flight) {
  if (!surface) return flight;
  const from=rotateBattlefieldPoint(stone.x,stone.z,map.angle);
  const to=rotateBattlefieldPoint(stone.x+stone.vx*flight,stone.z+stone.vz*flight,map.angle);
  const gx=x=>(x+surface.halfWidth)/surface.spacing;
  const gz=z=>(z+surface.halfDepth)/surface.spacing;
  const cuts=[0,1];
  // The height field is planar between grid lines and the diagonals gx + gz = integer.
  for (const [a,b] of [[gx(from.x),gx(to.x)],[gz(from.z),gz(to.z)],
    [gx(from.x)+gz(from.z),gx(to.x)+gz(to.z)]]) {
    for (let edge=Math.floor(Math.min(a,b))+1;edge<Math.max(a,b);edge++) cuts.push((edge-a)/(b-a));
  }
  cuts.sort((a,b)=>a-b);
  function clearance(fraction) {
    const time=flight*fraction;
    const y=stone.y+stone.vy*time-gravity*time*time/2;
    return y-stoneRadius-surface.heightAt(from.x+(to.x-from.x)*fraction,from.z+(to.z-from.z)*fraction);
  }
  for (let i=1;i<cuts.length;i++) {
    if (clearance(cuts[i])>0) continue;
    // Along each triangle the clearance is concave, so a first crossing is bracketed here.
    let low=cuts[i-1], high=cuts[i];
    for (let n=0;n<16;n++) {
      const mid=(low+high)/2;
      if (clearance(mid)>0) low=mid;
      else high=mid;
    }
    return flight*high;
  }
  return flight;
}

export function launchStone(map,unit,aim,stats,start) {
  const surface=battlefieldElevation(map);
  function ground(x,z) {
    if (!surface) return 0;
    const point=rotateBattlefieldPoint(x,z,map.angle);
    return surface.heightAt(point.x,point.z);
  }
  const angle=Math.random()*2*Math.PI;
  const spread=stats.dispersion*Math.sqrt(Math.random());
  const toX=aim.x+spread*Math.cos(angle), toZ=aim.z+spread*Math.sin(angle);
  const {pivotHeight,pivotZ,stoneY,stoneZ,releaseAngle}=siegeArm;
  const forward=pivotZ+stoneY*Math.sin(releaseAngle)+stoneZ*Math.cos(releaseAngle);
  const x=unit.x+forward*Math.sin(unit.heading), z=unit.z+forward*Math.cos(unit.heading);
  const y=ground(unit.x,unit.z)+.12+pivotHeight+stoneY*Math.cos(releaseAngle)-stoneZ*Math.sin(releaseAngle);
  const rise=ground(toX,toZ)+stoneRadius-y;
  const distance=Math.hypot(toX-x,toZ-z);
  const flight=Math.max(.85+distance/22,Math.sqrt(Math.max(0,2*rise)/gravity)+.2);
  const stone={x,y,z,start,vx:(toX-x)/flight,vz:(toZ-z)/flight,vy:rise/flight+gravity*flight/2};
  stone.end=start+firstContact(surface,map,stone,flight);
  return stone;
}
