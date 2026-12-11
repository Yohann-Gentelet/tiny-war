import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CASTLE_DEPTH, CASTLE_HP, CASTLE_WIDTH, H, TOWER_UNLOCK_TIME, W, castleZ, create, deploy, deploymentLine,
  openGround, orderTrajectories, rallyGoal, rallySquads, rallyWaypoint, snapshot, step, troops
} from '../dist/game.js';
import {
  battlefieldElevation, battlefieldOutline, battlefieldSegmentFits, castleScale, clampToBattlefield, elevationPace,
  MAX_TERRAIN_HEIGHT, movementMargin, onBattlefield, onBattlefieldWorld, rotateBattlefieldPoint, towerBuildingX, towerScale, triangleRise
} from '../dist/terrain.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7);

test('legacy terraces still have one-level transitions',()=>{
  assert.equal(battlefieldElevation(undefined),null);
  for (const mapSeed of [0,1,123,8431,88529,3183665959,4294967295]) {
    const game=create({mapSeed});
    const {relief,...map}=game.map;
    const {heights,columns,rows,spacing,halfWidth,halfDepth,heightAt}=battlefieldElevation(map);
    assert.deepEqual(heights,battlefieldElevation(JSON.parse(JSON.stringify(map))).heights);
    assert.ok(heights.includes(1) && heights.includes(2));
    for (let row=0;row<rows;row++) {
      for (let column=0;column<columns;column++) {
        const index=row*columns+column, height=heights[index];
        const x=column*spacing-halfWidth, z=row*spacing-halfDepth;
        assert.ok(height>=0 && height<=3);
        assert.equal(heightAt(x,z),height);
        if (height>0) assert.ok(onBattlefieldWorld(map,x,z,1));
        if (column+1<columns) assert.ok(Math.abs(height-heights[index+1])<=.500001);
        if (row+1<rows) assert.ok(Math.abs(height-heights[index+columns])<=.500001);
      }
    }
  }
});

test('seeded landforms extend through the forest edge and raise landmark foundations',()=>{
  for (const mapSeed of [0,1,123,8431,88529,3183665959,4294967295]) {
    const game=create({mapSeed});
    const {map}=game;
    const {heights,columns,rows,spacing,halfWidth,halfDepth,pace,heightAt}=battlefieldElevation(map);
    assert.deepEqual(heights,battlefieldElevation(JSON.parse(JSON.stringify(map))).heights);
    const peak=Math.max(...heights);
    assert.ok(peak>=10 && peak<=MAX_TERRAIN_HEIGHT);
    const rim=battlefieldOutline(map).map(({x,z})=>heightAt(x,z));
    assert.ok(Math.max(...rim)-Math.min(...rim)>4);
    assert.ok(rim.every(height=>height>0));
    const stride=columns-1;
    const inside=pace.map((_,index)=>onBattlefieldWorld(map,(index%stride+.5)*spacing-halfWidth,
      (Math.floor(index/stride)+.5)*spacing-halfDepth,1.5));
    const visited=new Set([pace.findIndex((speed,index)=>speed>0 && inside[index])]);
    for (const index of visited) {
      const column=index%stride, row=Math.floor(index/stride);
      for (const neighbor of [column>0 ? index-1 : -1,column<stride-1 ? index+1 : -1,
        row>0 ? index-stride : -1,row<rows-2 ? index+stride : -1]) {
        if (inside[neighbor] && pace[neighbor]) visited.add(neighbor);
      }
    }
    assert.equal(visited.size,pace.filter((speed,index)=>inside[index] && speed>0).length);
    assert.ok(pace.some((speed,index)=>inside[index] && speed===0));
    assert.ok(pace.some((speed,index)=>inside[index] && speed>=.449 && speed<=.65));
    for (const [team,tower] of game.towers.entries()) {
      const localHeight=(x,z)=>{
        const world=rotateBattlefieldPoint(x,z,map.angle);
        return heightAt(world.x,world.z);
      };
      const castleBase=localHeight(0,castleZ(game,team));
      const buildingX=towerBuildingX(map,tower.x), towerBase=localHeight(buildingX,tower.z);
      assert.ok(towerBase>1);
      const ringHeights=[];
      for (let i=0;i<16;i++) {
        const angle=i*Math.PI/8;
        const x=Math.cos(angle), z=Math.sin(angle);
        near(localHeight(x*11,castleZ(game,team)+z*11),castleBase);
        near(localHeight(buildingX+x*4,tower.z+z*4),towerBase);
        ringHeights.push(localHeight(tower.x+x*tower.spawnRadius,tower.z+z*tower.spawnRadius));
      }
      assert.ok(Math.max(...ringHeights)-Math.min(...ringHeights)>1);
    }
  }
});

