import assert from 'node:assert/strict';
import test from 'node:test';
import {newVillageProfile} from '../dist/village-profile.js';
import {generateMap} from '../dist/terrain.js';
import {createVillageLayout,createVillageView} from '../dist/village-map.js';
import {buildVillageArchitecture} from '../dist/village-architecture.js';
import {createVillageLights,villageLightLevel} from '../dist/village-lights.js';
import {MINUTES_PER_DAY} from '../dist/day-night.js';

test('reloads vary the clock and weather even on repeated rolls, keeping the village intact',()=>{
  const storage=new Map();
  globalThis.window={sessionStorage:{
    getItem:key=>storage.get(key)??null,
    setItem:(key,value)=>storage.set(key,value)
  }};
  try {
    const profile=newVillageProfile(4174);
    let previous;
    for (let i=0;i<10;i++) {
      const draw=createVillageView(()=>0);
      const view=draw(0,profile,null);
      const {dayStart,weather,map,season}=view;
      assert.equal(map.seed,profile.seed);
      assert.ok(dayStart>=0 && dayStart<MINUTES_PER_DAY);
      assert.ok(weather.automatic && weather.nextAt>0);
      if (previous) {
        assert.equal(season,previous.season);
        assert.notEqual(weather.kind,previous.weather.kind);
        const difference=Math.abs(dayStart-previous.dayStart);
        assert.ok(Math.min(difference,MINUTES_PER_DAY-difference)>=180);
      }
      const next=draw(50,{...profile,lodgeLevel:2},0);
      assert.equal(next.dayStart,dayStart);
      assert.equal(next.weather,weather);
      assert.equal(next.time,.05);
      previous=next;
    }
  } finally {
    delete globalThis.window;
  }
});

test('blocked session storage still allows a fresh village with a working night clock',()=>{
  globalThis.window={get sessionStorage(){throw new Error('Storage disabled');}};
  try {
    const view=createVillageView(()=>0)(0,newVillageProfile(42),null);
    assert.equal(view.dayStart,0);
    assert.ok(view.weather.temperatureRate<=0);
  } finally {
    delete globalThis.window;
  }
});

test('lights fade with daylight and each torch has a holder in the rendered village',()=>{
  assert.equal(villageLightLevel(0),1);
  assert.ok(villageLightLevel(.25)>0 && villageLightLevel(.25)<1);
  assert.equal(villageLightLevel(1),0);
  const tiles=[];
  const {torches}=buildVillageArchitecture((...tile)=>tiles.push(tile),()=>0,'#336699',createVillageLayout(generateMap(42)));
  assert.ok(torches.some(({depth})=>depth>10));
  assert.ok(torches.some(({depth})=>depth<0));
  for (const {x,depth} of torches) {
    assert.ok(tiles.some(([u,y,v,,,,,,,shape])=>u===x && v===depth && y>1 && shape==='round'));
  }
  assert.ok(tiles.some(([,y,,,,,,,,shape])=>shape==='pane' && y>4));
  assert.ok(tiles.some(([,y,,,,,,,,shape])=>shape==='pane' && y<1));
});

test('torch light follows the flames, respects reduced motion and switches off by day',()=>{
  const torches=[{x:1,depth:2},{x:-3,depth:-4}];
  const {group,update,relocate}=createVillageLights(torches);
  const lights=group.children.filter(child=>child.isPointLight);
  assert.equal(lights.length,torches.length);
  const intensity=()=>lights.map(light=>light.intensity);
  update(1,0,3.2);
  const start=intensity();
  for (const [i,light] of lights.entries()) {
    assert.equal(light.position.x,torches[i].x);
    assert.equal(light.position.z,-torches[i].depth);
    assert.ok(light.intensity>0 && light.distance>0);
  }
  update(1,.15,3.2);
  assert.notDeepEqual(intensity(),start);
  update(1,.15,3.2,true);
  assert.deepEqual(intensity(),start);
  update(.5,.3,3.2,true);
  assert.deepEqual(intensity(),start.map(value=>value*.5));
  update(0,.4,3.2);
  assert.equal(group.visible,false);
  update(1,.5,3.2);
  assert.equal(group.visible,true);
});
