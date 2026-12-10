import assert from 'node:assert/strict';
import test from 'node:test';
import {create, step, troops} from '../dist/game.js';
import {riverFlowAttributes} from '../dist/river-flow.js';
import {onRiverbed} from '../dist/rivers.js';
import {battlefieldElevation, elevationPace, onBattlefieldWorld, rotateBattlefieldPoint} from '../dist/terrain.js?v=river-reflections1';

test('ripple coordinates advance downstream through turns and both arms of a fork',()=>{
  const grid={columns:41,rows:41,spacing:1,halfWidth:20,halfDepth:20};
  const path=coordinates=>coordinates.map(([x,z])=>({x,z}));
  const paths=[path([[-14,0],[0,0],[10,0],[16,-8]]),path([[0,0],[0,12]])];
  const index=(x,z)=>(z+grid.halfDepth)*grid.columns+x+grid.halfWidth;
  const samples=[[-8,0],[0,0],[8,0],[0,8],[16,-8]];
  const triangles=samples.flatMap(([x,z])=>[index(x,z),index(x,z+1),index(x+1,z)]);
  const flow=riverFlowAttributes({paths,triangles},grid);
  const [entry,junction,main,branch,bend]=samples.map(([x,z])=>flow.subarray(4*index(x,z),4*index(x,z)+4));
  assert.equal(entry[0],6);
  assert.equal(junction[0],14);
  assert.equal(main[0],22);
  assert.equal(branch[0],22);
  assert.ok(branch[1]>main[1]);
  assert.ok(entry[2]>.99 && main[2]>.85 && branch[3]>.85);
  assert.equal(bend[0],34);
  assert.ok(bend[2]>0 && bend[3]<-.7);
});

test('seeded rivers keep flowing past their entry and exits into the surrounding terrain',()=>{
  assert.equal(battlefieldElevation(create().map),null);
  assert.equal(battlefieldElevation(create({mapSeed:2}).map).river,undefined);
  for (const [mapSeed,exitCount] of [[5,1],[94,2]]) {
    const {map}=create({mapSeed});
    const {river,halfWidth,halfDepth}=battlefieldElevation(map);
    const clone=battlefieldElevation(JSON.parse(JSON.stringify(map))).river;
    assert.deepEqual(river.paths,clone.paths);
    assert.equal(river.level,clone.level);
    assert.deepEqual(river.triangles,clone.triangles);
    assert.equal(river.exits.length,exitCount);
    assert.equal(river.paths.length,exitCount);
    assert.equal(river.entry,river.paths[0][1]);
    assert.ok(river.entry.halfWidth*2>=12);
    const continuations=[[river.entry,river.paths[0][0]],...river.paths.map((path,i)=>[river.exits[i],path.at(-1)])];
    for (const [endpoint,continuation] of continuations) {
      assert.ok(onBattlefieldWorld(map,endpoint.x,endpoint.z));
      assert.ok(!onBattlefieldWorld(map,endpoint.x,endpoint.z,.01));
      assert.ok(Math.abs(continuation.x)>halfWidth || Math.abs(continuation.z)>halfDepth);
      const dx=continuation.x-endpoint.x, dz=continuation.z-endpoint.z, length=Math.hypot(dx,dz);
      for (const distance of [12,32,55]) {
        const x=endpoint.x+dx*distance/length, z=endpoint.z+dz*distance/length;
        assert.ok(!onBattlefieldWorld(map,x,z));
        assert.ok(river.depthAt(x,z)>.3);
      }
    }
    for (const path of river.paths) {
      assert.ok(path.slice(1,-1).every(({x,z})=>river.depthAt(x,z)>0));
      assert.ok(!onBattlefieldWorld(map,path.at(-1).x,path.at(-1).z));
    }
    if (exitCount===2) {
      const [main,branch]=river.paths;
      const junction=main.findIndex(point=>point.x===branch[0].x && point.z===branch[0].z);
      assert.ok(junction>1);
      const meanWidth=points=>points.reduce((sum,point)=>sum+point.halfWidth,0)/points.length;
      const upstream=meanWidth(main.slice(1,junction));
      assert.ok(meanWidth(main.slice(junction+9,-1))<upstream);
      assert.ok(meanWidth(branch.slice(0,-1))<upstream);
      const parent=main[junction].halfWidth, major=main.at(-2).halfWidth, minor=branch[0].halfWidth;
      assert.ok(minor<major && major<parent);
      assert.ok(Math.abs((major**2+minor**2)/parent**2-1)<1e-8);
    }
  }
});

