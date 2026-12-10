export const weatherKinds=Object.freeze(['clear','cloudy','rain','snow']);
const wetDuration=[480,840];
const duration={clear:[840,1320],cloudy:[240,420],rain:wetDuration,snow:wetDuration};
const minimumTemperature=-10, maximumTemperature=15;
const defaultSeed=0x5bc177d2;
const nextSeed=seed=>(Math.imul(seed,1664525)+1013904223)>>>0;
const fraction=seed=>seed/2**32;
const clampCover=cover=>Math.min(1,Math.max(0,cover));

function beginWeather(previous,kind,time,automatic,cover) {
  const seed=nextSeed(previous.seed), [min,max]=duration[kind];
  const previousKind=(previous.kind===kind ? previous.previousKind : previous.kind)??null;
  const seconds=min+Math.floor(fraction(seed)*(max-min+1));
  return {kind,previousKind,temperature:previous.temperature,automatic,seed,since:time,cover,
    nextAt:automatic ? time+seconds : null};
}

function rollTemperature(seed) {
  return minimumTemperature+Math.floor(fraction(seed)*(maximumTemperature-minimumTemperature+1));
}

function precipitationAt(temperature) {
  return temperature<=0 ? 'snow' : 'rain';
}

export function createWeather(seed=defaultSeed) {
  const temperatureSeed=nextSeed(seed), temperature=rollTemperature(temperatureSeed);
  const openingSeed=nextSeed(temperatureSeed), opening=fraction(openingSeed);
  const kind=opening<.5 ? 'clear' : opening<.75 ? 'cloudy' : precipitationAt(temperature);
  const snowSeed=nextSeed(openingSeed), depthSeed=nextSeed(snowSeed);
  const leftoverSnow=temperature<=0 || (kind==='rain' && temperature<=3);
  let cover=0;
  if (kind==='snow') cover=(20+Math.floor(fraction(depthSeed)*51))/100;
  else if (leftoverSnow && fraction(snowSeed)<.35) cover=(10+Math.floor(fraction(depthSeed)*26))/100;
  return beginWeather({seed:depthSeed,temperature},kind,0,true,cover);
}

function weatherState(game) {
  const {weather}=game;
  if (!weather) return createWeather(game.map?.seed);
  if (weather.temperature!==undefined) return weather;
  return {...weather,temperature:rollTemperature(nextSeed(game.map?.seed??defaultSeed))};
}

function forecast(weather,roll) {
  if (weather.kind==='clear') return roll<.5 ? 'clear' : 'cloudy';
  if (weather.kind==='cloudy') {
    if (roll<1/3) return 'cloudy';
    return roll<2/3 ? 'clear' : precipitationAt(weather.temperature);
  }
  if (roll<.25) return weather.kind;
  return 'cloudy';
}

export function snowCoverAt({weather,time}) {
  if (!weather) return 0;
  // Snapshots carry the cover at the last change so guests can use their playback time.
  const elapsed=Math.max(0,time-weather.since);
  const rate=weather.kind==='snow' ? 1/180 : weather.kind==='rain' ? -1/120 : -1/240;
  return clampCover(weather.cover+elapsed*rate);
}

export function advanceWeather(game,time) {
  let weather=weatherState(game);
  while (weather.automatic && weather.nextAt<=time) {
    const seed=nextSeed(weather.seed);
    const kind=forecast(weather,fraction(seed)), since=weather.nextAt;
    weather=beginWeather({...weather,seed},kind,since,true,snowCoverAt({weather,time:since}));
  }
  game.weather=weather;
}

export function setWeather(game,mode) {
  if (mode!=='auto' && !weatherKinds.includes(mode)) return false;
  const weather=weatherState(game), automatic=mode==='auto';
  game.weather=beginWeather(weather,automatic ? weather.kind : mode,game.time,automatic,snowCoverAt(game));
  return true;
}

export function setSnowCover(game,cover) {
  if (!Number.isFinite(cover) || cover<0 || cover>1) return false;
  game.weather={...weatherState(game),since:game.time,cover};
  return true;
}
