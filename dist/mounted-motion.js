// Distances in tiles, time in simulation seconds, angles measured from +Z.
const acceleration=7, braking=10, lateralAcceleration=6, minimumRadius=.7;
const maneuverSpeed=1, maneuverTurn=3;
export const angleDifference=(to,from)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

export function mountedStep(unit,speed,intent,dt,fits) {
  let {x,z,heading}=unit;
  let travelled=0;
  for (let remaining=dt;remaining>1e-8;) {
    const h=Math.min(.05,remaining);
    remaining-=h;
    const dx=intent.x-x, dz=intent.z-z, distance=Math.hypot(dx,dz);
    const wanted=distance>1e-7 ? Math.atan2(dx,dz) : intent.heading??heading;
    const turn=angleDifference(wanted,heading);
    const angularLimit=speed<maneuverSpeed ? maneuverTurn :
      speed/Math.max(minimumRadius,speed*speed/lateralAcceleration);
    const delta=Math.max(-angularLimit*h,Math.min(angularLimit*h,turn));
    const nextHeading=heading+delta;
    const alignment=Math.max(0,Math.cos(turn));
    const stoppingSpeed=intent.through ? Infinity : Math.sqrt((intent.targetSpeed??0)**2+2*braking*distance);
    const desired=Math.min(intent.limit,stoppingSpeed)*alignment;
    const nextSpeed=Math.max(speed-braking*h,Math.min(speed+acceleration*h,desired));
    const length=Math.min(distance,(speed+nextSpeed)*h/2);
    const bearing=Math.abs(turn)<1e-5 ? wanted : heading+delta/2;
    const next={x:x+Math.sin(bearing)*length,z:z+Math.cos(bearing)*length};
    heading=nextHeading;
    if (length>1e-9 && !fits({x,z},next)) {
      speed=0;
      break;
    }
    x=next.x;
    z=next.z;
    travelled+=length;
    speed=nextSpeed;
    if (distance<1e-7 && Math.abs(turn)<1e-6) { speed=0; break; }
  }
  return {x,z,heading:Math.atan2(Math.sin(heading),Math.cos(heading)),speed,travelled};
}
