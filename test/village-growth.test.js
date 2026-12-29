import assert from 'node:assert/strict';
import test from 'node:test';
import {applyVillageAction,newVillageProfile,recordVillageBattle,villageProgress} from '../dist/village-profile.js';
import {createVillageView} from '../dist/village-map.js';
import {buildVillageArchitecture} from '../dist/village-architecture.js';
import {createVillageLights} from '../dist/village-lights.js';

test('a level preview follows the same map and returns to earned progress',()=>{
  const draw=createVillageView(()=>.5);
  const profile=Object.freeze({...newVillageProfile(42),marks:3});
  const {map,weather}=draw(0,profile);
  for (const level of [5,1,4,2,3,1]) {
    const view=draw(100,profile,null,level);
    assert.equal(view.layout.level,level);
    assert.equal(view.map,map);
    assert.equal(view.weather,weather);
  }
  assert.equal(draw(200,profile).layout.level,3);
});

test('completed solo battles grow the village even when both marks are spent',()=>{
  let profile=newVillageProfile(4174);
  for (const [earned,level] of [1,2,2,3,3,3,4,4,4,4,5,5].entries()) {
    const progress=villageProgress(profile);
    assert.equal(progress.earned,earned);
    assert.equal(progress.level,level);
    assert.equal(progress.next?.marks,[,1,3,6,10][level]);
    assert.deepEqual(villageProgress(recordVillageBattle(profile,'victory')),progress);
    profile=recordVillageBattle(profile,['defeat','draw','victory'][earned%3],{solo:true});
    if (earned===0) profile=applyVillageAction(profile,'workshop');
    if (earned===1) profile=applyVillageAction(profile,'research');
    profile=JSON.parse(JSON.stringify(profile));
  }
});

test('the same site grows from tents to the full city without restarting the day',()=>{
  const draw=createVillageView(()=>.5), profile=newVillageProfile(4174);
  const {map,weather,dayStart}=draw(0,profile);
  let count=0, population=0;
  for (const [i,marks] of [0,1,3,6,10].entries()) {
    const view=draw(100*i,{...profile,marks},0);
    const {layout,units}=view;
    assert.equal(view.map,map);
    assert.equal(view.weather,weather);
    assert.equal(view.dayStart,dayStart);
    assert.equal(layout.level,i+1);
    assert.equal(layout.locations.castle.name,['Command tent','Longhouse','Village hall','Castle','Castle'][i]);
    assert.equal(!!layout.locations.research,i>=1);
    assert.equal(!!layout.locations.workshop,i>=1);
    assert.equal(!!layout.locations.market,i>=2);
    assert.equal(!!layout.locations.inn,i===4);
    assert.equal(layout.chimneys.some(chimney=>!chimney.upgrade),i>=2);
    assert.equal(layout.chimneys.some(chimney=>chimney.upgrade),i>=1);
    const archers=units.filter(unit=>unit.type==='archer');
    assert.equal(archers.length,3);
    if (!i) assert.equal(new Set(archers.map(unit=>unit.z)).size,3);
    assert.ok(units.length>population);
    population=units.length;
    const tiles=[];
    const {perimeter,torches}=buildVillageArchitecture((...tile)=>tiles.push(tile),()=>0,'#64bdd4',layout);
    assert.ok(tiles.length>count);
    count=tiles.length;
    assert.equal(!!perimeter,i>=3);
    assert.equal(torches.some(t=>t.campfire),i<2);
    if (i===0) {
      assert.equal(Object.keys(layout.locations).length,4);
      assert.ok(tiles.every(([,y])=>y<2.8));
      const lights=createVillageLights(torches);
      lights.update(0,1,3);
      assert.ok(lights.group.visible);
      assert.ok(lights.group.children.find(item=>item.isPointLight).intensity>0);
      lights.dispose();
    }
  }
  const camp=draw(500,profile);
  assert.equal(camp.layout.level,1);
  assert.equal(camp.layout.locations.inn,undefined);
  assert.equal(camp.units.length,2);
});

test('early residents only visit built destinations, including during lunch breaks',()=>{
  for (const marks of [0,1,3,6]) {
    const draw=createVillageView(()=>.5), profile={...newVillageProfile(12),marks};
    for (let frame=0;frame<1100;frame++) {
      const {layout,units}=draw(frame*100,profile);
      for (const {activity:{venue},x,z} of units) {
        assert.ok(Number.isFinite(x+z));
        if (venue==='campfire') assert.ok(layout.level<=2);
        else if (venue==='cottages') assert.ok(layout.level>=3);
        else if (venue==='gate') assert.ok(layout.level>=4);
        else assert.ok(layout.locations[venue],venue);
      }
    }
  }
});
