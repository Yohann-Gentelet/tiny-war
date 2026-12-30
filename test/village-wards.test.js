import assert from 'node:assert/strict';
import test from 'node:test';
import {buildVillageArchitecture,CITY_RADIUS} from '../dist/village-architecture.js';
import {generateMap} from '../dist/terrain.js';
import {createVillageLayout,VILLAGE_GATE_DEPTH} from '../dist/village-map.js';
import {householdCount} from '../dist/village-routines.js';
import {wardPoints,wardStalls,wardWells} from '../dist/village-wards.js';

const layout=createVillageLayout(generateMap(4174));
const {villageRoute,stops:villageStops,lots:wardLots}=layout;

test('the terrain shapes the walls and streets while equal maps reproduce the entire settlement',()=>{
  const map=generateMap(layout.seed), original=structuredClone(map);
  const same=createVillageLayout(map);
  assert.deepEqual(map,original);
  for (const key of ['perimeter','citadel','streets','locations','homes','chimneys','stops']) {
    assert.deepEqual(same[key],layout[key],key);
  }
  assert.deepEqual(same.villageRoute('inn','school'),layout.villageRoute('inn','school'));
  const uphill=createVillageLayout({...map,castleDepth:map.castleDepth+30});
  assert.notDeepEqual(uphill.perimeter,layout.perimeter);
  assert.notDeepEqual(uphill.citadel,layout.citadel);
  assert.notDeepEqual(uphill.streets.map(r=>r.to),layout.streets.map(r=>r.to));
});

test('inner medieval lanes, house plots and 3D architecture vary organically across seeds',()=>{
  const innerHouses=layout.houses.filter(h=>!h.outer);
  const outerHouses=layout.houses.filter(h=>h.outer);
  assert.ok(innerHouses.length>=36,`expected dense inner houses, got ${innerHouses.length}`);
  assert.ok(outerHouses.length>=190,`expected dense outer houses, got ${outerHouses.length}`);
  assert.ok(layout.houses.some(h=>h.attached),'expected contiguous attached rowhouses');
  assert.ok(layout.streets.some(s=>s.close),'expected carved pedestrian closes');
  const angles=new Set(innerHouses.map(h=>Math.round(h.yaw*10)));
  const widths=new Set(layout.houses.map(h=>Math.round(h.box.w*20)));
  const depths=new Set(layout.houses.map(h=>Math.round(h.box.d*20)));
  assert.ok(angles.size>=8,`expected organic orientations, got ${angles.size}`);
  assert.ok(widths.size>=5 && depths.size>=4,`expected wide house size variety, got ${widths.size}x${depths.size}`);
  // Every house's doorway approach to its street node must remain unobstructed by other houses.
  for (const h of layout.houses) {
    const door=[h.x-Math.sin(h.yaw)*(h.box.d+.04),h.depth+Math.cos(h.yaw)*(h.box.d+.04)];
    const dx=door[0]-h.street[0], dz=door[1]-h.street[1];
    const steps=Math.max(4,Math.ceil(Math.hypot(dx,dz)/.16));
    for (let i=1;i<steps;i++) {
      const px=h.street[0]+dx*i/steps, pz=h.street[1]+dz*i/steps;
      for (const other of layout.houses) {
        if (other===h || other.outer!==h.outer) continue;
        const ox=px-other.box.x, oz=pz-other.box.z;
        const inside=Math.abs(ox*other.box.c+oz*other.box.s)<other.box.w-.01 &&
          Math.abs(oz*other.box.c-ox*other.box.s)<other.box.d-.01;
        assert.ok(!inside,`house at ${h.x.toFixed(2)},${h.depth.toFixed(2)} blocked by neighbor at ${other.x.toFixed(2)},${other.depth.toFixed(2)}`);
      }
    }
  }
  const tiles=[];
  const {plazas}=buildVillageArchitecture((...tile)=>tiles.push(tile),()=>0,'#336699',layout);
  assert.ok(Array.isArray(plazas) && plazas.length>=3);
  const shapes=new Set(tiles.map(tile=>tile[9]).filter(Boolean));
  for (const shape of ['gable','hip','cone','lean','foliage','dome']) {
    assert.ok(shapes.has(shape),`missing medieval shape ${shape}`);
  }
});

test('different maps have distinct connected neighborhoods and enough homes',()=>{
  const walls=new Set(), streets=new Set(), shops=new Set(), sides=new Set();
  const seeds=[0,1,2,3,42,4174,9907,3122946315,0xffffffff];
  for (const seed of seeds) {
    const plan=createVillageLayout(generateMap(seed));
    walls.add(JSON.stringify(plan.perimeter));
    streets.add(JSON.stringify(plan.streets.map(({from,to})=>[from,to])));
    shops.add(JSON.stringify(Object.values(plan.points).map(({x,depth})=>[x,depth])));
    sides.add(plan.hand);
    assert.ok(plan.perimeter.every(([x,z])=>Math.hypot(x,z)<CITY_RADIUS));
    assert.ok(plan.doorsteps.length>=householdCount);
    for (const [id,stop] of Object.entries(plan.stops)) {
      assert.deepEqual(plan.villageRoute('gate',id).at(-1),stop.position);
    }
    for (const id of Object.keys(wardPoints)) assert.equal(plan.locations[id],plan.lots[id]);
    assert.equal(plan.locations.workshop.x,plan.stops.workshop.face[0]);
  }
  for (const shapes of [walls,streets,shops]) assert.equal(shapes.size,seeds.length);
  assert.equal(sides.size,2);
});

