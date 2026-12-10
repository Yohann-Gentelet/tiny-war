// Distances in tiles, time in simulation seconds, angles measured from +Z.
const acceleration=7, braking=10, lateralAcceleration=6, minimumRadius=.7;
const maneuverSpeed=1, maneuverTurn=3;
export const mountedSubstep=.05;
export const angleDifference=(to,from)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

export function mountedStep(unit,speed,intent,dt,fits,path) {
  let {x,z,heading}=unit;
  // Keep the guide's steering offset as the bearing to the sampled goal changes.
  // Inside the goal area only the requested local steering step remains.
  const stop=intent.stop,initialBearing=stop && Math.atan2(stop.x-x,stop.z-z);
  let gap=intent.remaining,localLeft=intent.localStep??0,travelled=0;
  const limit=intent.budget/dt;
  for (let remaining=dt;remaining>1e-8;) {
    const h=Math.min(mountedSubstep,remaining);
    remaining-=h;
    const distance=Math.max(gap,localLeft);
    let wanted=distance>0 ? intent.bearing : intent.heading??heading;
    if (gap>0 && stop && travelled>0) wanted+=angleDifference(Math.atan2(stop.x-x,stop.z-z),initialBearing);
    const turn=angleDifference(wanted,heading);
    const angularLimit=speed<maneuverSpeed ? maneuverTurn :
      speed/Math.max(minimumRadius,speed*speed/lateralAcceleration);
    const delta=Math.max(-angularLimit*h,Math.min(angularLimit*h,turn));
    const nextHeading=heading+delta;
    const alignment=Math.max(0,Math.cos(turn));
    // Inside the requested area only local avoidance is active. Otherwise brake
    // against the real distance to the waypoint or the edge of its reach.
    const stoppingDistance=gap>0 ? gap : distance;
    const stoppingSpeed=intent.through ? Infinity : Math.sqrt((intent.targetSpeed??0)**2+2*braking*stoppingDistance);
    const desired=Math.min(limit,stoppingSpeed)*alignment;
    const nextSpeed=Math.max(speed-braking*h,Math.min(speed+acceleration*h,desired));
    const bearing=Math.abs(turn)<1e-5 ? wanted : heading+delta/2;
    const dx=Math.sin(bearing),dz=Math.cos(bearing),arc=(speed+nextSpeed)*h/2;
    // When reversing for a fixed stop, allow the brake to run away from it.
    // A moving slot or a through pursuit keeps its sampled local travel limit.
    const brakingAway=stop && !intent.targetSpeed && !intent.through && alignment===0
      && gap>0 && dx*(stop.x-x)+dz*(stop.z-z)<0;
    const length=brakingAway ? arc : Math.min(distance,arc);
    const next={x:x+dx*length,z:z+dz*length};
    if (length>1e-9 && !fits({x,z},next)) {
      speed=0;
      break;
    }
    heading=nextHeading;
    x=next.x;
    z=next.z;
    travelled+=length;
    localLeft=Math.max(0,localLeft-length);
    if (gap>0) {
      // Only progress towards the stop consumes braking distance. The arc
      // ridden away from it during a reversal still counts as propulsion.
      gap=stop ? Math.max(0,Math.hypot(stop.x-x,stop.z-z)-stop.reach)
        : Math.max(0,gap-length*Math.cos(bearing-intent.bearing));
    }
    const arrived=gap<=1e-8 && localLeft<=1e-8;
    speed=arrived && !intent.through ? Math.min(nextSpeed,intent.targetSpeed??0) : nextSpeed;
    path?.push({x,z,heading,travelled});
    if (arrived) {
      if (speed>0 || intent.heading===undefined || Math.abs(angleDifference(intent.heading,heading))<1e-6) break;
      gap=localLeft=0;
    }
  }
  return {x,z,heading:Math.atan2(Math.sin(heading),Math.cos(heading)),speed,travelled};
}
