import assert from 'node:assert/strict';
import test from 'node:test';
import {applyVillageAction,buildVillage,newVillageProfile,recordVillageBattle,villageProgress,availableBuildings,validVillageProfile} from '../dist/village-profile.js';
import {createVillageView,villagePosition,villageGround,migrateVillageBuildings} from '../dist/village-map.js';
import {buildVillageArchitecture,outsideVillage} from '../dist/village-architecture.js';
import {castleScale,forestTrees,rotateBattlefieldPoint} from '../dist/terrain.js';
import {createVillageLights} from '../dist/village-lights.js';

import {snapBuilding,canPlace,castleBoxes,castlePose,housePose,buildingBox} from '../dist/village-placement.js';
import {overlaps,lotPosition} from '../dist/village-wards.js';

const complete=migrateVillageBuildings({...newVillageProfile(4174),marks:10,
  placements:Object.fromEntries(availableBuildings(5).map(id=>[id,id]))});

function options(layout,id,placements={}) {
  return layout.remainingHouses.map(h=>snapBuilding(layout,placements,id,h)).filter(p=>p.valid);
}

test('fresh villages start with street-facing houses and the fixed main seat',()=>{
  const draw=createVillageView(()=>.5), profile=newVillageProfile(12);
  for (const level of [1,2,3,4,5]) {
    const {layout}=draw(0,profile,level);
    assert.deepEqual(Object.keys(layout.locations),['castle']);
    const {x,depth,yaw}=layout.locations.castle;
    assert.deepEqual({x,depth,yaw},castlePose);
    assert.deepEqual(layout.chimneys,[]);
    assert.ok(layout.remainingHouses.length>20);
    assert.equal(layout.remainingHouses.some(h=>h.outer),level===5);
    assert.ok(!availableBuildings(level).some(id=>['castle','cottages','district'].includes(id)));
    const roofs=new Set();
    buildVillageArchitecture((x,y,z,w,h,d,color,snow,yaw,shape,house)=>{
      if (shape==='gable' && house) roofs.add(house);
    },()=>0,'#64bdd4',layout);
    assert.deepEqual([...roofs],layout.remainingHouses);
    for (const h of layout.remainingHouses) {
      assert.ok(!layout.infrastructure.some(r=>overlaps(r,h.box)));
      for (const box of castleBoxes()) assert.ok(!overlaps(box,h.box));
      const [hx,hz]=lotPosition(h,0,Math.hypot(h.x-h.street[0],h.depth-h.street[1]));
      assert.ok(Math.hypot(hx-h.street[0],hz-h.street[1])<1e-8);
    }
  }
});

test('one preview replaces exactly the houses under the upgrade footprint and leaves every street in place',()=>{
  const profile=newVillageProfile(42), draw=createVillageView(()=>.5);
  const {map,layout}=draw(0,profile);
  const {house}=options(layout,'stables')[0];
  const point=villageGround(map,villagePosition(map,house.x,house.depth));
  const preview=snapBuilding(layout,{},'stables',point);
  assert.equal(preview.house,house);
  assert.equal(preview.pose.yaw,house.yaw);
  assert.ok(preview.replaced.length>1);
  assert.ok(preview.replaced.includes(house));
  assert.deepEqual(profile.placements,{});
  const built=buildVillage(profile,layout,'stables',preview.pose);
  const next=draw(100,built).layout;
  assert.equal(next.paths,layout.paths);
  assert.equal(next.routes,layout.routes);
  assert.equal(next.streets,layout.streets);
  assert.equal(next.stops.stables.street,house.street);
  assert.deepEqual(next.remainingHouses,layout.remainingHouses.filter(h=>!preview.replaced.includes(h)));
  assert.ok(!next.remainingHouses.some(h=>overlaps(h.box,buildingBox('stables',preview.pose))));
  const different=options(next,'stables',built.placements).at(-1);
  assert.ok(different);
  const moved=buildVillage(built,next,'stables',different.pose);
  assert.deepEqual(moved.placements,{stables:different.pose});
  const restored=draw(200,moved).layout;
  assert.ok(restored.remainingHouses.includes(house));
  assert.deepEqual(restored.paths,next.paths);
});