test('new terrain has flatter shelves and steeper cliff faces on the same seeds',()=>{
  function slopePercentiles(map) {
    const {heights,columns,rows,spacing,halfWidth,halfDepth}=battlefieldElevation(map);
    const slopes=[];
    for (let row=0;row<rows-1;row++) for (let column=0;column<columns-1;column++) {
      const x=(column+.5)*spacing-halfWidth, z=(row+.5)*spacing-halfDepth;
      if (!onBattlefieldWorld(map,x,z,2)) continue;
      const i=row*columns+column;
      const a=heights[i], b=heights[i+1], c=heights[i+columns], d=heights[i+columns+1];
      slopes.push(triangleRise(a,b,c),triangleRise(d,c,b));
    }
    slopes.sort((a,b)=>a-b);
    return [.40,.99].map(percentile=>slopes[Math.floor(percentile*(slopes.length-1))]);
  }
  for (const mapSeed of [0,123,8431]) {
    const {map}=create({mapSeed});
    const [flatBefore,steepBefore]=slopePercentiles({...map,relief:3});
    const [flatAfter,steepAfter]=slopePercentiles(map);
    assert.ok(flatAfter<flatBefore*.5);
    assert.ok(steepAfter>steepBefore*1.15);
  }
});

test('a soldier walks at reduced speed on a steep pass',()=>{
  const game=create({mapSeed:123});
  const [unit]=game.units;
  game.units=[unit];
  const start=rotateBattlefieldPoint(-23,-37,-game.map.angle), goal={x:start.x+6,z:start.z};
  Object.assign(unit,start,{order:'rally',destination:'point',rallyX:goal.x,rallyZ:goal.z,originX:start.x,originZ:start.z});
  const {speed,radius}=troops.soldier;
  const dt=.05;
  const pace=elevationPace(game.map,start,{x:start.x+speed*dt,z:start.z},radius);
  assert.ok(pace>0 && pace<1);
  step(game,dt);
  near(unit.x-start.x,speed*dt*pace);
  near(unit.z,start.z);
});

test('free and formed squads reroute a rally around an impassable ridge',()=>{
  for (const formation of ['free','line','block']) {
    const game=create({mapSeed:123});
    game.units=[];
    game.nextWaveAt=Infinity;
    const start={x:-44,z:deploymentLine(game)+9}, goal={x:-44,z:-37}, face={x:-44,z:-21.25};
    const {radius}=troops.soldier;
    assert.equal(elevationPace(game.map,start,goal,radius),0);
    assert.equal(rallyWaypoint(game,face.x,face.z,0),null);
    assert.ok(deploy(game,0,start.x,start.z,'soldier',true,{formation}));
    assert.ok(rallySquads(game,0,[game.squads[0].id],goal.x,goal.z));
    step(game,.05);
    const guest=JSON.parse(JSON.stringify(snapshot(game)));
    const [route]=orderTrajectories(game,0);
    assert.deepEqual(orderTrajectories(guest,0),[route]);
    assert.ok(route.length>2);
    const [firstBend]=guest.detours[game.squads[0].id].points;
    assert.deepEqual(route[1],{...firstBend,kind:'move'});
    assert.deepEqual(route.at(-1),{...goal,kind:'move'});
    assert.ok(route.slice(1).every((point,i)=>elevationPace(game.map,route[i],point,radius)>0));
    for (let i=0;i<1500 && game.units.some(unit=>unit.order!=='waiting');i++) {
      const previous=game.units.map(({x,z})=>({x,z}));
      step(game,.05);
      for (const [index,unit] of game.units.entries()) {
        assert.ok(elevationPace(game.map,previous[index],unit)>0);
        assert.ok(elevationPace(game.map,unit,unit,radius)>0);
      }
    }
    assert.ok(game.units.every(unit=>unit.order==='waiting' && Math.hypot(unit.x-goal.x,unit.z-goal.z)<8));
  }
});

