// Distances in tiles, time in simulation seconds, angles measured from +Z.
const acceleration=7, braking=10, lateralAcceleration=6, minimumRadius=.7;
const maneuverSpeed=1, maneuverTurn=3;
export const mountedSubstep=.05;
export const angleDifference=(to,from)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

export function mountedStep(unit,speed,intent,dt,fits,path) {
  let {x,z,heading}=unit;
  // The guide supplies a local bearing and a separate stopping distance in tiles.
  // A moving slot is sampled anew at each fight, with its terminal speed for braking.
  // Near or inside a goal area the guide can request a longer lateral step.
  let distance=Math.max(intent.remaining,intent.localStep??0), travelled=0;
  const limit=intent.budget/dt;
  for (let remaining=dt;remaining>1e-8;) {
    const h=Math.min(mountedSubstep,remaining);
    remaining-=h;
    const wanted=distance>0 ? intent.bearing : intent.heading??heading;
    const turn=angleDifference(wanted,heading);
    const angularLimit=speed<maneuverSpeed ? maneuverTurn :
      speed/Math.max(minimumRadius,speed*speed/lateralAcceleration);
    const delta=Math.max(-angularLimit*h,Math.min(angularLimit*h,turn));
    const nextHeading=heading+delta;
    const alignment=Math.max(0,Math.cos(turn));
    // Inside the requested area only local avoidance is active. Otherwise brake
    // against the real distance to the waypoint or the edge of its reach.
    const stoppingDistance=intent.remaining>0 ? Math.max(0,intent.remaining-travelled) : distance;
    const stoppingSpeed=intent.through ? Infinity : Math.sqrt((intent.targetSpeed??0)**2+2*braking*stoppingDistance);
    const desired=Math.min(limit,stoppingSpeed)*alignment;
    const nextSpeed=Math.max(speed-braking*h,Math.min(speed+acceleration*h,desired));
    const length=Math.min(distance,(speed+nextSpeed)*h/2);
    const bearing=Math.abs(turn)<1e-5 ? wanted : heading+delta/2;
    const next={x:x+Math.sin(bearing)*length,z:z+Math.cos(bearing)*length};
    if (length>1e-9 && !fits({x,z},next)) {
      speed=0;
      break;
    }
    heading=nextHeading;
    x=next.x;
    z=next.z;
    travelled+=length;
    distance-=length;
    speed=length>0 ? nextSpeed : 0;
    path?.push({x,z,heading,travelled});
    if (distance===0 && (intent.heading===undefined || Math.abs(angleDifference(intent.heading,heading))<1e-6)) break;
  }
  return {x,z,heading:Math.atan2(Math.sin(heading),Math.cos(heading)),speed,travelled};
}
