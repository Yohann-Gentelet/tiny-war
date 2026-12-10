import assert from 'node:assert/strict';
import test from 'node:test';
import {Color} from '../dist/three.module.min.js';
import {sunPosition,sunriseAndSunset} from '../dist/day-night.js';
import {create,snapshot,step} from '../dist/game.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {chooseSeason,seasons} from '../dist/seasons.js';
import {advanceWeather,createWeather,setSnowCover,setWeather,snowCoverAt,temperatureAt} from '../dist/weather.js';
import {createLightningTimeline,createWeatherBlend} from '../dist/weather-art.js';
import {wildflowerMix,wildflowerShapes} from '../dist/wildflowers.js';

function emptyMatch(mapSeed,season) {
  const game=create({mapSeed,season});
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function weatherMatch(kind,temperature,dayStart=720,temperatureLimits={min:-10,max:25}) {
  const game=emptyMatch(undefined,'summer');
  game.dayStart=dayStart;
  game.weather.temperature=temperature;
  game.weather.temperatureLimits=temperatureLimits;
  setWeather(game,kind);
  return game;
}

test('snow builds up in snowfall and stays frozen under every other kind of weather',()=>{
  const game=weatherMatch('snow',0);
  assert.equal(setSnowCover(game,0),true);
  step(game,90);
  assert.ok(Math.abs(snowCoverAt(game)-.25)<1e-10);
  step(game,270);
  assert.ok(Math.abs(snowCoverAt(game)-1)<1e-10);
  for (const kind of ['cloudy','clear','rain','thunderstorm']) {
    setWeather(game,kind);
    const cover=snowCoverAt(game);
    step(game,60);
    assert.ok(temperatureAt(game)<0);
    assert.equal(snowCoverAt(game),cover);
  }
});

test('melting starts as soon as the air warms above freezing and is slower under clouds',()=>{
  const thaw=weatherMatch('clear',-.45);
  setSnowCover(thaw,1);
  step(thaw,15);
  assert.ok(Math.abs(temperatureAt(thaw))<1e-10);
  assert.equal(snowCoverAt(thaw),1);
  step(thaw,5);
  assert.ok(Math.abs(snowCoverAt(thaw)-(1-5/480))<1e-10);

  for (const [kind,melted] of [['cloudy',1/6],['clear',1/4],['rain',1/2],['thunderstorm',1/2]]) {
    const game=weatherMatch(kind,15);
    setSnowCover(game,1);
    step(game,120);
    assert.ok(Math.abs(snowCoverAt(game)-(1-melted))<1e-10);
  }
});

test('sun warms faster than clouds, clouds can warm or cool, and precipitation and night cool the air',()=>{
  const clear=weatherMatch('clear',5), cloudy=weatherMatch('cloudy',5);
  const cloudyChanges=new Set();
  for (let i=0;i<8;i++) {
    const beforeClear=temperatureAt(clear), beforeCloudy=temperatureAt(cloudy);
    step(clear,30);
    step(cloudy,30);
    const cloudyChange=temperatureAt(cloudy)-beforeCloudy;
    assert.ok(temperatureAt(clear)-beforeClear>Math.abs(cloudyChange));
    cloudyChanges.add(Math.sign(cloudyChange));
  }
  assert.deepEqual(cloudyChanges,new Set([-1,1]));

  for (const kind of ['clear','cloudy','rain','snow']) {
    const night=weatherMatch(kind,5,0);
    step(night,30);
    assert.ok(temperatureAt(night)<5);
  }
  for (const kind of ['rain','snow']) {
    const day=weatherMatch(kind,5);
    step(day,30);
    assert.ok(temperatureAt(day)<5);
  }
});

test('sunny warming and snowy cooling level off within the match limits',()=>{
  const temperatureLimits={min:-8,max:21};
  const sunny=weatherMatch('clear',20.9,720,temperatureLimits);
  const snowy=weatherMatch('snow',-4.9,720,temperatureLimits);
  const lateNightSnow=weatherMatch('snow',-7.9,120,temperatureLimits);
  for (const [game,limit] of [[sunny,21],[snowy,-5],[lateNightSnow,-8]]) {
    step(game,60);
    assert.equal(temperatureAt(game),limit);
    step(game,100);
    assert.equal(temperatureAt(game),limit);
  }

  step(sunny,420);
  assert.ok(temperatureAt(sunny)<21);
});

test('starting temperatures are spread evenly from -10 to 25 degrees and fit within the rolled limits',()=>{
  const counts=new Map(), samples=36000;
  const lowerLimits=new Set(), upperLimits=new Set();
  for (let i=0;i<samples;i++) {
    const seed=Math.floor((i+.5)*2**32/samples);
    const {temperature,temperatureLimits:{min,max}}=createWeather(seed);
    counts.set(temperature,(counts.get(temperature)??0)+1);
    lowerLimits.add(min);
    upperLimits.add(max);
    assert.ok(temperature>=min && temperature<=max);
  }
  assert.deepEqual([...lowerLimits].sort((a,b)=>a-b),[-10,-9,-8,-7,-6,-5]);
  assert.deepEqual([...upperLimits].sort((a,b)=>a-b),[18,19,20,21,22,23,24,25]);
  assert.equal(counts.size,36);
  for (let temperature=-10;temperature<=25;temperature++) {
    const count=counts.get(temperature);
    assert.ok(count>=900 && count<=1100,`${temperature} °C appeared ${count} times`);
  }
});

test('matches roll a seeded season by default, with separate temperature ranges for all four seasons',()=>{
  const rolled=new Set(Array.from({length:64},(_,seed)=>chooseSeason('auto',seed)));
  assert.deepEqual(rolled,new Set(Object.keys(seasons)));
  const automatic=create({mapSeed:123});
  assert.equal(automatic.season,chooseSeason('auto',123));
  assert.deepEqual(automatic.weather,createWeather(123,automatic.season));

  for (const [season,[cold,hot]] of Object.entries({spring:[0,24],summer:[13,36],fall:[-5,19],winter:[-16,7]})) {
    const game=create({mapSeed:123,season});
    assert.equal(game.season,season);
    assert.deepEqual(game.weather,createWeather(123,season));
    const temperatures=new Set();
    for (let i=0;i<512;i++) {
      const {temperature,temperatureLimits:{min,max}}=createWeather(i*2**23,season);
      assert.ok(min>=cold && min<=cold+5 && max>=hot-7 && max<=hot);
      assert.ok(temperature>=min && temperature<=max);
      temperatures.add(temperature);
    }
    assert.equal(temperatures.size,hot-cold+1);
  }
});

test('the seasonal sun path shares its horizon crossings with the admin presets',()=>{
  assert.deepEqual(sunriseAndSunset('summer'),{sunrise:360,sunset:1320});
  let previousDuration=0, previousNoon=0;
  for (const season of ['winter','fall','spring','summer']) {
    const {sunrise,sunset}=sunriseAndSunset(season);
    const at=dayStart=>sunPosition({season,dayStart,time:0});
    assert.ok(sunset-sunrise>previousDuration);
    assert.ok(at((sunrise+sunset)/2).height>previousNoon);
    assert.ok(Math.abs(at(sunrise).height)<1e-10 && at(sunrise).east>0);
    assert.ok(Math.abs(at(sunset).height)<1e-10 && at(sunset).east<0);
    assert.ok(at(sunrise-1).height<0 && at(sunrise+1).height>0);
    assert.ok(at(sunset-1).height>0 && at(sunset+1).height<0);
    previousDuration=sunset-sunrise;
    previousNoon=at((sunrise+sunset)/2).height;
  }
});

test('map seeds select repeatable subsets of seasonal flower shapes and colors',()=>{
  for (const season of ['spring','summer','fall']) {
    const mixesByKind=new Map();
    for (let seed=0;seed<64;seed++) {
      const mix=wildflowerMix(seed,season);
      assert.deepEqual(mix,wildflowerMix(seed,season));
      assert.ok(mix.length===2 || mix.length===3);
      assert.equal(new Set(mix.map(({kind})=>kind)).size,mix.length);
      for (const {kind,colors} of mix) {
        assert.ok(wildflowerShapes.has(kind));
        assert.ok(colors.length===1 || colors.length===2);
        assert.equal(new Set(colors).size,colors.length);
      }
      const ordered=[...mix].sort((a,b)=>a.kind.localeCompare(b.kind));
      const kinds=ordered.map(({kind})=>kind).join(',');
      if (!mixesByKind.has(kinds)) mixesByKind.set(kinds,new Set());
      mixesByKind.get(kinds).add(ordered.map(({colors})=>[...colors].sort().join(',')).join('|'));
      assert.deepEqual(wildflowerMix(seed,'winter'),[]);
    }
    assert.ok(mixesByKind.size>1);
    assert.ok([...mixesByKind.values()].some(colors=>colors.size>1));
  }
});

test('rain and thunderstorms turn to snow at freezing without restarting their forecast intervals',()=>{
  for (const kind of ['rain','thunderstorm']) {
    const game=weatherMatch(kind,.125);
    setSnowCover(game,.5);
    setWeather(game,'auto');
    const deadline=game.weather.nextAt;
    step(game,9);
    assert.equal(game.weather.kind,kind);
    step(game,1);
    assert.equal(temperatureAt(game),0);
    assert.equal(game.weather.kind,'snow');
    assert.equal(game.weather.previousKind,kind);
    assert.equal(game.weather.nextAt,deadline);
    const frozenCover=.5-10/240;
    assert.ok(Math.abs(snowCoverAt(game)-frozenCover)<1e-10);
    step(game,5);
    assert.ok(Math.abs(snowCoverAt(game)-(frozenCover+5/360))<1e-10);
  }
});

test('automatic weather is seeded and follows the same schedule across different tick sizes',()=>{
  const coarse=emptyMatch(9027), fine=emptyMatch(9027);
  for (let second=0;second<4000;second++) step(fine,1);
  step(coarse,4000);
  assert.deepEqual(coarse.weather,fine.weather);
  assert.equal(snowCoverAt(coarse),snowCoverAt(fine));
  assert.notEqual(emptyMatch(9027).weather.nextAt,emptyMatch(9028).weather.nextAt);
});

test('forecasts keep their intervals and use the current temperature to choose precipitation',()=>{
  const intervals={clear:[840,1320],cloudy:[240,420],rain:[480,840],thunderstorm:[480,840],snow:[480,840]};
  const seen=new Set();
  for (const seed of [0,1236]) {
    const game=emptyMatch(seed);
    const temperatureLimits={...game.weather.temperatureLimits};
    const {temperature}=game.weather;
    assert.ok(temperature>=-10 && temperature<=25);
    for (let i=0;i<16;i++) {
      const {kind,since,nextAt}=game.weather;
      const [min,max]=intervals[kind];
      seen.add(kind);
      const duration=nextAt-since;
      assert.ok(duration>=min && duration<=max);
      step(game,nextAt-game.time-.05);
      const previous=game.weather.kind;
      assert.equal(game.weather.nextAt,nextAt);
      step(game,.10);
      assert.equal(game.weather.since,nextAt);
      assert.deepEqual(game.weather.temperatureLimits,temperatureLimits);
      const wet=game.weather.temperature<=0 ? ['snow'] : ['rain','thunderstorm'];
      const outcomes=previous==='cloudy' ? ['clear','cloudy',...wet]
        : previous==='clear' ? ['clear','cloudy'] : ['cloudy',...wet];
      assert.ok(outcomes.includes(game.weather.kind));
    }
  }
  for (const kind of ['clear','cloudy','rain','snow']) assert.ok(seen.has(kind));
});

test('clouds can hold, clear or turn wet with the same odds after any prior weather',()=>{
  for (const previousKind of [null,'clear','rain','thunderstorm','snow']) {
    for (const [seed,temperature,kind] of [[0,-5,'cloudy'],[500,-5,'clear'],[1200,-5,'snow'],[1200,20,'thunderstorm'],[1500,20,'rain']]) {
      const game={weather:{kind:'cloudy',previousKind,seed,temperature,automatic:true,since:0,cover:0,nextAt:240}};
      advanceWeather(game,240);
      assert.equal(game.weather.kind,kind);
    }
  }
});

test('new rounds can open in thunderstorms and rain can intensify into a storm',()=>{
  const opening=create({mapSeed:127,season:'summer'}).weather;
  assert.equal(opening.kind,'thunderstorm');
  assert.equal(opening.since,0);
  assert.ok(opening.automatic && opening.temperature>0 && opening.nextAt>=480 && opening.nextAt<=840);

  for (const [seed,kind] of [[2000,'thunderstorm'],[2300,'rain'],[1000,'cloudy']]) {
    const game=weatherMatch('rain',20);
    setWeather(game,'auto');
    game.weather.seed=seed;
    const checkAt=game.weather.nextAt;
    step(game,checkAt);
    assert.equal(game.weather.kind,kind);
    assert.equal(game.weather.since,checkAt);
    assert.ok(temperatureAt(game)>0 && game.weather.nextAt>checkAt);
    if (kind==='thunderstorm') assert.equal(game.weather.previousKind,'rain');
  }
});

test('clear skies hold on a roll below one half and otherwise turn cloudy',()=>{
  for (const [seed,kind] of [[500,'clear'],[1000,'cloudy']]) {
    const game={weather:{kind:'clear',seed,temperature:5,automatic:true,since:0,cover:0,nextAt:840}};
    advanceWeather(game,840);
    assert.equal(game.weather.kind,kind);
  }
});

test('snowy battlefields open cloudy or snowing, favoring snowfall at freezing temperatures',()=>{
  const warmSnow=createWeather(5353);
  assert.equal(warmSnow.temperature,1);
  assert.equal(warmSnow.cover,.31);
  assert.equal(warmSnow.kind,'cloudy');

  const snow=emptyMatch(17812);
  assert.equal(snow.weather.kind,'snow');
  assert.equal(snowCoverAt(snow),.2);
  assert.deepEqual(snow.weather,createWeather(17812,snow.season));

  const coldOpenings={snow:0,cloudy:0}, bareOpenings=new Set();
  for (let i=0;i<8192;i++) {
    const {cover,kind,temperature}=createWeather(i*2**19);
    if (!cover) {
      bareOpenings.add(kind);
      continue;
    }
    assert.ok(kind==='cloudy' || kind==='snow');
    assert.ok(cover>=.1 && cover<=.7);
    if (temperature>0) assert.equal(kind,'cloudy');
    else coldOpenings[kind]++;
  }
  const snowChance=coldOpenings.snow/(coldOpenings.snow+coldOpenings.cloudy);
  assert.ok(snowChance>.70 && snowChance<.80);
  assert.deepEqual([...bareOpenings].sort(),['clear','cloudy','rain','thunderstorm']);
});

test('lightning uses irregular stroke gaps and holds the same source through each strike',()=>{
  const timeline=createLightningTimeline(1234), skippedFrames=createLightningTimeline(1234);
  const strikes=new Map();
  for (let frame=0;frame<30000;frame++) {
    const time=frame/100, flash=timeline(time);
    if (!flash) continue;
    assert.ok(flash.intensity>0 && flash.intensity<=1);
    if (!strikes.has(flash.strike)) strikes.set(flash.strike,{source:flash.source,strokes:new Map()});
    const strike=strikes.get(flash.strike);
    assert.deepEqual(flash.source,strike.source);
    if (!strike.strokes.has(flash.stroke)) {
      assert.deepEqual(skippedFrames(time),flash);
      strike.strokes.set(flash.stroke,flash.intensity);
    }
  }
  let lastStart=-Infinity;
  const gaps=[], positions=new Set(), heights=new Set();
  let multiStroke=0, variedStrength=0;
  for (const {source,strokes} of strikes.values()) {
    const times=[...strokes.keys()], peaks=[...strokes.values()];
    assert.ok(times[0]-lastStart>=5);
    assert.ok(times.length>=1 && times.length<=3);
    if (times.length>1) multiStroke++;
    if (Math.max(...peaks)-Math.min(...peaks)>.2) variedStrength++;
    for (let i=1;i<times.length;i++) gaps.push(times[i]-times[i-1]);
    lastStart=times[0];
    positions.add(`${source.x},${source.z}`);
    heights.add(source.height);
  }
  assert.ok(strikes.size>=15);
  assert.ok(multiStroke>strikes.size/2 && multiStroke<strikes.size);
  assert.ok(variedStrength>multiStroke/2);
  assert.equal(positions.size,strikes.size);
  assert.equal(heights.size,strikes.size);
  assert.ok(gaps.every(gap=>gap>=.05-1e-10 && gap<=.27+1e-10));
  const median=gaps.sort((a,b)=>a-b)[Math.floor(gaps.length/2)];
  assert.ok(median>=.05 && median<=.09);
});

test('a snow or thunderstorm hold rolls a new full interval and continues changing ground cover',()=>{
  for (const [kind,temperature,cover,expectedCover] of [['snow',-5,.2,1],['thunderstorm',20,1,0]]) {
    const game={weather:{kind,previousKind:'cloudy',seed:0,temperature,automatic:true,since:0,cover,nextAt:480}};
    advanceWeather(game,480);
    assert.equal(game.weather.kind,kind);
    assert.equal(game.weather.cover,expectedCover);
    assert.ok(game.weather.nextAt>=960 && game.weather.nextAt<=1320);
  }
});

test('a guest receives manual weather and snow cover changes at the same paused time',()=>{
  const host=emptyMatch(undefined,'winter'), playback=createGuestPlayback();
  setSnowCover(host,0);
  function push() { playback.push(JSON.parse(JSON.stringify(snapshot(host)))); }
  push();
  assert.equal(snowCoverAt(playback.sample(0)),0);
  assert.equal(setWeather(host,'fog'),false);
  assert.equal(setSnowCover(host,1.1),false);
  assert.equal(setWeather(host,'snow'),true);
  assert.equal(setSnowCover(host,.8),true);
  push();
  const guest=playback.sample(100);
  assert.equal(guest.time,0);
  assert.equal(guest.season,'winter');
  assert.deepEqual(sunPosition(guest),sunPosition(host));
  assert.equal(guest.weather.kind,'snow');
  assert.equal(temperatureAt(guest),temperatureAt(host));
  assert.deepEqual(guest.weather.temperatureLimits,host.weather.temperatureLimits);
  assert.equal(guest.weather.nextAt,null);
  assert.equal(snowCoverAt(guest),.8);
  assert.equal(setWeather(host,'auto'),true);
  assert.equal(host.weather.kind,'snow');
  assert.equal(host.weather.automatic,true);
  assert.ok(host.weather.nextAt>=480 && host.weather.nextAt<=840);
  assert.equal(snowCoverAt(host),.8);
  assert.deepEqual(create({mapSeed:0}).weather,emptyMatch(0).weather);
});

test('a guest samples temperature and thaw between host snapshots',()=>{
  const host=weatherMatch('clear',-.0015), playback=createGuestPlayback();
  setSnowCover(host,1);
  playback.push(JSON.parse(JSON.stringify(snapshot(host))));
  step(host,.10);
  playback.push(JSON.parse(JSON.stringify(snapshot(host))));
  playback.sample(0);

  const guest=playback.sample(120);
  assert.ok(guest.time>.05 && guest.time<host.time);
  assert.ok(temperatureAt(guest)>0);
  assert.ok(snowCoverAt(guest)<1);
  assert.ok(Math.abs(snowCoverAt(guest)-(1-(guest.time-.05)/480))<1e-10);
});

test('weather visuals ease in together and an interruption starts from the current blend',()=>{
  const clear={cloudCover:0,cloudShadow:0,overcast:0,rain:0,stormRain:0,snow:0,haze:new Color(0x9da6ae)};
  const rain={...clear,cloudCover:.94,cloudShadow:1,overcast:.94,rain:1,haze:new Color(0x7d8b98)};
  const snow={...clear,cloudCover:.82,cloudShadow:1,overcast:.82,snow:1,haze:new Color(0xb7c4ce)};
  const blend=createWeatherBlend(clear);

  assert.deepEqual(blend.draw(rain,10),clear);
  const middle=blend.draw(rain,13);
  assert.equal(middle.rain,.5);
  assert.equal(middle.cloudCover,.47);
  assert.equal(middle.cloudShadow,.5);
  assert.equal(middle.overcast,.47);
  assert.deepEqual(middle.haze,clear.haze.clone().lerp(rain.haze,.5));

  const interrupted={...middle,haze:middle.haze.clone()};
  assert.deepEqual(blend.draw(snow,13),interrupted);
  assert.equal(blend.draw(snow,16).rain,.25);
  assert.equal(blend.draw(snow,16).snow,.5);
  assert.equal(blend.draw(snow,19),snow);
  assert.equal(blend.active,false);
  blend.reset(clear);
  assert.equal(blend.draw(clear,20),clear);
});
