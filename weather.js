import {sunPosition} from './day-night.js?v=seasons4';
import {seasons} from './seasons.js?v=seasons4';

export const weatherKinds=Object.freeze(['clear','cloudy','rain','thunderstorm','snow']);
const wetDuration=[480,840];
const duration={clear:[840,1320],cloudy:[240,420],rain:wetDuration,thunderstorm:wetDuration,snow:wetDuration};
const meltRate={clear:1/480,cloudy:1/720,rain:1/240,thunderstorm:1/240,snow:1/720};
const thunderstormChance=.2;
const rainToThunderstormChance=.1;
const thermalInterval=30;
const defaultTemperatureLimits={min:-10,max:25};
const defaultSeed=0x5bc177d2;
const nextSeed=seed=>(Math.imul(seed,1664525)+1013904223)>>>0;
const fraction=seed=>seed/2**32;

function temperatureDrift({map,dayStart,season},{kind,temperature,temperatureLimits=defaultTemperatureLimits},time) {
  // Use the same solar angle as the battlefield lighting.
  const {heat:light}=sunPosition({map,dayStart,season,time});
  const night=Math.min(0,light);
  let degreesPerMinute=1.8*light;
  if (kind==='cloudy') {
    const interval=Math.floor(time/thermalInterval);
    const seed=(map?.seed??defaultSeed)^Math.imul(interval+1,0x9e3779b1);
    const drift=1.8*(fraction(nextSeed(seed))-.5);
    degreesPerMinute=light*(light>=0 ? drift : 1.8+drift/2);
  } else if (kind!=='clear') {
    degreesPerMinute=-.75+1.8*night;
  }

  const {min,max}=temperatureLimits;
  const daylightSnowLimit=Math.max(min,-5);
  const coolingLimit=kind==='snow' ? daylightSnowLimit+(daylightSnowLimit-min)*night : min;
  const remaining=degreesPerMinute>0 ? max-temperature : temperature-coolingLimit;
  if (remaining<=0) return 0;

  // Slow within 5 °C of the limit and stop at it by the next temperature update.
  const seconds=thermalInterval-time%thermalInterval;
  const scale=Math.max(.25,Math.min(1,remaining/5));
  return Math.sign(degreesPerMinute)*Math.min(Math.abs(degreesPerMinute)*scale/60,remaining/seconds);
}

function beginWeather(game,previous,kind,time,automatic) {
  const seed=nextSeed(previous.seed), [min,max]=duration[kind];
  const previousKind=(previous.kind===kind ? previous.previousKind : previous.kind)??null;
  const seconds=min+Math.floor(fraction(seed)*(max-min+1));
  const weather={...previous,kind,previousKind,automatic,seed,since:time,nextAt:automatic ? time+seconds : null};
  weather.temperatureRate=temperatureDrift(game,weather,time);
  return weather;
}

function rollTemperature(seed,{min,max}) {
  return min+Math.floor(fraction(seed)*(max-min+1));
}

function rollTemperatureLimits(seed,temperature,bounds) {
  const limitsSeed=nextSeed(seed^0x9e3779b1);
  const min=bounds.min+Math.floor(fraction(limitsSeed)*6);
  const max=bounds.max-Math.floor(fraction(nextSeed(limitsSeed))*8);
  return {min:Math.min(min,temperature),max:Math.max(max,temperature)};
}

export function isRain(kind) {
  return kind==='rain' || kind==='thunderstorm';
}

function precipitationAt(temperature,thunderstorm=false) {
  if (temperature<=0) return 'snow';
  return thunderstorm ? 'thunderstorm' : 'rain';
}

export function createWeather(mapSeed,season) {
  const bounds=seasons[season]??defaultTemperatureLimits;
  const temperatureSeed=nextSeed(mapSeed??defaultSeed), temperature=rollTemperature(temperatureSeed,bounds);
  const temperatureLimits=rollTemperatureLimits(temperatureSeed,temperature,bounds);
  const openingSeed=nextSeed(temperatureSeed), opening=fraction(openingSeed);
  let kind=opening<.5 ? 'clear' : opening<.75 ? 'cloudy' : precipitationAt(temperature,opening<.75+.25*thunderstormChance);
  const snowSeed=nextSeed(openingSeed), depthSeed=nextSeed(snowSeed);
  const leftoverSnow=temperature<=0 || (isRain(kind) && temperature<=3);
  let cover=0;
  if (kind==='snow') cover=(20+Math.floor(fraction(depthSeed)*51))/100;
  else if (leftoverSnow && fraction(snowSeed)<.35) cover=(10+Math.floor(fraction(depthSeed)*26))/100;

  const seed=cover ? nextSeed(depthSeed) : depthSeed;
  if (cover) kind=temperature<=0 && fraction(seed)<.75 ? 'snow' : 'cloudy';
  const map=mapSeed===undefined ? undefined : {seed:mapSeed};
  return beginWeather({map,season},{seed,temperature,temperatureLimits,cover,sampledAt:0},kind,0,true);
}