test('detailed asymmetric borders follow the map seed and leave room for both castle foundations',()=>{
  const layouts=new Set();
  const cornerSides=new Set();
  const borderOffsets=new Set();
  let asymmetric=0;
  for (let i=0;i<512;i++) {
    const mapSeed=Math.imul(i,2654435761)>>>0;
    const game=create({mapSeed});
    const {map,towers}=game;
    const scale=castleScale(map);
    assert.equal(scale,3.2);
    assert.equal(towerScale(map),4);
    layouts.add(JSON.stringify(map));
    const blue=rotateBattlefieldPoint(0,castleZ(game),map.angle);
    const red=rotateBattlefieldPoint(0,castleZ(game,1),map.angle);
    near(blue.x,-red.x);
    near(blue.z,-red.z);
    const homeDepth=Math.hypot(blue.x,blue.z);
    if (Math.abs(blue.x)>.54*W && blue.z>H/2) cornerSides.add(Math.sign(blue.x));
    const line=deploymentLine(game);
    assert.ok(homeDepth>line);
    for (const team of [0,1]) {
      const z=castleZ(game,team), side=Math.sign(z);
      for (const x of [-CASTLE_WIDTH*scale/2,CASTLE_WIDTH*scale/2]) {
        for (const offset of [-CASTLE_DEPTH*scale/2,CASTLE_DEPTH*scale/2]) {
          assert.ok(onBattlefield(map,x,z+offset));
        }
      }
      assert.ok(battlefieldSegmentFits(map,{x:-15,z:z+side*15},{x:15,z:z+side*15}));
      assert.ok(battlefieldSegmentFits(map,{x:0,z:z-side*7},{x:0,z:z-side*20},troops.soldier.radius));
    }
    assert.ok(rallyGoal(game,1,0,castleZ(game)).destination==='castle');
    const [west,east]=towers;
    near(west.x,-east.x);
    near(west.z,-east.z);
    for (const tower of towers) {
      assert.equal(tower.radius,20);
      assert.equal(tower.spawnRadius,24);
      assert.ok(Math.abs(tower.z)+tower.spawnRadius<line);
      assert.ok(onBattlefield(map,tower.x,tower.z,tower.spawnRadius));
      assert.equal(rallyGoal(game,0,tower.x,tower.z).destination,tower.id);
    }
    const outline=battlefieldOutline(map);
    assert.ok(outline.length>85);
    assert.ok(outline.every(point=>Math.abs(point.x)<=W+1e-7 && Math.abs(point.z)<=H+1e-7));
    near(Math.max(...outline.map(point=>point.x)),W);
    near(Math.min(...outline.map(point=>point.x)),-W);
    near(Math.max(...outline.map(point=>point.z)),H);
    near(Math.min(...outline.map(point=>point.z)),-H);
    borderOffsets.add(Math.round(outline.find(point=>Math.abs(point.x-W)<1e-7).z));
    const repositioned={...map,angle:0,castleDepth:map.castleDepth-10};
    assert.deepEqual(outline,battlefieldOutline(repositioned));
    const margin=movementMargin(map);
    assert.deepEqual(battlefieldOutline(map,margin),battlefieldOutline(repositioned,margin));
    if (outline.some(point=>!onBattlefieldWorld(map,-point.x,-point.z))) asymmetric++;
    for (const [index,point] of outline.entries()) {
      if (index%16===0) {
        assert.ok(onBattlefieldWorld(map,point.x,point.z));
        assert.equal(onBattlefieldWorld(map,point.x*1.01,point.z*1.01),false);
      }
    }
    assert.equal(onBattlefieldWorld(map,W-1,H-1),false);
  }
  assert.equal(layouts.size,512);
  assert.equal(cornerSides.size,2);
  assert.equal(asymmetric,512);
  assert.ok(borderOffsets.size>10);

  const game=create({mapSeed:123});
  const line=deploymentLine(game);
  const rotated=rotateBattlefieldPoint(25,line+5,game.map.angle);
  const local=rotateBattlefieldPoint(rotated.x,rotated.z,-game.map.angle);
  assert.ok(Math.abs(rotated.x-25)>1);
  assert.equal(deploy(game,1,local.x,local.z,'soldier'),false);
  assert.ok(deploy(game,0,local.x,local.z,'soldier'));
  assert.equal(deploy(game,0,0,line-1,'soldier'),false);
  const outside=rotateBattlefieldPoint(W-1,H-1,-game.map.angle);
  assert.equal(deploy(game,0,outside.x,outside.z,'soldier'),false);
  assert.equal(rallyWaypoint(game,outside.x,outside.z,0),null);
  assert.deepEqual(game.map,create({mapSeed:123}).map);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot(game))).map,game.map);
});

