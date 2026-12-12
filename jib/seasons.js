export const seasons=Object.freeze({
  __proto__:null,
  spring:{min:0,max:24,declination:9},
  summer:{min:13,max:36,declination:22,sunrise:6*60,sunset:22*60},
  fall:{min:-5,max:19,declination:-8},
  winter:{min:-16,max:7,declination:-22}
});

const seasonNames=Object.keys(seasons);

export function chooseSeason(season,seed) {
  if (Object.hasOwn(seasons,season)) return season;
  if (seed===undefined) return seasonNames[Math.floor(Math.random()*seasonNames.length)];
  // Mix the map seed independently of the opening weather and time of day.
  const hash=Math.imul(seed^(seed>>>16),0x85ebca6b);
  return seasonNames[(hash^(hash>>>13))>>>30];
}
