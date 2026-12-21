// Distances in tiles, time in simulation seconds, angles measured from +Z.
const acceleration=7, braking=10, lateralAcceleration=6, minimumRadius=.7;
const epsilon=1e-8;
export const defaultMountedTurnRate=3; // rad/s at rest, also used by standalone motion calls
export const mountedSubstep=.05;
export const mountedHeadingTolerance=Math.PI/180;
export const angleDifference=(to,from)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));
const radiusAt=speed=>Math.max(minimumRadius,speed*speed/lateralAcceleration);

export function mountedHeadingError(to,from) {
  const turn=angleDifference(to,from);
  return Math.abs(turn)<=mountedHeadingTolerance+epsilon ? 0 : turn;
}

function arcPose({x,z,heading},length,delta) {
  const half=delta/2, chord=half ? length*Math.sin(half)/half : length;
  return {x:x+chord*Math.sin(heading+half),z:z+chord*Math.cos(heading+half),heading:heading+delta};
}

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
  const pivotRate=intent.turnRate??defaultMountedTurnRate;
  const stop=intent.stop,initialBearing=stop && Math.atan2(stop.x-x,stop.z-z);
  const direct=stop && Math.abs(angleDifference(intent.bearing??initialBearing,initialBearing))<=epsilon;
  let gap=intent.remaining,localLeft=intent.localStep??0,travelled=0,pivot=0;
  const limit=intent.budget/dt;
  const terminal=intent.targetSpeed??0,fixedStop=!intent.through && terminal===0;
  for (let remaining=dt;remaining>epsilon;) {
    const h=Math.min(mountedSubstep,remaining);
    remaining-=h;
    const from={x,z,heading};
    const distance=Math.max(gap,localLeft), driving=distance>epsilon && intent.bearing!==undefined;
    let wanted=driving ? intent.bearing : intent.heading??heading;
    // Keep the guidance offset as the bearing to the goal changes during a long tick.
    if (driving && gap>epsilon && stop && travelled>0) {
      wanted+=angleDifference(Math.atan2(stop.x-x,stop.z-z),initialBearing);
    }
    const turn=driving ? angleDifference(wanted,heading) : mountedHeadingError(wanted,heading);
    const alignment=Math.max(0,Math.cos(turn));
    const pointStop=driving && direct && fixedStop && gap>epsilon;
    const tight=pointStop && gap<2*radiusAt(speed)*Math.abs(Math.sin(turn));
    // A precise position still needs a feasible steering angle to start driving.
    const waitingToTurn=driving && limit>0 && (alignment<=epsilon || tight);
    if (speed===0 && (waitingToTurn || !driving)) {
      if (Math.abs(turn)<=epsilon) break;
      const delta=Math.sign(turn)*Math.min(Math.abs(turn),pivotRate*h);
      heading+=delta;
      pivot+=delta;
      path?.push({x,z,heading,travelled,pivot});
      continue;
    }
    const stoppingDistance=gap>epsilon ? gap : distance;
    const stoppingSpeed=intent.through ? limit : Math.sqrt(terminal**2+2*braking*stoppingDistance);
    const driveLimit=waitingToTurn || !driving ? 0 : limit*alignment;
    const desired=Math.min(driveLimit,stoppingSpeed*alignment);
    const brakingTime=desired===0 && speed>0 ? Math.min(h,speed/braking) : h;
    let nextSpeed=Math.max(speed-braking*h,Math.min(speed+acceleration*h,desired));
    let arc=(speed+nextSpeed)*brakingTime/2;
    if (fixedStop && nextSpeed>0 && desired>0 && arc+nextSpeed**2/(2*braking)>=distance) {
      const approach=approachStop(speed,driveLimit,distance,h);
      nextSpeed=approach.speed;
      arc=approach.arc;
    }
    // A moving rider can overshoot a stop inside its braking distance.
    const cannotStopHere=fixedStop && speed**2>2*braking*distance+1e-12;
    const length=cannotStopHere || waitingToTurn ? arc : Math.min(distance,arc);
    const movingRadius=radiusAt(Math.max(speed,nextSpeed)), maxTurn=length/movingRadius;
    // For a precise point, the chord of the approach arc aims at the point.
    const courseTurn=pointStop && stop.reach===0 ? 2*length*Math.sin(turn)/gap : driving ? turn : 0;
    const delta=Math.sign(courseTurn)*Math.min(Math.abs(courseTurn),maxTurn);
    const next=arcPose(from,length,delta);
    const allowed=length<=1e-9 || fits(from,next);
    if (!allowed) {
      speed=0;
      break;
    }
    ({x,z,heading}=next);
    travelled+=length;
    localLeft=Math.max(0,localLeft-length);
    if (gap>epsilon) {
      gap=stop ? Math.max(0,Math.hypot(stop.x-x,stop.z-z)-stop.reach)
        : Math.max(0,gap-length*Math.cos(from.heading+delta/2-intent.bearing));
    }
    const arrived=gap<=epsilon && localLeft<=epsilon;
    speed=arrived && !intent.through && terminal>0
      ? Math.max(speed-braking*h,Math.min(nextSpeed,terminal)) : nextSpeed;
    path?.push({x,z,heading,travelled,pivot});
    if (arrived && (!fixedStop || speed===0 && intent.heading===undefined)) break;
  }
  return {x,z,heading:travelled || pivot ? angleDifference(heading,0) : unit.heading,speed,travelled,pivot};
}