test('castle placement and defensive fire use the resized footprint',()=>{
  const game=create({mapSeed:123});
  const scale=castleScale(game.map);
  const castle=castleZ(game), front=castle-CASTLE_DEPTH*scale/2;
  assert.equal(openGround(0,CASTLE_WIDTH,castle,game),false);
  assert.ok(openGround(0,0,front-1,game));
  const enemy=game.units.find(unit=>unit.team===1);
  Object.assign(enemy,{x:0,z:front-1,hold:true});
  game.units=[enemy];
  step(game,.05);
  assert.ok(game.arrows.some(arrow=>arrow.team===0 && arrow.target===enemy.id && arrow.height===3.3*scale));
});

test('a trained unit can claim the enlarged tower from its wider capture area',()=>{
  const game=create({mapSeed:123});
  game.time=TOWER_UNLOCK_TIME;
  game.nextWaveAt=Infinity;
  assert.ok(deploy(game,0,0,deploymentLine(game)+5,'cavalry',true));
  const tower=game.towers[0];
  const trained=game.units.find(unit=>!unit.militia);
  Object.assign(trained,{x:tower.x+15,z:tower.z});
  game.units=[trained];
  step(game,5.1);
  assert.equal(tower.owner,0);
  assert.ok(deploy(game,0,tower.x,tower.z,'soldier',true,{spawn:tower.id}));
});

test('the organic border bounds troop movement and the relocated castle takes damage',()=>{
  for (const team of [0,1]) {
    const game=create({mapSeed:123});
    game.units=game.units.filter(unit=>unit.team===team);
    game.nextWaveAt=Infinity;
    const stray=game.units[0];
    const radius=troops[stray.type].radius;
    const outside=rotateBattlefieldPoint(W,H,-game.map.angle);
    const margin=movementMargin(game.map,radius);
    const {x,z}=clampToBattlefield(game.map,outside.x,outside.z,margin);
    Object.assign(stray,{...outside,hold:true,order:'waiting',rallyX:x,rallyZ:z});
    step(game,.05);
    assert.ok(onBattlefield(game.map,stray.x,stray.z,margin));
    for (let i=0;i<3300 && game.hp[1-team]===CASTLE_HP;i++) step(game,.05);
    assert.ok(game.hp[1-team]<CASTLE_HP);
  }
});

test('a squad can rally past an inlet on the larger map',()=>{
  const game=create({mapSeed:123});
  game.units=[];
  game.nextWaveAt=Infinity;
  const from={x:109,z:51}, to={x:36,z:105};
  assert.equal(battlefieldSegmentFits(game.map,from,to,troops.soldier.radius),false);
  assert.ok(deploy(game,0,from.x,from.z,'soldier',true));
  assert.ok(rallySquads(game,0,[game.squads[0].id],to.x,to.z));
  for (const ticks of [0,1,100]) {
    for (let i=0;i<ticks;i++) step(game,.05);
    const [route]=orderTrajectories(game,0);
    assert.ok(route.length>=2);
    assert.deepEqual(route.at(-1),{...to,kind:'move'});
    assert.ok(route.slice(1).every((point,i)=>battlefieldSegmentFits(game.map,route[i],point,movementMargin(game.map,troops.soldier.radius))));
  }
  for (let i=0;i<2400 && game.units.some(unit=>unit.order!=='waiting');i++) {
    step(game,.05);
    assert.ok(game.units.every(unit=>onBattlefield(game.map,unit.x,unit.z,movementMargin(game.map,troops.soldier.radius))));
  }
  assert.ok(game.units.every(unit=>unit.order==='waiting'));
});

test('a squad crosses the former treeline, reaches open terrain, and returns on a new order',()=>{
  const game=create({mapSeed:123});
  game.units=[];
  game.nextWaveAt=Infinity;
  const from={x:109,z:51}, to={x:108,z:62};
  assert.ok(!onBattlefield(game.map,to.x,to.z));
  assert.ok(onBattlefield(game.map,to.x,to.z,movementMargin(game.map,18)));
  assert.equal(openGround(0,to.x,to.z,game),false);
  assert.equal(rallyWaypoint(game,500,500,0),null);
  assert.ok(deploy(game,0,from.x,from.z,'soldier',true));
  const squad=game.squads[0];
  for (const goal of [to,from]) {
    assert.ok(rallySquads(game,0,[squad.id],goal.x,goal.z));
    for (let i=0;i<1000 && game.units.some(u=>u.order!=='waiting');i++) step(game,.05);
    assert.ok(game.units.every(u=>u.order==='waiting'));
    assert.ok(Math.hypot(squad.x-goal.x,squad.z-goal.z)<2);
    assert.ok(game.units.every(u=>onBattlefield(game.map,u.x,u.z)===(goal===from)));
  }
});