test('a small building can replace one home, including on an outer street',()=>{
  const profile={...newVillageProfile(31),marks:10}, draw=createVillageView(()=>.5);
  const {layout}=draw(0,profile);
  for (const outer of [true,false]) {
    const site=options(layout,'well').find(p=>p.replaced.length===1 && p.house.outer===outer);
    assert.ok(site);
    const built=buildVillage(profile,layout,'well',site.pose);
    const next=draw(100,built).layout;
    assert.equal(next.remainingHouses.length,layout.remainingHouses.length-1);
    assert.equal(next.stops.well.street,site.house.street);
    assert.ok(next.villageRoute('well','gate').length>1);
    assert.equal(next.locations.well.yaw,site.house.yaw);
  }
});

test('blocked areas, arbitrary rotation, stale maps, castle moves and locked types cannot be committed',()=>{
  const camp=Object.freeze(newVillageProfile(42));
  const {layout}=createVillageView(()=>.5)(0,camp);
  const {pose,house}=options(layout,'stables')[0];
  for (const id of ['castle','workshop','well','inn','other','__proto__']) {
    assert.equal(buildVillage(camp,layout,id,pose),camp);
  }
  assert.equal(canPlace(layout,{},'castle',housePose(house,'castle')),false);
  assert.equal(snapBuilding(layout,{},'castle',house).valid,false);
  assert.equal(validVillageProfile({...camp,placements:{castle:castlePose}}),false);
  for (const bad of [null,{},'stables',{...pose,x:NaN},{...pose,depth:Infinity},{...pose,yaw:NaN}]) {
    assert.equal(buildVillage(camp,layout,'stables',bad),camp);
    assert.equal(validVillageProfile({...camp,placements:{stables:bad}}),false);
  }
  for (const point of [{x:-.78,depth:-.66},{x:0,depth:-5.85},{x:0,depth:6},{x:12,depth:0}]) {
    const blocked=snapBuilding(layout,{},'stables',point);
    assert.ok(!blocked.valid);
    assert.equal(buildVillage(camp,layout,'stables',blocked.pose),camp);
  }
  for (const other of [{...pose,yaw:pose.yaw+.01},{...pose,x:pose.x+.001}]) {
    assert.equal(buildVillage(camp,layout,'stables',other),camp);
  }
  assert.equal(buildVillage(camp,{...layout,seed:7},'stables',pose),camp);
  const built=buildVillage(camp,layout,'stables',pose);
  assert.equal(buildVillage(built,layout,'archery',housePose(house,'archery')),built);
});

