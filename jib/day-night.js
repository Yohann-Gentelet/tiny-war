import {seasons} from './seasons.js?v=seasons4';

export const MINUTES_PER_DAY=24*60;
export const DAY_MINUTES_PER_SECOND=MINUTES_PER_DAY/(20*60);

export function timeOfDay({map,time,dayStart}) {
  // The shared map seed gives both players the same starting time.
  const seed=map?.seed;
  const start=dayStart??(seed===undefined ? 720 : (Math.imul(seed,0x9e3779b1)>>>0)/2**32*MINUTES_PER_DAY+360);
  const minutes=start+time*DAY_MINUTES_PER_SECOND;
  return minutes-Math.floor(minutes/MINUTES_PER_DAY)*MINUTES_PER_DAY;
}

// Keep the original equinox arc for states that predate seasons.
const sinLatitude=.6, cosLatitude=.8;
function solarProfile({declination,sunrise,sunset}) {
  const radians=declination*Math.PI/180;
  const sin=Math.sin(radians), cos=Math.cos(radians);
  const horizon=Math.acos(-sinLatitude*sin/(cosLatitude*cos));
  const halfDay=horizon*MINUTES_PER_DAY/(2*Math.PI);
  sunrise??=MINUTES_PER_DAY/2-halfDay;
  sunset??=MINUTES_PER_DAY/2+halfDay;
  const dayLength=sunset-sunrise;
  return {sin,cos,sunrise,sunset,horizon,dayLength,
    dayRate:2*horizon/dayLength,nightRate:2*(Math.PI-horizon)/(MINUTES_PER_DAY-dayLength)};
}
const solarProfiles=new Map(Object.entries(seasons).map(([season,settings])=>[season,solarProfile(settings)]));
const equinox=solarProfile({declination:0});

export function sunPosition(state) {
  const {sin,cos,sunrise,horizon,dayLength,dayRate,nightRate}=solarProfiles.get(state.season)??equinox;
  // Follow the same continuous arc, with separate speeds for the daylight and night spans.
  const sinceSunrise=(timeOfDay(state)-sunrise+MINUTES_PER_DAY)%MINUTES_PER_DAY;
  const hourAngle=sinceSunrise<dayLength ? -horizon+sinceSunrise*dayRate
    : horizon+(sinceSunrise-dayLength)*nightRate;
  const meridian=Math.cos(hourAngle)*cos;
  const height=cosLatitude*meridian+sinLatitude*sin;
  return {
    east:-Math.sin(hourAngle)*cos,
    height,
    south:sinLatitude*meridian-cosLatitude*sin,
    // Full night cooling occurs when the sun is farthest below the horizon.
    heat:height<0 ? height/(cosLatitude*cos-sinLatitude*sin) : Math.min(1,height/cosLatitude)
  };
}

export function sunriseAndSunset(season) {
  const {sunrise,sunset}=solarProfiles.get(season)??equinox;
  return {sunrise,sunset};
}
