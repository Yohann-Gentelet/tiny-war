import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVillageAction, createVillageStore, newVillageProfile, recordVillageBattle,
  validVillageProfile, VILLAGE_PROFILE_KEY
} from '../dist/village-profile.js';
import {generateMap} from '../dist/terrain.js';
import {createVillageView,villageBuildings,villagePoints,villagePosition} from '../dist/village-map.js';

test('the village view uses the battlefield map for the saved seed while its actors and weather advance',()=>{
  const draw=createVillageView(), profile=newVillageProfile(4174);
  const view=draw(1000,profile,null), map=view.map;
  assert.deepEqual(map,generateMap(profile.seed));
  assert.equal(view.towers.length,0);
  assert.equal(view.units.filter(unit=>unit.activity).length,7);
  const before={...view.units[0]};
  assert.equal(draw(1050,profile,0).map,map);
  assert.notDeepEqual(view.units[0],before);
  assert.equal(view.units.filter(unit=>unit.type==='archer').length,3);
  assert.equal(new Set(view.units.map(unit=>unit.id)).size,view.units.length);
  const {x,depth,height}=villageBuildings.castle;
  assert.ok(villagePosition(map,x,depth,height).z>map.castleDepth);
  assert.deepEqual(draw(1100,{...profile,seed:9907},null).map,generateMap(9907));
});

test('residents arrive, work in place, and carry supplies to their next stop',()=>{
  const draw=createVillageView(), profile=newVillageProfile(4174);
  const previous=new Map(), visits=new Map();
  for (let frame=0;frame<=720;frame++) {
    for (const {id,x,z,heading,activity,cargo} of draw(frame*100,profile,null).units) {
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

test('solo battle marks unlock research and the lodge upgrade without changing the home seed',()=>{
  const start=newVillageProfile(12345);
  assert.equal(applyVillageAction(start,'research'),start);
  assert.equal(applyVillageAction(start,'close-the-gap'),start);
  assert.equal(applyVillageAction(start,'supplies'),start);

  const afterFirstBattle=recordVillageBattle(start,'defeat',{solo:true});
  const researched=applyVillageAction(afterFirstBattle,'research');
  const trained=applyVillageAction(researched,'close-the-gap');
  assert.equal(trained.marks,0);
  assert.deepEqual(trained.drills,['close-the-gap']);
  assert.equal(applyVillageAction(trained,'close-the-gap'),trained);
  assert.equal(applyVillageAction(trained,'workshop'),trained);

  const afterSecondBattle=recordVillageBattle(trained,'victory',{solo:true});
  const upgraded=applyVillageAction(afterSecondBattle,'workshop');
  const packed=applyVillageAction(upgraded,'supplies');
  const afterDuel=recordVillageBattle(packed,'defeat');
  assert.deepEqual(afterDuel,{...packed,lastBattle:'defeat'});
  const afterPreparedBattle=recordVillageBattle(afterDuel,'draw',{solo:true,prepared:true});
  assert.deepEqual(afterPreparedBattle,{
    ...trained,marks:1,lodgeLevel:2,supplies:false,lastBattle:'draw'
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

    game.update(profile=>recordVillageBattle(profile,'victory',{solo:true}));
    assert.equal(admin.profile.marks,1);
    admin.save({...admin.profile,seed:0,lodgeLevel:2,supplies:true});
    assert.equal(game.profile.seed,0);
    assert.equal(game.profile.supplies,true);
    assert.deepEqual(createVillageStore().profile,game.profile);
    assert.throws(()=>admin.save({...admin.profile,seed:-1}),/Invalid village profile/);
    assert.throws(()=>admin.save({...admin.profile,lodgeLevel:1}),/Invalid village profile/);

    storage.set(VILLAGE_PROFILE_KEY,'broken save');
    const recovered=createVillageStore();
    assert.ok(validVillageProfile(recovered.profile));
    assert.equal(recovered.profile.marks,0);
  } finally {
    delete globalThis.window;
  }
});