test('the same houses stay replaced through upgrades and reloads, with the castle fixed in place',()=>{
  let profile=newVillageProfile(4174);
  const draw=createVillageView(()=>.5);
  const {map,weather,layout}=draw(0,profile);
  for (const id of ['barracks','stables','archery']) {
    const preview=options(layout,id,profile.placements)[0];
    assert.ok(preview,id);
    profile=buildVillage(profile,layout,id,preview.pose);
  }
  const saved=JSON.stringify(profile);
  const before=draw(50,profile).layout;
  for (const marks of [0,1,3,6,10]) {
    const current={...JSON.parse(saved),marks};
    const view=draw(100+marks*100,current);
    assert.equal(view.map,map);
    assert.equal(view.weather,weather);
    const plan=view.layout;
    assert.deepEqual(plan.remainingHouses.filter(h=>!h.outer),before.remainingHouses);
    assert.deepEqual(plan.paths,before.paths);
    const reloaded=createVillageView(()=>.5)(0,current).layout;
    assert.deepEqual(reloaded.remainingHouses,plan.remainingHouses);
    const {x:cx,depth:cd,yaw:cy}=plan.locations.castle;
    assert.deepEqual({x:cx,depth:cd,yaw:cy},castlePose);
    assert.deepEqual(reloaded.locations.castle,plan.locations.castle);
    for (const [id,pose] of Object.entries(profile.placements)) {
      const {x,depth,yaw}=plan.locations[id];
      assert.deepEqual({x,depth,yaw},pose);
      assert.ok(canPlace(plan,profile.placements,id,pose));
      assert.ok(!plan.infrastructure.some(box=>overlaps(box,buildingBox(id,pose))));
      assert.deepEqual(reloaded.locations[id],plan.locations[id]);
    }
    const {stables,archery}=plan.locations;
    assert.deepEqual(plan.stops.stables.face,[stables.x,stables.depth]);
    assert.ok(plan.villageRoute('stables','gate').length>1);
    assert.ok(plan.villageRoute('command','gate').length>1);
    if (marks) {
      const [x,depth]=lotPosition(archery,...archery.chimney);
      assert.deepEqual(plan.chimneys.map(c=>[c.x,c.depth]),[[x,depth]]);
    }
  }
});

test('every selectable ghost uses the real model at the same pivot as construction',()=>{
  const draw=createVillageView(()=>.5);
  for (const level of [1,2,3,4,5]) {
    const {layout}=draw(0,newVillageProfile(12),level);
    for (const id of availableBuildings(level)) {
      const ghost=[], buildings=[];
      const emit=tiles=>(...tile)=>tiles.push(tile);
      buildVillageArchitecture(emit(ghost),()=>0,'#64bdd4',layout,id);
      const pose={x:0,depth:0,yaw:0};
      buildVillageArchitecture(emit(buildings),()=>0,'#64bdd4',{...layout,locations:{[id]:pose}});
      assert.ok(ghost.length>0 && ghost.every(tile=>tile.slice(0,6).every(Number.isFinite)),id);
      assert.deepEqual(buildings.slice(-ghost.length),ghost,id);
    }
  }
});

test('scenery follows the growing settlement and leaves the gate road clear',()=>{
  const draw=createVillageView(()=>.5), profile=newVillageProfile(2);
  for (const [level,depth] of [[1,4.3],[2,4.6],[3,7.8],[4,7.5],[5,23]]) {
    const {layout}=draw(0,profile,level);
    assert.ok(outsideVillage(layout,0,depth,.1));
    for (const {x,depth} of Object.values(layout.locations)) {
      assert.ok(!outsideVillage(layout,x,depth,.1));
    }
    if (level===5) {
      assert.ok(!outsideVillage(layout,.7,22,.1));
      for (const [x,z] of layout.perimeter) assert.ok(!outsideVillage(layout,x,z,.1));
    }
  }
});

test('home woodland reaches the camp without changing battle clearings',()=>{
  const {map,layout}=createVillageView(()=>.5)(0,newVillageProfile(2),1);
  const scale=castleScale(map);
  const nearCamp=tree=>{
    const {x,z}=rotateBattlefieldPoint(tree.x,tree.z,-map.angle);
    const depth=map.castleDepth-z;
    return Math.hypot(x,depth)<24 && outsideVillage(layout,x/scale,depth/scale,2*tree.size/scale);
  };
  assert.ok(forestTrees(map,100,{village:true}).some(nearCamp));
  assert.ok(!forestTrees(map,100).some(nearCamp));
});

test('a level preview follows the same map and returns to earned progress',()=>{
  const draw=createVillageView(()=>.5);
  const profile=Object.freeze({...newVillageProfile(42),marks:3});
  const {map,weather}=draw(0,profile);
  for (const level of [5,1,4,2,3,1]) {
    const view=draw(100,profile,level);
    assert.equal(view.layout.level,level);
    assert.equal(view.map,map);
    assert.equal(view.weather,weather);
  }
  assert.equal(draw(200,profile).layout.level,3);
});

