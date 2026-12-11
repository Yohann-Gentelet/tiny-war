// Distances in tiles, time in simulation seconds, angles measured from +Z.
const acceleration=7, braking=10, lateralAcceleration=6, minimumRadius=.7;
const maneuverSpeed=1, maneuverTurn=3;
export const mountedSubstep=.05;
export const angleDifference=(to,from)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

// The distance to a fixed stop includes the ramp to peak speed, any cruise
// at the speed limit, and peak²/(2*braking) to come to rest.
function approachStop(speed,limit,distance,h) {
  const peak=Math.min(limit,Math.sqrt(braking*(2*acceleration*distance+speed**2)/(acceleration+braking)));
  const rate=peak>speed ? acceleration : -braking;
  const ramp=Math.min(h,(peak-speed)/rate);
  const afterRamp=speed+rate*ramp,rampArc=(speed+afterRamp)*ramp/2;
  if (ramp===h) return {speed:afterRamp,arc:rampArc};
  const brakingDistance=peak**2/(2*braking);
  const coast=Math.min(h-ramp,Math.max(0,distance-rampArc-brakingDistance)/peak);
  const exit=Math.max(0,peak-braking*(h-ramp-coast));
  return {speed:exit,arc:rampArc+peak*coast+(peak**2-exit**2)/(2*braking)};
}

export function mountedStep(unit,speed,intent,dt,fits,path) {
  let {x,z,heading}=unit;
  // Keep the guide's steering offset as the bearing to the sampled goal changes.
  // Inside the goal area only the requested local steering step remains.
  const stop=intent.stop,initialBearing=stop && Math.atan2(stop.x-x,stop.z-z);
  let gap=intent.remaining,localLeft=intent.localStep??0,travelled=0;
  const limit=intent.budget/dt;
  const terminal=intent.targetSpeed??0,fixedStop=!intent.through && terminal===0;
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
    const stoppingSpeed=intent.through ? Infinity : Math.sqrt(terminal**2+2*braking*stoppingDistance);
    const desired=distance>0 ? Math.min(limit,stoppingSpeed)*alignment : 0;
    let nextSpeed=Math.max(speed-braking*h,Math.min(speed+acceleration*h,desired));
    let arc=(speed+nextSpeed)*h/2;
    if (fixedStop && nextSpeed>0 && desired>0 && arc+nextSpeed**2/(2*braking)>=distance) {
      const approach=approachStop(speed,limit*alignment,distance,h);
      nextSpeed=approach.speed;
      arc=approach.arc;
    }
    const bearing=Math.abs(turn)<1e-5 ? wanted : heading+delta/2;
    const dx=Math.sin(bearing),dz=Math.cos(bearing);
    // At a fixed stop the rider may need room to brake, including after a
    // retarget inside its current stopping distance.
    const brakingAway=stop && fixedStop && alignment===0
      && gap>0 && dx*(stop.x-x)+dz*(stop.z-z)<0;
    const cannotStopHere=intent.bearing!==undefined && fixedStop
      && speed**2>2*braking*distance+1e-12;
    const length=brakingAway || cannotStopHere ? arc : Math.min(distance,arc);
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
    if (intent.bearing===undefined) speed=0;
    else if (arrived && !intent.through && terminal>0) speed=Math.max(speed-braking*h,Math.min(nextSpeed,terminal));
    else speed=nextSpeed;
    path?.push({x,z,heading,travelled});
    if (arrived) {
      const stillBraking=fixedStop && speed>0;
      const turning=speed===0 && intent.heading!==undefined && Math.abs(angleDifference(intent.heading,heading))>=1e-6;
      if (!stillBraking && !turning) break;
      gap=localLeft=0;
    }
  }
  return {x,z,heading:Math.atan2(Math.sin(heading),Math.cos(heading)),speed,travelled};
}
