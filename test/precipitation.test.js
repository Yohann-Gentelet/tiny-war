import assert from 'node:assert/strict';
import test from 'node:test';
import {Color,Scene} from '../dist/three.module.min.js';
import {createPrecipitation,precipitationSurfaces} from '../dist/precipitation.js';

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
  const dropY=rain.geometry.attributes.position.getY(0);
  weather.draw(rainy,.001,3);
  assert.ok(rain.geometry.attributes.position.getY(0)<dropY);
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

test('rain, snow, and their impacts follow the ambient tint without accumulating it',()=>{
  const scene=new Scene();
  const weather=createPrecipitation(scene);
  const daylight=scene.children.map(({material})=>material.color.clone());
  const midnight=new Color(.2,.25,.5);
  weather.setLight(midnight);
  for (const [i,{material}] of scene.children.entries()) {
    assert.ok(material.color.equals(daylight[i].clone().multiply(midnight)));
  }
  weather.setLight(new Color(0xffffff));
  for (const [i,{material}] of scene.children.entries()) {
    assert.ok(material.color.equals(daylight[i]));
  }
});
