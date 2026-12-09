export const MINUTES_PER_DAY=24*60;
export const DAY_MINUTES_PER_SECOND=MINUTES_PER_DAY/(20*60);

export function timeOfDay({map,time,dayStart}) {
  // The shared map seed gives both players the same starting time.
  const seed=map?.seed;
  const start=dayStart??(seed===undefined ? 720 : (Math.imul(seed,0x9e3779b1)>>>0)/2**32*MINUTES_PER_DAY+360);
  const minutes=start+time*DAY_MINUTES_PER_SECOND;
  return minutes-Math.floor(minutes/MINUTES_PER_DAY)*MINUTES_PER_DAY;
}
