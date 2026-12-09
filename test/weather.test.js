import assert from 'node:assert/strict';
import test from 'node:test';
import {Color} from '../dist/three.module.min.js';
import {create,snapshot,step} from '../dist/game.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {advanceWeather,setSnowCover,setWeather,snowCoverAt} from '../dist/weather.js';
import {createWeatherBlend} from '../dist/weather-art.js';

function emptyMatch(mapSeed) {
  const game=create({mapSeed});
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

test('snow builds up over match time and melts continuously after either mode change',()=>{
  const game=emptyMatch(5);
  assert.equal(setWeather(game,'snow'),true);
  assert.equal(setSnowCover(game,0),true);
  step(game,45);
  assert.equal(snowCoverAt(game),.25);
  step(game,135);
  assert.equal(snowCoverAt(game),1);
  assert.equal(game.weather.kind,'snow');

  const before=snapshot(game);
  assert.equal(setWeather(game,'clear'),true);
  assert.equal(snowCoverAt(game),1);
  step(game,120);
  assert.equal(snowCoverAt(game),.5);
  assert.equal(setWeather(game,'rain'),true);
  assert.equal(snowCoverAt(game),.5);
  step(game,60);
  assert.equal(snowCoverAt(game),0);
  assert.equal(before.weather.kind,'snow');
  assert.equal(snowCoverAt(before),1);
});

test('automatic weather is seeded and follows the same schedule across different tick sizes',()=>{
  const coarse=emptyMatch(9027), fine=emptyMatch(9027);
  for (let second=0;second<4000;second++) step(fine,1);
  step(coarse,4000);
  assert.deepEqual(coarse.weather,fine.weather);
  assert.equal(snowCoverAt(coarse),snowCoverAt(fine));
  assert.notEqual(emptyMatch(9027).weather.nextAt,emptyMatch(9028).weather.nextAt);
});

test('warm and cold forecasts wait the longer intervals and route wet changes through clouds',()=>{
  for (const [seed,wet] of [[0,'snow'],[1234,'rain']]) {
    const game=emptyMatch(seed);
    const {temperature}=game.weather;
    assert.ok(temperature>=-10 && temperature<=15);
    assert.equal(wet==='snow',temperature<=0);
    const intervals={clear:[840,1320],cloudy:[240,420],[wet]:[480,840]};
    const seen=new Set();
    for (let i=0;i<16;i++) {
      const current=game.weather;
      const {kind}=current;
      const [min,max]=intervals[kind];
      seen.add(kind);
      const duration=current.nextAt-current.since;
      assert.ok(duration>=min && duration<=max);
      step(game,current.nextAt-game.time-.05);
      assert.equal(game.weather,current);
      step(game,.10);
      assert.equal(game.weather.since,current.nextAt);
      assert.ok((kind==='cloudy' ? ['clear','cloudy',wet] : [kind,'cloudy']).includes(game.weather.kind));
      assert.equal(game.weather.temperature,temperature);
    }
    assert.deepEqual([...seen].sort(),['clear','cloudy',wet]);
  }
});

test('clouds can hold, clear or turn wet with the same odds after any prior weather',()=>{
  for (const previousKind of [null,'clear','rain','snow']) {
    for (const [seed,kind] of [[0,'cloudy'],[500,'clear'],[1200,'snow']]) {
      const game={weather:{kind:'cloudy',previousKind,seed,temperature:0,automatic:true,since:0,cover:0,nextAt:240}};
      advanceWeather(game,240);
      assert.equal(game.weather.kind,kind);
    }
  }
});

test('clear skies hold on a roll below one half and otherwise turn cloudy',()=>{
  for (const [seed,kind] of [[500,'clear'],[1000,'cloudy']]) {
    const game={weather:{kind:'clear',seed,temperature:5,automatic:true,since:0,cover:0,nextAt:840}};
    advanceWeather(game,840);
    assert.equal(game.weather.kind,kind);
  }
});

test('rounds can open wet with existing ground snow or in dry weather with leftover snow',()=>{
  const snow=emptyMatch(17812), rain=emptyMatch(491), cloudy=emptyMatch(5), clear=emptyMatch(0);
  assert.deepEqual([snow,rain,cloudy,clear].map(game=>game.weather.kind),['snow','rain','cloudy','clear']);
  assert.ok(snow.weather.temperature<=0 && snowCoverAt(snow)>=.2 && snowCoverAt(snow)<=.7);
  assert.ok(rain.weather.temperature>0 && rain.weather.temperature<=3);
  for (const game of [rain,cloudy]) assert.ok(snowCoverAt(game)>=.10 && snowCoverAt(game)<=.35);
  assert.equal(snowCoverAt(clear),0);
  assert.deepEqual(emptyMatch(17812).weather,snow.weather);
  for (const game of [snow,rain]) {
    assert.ok(game.weather.nextAt>=480 && game.weather.nextAt<=840);
  }
});

test('a snow hold rolls a new full interval and keeps accumulated snow',()=>{
  const game={weather:{kind:'snow',previousKind:'cloudy',seed:0,temperature:-5,automatic:true,since:0,cover:.2,nextAt:480}};
  advanceWeather(game,480);
  assert.equal(game.weather.kind,'snow');
  assert.equal(game.weather.cover,1);
  assert.ok(game.weather.nextAt>=960 && game.weather.nextAt<=1320);
});

test('a guest receives manual weather and snow cover changes at the same paused time',()=>{
  const host=emptyMatch(0), playback=createGuestPlayback();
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
  assert.equal(guest.weather.kind,'snow');
  assert.equal(guest.weather.temperature,host.weather.temperature);
  assert.equal(guest.weather.nextAt,null);
  assert.equal(snowCoverAt(guest),.8);
  assert.equal(setWeather(host,'auto'),true);
  assert.equal(host.weather.kind,'snow');
  assert.equal(host.weather.automatic,true);
  assert.ok(host.weather.nextAt>=480 && host.weather.nextAt<=840);
  assert.equal(snowCoverAt(host),.8);
  assert.deepEqual(create({mapSeed:0}).weather,emptyMatch(0).weather);
});

test('weather visuals ease in together and an interruption starts from the current blend',()=>{
  const clear={cloudCover:0,cloudShadow:0,overcast:0,rain:0,snow:0,haze:new Color(0x9da6ae)};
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