test('rotated roofs use the saved pose without a second reflection',()=>{
  const draw=createVillageView(()=>.5);
  const pose={x:3.72,depth:-3.2,yaw:-.61};
  for (const level of [2,3,4,5]) {
    const {layout}=draw(0,{...newVillageProfile(4174),placements:{barracks:pose}},level);
    const roofs=[];
    buildVillageArchitecture((x,y,z,w,h,d,color,snow,yaw,shape)=>{
      if (shape==='gable') roofs.push({x,depth:z,yaw});
    },()=>0,'#64bdd4',layout);
    assert.ok(roofs.some(roof=>roof.x===pose.x && roof.depth===pose.depth && roof.yaw===pose.yaw));
  }
});

test('completed solo battles grow the village even when the lodge is upgraded',()=>{
  let profile=newVillageProfile(4174);
  for (const [earned,level] of [1,2,2,3,3,3,4,4,4,4,5,5].entries()) {
    const progress=villageProgress(profile);
    assert.equal(progress.earned,earned);
    assert.equal(progress.level,level);
    assert.equal(progress.next?.marks,[,1,3,6,10][level]);
    assert.deepEqual(villageProgress(recordVillageBattle(profile,'victory')),progress);
    profile=recordVillageBattle(profile,['defeat','draw','victory'][earned%3],{solo:true});
    if (earned===0) {
      profile={...profile,placements:{archery:complete.archery,workshop:complete.workshop}};
      profile=applyVillageAction(profile,'workshop');
    }
    profile=JSON.parse(JSON.stringify(profile));
  }
});

test('the same site grows from tents to the full city without restarting the day',()=>{
  const draw=createVillageView(()=>.5), profile={...newVillageProfile(4174),placements:complete};
  const {map,weather,dayStart}=draw(0,profile);
  let population=0;
  for (const [i,marks] of [0,1,3,6,10].entries()) {
    const view=draw(100*i,{...profile,marks});
    const {layout,units}=view;
    assert.equal(view.map,map);
    assert.equal(view.weather,weather);
    assert.equal(view.dayStart,dayStart);
    assert.equal(layout.level,i+1);
    assert.equal(layout.locations.castle.name,['Command tent','Longhouse','Village hall','Citadel','Castle'][i]);
    assert.deepEqual({x:layout.locations.castle.x,depth:layout.locations.castle.depth,yaw:layout.locations.castle.yaw},castlePose);
    if (i===3) assert.equal(layout.locations.castle.height,6.62);
    if (i===4) assert.equal(layout.locations.castle.height,7.05);
    assert.equal(!!layout.locations.research,i>=1);
    assert.equal(!!layout.locations.workshop,i>=1);
    assert.equal(!!layout.locations.market,i>=2);
    assert.equal(!!layout.locations.inn,i===4);
    assert.equal(layout.chimneys.some(chimney=>!chimney.upgrade),i>=2);
    assert.equal(layout.chimneys.some(chimney=>chimney.upgrade),i>=1);
    assert.ok(units.every(unit=>unit.activity));
    assert.ok(units.length>population);
    population=units.length;
    const tiles=[];
    const {perimeter,torches}=buildVillageArchitecture((...tile)=>tiles.push(tile),()=>0,'#64bdd4',layout);
    const roofs=tiles.filter(tile=>tile[9]==='gable' && tile[10]);
    assert.deepEqual(roofs.map(tile=>tile[10]),layout.remainingHouses);
    for (const [id,pose] of Object.entries(layout.locations)) {
      assert.ok(tiles.some(([x,y,z])=>y>.15 && Math.hypot(x-pose.x,z-pose.depth)<1.15),id);
      assert.ok(!layout.remainingHouses.some(home=>overlaps(home.box,buildingBox(id,pose))));
    }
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
    const draw=createVillageView(()=>.5), profile={...newVillageProfile(12),marks,placements:complete};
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