function weatherState(game) {
  const {weather}=game;
  if (!weather) return createWeather(game.map?.seed,game.season);
  if (weather.sampledAt!==undefined) return weather;
  const time=game.time??weather.since;
  const bounds=seasons[game.season]??defaultTemperatureLimits;
  const temperature=weather.temperature??rollTemperature(nextSeed(game.map?.seed??defaultSeed),bounds);
  const sample=sampleWeather({...weather,temperature},time);
  sample.temperatureRate=temperatureDrift(game,sample,time);
  return sample;
}

function forecast(weather,roll) {
  if (weather.kind==='clear') return roll<.5 ? 'clear' : 'cloudy';
  if (weather.kind==='cloudy') {
    if (roll<1/3) return 'cloudy';
    return roll<2/3 ? 'clear' : precipitationAt(weather.temperature,roll<(2+thunderstormChance)/3);
  }
  if (roll>=.25) return 'cloudy';
  const thunderstorm=weather.kind==='thunderstorm' || (weather.kind==='rain' && roll<rainToThunderstormChance);
  return precipitationAt(weather.temperature,thunderstorm);
}

function elapsedSinceSample(weather,time) {
  return Math.max(0,time-(weather.sampledAt??weather.since));
}

export function temperatureAt({weather,time}) {
  if (weather?.temperature===undefined) return null;
  const {min,max}=weather.temperatureLimits??defaultTemperatureLimits;
  const temperature=weather.temperature+elapsedSinceSample(weather,time)*(weather.temperatureRate??0);
  return Math.max(min,Math.min(max,temperature));
}

export function snowCoverAt({weather,time}) {
  if (!weather) return 0;
  // Snapshots carry both samples so guests can follow a thaw at their playback time.
  const elapsed=elapsedSinceSample(weather,time);
  const temperature=weather.temperature??0, drift=weather.temperatureRate??0;
  let thawed=temperature>0 ? elapsed : 0;
  if (temperature>0 && drift<0) thawed=Math.min(elapsed,temperature/-drift);
  if (temperature<=0 && drift>0) thawed=Math.max(0,elapsed+temperature/drift);
  const remaining=Math.max(0,weather.cover-thawed*meltRate[weather.kind]);
  // Snowfall cools the air, so any thaw precedes new accumulation.
  return weather.kind==='snow' ? Math.min(1,remaining+(elapsed-thawed)/360) : remaining;
}

function sampleWeather(weather,time) {
  const state={weather,time};
  return {...weather,sampledAt:time,temperature:temperatureAt(state),cover:snowCoverAt(state)};
}

export function advanceWeather(game,time) {
  let weather=weatherState(game);
  while (true) {
    const thermalAt=(Math.floor(weather.sampledAt/thermalInterval)+1)*thermalInterval;
    const forecastAt=weather.automatic ? weather.nextAt??Infinity : Infinity;
    let freezingAt=Infinity;
    if (weather.automatic && isRain(weather.kind)) {
      if (weather.temperature<=0) freezingAt=weather.sampledAt;
      else if (weather.temperatureRate<0) freezingAt=weather.sampledAt+weather.temperature/-weather.temperatureRate;
    }
    const nextAt=Math.min(thermalAt,forecastAt,freezingAt);
    if (nextAt>time) break;

    weather=sampleWeather(weather,nextAt);
    if (nextAt===freezingAt) weather.temperature=Math.min(0,weather.temperature);
    if (nextAt===forecastAt) {
      const seed=nextSeed(weather.seed);
      weather=beginWeather(game,{...weather,seed},forecast(weather,fraction(seed)),nextAt,true);
    } else {
      if (nextAt===freezingAt) {
        weather.previousKind=weather.kind;
        weather.kind='snow';
        weather.since=nextAt;
      }
      weather.temperatureRate=temperatureDrift(game,weather,nextAt);
    }
  }
  game.weather=weather;
}

export function refreshWeatherTemperature(game) {
  const weather=sampleWeather(weatherState(game),game.time);
  weather.temperatureRate=temperatureDrift(game,weather,game.time);
  game.weather=weather;
}

export function setWeather(game,mode) {
  if (mode!=='auto' && !weatherKinds.includes(mode)) return false;
  const weather=sampleWeather(weatherState(game),game.time), automatic=mode==='auto';
  let kind=automatic ? weather.kind : mode;
  if (automatic && (isRain(kind) || kind==='snow')) kind=precipitationAt(weather.temperature,kind==='thunderstorm');
  game.weather=beginWeather(game,weather,kind,game.time,automatic);
  return true;
}

export function setSnowCover(game,cover) {
  if (!Number.isFinite(cover) || cover<0 || cover>1) return false;
  game.weather={...sampleWeather(weatherState(game),game.time),cover};
  return true;
}
