import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVillageAction, buildVillage, createVillageStore, newVillageProfile, recordVillageBattle, availableBuildings,
  validVillageProfile, VILLAGE_PROFILE_KEY
} from '../dist/village-profile.js';
import {castleScale,generateMap,movementMargin,onBattlefield} from '../dist/terrain.js';
import {CITY_RADIUS} from '../dist/village-wards.js';
import {snapBuilding} from '../dist/village-placement.js';
import {createVillageView,migrateVillageBuildings,villageBuildings,villagePoints,villagePosition} from '../dist/village-map.js';

const oldCity=Object.fromEntries(['castle',...availableBuildings(5)].map(id=>[id,id]));
const city=migrateVillageBuildings({...newVillageProfile(4174),marks:10,placements:oldCity});

function checkVillageMap(map,seed) {
  const battle=generateMap(seed);
  assert.deepEqual({...map,castleDepth:battle.castleDepth},battle);
  const radius=CITY_RADIUS*castleScale(map)+20;
  for (let i=0;i<120;i++) {
    const angle=i*Math.PI/60;
    assert.ok(onBattlefield(map,radius*Math.cos(angle),map.castleDepth+radius*Math.sin(angle),movementMargin(map)),
      `village outskirts reach the map edge for seed ${seed}`);
  }
}

test('the village sits inland on the saved map while its actors and weather advance',()=>{
  const draw=createVillageView(()=>690/1440), profile={...newVillageProfile(4174),marks:10,placements:city};
  const view=draw(1000,profile), map=view.map;
  checkVillageMap(map,profile.seed);
  assert.equal(view.towers.length,0);
  assert.ok(view.units.filter(unit=>unit.activity).length>=340);
  const before={...view.units[0]}, layout=view.layout;
  assert.equal(draw(1050,profile).map,map);
  assert.equal(view.layout,layout);
  assert.notDeepEqual(view.units[0],before);
  assert.ok(view.units.every(unit=>unit.activity));
  assert.equal(new Set(view.units.map(unit=>unit.id)).size,view.units.length);
  const {x,depth,height}=villageBuildings.castle;
  assert.ok(villagePosition(map,x,depth,height).z>map.castleDepth);
  const other=draw(1100,{...profile,seed:9907});
  checkVillageMap(other.map,9907);
  assert.notDeepEqual(other.layout.perimeter,layout.perimeter);
  assert.deepEqual(other.layout.locations,layout.locations);
  assert.deepEqual(draw(1200,profile).layout.locations,layout.locations);
});

test('residents arrive, work in place, and carry supplies to their next stop',()=>{
  const draw=createVillageView(()=>690/1440), profile={...newVillageProfile(4174),marks:10,placements:city};
  const previous=new Map(), visits=new Map();
  for (let frame=0;frame<=720;frame++) {
    for (const {id,x,z,heading,activity,cargo} of draw(frame*100,profile).units) {
      const {name,venue,moving}=activity;
      assert.ok(Number.isFinite(heading));
      const last=previous.get(id);
      if (last) {
        assert.ok(Math.hypot(x-last.x,z-last.z)<.23);
        if (!moving && !last.moving && venue===last.venue) assert.deepEqual([x,z],[last.x,last.z]);
      }
      if (!last || moving!==last.moving || venue!==last.venue) {
        if (!visits.has(name)) visits.set(name,[]);
        visits.get(name).push({venue,moving,cargo});
      }
      previous.set(id,{x,z,moving,venue});
    }
  }
  const nextStops=(name,first,second,cargo)=>{
    const journey=visits.get(name);
    const start=journey.findIndex(visit=>visit.venue===first && !visit.moving);
    assert.ok(start>=0);
    assert.deepEqual(journey.slice(start+1,start+3),[
      {venue:second,moving:true,cargo},{venue:second,moving:false,cargo}
    ]);
  };
  nextStops('Tobin','gardens','market','basket');
  nextStops('Elsie','well','gardens','bucket');
  nextStops('Hugh','chapel','market','basket');
  nextStops('Rowan','gate','castle',undefined);
  for (const point of Object.keys(villagePoints)) {
    assert.ok([...visits.values()].flat().some(visit=>visit.venue===point && !visit.moving));
  }
});

