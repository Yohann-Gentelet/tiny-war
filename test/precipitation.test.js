import assert from 'node:assert/strict';
import test from 'node:test';
import {Color,Scene} from '../dist/three.module.min.js';
import {createPrecipitation,precipitationSurfaces} from '../dist/precipitation.js';
import {createWeatherBlend} from '../dist/weather-art.js';

test('precipitation lands on the tallest surface inside a rotated footprint',()=>{
  const surfaces=precipitationSurfaces();
  surfaces.reset({heightAt:(x,z)=>3+.05*(x-z)});
  surfaces.add(6,9,0,6,2,0,1);
  surfaces.add(6,12,0,2,2,0,1);
  assert.equal(surfaces.heightAt(0,-6),12);
  assert.equal(surfaces.heightAt(.8,-8),9);
  assert.equal(surfaces.heightAt(3,-6),3.45);
  surfaces.reset(null);
  assert.equal(surfaces.heightAt(0,-6),0);
});

test('rain drops fall in world space and rain and snow leave impacts on a roof',()=>{
  const scene=new Scene();
  const weather=createPrecipitation(scene);
  weather.reset(null,31);
  weather.resize(32,32);
  weather.surfaces.add(0,12,0,60,60);
  const [rain,rainImpacts,snow,snowImpacts]=scene.children;
  const rainy={rain:1,snow:0}, snowy={rain:0,snow:1};

  weather.draw(rainy,0,3);
  const position=rain.geometry.attributes.position;
  const dropY=position.getY(0), dropX=position.getX(0), dropZ=position.getZ(0);
  weather.draw(rainy,.001,3);
  const fall=dropY-position.getY(0);
  assert.ok(fall>.055 && fall<.088);
  assert.ok(Math.abs(position.getZ(0)-dropZ-.00416)<1e-5);
  const streakSlope=(position.getX(0)-position.getX(1))/(position.getY(1)-position.getY(0));
  assert.ok(Math.abs((position.getX(0)-dropX)/fall-streakSlope)<1e-4);
  for (let frame=1;frame<=50;frame++) weather.draw(rainy,frame/60,3);
  assert.ok(rainImpacts.geometry.drawRange.count>0);
  for (let i=0;i<rainImpacts.geometry.drawRange.count;i++) {
    const height=rainImpacts.geometry.attributes.position.getY(i);
    assert.ok(height>=12 && height<12.5);
  }

  weather.draw({rain:.5,snow:.5},51/60,3);
  assert.ok(rain.visible && snow.visible);
  assert.equal(rain.material.opacity,.34);
  assert.equal(snow.material.opacity,.43);
  assert.equal(rainImpacts.material.opacity,.5);
  assert.equal(snowImpacts.material.opacity,.5);

  for (let frame=52;frame<=240;frame++) weather.draw(snowy,frame/60,3);
  assert.equal(rain.visible,false);
  assert.equal(snow.visible,true);
  assert.ok(snowImpacts.geometry.drawRange.count>0);
  for (let i=0;i<snowImpacts.geometry.drawRange.count;i++) {
    assert.ok(Math.abs(snowImpacts.geometry.attributes.position.getY(i)-12.055)<1e-5);
  }
  weather.draw({rain:0,snow:0},4,3);
  assert.ok(scene.children.every(particles=>!particles.visible));
});

test('rain and its splashes fade to near-black navy while snow follows the ambient tint',()=>{
  const scene=new Scene();
  const weather=createPrecipitation(scene);
  const daytimeColors=scene.children.map(({material})=>material.color.clone());
  const ambient=new Color(.2,.25,.5);
  const nightRain=new Color(0x0b1528);
  for (const daylight of [0,.5,1]) {
    weather.setLight(ambient,daylight);
    for (const [i,{material}] of scene.children.entries()) {
      const expected=daytimeColors[i].clone().multiply(ambient);
      if (i<2) expected.lerp(nightRain,1-daylight);
      assert.equal(material.color.getHex(),expected.getHex());
    }
  }
  weather.setLight(new Color(0xffffff),1);
  for (const [i,{material}] of scene.children.entries()) {
    assert.ok(material.color.equals(daytimeColors[i]));
  }
});