test('one flat water level fills the submerged terrain tiles of the entire river',()=>{
  const {map}=create({mapSeed:94});
  const surface=battlefieldElevation(map), base=battlefieldElevation({...map,riverbeds:false});
  const {river,heights,columns,halfWidth,halfDepth,spacing,pace}=surface;
  assert.equal(base.river,undefined);
  assert.ok(heights.some((height,i)=>height<base.heights[i]-.7));
  assert.ok(heights.some((height,i)=>height<river.level && river.banks[i]>4));
  assert.ok(river.triangles.length>0);
  for (let i=0;i<river.triangles.length;i+=3) {
    const corners=river.triangles.slice(i,i+3);
    const lowest=Math.min(...corners.map(index=>heights[index]));
    assert.ok(lowest<river.level && river.level-lowest<.6);
    assert.ok(corners.some(index=>river.banks[index]<.7));
    const [first,second]=corners;
    const cell=second-first===columns ? first : first-1;
    assert.equal(pace[cell-Math.floor(cell/columns)],1);
  }
  for (const path of river.paths) {
    for (const {x,z} of path.slice(1,-1)) {
      assert.ok(Math.abs(surface.heightAt(x,z)+river.depthAt(x,z)-river.level)<1e-6);
    }
  }
  const dry=heights.findIndex((height,i)=>height<river.level && river.banks[i]>4);
  assert.equal(river.depthAt(dry%columns*spacing-halfWidth,Math.floor(dry/columns)*spacing-halfDepth),0);
});

test('a soldier crosses both channels of a fork with its regular movement speed',()=>{
  const {map}=create({mapSeed:94});
  const {river}=battlefieldElevation(map);
  const {speed,radius}=troops.soldier;
  const dt=.05;
  const local=({x,z})=>rotateBattlefieldPoint(x,z,-map.angle);
  const [main,[fork]]=river.paths;
  const junction=main.findIndex(point=>point.x===fork.x && point.z===fork.z);
  for (const path of river.paths) {
    let crossing;
    for (let i=path===main ? junction+4 : 4;i<path.length-4;i++) {
      const {x,z,halfWidth}=path[i], previous=path[i-1];
      const dx=x-previous.x, dz=z-previous.z, offset=(halfWidth+4)/Math.hypot(dx,dz);
      const from={x:x+offset*dz,z:z-offset*dx}, to={x:x-offset*dz,z:z+offset*dx};
      if (![from,to].every(point=>onBattlefieldWorld(map,point.x,point.z,2) && !onRiverbed(river,point.x,point.z))) continue;
      if (elevationPace(map,local(from),local(to),radius)!==1) continue;
      crossing=[local(from),local(to)];
      break;
    }
    assert.ok(crossing);
    const [start,goal]=crossing;
    const game=create({mapSeed:map.seed});
    const [unit]=game.units;
    game.units=[unit];
    game.nextWaveAt=Infinity;
    Object.assign(unit,start,{hold:false,order:'rally',destination:'point',rallyX:goal.x,rallyZ:goal.z,
      originX:start.x,originZ:start.z});
    let inWater=false, crossed=false;
    for (let tick=0;tick<340 && !crossed;tick++) {
      const {x,z}=unit;
      step(game,dt);
      const world=rotateBattlefieldPoint(unit.x,unit.z,map.angle);
      const wet=river.depthAt(world.x,world.z)>0;
      if (wet) assert.ok(Math.abs(Math.hypot(unit.x-x,unit.z-z)-speed*dt)<1e-7);
      crossed=inWater && !wet;
      inWater=wet;
    }
    assert.ok(crossed);
  }
});