test('solo battle marks unlock the lodge upgrade without changing the home seed',()=>{
  const start=newVillageProfile(12345);
  assert.equal(applyVillageAction(start,'research'),start);
  assert.equal(applyVillageAction(start,'close-the-gap'),start);
  assert.equal(applyVillageAction(start,'supplies'),start);

  const afterFirstBattle=recordVillageBattle(start,'defeat',{solo:true});
  assert.equal(applyVillageAction(afterFirstBattle,'workshop'),afterFirstBattle);
  const {layout}=createVillageView(()=>.5)(0,afterFirstBattle);
  const firstSite=(id,placements)=>layout.remainingHouses.map(h=>snapBuilding(layout,placements,id,h)).find(p=>p.valid).pose;
  const workshop=buildVillage(afterFirstBattle,layout,'workshop',firstSite('workshop',{}));
  assert.equal(applyVillageAction(workshop,'workshop'),workshop);
  const ready=buildVillage(workshop,layout,'archery',firstSite('archery',workshop.placements));
  const upgraded=applyVillageAction(ready,'workshop');
  const packed=applyVillageAction(upgraded,'supplies');
  const afterDuel=recordVillageBattle(packed,'defeat');
  assert.deepEqual(afterDuel,{...packed,lastBattle:'defeat'});
  const afterPreparedBattle=recordVillageBattle(afterDuel,'draw',{solo:true,prepared:true});
  assert.deepEqual(afterPreparedBattle,{
    ...ready,marks:1,lodgeLevel:2,supplies:false,lastBattle:'draw'
  });
  assert.ok(validVillageProfile(afterPreparedBattle));
});

test('a profile survives reloads, propagates admin edits, and rejects invalid imports',()=>{
  const storage=new Map();
  globalThis.window=new EventTarget();
  window.localStorage={
    getItem:key=>storage.get(key)??null,
    setItem:(key,value)=>storage.set(key,value)
  };
  try {
    const game=createVillageStore();
    const admin=createVillageStore();
    assert.equal(game.profile.seed,admin.profile.seed);

    const {layout}=createVillageView(()=>.5)(0,game.profile);
    const stables=layout.remainingHouses.map(h=>snapBuilding(layout,{},'stables',h)).find(p=>p.valid).pose;
    game.update(profile=>buildVillage(profile,layout,'stables',stables));
    assert.deepEqual(admin.profile.placements,{stables});
    assert.deepEqual(createVillageStore().profile.placements,admin.profile.placements);

    game.update(profile=>recordVillageBattle(profile,'victory',{solo:true}));
    assert.equal(admin.profile.marks,1);
    admin.save({...admin.profile,seed:0,lodgeLevel:2,supplies:true});
    assert.equal(game.profile.seed,0);
    assert.equal(game.profile.supplies,true);
    assert.deepEqual(createVillageStore().profile,game.profile);
    assert.throws(()=>admin.save({...admin.profile,seed:-1}),/Invalid village profile/);
    assert.throws(()=>admin.save({...admin.profile,lodgeLevel:1}),/Invalid village profile/);

    const previous={...game.profile,version:1,archeryResearch:true,drills:['close-the-gap']};
    storage.set(VILLAGE_PROFILE_KEY,JSON.stringify(previous));
    const migrated=createVillageStore();
    assert.deepEqual(migrated.profile,{...game.profile,marks:2,placements:migrateVillageBuildings(game.profile)});
    migrated.save(migrated.profile);
    assert.equal(createVillageStore().profile.marks,2);

    const {placements,...legacy}=game.profile;
    storage.set(VILLAGE_PROFILE_KEY,JSON.stringify(legacy));
    assert.deepEqual(createVillageStore().profile,{...legacy,placements:{}});
    storage.set(VILLAGE_PROFILE_KEY,JSON.stringify({...legacy,seed:4174,marks:10,placements:oldCity}));
    const converted=createVillageStore();
    assert.deepEqual(converted.profile.placements,city);
    assert.equal(converted.profile.placements.castle,undefined);
    assert.equal(Object.keys(city).length,availableBuildings(5).length);
    assert.ok(validVillageProfile(converted.profile));
    storage.set(VILLAGE_PROFILE_KEY,JSON.stringify({...converted.profile,placements:{...city,castle:{x:1,depth:-3,yaw:0}}}));
    const stripped=createVillageStore();
    assert.equal(stripped.profile.placements.castle,undefined);
    assert.ok(validVillageProfile(stripped.profile));
    storage.set(VILLAGE_PROFILE_KEY,'broken save');
    const recovered=createVillageStore();
    assert.ok(validVillageProfile(recovered.profile));
    assert.equal(recovered.profile.marks,0);
  } finally {
    delete globalThis.window;
  }
});