test('falling snow disappears at the waterline and leaves impacts on dry ground',()=>{
  const scene=new Scene(), precipitation=createPrecipitation(scene);
  precipitation.resize(32,32);
  precipitation.reset({heightAt:()=>3,river:{level:4,depthAt:x=>x<0 ? 1 : 0}},31);
  const [, ,snow,impacts]=scene.children;
  for (let frame=0;frame<=320;frame++) {
    precipitation.draw({rain:0,snow:1},frame/60,3);
    const positions=snow.geometry.attributes.position;
    for (let i=0;i<snow.geometry.drawRange.count;i++) {
      if (positions.getX(i)<0) assert.ok(positions.getY(i)>=4);
    }
  }
  assert.ok(impacts.geometry.drawRange.count>0);
  for (let i=0;i<impacts.geometry.drawRange.count;i++) {
    assert.ok(impacts.geometry.attributes.position.getX(i)>=0);
  }
});

test('raindrops fade in on spawn, respawn, and when rain density increases',()=>{
  const scene=new Scene(), precipitation=createPrecipitation(scene);
  precipitation.reset(null,31);
  precipitation.resize(32,32);
  const [rain]=scene.children;
  const showers={rain:1,snow:0};
  const alpha=rain.geometry.attributes.color;
  assert.ok(rain.material.vertexColors);
  precipitation.draw(showers,0,3);
  assert.equal(alpha.getW(0),0);
  precipitation.draw(showers,.06,3);
  assert.equal(alpha.getW(0),.5);
  assert.equal(alpha.getW(1),.5);
  precipitation.draw(showers,.12,3);
  assert.equal(alpha.getW(0),1);

  const newDrop=rain.geometry.drawRange.count;
  precipitation.draw({...showers,stormRain:1},.12,3);
  assert.ok(rain.geometry.drawRange.count>newDrop);
  assert.equal(alpha.getW(newDrop),0);
  assert.equal(alpha.getW(0),1);

  for (let frame=8;frame<=90;frame++) {
    const now=frame/60;
    precipitation.draw(showers,now,3);
    if (alpha.getW(0)!==0) continue;
    precipitation.draw(showers,now+.06,3);
    assert.equal(alpha.getW(0),.5);
    return;
  }
  assert.fail('Expected the first raindrop to respawn');
});

test('storm rain fades in with denser streaks aligned around the ordinary rain angle',()=>{
  const scene=new Scene(), precipitation=createPrecipitation(scene);
  precipitation.resize(360,360);
  const [rain]=scene.children;
  const showers={rain:1,snow:0,haze:new Color()};
  const storm={...showers,stormRain:1};
  const blend=createWeatherBlend(showers);
  function sample(weather,time) {
    precipitation.draw(weather,time,3);
    const position=rain.geometry.attributes.position;
    const count=rain.geometry.drawRange.count/2;
    const slopes=Array.from({length:count},(_,i)=>{
      const start=i*2, end=start+1;
      return (position.getX(start)-position.getX(end))/(position.getY(end)-position.getY(start));
    });
    return {count,mean:slopes.reduce((total,slope)=>total+slope,0)/count,
      spread:Math.max(...slopes)-Math.min(...slopes)};
  }
  const ordinary=sample(blend.draw(showers,0),0);
  blend.draw(storm,0);
  const middle=sample(blend.draw(storm,3),0);
  const peak=sample(blend.draw(storm,6),0);
  assert.ok(middle.count>ordinary.count && peak.count>middle.count);
  assert.equal(peak.count,Math.round(ordinary.count*1.65));
  assert.ok(peak.spread<ordinary.spread*.2);
  assert.ok(Math.abs(ordinary.mean-peak.mean)<.01);
});