test('outer destinations have stable, street-facing stops linked through the citadel gate',()=>{
  for (const id of ['doctor','apothecary','bakery','inn','green','washhouse','school',
    'granary','orchard','smithy','weaver','pottery']) {
    assert.ok(wardPoints[id]?.name,id);
  }
  for (const [id,lot] of Object.entries(wardLots)) {
    const {position,street,face,visits}=villageStops[id];
    assert.ok(visits.length>=2,id);
    assert.deepEqual(face,[lot.x,lot.depth]);
    const forward=([x,z])=>(z-lot.depth)*Math.cos(lot.yaw)-(x-lot.x)*Math.sin(lot.yaw);
    assert.ok(forward(street)>lot.length/2,id);
    assert.ok(forward(position)>0 && forward(position)<lot.length/2,id);
    const path=villageRoute('westHome',id);
    assert.deepEqual(path[0],villageStops.westHome.position);
    assert.ok(path.some(([x,z])=>x===0 && z===VILLAGE_GATE_DEPTH),id);
    assert.deepEqual(path.slice(-2),[street,position]);
  }
});

test('nearby errands stay in their own neighborhood',()=>{
  for (const [from,to] of [['doctor','apothecary'],['washhouse','washWell'],['inn','cityGate'],
    ['weaver','clothStall'],['smithy','toolStall'],['bakery','fruitStall']]) {
    const path=villageRoute(from,to);
    assert.deepEqual(path,villageRoute(to,from).reverse());
    const length=path.slice(1).reduce((sum,[x,z],i)=>sum+Math.hypot(x-path[i][0],z-path[i][1]),0);
    assert.ok(length<10,`${from} to ${to} took ${length}`);
  }
});

function scenery(plan=layout) {
  const tiles=[];
  buildVillageArchitecture((...tile)=>tiles.push(tile),()=>0,'#336699',plan);
  return tiles;
}

test('rebuilding the village preserves its layout and places scenery at every stop',()=>{
  const tiles=scenery();
  assert.deepEqual(tiles,scenery(createVillageLayout(generateMap(layout.seed))));
  assert.notDeepEqual(tiles,scenery(createVillageLayout(generateMap(0))));
  for (const [id,{x,depth}] of Object.entries(wardLots)) {
    const shape=wardWells.includes(id) ? 'ring' : wardStalls[id] ? 'gable' : undefined;
    assert.ok(tiles.some(([u,y,v])=>y>.25 && Math.hypot(x-u,depth-v)<.8),id);
    if (shape) assert.ok(tiles.some(([u,,v,,,,,,,type])=>type===shape && Math.hypot(x-u,depth-v)<.01),id);
  }
});

for (const seed of [0,4174,0xffffffff]) test('streets and approaches remain clear on map '+seed,()=>{
  const plan=createVillageLayout(generateMap(seed));
  // Cross-section through the built village above paving and below the awnings.
  const obstacles=[];
  for (const [x,y,z,w,h,d,,,yaw=0] of scenery(plan)) {
    if (y+h/2<.17 || y-h/2>.53 || Array.isArray(yaw)) continue;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    obstacles.push({x,z,radius:Math.hypot(w,d)/2+.15,contains:(dx,dz)=>
      Math.abs(c*dx+s*dz)<w/2+.1 && Math.abs(c*dz-s*dx)<d/2+.1});
  }
  function checkClear(id,[x,z],[u,v]) {
    const n=Math.ceil(Math.hypot(x-u,z-v)/.1);
    const nearby=obstacles.filter(item=>item.x+item.radius>=Math.min(x,u) && item.x-item.radius<=Math.max(x,u)
      && item.z+item.radius>=Math.min(z,v) && item.z-item.radius<=Math.max(z,v));
    for (let step=0;step<=n;step++) {
      const a=x+(u-x)*step/n, b=z+(v-z)*step/n;
      const hit=nearby.find(item=>item.contains(a-item.x,b-item.z));
      if (hit) assert.fail(`${id} blocked at ${a},${b} by ${hit.x},${hit.z}`);
    }
  }
  for (const {from,to} of plan.streets) checkClear('street',from,to);
  for (const id of Object.keys({...plan.lots,...plan.homes})) {
    const {street,position}=plan.stops[id];
    checkClear(id,street,position);
  }
});
