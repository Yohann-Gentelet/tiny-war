import assert from 'node:assert/strict';
import test from 'node:test';
import {createVillageView,migrateVillageBuildings} from '../dist/village-map.js';
import {availableBuildings} from '../dist/village-profile.js';
import {wardPoints,wardStalls,wardWells} from '../dist/village-wards.js';

const profile={seed:12,lodgeLevel:1,marks:10,placements:Object.fromEntries(availableBuildings(5).map(id=>[id,id]))};
profile.placements=migrateVillageBuildings(profile);

test('day and night each have at least ten times the original shift with individual jobs',()=>{
  for (const [hour,minimum,job] of [[12,340,'Doctor'],[0,80,'Midwife']]) {
    const open=()=>createVillageView(()=>hour/24)(0,profile).units;
    const people=open();
    assert.ok(people.length>=minimum);
    assert.equal(new Set(people.map(p=>p.id)).size,people.length);
    assert.equal(new Set(people.map(p=>p.activity.name)).size,people.length);
    assert.ok(people.every(p=>p.activity.job && p.activity.task));
    assert.ok(people.some(p=>p.activity.job===job));
    assert.ok(people.some(p=>p.activity.moving));
    assert.ok(people.some(p=>!p.activity.moving));
    assert.deepEqual(open(),people);
  }
});

test('neighbors converse face to face, take turns and pass goods between them',()=>{
  const draw=createVillageView(()=>.5);
  const exchanges=new Map(), speakers=new Set(), visited=new Set();
  let changedHands=false, tookTurns=false;
  for (let frame=0;frame<=1200;frame++) {
    const {units}=draw(frame*100,profile);
    if (frame%5) continue;
    const byName=new Map(units.map(p=>[p.activity.name,p]));
    const occupied=new Set();
    for (const {x,z,activity,cargo} of units) {
      const {name,partner,moving,gesture,venue,exchange}=activity;
      if (!moving) {
        const key=x+','+z;
        assert.ok(!occupied.has(key));
        occupied.add(key);
        visited.add(venue);
      }
      if (!partner) continue;
      const other=byName.get(partner);
      assert.equal(other.activity.partner,name);
      assert.equal(other.activity.venue,venue);
      assert.equal(moving,false);
      assert.ok(Math.hypot(x-other.x,z-other.z)<3.2);
      if (gesture==='speak') {
        assert.equal(other.activity.gesture,'listen');
        if (speakers.has(partner+' '+name)) tookTurns=true;
        speakers.add(name+' '+partner);
      }
      if (exchange && name<partner) {
        assert.equal(other.activity.exchange,exchange);
        assert.notEqual(cargo===exchange,other.cargo===exchange);
        const pair=name+' '+partner+' '+exchange;
        const last=exchanges.get(pair);
        if (last && last.frame===frame-5 && last.cargo!==cargo) changedHands=true;
        exchanges.set(pair,{frame,cargo});
      }
    }
  }
  assert.ok(tookTurns);
  assert.ok(changedHands);
  for (const id of [...Object.keys(wardPoints),...Object.keys(wardStalls),...wardWells]) {
    assert.ok(visited.has(id),id);
  }
});

test('residents finish errands and make room for neighbors as the night shift starts',()=>{
  const draw=createVillageView(()=>16/24);
  const waiting=new Map(), leaving=new Set(), jobs=new Set();
  let count;
  for (let frame=0;frame<=4000;frame++) {
    const {units}=draw(frame*100,profile);
    count=units.length;
    if (frame%10) continue;
    const here=new Set();
    jobs.clear();
    for (const {id,activity} of units) {
      jobs.add(activity.job);
      if (activity.task==='Heading home to rest') leaving.add(id);
      if (activity.moving) continue;
      here.add(id);
      if (!waiting.has(id)) waiting.set(id,frame);
      assert.ok(frame-waiting.get(id)<1200,activity.name+' is stuck at '+activity.venue);
    }
    for (const id of waiting.keys()) if (!here.has(id)) waiting.delete(id);
  }
  assert.ok(leaving.size>100);
  assert.ok(count>=80 && count<150);
  assert.ok(jobs.has('Night baker'));
  assert.ok(!jobs.has('Schoolteacher'));
});
