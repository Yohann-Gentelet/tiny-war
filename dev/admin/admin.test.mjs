import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, readFile, rmdir, unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {DAY_MINUTES_PER_SECOND,timeOfDay} from '../../dist/day-night.js';
import {archerReach, CASTLE_Z, create, deploy, rallySquads, snapshot, squadSize, step, TOWER_COOLDOWN, troops, troopStats, WAVE_INTERVAL} from '../../dist/game.js';
import {shieldTarget} from '../../dist/specializations.js';
import {hostOrders} from '../../dist/duel-orders.js';
import {createOpponent} from '../../dist/opponent.js';
import {createWeather,setSnowCover,setWeather,snowCoverAt,temperatureAt} from '../../dist/weather.js';
import {movementBounds,movementMargin,onBattlefield} from '../../dist/terrain.js';
import {serveGame} from '../../server.mjs';
import {addReserves, clearBoard, deleteSquad, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {developmentGame, serveDevelopment} from './server.mjs';
import {canStartTraining,startTraining,stepPausedSolo} from './session.js';
import {createCombatLog} from './combat-log.js';
import {drawCombatZones} from './combat-zones.js';
import {trackTrial,trialStatus,stopTrial,drawRetreat} from './retreat-view.js';
import {bindControlledTeam, bindMatchControls, controlOpponent, DEFAULT_MAP_SEED, developmentSession, developmentSnapshot, isAIControlled, MAX_MAP_SEED, recordMatch, setAIControl, setControlledTeam, setDayFrozen, setMapSeed, setMilitiaPaused, setPassiveMode, setSeasonMode, setShowAllTroops, setTimeOfDay, setTimeScale, showAllTroops, simulationSteps, startAIDuel, takeManualControl} from './session.js';

const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');

async function request(handler,url,{method='GET',host='127.0.0.1:4174'}={}) {
  const response={};
  await handler({url,method,headers:{host}},{
    writeHead(status,headers) { Object.assign(response,{status,headers}); },
    end(body) { response.body=String(body); }
  });
  return response;
}

test('the development combat journal reports real projectile damage with level bonus and capped loss',async()=>{
  const reply=await request(serveDevelopment,'/dist/__dev-game.js');
  assert.equal(reply.status,200);
  const base=new URL('../../dist/',import.meta.url).href;
  const source=reply.body.replaceAll("from './",`from '${base}`);
  const engine=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const game=engine.create(), log=createCombatLog(4);
  recordMatch(game);
  game.units=[];
  engine.setCombatObserver((match,event)=>log.record(match,event));
  assert.ok(engine.deploy(game,0,0,30,'archer',true));
  assert.ok(engine.deploy(game,1,0,-30,'soldier',true));
  const archer=game.units.find(unit=>unit.team===0), target=game.units.find(unit=>unit.team===1);
  game.units=[archer,target];
  Object.assign(archer,{x:0,z:30,hit:0});
  Object.assign(target,{x:0,z:27,hp:2});
  for (let i=0;i<12 && target.hp>0;i++) engine.step(game,.05);
  const impact=log.latest().find(event=>event.target?.id===target.id);
  assert.equal(impact.appliedDamage,2);
  assert.equal(impact.hpAfter,0);
  assert.equal(impact.resistance,engine.troopStats('soldier',target.level).resistance);
  assert.equal(impact.hits[0].attacker.type,'archer');
  assert.equal(impact.hits[0].baseDamage,engine.troops.archer.attack);
  assert.equal(impact.hits[0].modifiers[0].reason,'level');
  assert.ok(impact.rawDamage*(1-impact.resistance)>impact.appliedDamage);
  assert.equal((await request(serveGame,'/dev/admin/combat-log-view.js')).status,404);
  for (let i=0;i<8;i++) log.record(game,{time:i});
  assert.deepEqual(log.latest().map(event=>event.time),[7,6,5,4]);
  log.sync(engine.create());
  assert.deepEqual(log.latest(),[]);
});

test('only the development host gets the console and production serves the original page',async()=>{
  const page=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
  const [prod,development,guest]=await Promise.all([
    request(serveGame,'/?admin=1'),
    request(serveDevelopment,'/'),
    request(serveDevelopment,'/?room=example')
  ]);
  assert.equal(prod.status,200);
  assert.equal(prod.body,page);
  assert.match(development.body,/<base href="\/dist\/"/);
  assert.match(development.body,/\/dev\/admin\/panel\.js/);
  assert.match(development.body,/<button type="button" id="players" data-team="0" disabled>Blue<\/button>/);
  for (const html of [guest.body,prod.body]) assert.match(html,/<span id="players"/);
  assert.doesNotMatch(guest.body,/\/dev\/admin\//);
  for (const route of [
    '/dev/admin/panel.js','/dev/admin/panel.css','/dev/admin/session.js','/dev/admin/hitboxes.js',
    '/dev/admin/combat-zones.js','/dev/admin/formation-scenes.js','/dev/admin/retreat-scenes.js',
    '/dev/admin/retreat-view.js','/dev/admin/pressure-scenes.js','/dev/admin/pressure-view.js','/dev/admin/charge-scenes.js',
    '/dist/__dev-game.js','/dist/__dev-art.js','/dist/__dev-opponent.js'
  ]) {
    assert.equal((await request(serveGame,route)).status,404);
    assert.equal((await request(serveDevelopment,route)).status,200);
  }
  assert.equal((await request(serveDevelopment,'/dev/admin/server.mjs')).status,404);
  assert.equal((await request(serveDevelopment,'/dev/admin/retreat-experiment.mjs')).status,404);
  assert.equal((await request(serveDevelopment,'/dev/admin/pressure-experiment.mjs')).status,404);
  assert.equal((await request(serveGame,'/front-pressure.js')).status,200);
  assert.equal((await import('../../dist/game.js')).setCombatReference,undefined);
  assert.equal((await import('../../dist/game.js')).setChargeBreakthrough,undefined);
  assert.equal((await import('../../dist/game.js')).setPressureExperiment,undefined);
  assert.equal((await import('../../dist/game.js')).setCollectiveRetreat,undefined);
  assert.equal((await request(serveDevelopment,'/',{host:'example.org'})).status,403);
  assert.match((await request(serveDevelopment,'/dist/game.js?v=anything')).body,/recordMatch\(game\)/);
  assert.match((await request(serveDevelopment,'/dist/opponent.js')).body,/controlOpponent\(red,createAI\(0,options\)\)/);
  assert.match((await request(serveDevelopment,'/dist/art.js')).body,/withHitboxes\(canvas,createBattlefield\(canvas,layout\)\)/);
});

function combatContours(game,cover,range) {
  const paths=[];
  const ctx={
    save(){},restore(){},setTransform(){},fill(){},stroke(){},beginPath(){},closePath(){},
    moveTo(x,z){paths.push([{x,z}]);},lineTo(x,z){paths.at(-1).push({x,z});}
  };
  drawCombatZones(ctx,{project:(x,z)=>({x,y:z})},game,2,cover,range);
  return paths;
}

test('shield overlay follows the live shield and distinguishes frontal and oblique interception',()=>{
  const shield={id:1,team:0,hp:50,x:1,z:2,heading:0,role:'shieldbearer',type:'soldier'};
  const game={units:[shield,{...shield,id:2,hp:0},{...shield,id:3,role:'pikeman'}]};
  assert.deepEqual(combatContours(game,false,false),[]);
  for (const heading of [0,Math.PI/2,Math.PI,-.7]) {
    shield.heading=heading;
    const before=structuredClone(game);
    const paths=combatContours(game,true,false);
    assert.equal(paths.length,2);
    const [area,front]=paths;
    assert.equal(front.length,4);
    const inside=(path,point)=>path.reduce((odd,a,i)=>{
      const b=path[(i+1)%path.length];
      return (a.z>point.z)!==(b.z>point.z) && point.x<a.x+(b.x-a.x)*(point.z-a.z)/(b.z-a.z) ? !odd : odd;
    },false);
    for (const [angle,depth,offset] of [[0,4,.9],[0,4,1.2],[0,8.1,0],[0,-1,0],[1,6,0],[-1,6,0]]) {
      const s=Math.sin(heading+angle), c=Math.cos(heading+angle);
      const target={team:0,hp:36,x:shield.x-depth*s+offset*c,z:shield.z-depth*c-offset*s};
      const arrow={x:target.x+14*s,z:target.z+14*c};
      const hit=shieldTarget(arrow,target,()=>[shield])===shield;
      assert.equal(inside(front,target),angle===0 && hit);
      if (hit) assert.ok(inside(area,target));
      if (depth>8 || depth<0) assert.ok(!inside(area,target));
    }
    assert.deepEqual(game,before);
  }
});

test('range overlays match the engine for moving and stationary ranged units, levels, setup and relief',()=>{
  const unit={team:0,type:'archer',x:0,z:0,hp:36,level:3};
  const game={units:[unit,{...unit,hp:0},{...unit,type:'batteringRam'},{...unit,type:'cavalry'}]};
  assert.deepEqual(combatContours(game,true,false),[]);
  const check=()=>{
    const [points,...rest]=combatContours(game,false,true);
    assert.equal(rest.length,0);
    assert.ok(points.length>=36);
    for (const point of points) {
      const expected=unit.type==='catapult' ? troopStats('catapult',unit.level).range : archerReach(game,unit,point);
      assert.ok(Math.abs(Math.hypot(point.x-unit.x,point.z-unit.z)-expected)<.04);
    }
    return points;
  };
  for (const role of ['skirmisher','arbalete','longbow']) {
    Object.assign(unit,{role,order:'march',setup:0});
    check();
    unit.order='waiting';
    check();
    unit.setup=2;
    check();
  }
  Object.assign(unit,{role:undefined,type:'horseArcher',team:1,level:2});
  check();
  unit.order='rally';
  check();
  game.map=create({mapSeed:23}).map;
  unit.x=10;
  unit.z=30;
  const limits=check().map(p=>Math.hypot(p.x-unit.x,p.z-unit.z));
  assert.ok(Math.max(...limits)-Math.min(...limits)>.1);
  unit.type='catapult';
  check();
  game.units=[unit,{...unit,team:0,type:'archer'}];
  assert.equal(combatContours(game,false,true).length,2);
});

async function developmentTerrainUrl() {
  const {body,status}=await request(serveDevelopment,'/dist/terrain.js?v=forest-zones1');
  assert.equal(status,200);
  const source=body.replaceAll("from './","from '"+new URL('../../dist/',import.meta.url).href)
    .replace("from '/dev/admin/","from '"+new URL('./',import.meta.url).href);
  return moduleUrl(source);
}

test('the development practice field is level and clear in the centre with flanking obstacles',async()=>{
  assert.equal((await request(serveDevelopment,'/dev/admin/training-ground.js')).status,200);
  assert.equal((await request(serveGame,'/dev/admin/training-ground.js')).status,404);
  const terrain=await import(await developmentTerrainUrl());
  const map=terrain.generateMap(DEFAULT_MAP_SEED), surface=terrain.battlefieldElevation(map);
  const world=(x,z)=>terrain.rotateBattlefieldPoint(x,z,map.angle);
  const level=surface.heightAt(0,0);
  for (let z=-40;z<=40;z++) {
    assert.equal(terrain.elevationPace(map,{x:-70,z},{x:70,z}),1);
    for (let x=-70;x<=70;x++) {
      const p=world(x,z);
      assert.equal(surface.heightAt(p.x,p.z),level);
      assert.equal(surface.river.depthAt(p.x,p.z),0);
    }
  }
  const trees=terrain.forestTrees(map,240).map(p=>terrain.rotateBattlefieldPoint(p.x,p.z,-map.angle));
  assert.ok(!trees.some(p=>Math.abs(p.x)<=70 && Math.abs(p.z)<=40));
  assert.ok(trees.some(p=>Math.abs(p.x-85)<6 && Math.abs(p.z+30)<6));
  const river=world(-145,35);
  assert.ok(surface.river.depthAt(river.x,river.z)>0);
  const from={x:-100,z:-45}, to={x:-100,z:-10};
  assert.equal(terrain.elevationPace(map,from),1);
  assert.equal(terrain.elevationPace(map,to),1);
  assert.equal(terrain.elevationPace(map,from,to),0);

  // An explicit different seed must still reproduce the production map.
  const normal=await import('../../dist/terrain.js');
  const custom=terrain.generateMap(42);
  assert.deepEqual(terrain.battlefieldElevation(custom).heights,normal.battlefieldElevation(custom).heights);
  assert.deepEqual(terrain.forestTrees(custom,240),normal.forestTrees(custom,240));
});

test('the host troop display defaults to both sides and can return to team sight',async()=>{
  const [panel,app,art]=await Promise.all([
    request(serveDevelopment,'/dev/admin/panel.js'),
    request(serveDevelopment,'/dist/app.js'),
    request(serveDevelopment,'/dist/__dev-art.js')
  ]);
  assert.equal(showAllTroops,true);
  assert.match(panel.body,/showAllTroopsToggle\.checked=showAllTroops/);
  assert.match(panel.body,/setShowAllTroops\(showAllTroopsToggle\.checked\)/);
  assert.match(app.body,/preview\.showAllTroops=!inviteId && showAllTroops/);
  assert.match(app.body,/view = remoteView \?\? teamView\(game,controlledTeam\)/);
  assert.match(art.body,/preview\.showAllTroops \|\| unit\.team===side/);
  assert.match(art.body,/if \(!layoutVillage && !s\.devFreePlacement\) \{\s+const limit=deploymentLine\(s\)/);
  try {
    setShowAllTroops(false);
    recordMatch(create());
    assert.equal(showAllTroops,false);
  } finally {
    setShowAllTroops(true);
  }
});

test('the development server reuses ordinary signaling and advertises a loopback invite',async()=>{
  const host=await request(serveDevelopment,'/api/create',{method:'POST'});
  const room=JSON.parse(host.body);
  assert.equal(host.status,201);
  assert.equal(room.address,null);
  assert.equal(room.team,0);
  const guest=await request(serveDevelopment,`/api/join?room=${room.id}`,{method:'POST'});
  assert.equal(guest.status,200);
  assert.equal(JSON.parse(guest.body).team,1);
});

test('the development renderer keeps the city layout export alongside its wrapped battlefield',async()=>{
  const [entry,artist]=await Promise.all([
    request(serveDevelopment,'/dist/art.js'),
    request(serveDevelopment,'/dist/__dev-art.js')
  ]);
  assert.equal(entry.status,200);
  assert.equal(artist.status,200);
  const dist=new URL('../../dist/',import.meta.url).href;
  const rendererUrl=moduleUrl(artist.body.replaceAll("from './",`from '${dist}`));
  const source=entry.body.replaceAll('./__dev-art.js',rendererUrl)
    .replace('/dev/admin/hitboxes.js',moduleUrl('export function withHitboxes() {}'));
  const [renderer,wrapped]=await Promise.all([import(rendererUrl),import(moduleUrl(source))]);
  assert.equal(wrapped.CITY_KEEP_SETBACK,renderer.CITY_KEEP_SETBACK);
  assert.ok(wrapped.CITY_KEEP_SETBACK>0);
  assert.notEqual(wrapped.battlefield,renderer.battlefield);
});

async function developmentEngineUrl() {
  const [entry,engine,terrainUrl]=await Promise.all([
    request(serveDevelopment,'/dist/game.js'),
    request(serveDevelopment,'/dist/__dev-game.js'),
    developmentTerrainUrl()
  ]);
  assert.equal(entry.status,200);
  assert.equal(engine.status,200);
  const base=new URL('../../dist/',import.meta.url).href;
  const instrumentedSource=engine.body.replace(/\.\/terrain\.js[^']*/,terrainUrl)
    .replaceAll("from './",`from '${base}`);
  const engineUrl=moduleUrl(instrumentedSource);
  const source=entry.body.replaceAll('./__dev-game.js',engineUrl)
    .replace('/dev/admin/session.js',new URL('./session.js',import.meta.url).href);
  return moduleUrl(source);
}

async function loadDevelopmentEngine() {
  return import(await developmentEngineUrl());
}

// Use the very same transformed orders for both the card and the console.
async function loadDevelopmentPlacement() {
  const [gameUrl,orders,actions]=await Promise.all([
    developmentEngineUrl(),request(serveDevelopment,'/dist/duel-orders.js?v=test'),request(serveDevelopment,'/dev/admin/actions.js')
  ]);
  assert.equal(orders.status,200);
  assert.equal(actions.status,200);
  const ordersUrl=moduleUrl(orders.body.replace(/\.\/game\.js[^']*/,gameUrl));
  const actionsUrl=moduleUrl(actions.body.replace('../../dist/game.js',gameUrl).replace('../../dist/duel-orders.js',ordersUrl));
  return {engine:await import(gameUrl),orders:await import(ordersUrl),actions:await import(actionsUrl),gameUrl,ordersUrl};
}

test('formation trials require a new solo match and manual steps stay paused',()=>{
  let allowed=false;
  const views=[];
  bindMatchControls({
    canStartSolo:()=>allowed,
    centerTraining:fit=>views.push(fit),
    startSolo(begin) {
      recordMatch(create());
      controlOpponent(()=>assert.fail());
      begin();
    }
  });
  try {
    recordMatch(create());
    setTimeScale(0);
    assert.equal(stepPausedSolo(),false);
    assert.equal(canStartTraining(),false);
    assert.equal(startTraining(()=>assert.fail()),false);
    allowed=true;
    assert.ok(startTraining(()=>{},true));
    let match;
    assert.ok(startTraining(game=>{match=game;}));
    assert.deepEqual(views,[true,false]);
    assert.equal(match.devTimeScale,0);
    assert.equal(simulationSteps(match),0);
    assert.ok(stepPausedSolo());
    assert.equal(simulationSteps(match),1);
    assert.equal(simulationSteps(match),0);
    assert.ok(stepPausedSolo());
    setTimeScale(.25);
    assert.equal(stepPausedSolo(),false);
    assert.equal(simulationSteps(match),0);
  } finally { bindMatchControls(undefined); }
});

test('all formation trials run through the development orders on the training ground',async()=>{
  const {engine,gameUrl,ordersUrl}=await loadDevelopmentPlacement();
  const {body}=await request(serveDevelopment,'/dev/admin/formation-scenes.js');
  const {formationScenes,placeFormationScene}=await import(moduleUrl(body
    .replace('../../dist/game.js',gameUrl).replace('../../dist/duel-orders.js',ordersUrl)
    .replace('../../dist/formations.js',new URL('../../dist/formations.js',import.meta.url).href)));
  const formations=new Set();
  for (const scene of formationScenes) {
    const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
    controlOpponent(()=>assert.fail());
    const initial=structuredClone(game.villages);
    placeFormationScene(game,scene);
    for (const side of [0,1]) for (const [type,house] of Object.entries(game.villages[side])) {
      assert.deepEqual(house.stock,initial[side][type].stock,scene.label);
      assert.equal(house.specialization,undefined);
      assert.equal(house.level,3);
    }
    assert.equal(+game.time.toFixed(2),scene.pivot ? 2.1 : scene.pikes ? 2 : 0);
    if (scene.pikes) assert.equal(game.units.filter(u=>u.planted).length,5);
    if (scene.riders) assert.equal(+Math.max(...game.units.filter(u=>u.team===1).map(u=>u.z)).toFixed(2),-9);
    for (const squad of game.squads) formations.add(squad.formation);
    for (let i=0;i<60;i++) engine.step(game,.05);
    assert.ok(game.units.every(u=>Number.isFinite(u.x+u.z+u.heading)),scene.label);
    const red=game.units.find(u=>u.team===1);
    if (scene.distance) assert.equal(red.z>0,scene.distance===1.05,scene.label);
    if (scene.losses!=null) assert.equal(red.z>0,scene.losses===3,scene.label);
  }
  assert.equal(formations.size,8);
});

test('paired solo trials match the measured positions, losses and retreats on the training map',async()=>{
  const {engine,orders}=await loadDevelopmentPlacement();
  const {body}=await request(serveDevelopment,'/dev/admin/retreat-scenes.js');
  const {retreatScenes,placeRetreatScene}=await import(moduleUrl(body));
  const {loadEngines}=await import('../../tests/combat-reference.mjs');
  const {withRetreat}=await import('./retreat-experiment.mjs');
  const {withReference}=await import('./pressure-experiment.mjs');
  const poses=state=>state.units.map(u=>[u.id,u.team,u.type,u.x,u.z,u.heading,u.hp,u.order,u.planted]);
  assert.equal((await import('../../dist/game.js')).setRetreatExperiment,undefined);
  for (const enabled of [false,true]) {
    const {plain}=await loadEngines({training:true,transform:enabled ? withRetreat : withReference});
    for (const scene of retreatScenes) {
      const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
      controlOpponent(()=>assert.fail());
      const reference=plain.engine.create({season:'spring'});
      Object.assign(reference,{units:[],serial:0,nextWaveAt:Infinity,devFreePlacement:true});
      setWeather(reference,'clear');
      const actual=[],expected=[];
      engine.setRetreatExperiment(game,enabled,event=>actual.push(event));
      plain.engine.setRetreatExperiment?.(reference,enabled,event=>expected.push(event));
      placeRetreatScene(game,scene,engine,orders.executeOrder);
      placeRetreatScene(reference,scene,plain.engine,plain.executeOrder);
      for (let i=0;i<400;i++) {
        engine.step(game,.05);
        plain.engine.step(reference,.05);
        assert.deepEqual(poses(game),poses(reference),scene.label+' · '+game.time);
      }
      assert.deepEqual(actual,expected,scene.label);
      if (scene===retreatScenes[0]) assert.equal(actual.length>0,enabled);
    }
  }
});

async function loadPressureTrials() {
  const {engine,orders,gameUrl}=await loadDevelopmentPlacement();
  const {body,status}=await request(serveDevelopment,'/dev/admin/pressure-scenes.js');
  assert.equal(status,200);
  const scenes=await import(moduleUrl(body
    .replace('../../dist/game.js',gameUrl)
    .replace('../../dist/formations.js',new URL('../../dist/formations.js',import.meta.url).href)));
  return {engine,orders,...scenes};
}

test('charge diagnostics use the starting rear rank and living poses only while visible',async()=>{
  const {trackCharge,pressureStatus}=await import('./pressure-view.js');
  const {soldier,cavalry}=await import('../../dist/game.js');
  const defenders=[-1,0,1].map((x,id)=>({id,x,z:2,hp:60}));
  const attackers=[-4,0,1].map((x,i)=>({id:i+3,x,z:-12,hp:78}));
  const game={time:7.25,units:[...attackers,...defenders]};
  const markers={visible:true};
  trackCharge(game,'H2',markers,{attackers,defenders},{soldier,cavalry});
  assert.match(pressureStatus(game,true).lines[1],/0\/3$/);
  game.time+=4;
  for (const rider of attackers) rider.z=2+soldier.radius+cavalry.radius+.05;
  attackers[2].z-=.1;
  defenders[0].z+=2;
  defenders[1].x+=.29;
  defenders[2].hp=0;
  defenders[2].x+=1;
  assert.deepEqual(pressureStatus(game,true).lines,[
    'Depuis le départ · 4,00 s','Cavaliers derrière la formation · 1/3','Gardes hors de leur rang · 1/3'
  ]);
  assert.deepEqual(pressureStatus(game,false),{label:'H2'});
  markers.visible=false;
  assert.deepEqual(pressureStatus(game,true),{label:'H2'});
});

test('solo charges start in one rank facing a stationary front and reach it at speed',async()=>{
  const {engine,orders}=await loadDevelopmentPlacement();
  const {chargeScenes,placeChargeScene}=await import('./charge-scenes.js');
  for (const scene of chargeScenes) {
    const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
    controlOpponent(()=>assert.fail());
    const {attackers,front,center,defenders}=placeChargeScene(game,scene,engine,orders.executeOrder);
    const riders=game.squads.find(s=>s.id===attackers[0].squad);
    assert.equal(riders.chargePhase,'preparing');
    assert.equal(attackers.length,scene.attack.width);
    assert.ok(attackers.every(u=>u.type==='cavalry' && u.z===attackers[0].z && u.z<-10));
    const startZ=attackers[0].z;
    const paths=attackers.map(({x,z})=>({x,z,length:0}));
    assert.equal(front.length,scene.defense.width);
    assert.equal(defenders.length,front.length*scene.defense.depth);
    assert.equal(game.squads.find(s=>s.id===center.squad).posture,'hold');
    if (scene.defense.role==='pikeman') assert.ok(front.every(u=>u.planted));
    for (let i=0;i<50;i++) {
      engine.step(game,.05);
      for (const [j,{x,z}] of attackers.entries()) {
        const path=paths[j];
        path.length+=Math.hypot(x-path.x,z-path.z);
        Object.assign(path,{x,z});
      }
    }
    assert.equal(riders.chargePhase,'charging');
    // Riders on the wings fan out during their run-up. Measure the actual
    // distance covered, including their lateral approach to a visible guard.
    assert.ok(attackers.every((u,i)=>u.z<-3 && u.z>startZ+7 && paths[i].length>8),scene.id);
    assert.ok(attackers.some(u=>u.z>-4),scene.id);
    assert.ok(front.every(u=>Math.abs(u.z)<.01));
  }
});

test('the solo training ground reports the same pressure as the bench, only for the observed game',async()=>{
  const {engine,orders,pressureScenes,placePressureScene}=await loadPressureTrials();
  const {pressureEngines,preparePressure}=await import('../../tests/pressure-comparison.mjs');
  const {plain}=(await pressureEngines())['7B.2'];
  for (const scene of pressureScenes) {
    const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
    controlOpponent(()=>assert.fail());
    const houses=structuredClone(game.villages);
    placePressureScene(game,scene,engine,orders.executeOrder,{deferred:true});
    const {game:reference}=preparePressure(plain,scene,{deferred:true});
    for (const side of [0,1]) for (const [type,house] of Object.entries(game.villages[side])) {
      assert.deepEqual(house.stock,houses[side][type].stock,scene.id);
      assert.equal(house.specialization,undefined);
      assert.equal(house.level,3);
    }
    const actual=[],expected=[];
    engine.setPressureExperiment(game,true,frame=>actual.push(frame));
    plain.engine.setPressureExperiment(reference,true,frame=>expected.push(frame));
    for (let i=0;i<5;i++) {
      engine.step(game,.05);
      plain.engine.step(reference,.05);
    }
    assert.equal(actual.length,5,scene.id);
    assert.deepEqual(actual,expected,scene.id);
    if (scene.id==='A3') {
      assert.ok(actual[0].contacts.length);
      assert.ok(actual[0].links.some(link=>link.weight>0));
      const another=engine.create({mapSeed:DEFAULT_MAP_SEED});
      controlOpponent(()=>assert.fail());
      placePressureScene(another,scene,engine,orders.executeOrder);
      engine.step(another,.05);
      assert.equal(actual.length,5);
    }
    engine.setPressureExperiment(game,false);
    engine.step(game,.05);
    assert.equal(actual.length,5,scene.id);
  }
});

test('collective movement on the solo board matches the measured poses and remains local to its trial',async()=>{
  const {engine,orders,pressureScenes,placePressureScene}=await loadPressureTrials();
  const {pressureEngines,preparePressure}=await import('../../tests/pressure-comparison.mjs');
  const {plain}=(await pressureEngines(false,true))['7B.2'];
  const options={deferred:true};
  for (const id of ['E1','E2','B2','F1','F3','B4','G2','G4']) {
    const scene=pressureScenes.find(scene=>scene.id===id);
    const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
    controlOpponent(()=>assert.fail());
    placePressureScene(game,scene,engine,orders.executeOrder,options);
    const {game:reference}=preparePressure(plain,scene,options);
    const actual=[],expected=[];
    engine.setCollectiveRetreat(game,true,frame=>actual.push(frame));
    plain.engine.setCollectiveRetreat(reference,true,frame=>expected.push(frame));
    const ticks=id==='G4' ? 190 : id==='B4' || id==='G2' ? 130 : 60;
    for (let tick=0;tick<ticks;tick++) {
      engine.step(game,.05);
      plain.engine.step(reference,.05);
      assert.equal(actual.length,tick+1,id);
      assert.deepEqual(actual[tick],expected[tick],id);
      for (const viewer of [undefined,1]) {
        const view=engine.snapshot(game,viewer),ref=plain.engine.snapshot(reference,viewer);
        assert.deepEqual(view.units,ref.units,id);
        assert.deepEqual(view.squads,ref.squads,id);
      }
    }
    if (id==='E1') {
      assert.ok(actual.some(f=>f.movements.some(m=>m.kind==='retreat' && m.accepted>0)));
      const another=engine.create({mapSeed:DEFAULT_MAP_SEED});
      controlOpponent(()=>assert.fail());
      placePressureScene(another,scene,engine,orders.executeOrder,options);
      engine.step(another,.05);
      assert.equal(actual.length,60);
    }
    engine.setCollectiveRetreat(game,false);
    engine.step(game,.05);
    assert.equal(actual.length,ticks,id);
  }
});

test('only the current training match shows an accepted retreat, with a timed ground marker',()=>{
  const game={time:.2}, filtered={...game};
  const observe=trackTrial(game,'Isolé',true);
  assert.match(trialStatus(game,true),/Aucun recul/);
  observe({time:.15,id:5,team:0,x:0,z:0,toX:0,toZ:.26,enemies:2,supports:0});
  assert.match(trialStatus(game,true),/7B · Isolé · 1 recul .*Bleu n° 5 · 2 adversaires · 0 appui · 0,26 tuile/);
  assert.equal(trialStatus(game,false),'7B · Isolé');
  assert.equal(trialStatus(filtered,true),'');
  let strokes=0;
  const ctx={canvas:{width:500},save(){},restore(){},setTransform(){},beginPath(){},arc(){},moveTo(){},lineTo(){},fillRect(){},fillText(){}};
  const draw=state=>drawRetreat(ctx,{project:(x,z)=>({x,y:z})},state,1,()=>strokes++);
  draw(game);
  assert.equal(strokes,3);
  draw(filtered);
  game.time+=1.5;
  draw(game);
  assert.equal(strokes,3);
  assert.ok(stopTrial(game));
  assert.equal(trialStatus(game,true),'');
});

test('changing season updates the current match and publishes a paused snapshot',async()=>{
  const engine=await loadDevelopmentEngine();
  const mapSeed=123, game=engine.create({mapSeed,season:'summer'});
  const seededSeason=create({mapSeed}).season;
  engine.step(game,10);
  setTimeScale(0);
  setTimeOfDay(800);
  setWeather(game,'clear');
  setSnowCover(game,.25);
  const {time,map,units}=game;
  let published;
  bindMatchControls({update:()=>{published=snapshot(game);}});
  try {
    assert.ok(setSeasonMode('winter'));
    assert.equal(setSeasonMode('invalid'),false);
    assert.equal(developmentSession().game,game);
    assert.equal(game.time,time);
    assert.equal(game.map,map);
    assert.equal(game.units,units);
    assert.equal(timeOfDay(game),800);
    assert.equal(published.season,'winter');
    assert.equal(published.devTimeScale,0);
    assert.equal(published.weather.kind,'clear');
    assert.equal(published.weather.automatic,false);
    assert.equal(snowCoverAt(published),.25);
    const winter=createWeather(mapSeed,'winter');
    assert.equal(temperatureAt(published),winter.temperature);
    assert.deepEqual(published.weather.temperatureLimits,winter.temperatureLimits);
    assert.ok(setSeasonMode('auto'));
    assert.equal(game.season,seededSeason);
    assert.equal(developmentSession().seasonMode,'auto');
    assert.equal(engine.create({mapSeed}).season,'spring');
    assert.equal(developmentSession().seasonMode,'spring');
  } finally {
    bindMatchControls(undefined);
  }
});

test('applying a map seed starts a fresh match and keeps that seed until cleared',async()=>{
  const engine=await loadDevelopmentEngine();
  const mapSeed=DEFAULT_MAP_SEED, original=engine.create({mapSeed});
  assert.equal(original.map.seed,11248107);
  engine.step(original,5);
  let restarts=0;
  bindMatchControls({restart:()=>{restarts++; engine.create({mapSeed});}});
  try {
    for (const invalid of [-1,1.5,MAX_MAP_SEED+1,NaN]) assert.equal(setMapSeed(invalid),false);
    assert.equal(restarts,0);
    assert.ok(setMapSeed(0));
    const seeded=developmentSession().game;
    assert.notEqual(seeded,original);
    assert.equal(seeded.time,0);
    assert.equal(seeded.map.seed,0);
    assert.deepEqual(seeded.map,create({mapSeed:0}).map);
    assert.equal(engine.create({mapSeed:124}).map.seed,0);
    assert.ok(setMapSeed(MAX_MAP_SEED));
    assert.equal(developmentSession().game.map.seed,MAX_MAP_SEED);
    assert.ok(setMapSeed(undefined));
    assert.deepEqual(developmentSession().game.map,original.map);
    assert.equal(restarts,3);
  } finally {
    setMapSeed(undefined);
    bindMatchControls(undefined);
  }
});

test('the production server works in a standalone checkout containing no development directory',async()=>{
  const root=await mkdtemp(join(tmpdir(),'tiny-war-production-'));
  const files=['server.mjs','dist/index.html','dist/app.js'];
  try {
    await mkdir(join(root,'dist'));
    for (const file of files) await copyFile(new URL('../../'+file,import.meta.url),join(root,file));
    const {serveGame:standalone}=await import(pathToFileURL(join(root,'server.mjs')).href);
    const page=await request(standalone,'/');
    assert.equal(page.status,200);
    assert.doesNotMatch(page.body,/\/dev\/admin\//);
    assert.equal((await request(standalone,'/app.js')).status,200);
    assert.equal((await request(standalone,'/api/create',{method:'POST'})).status,201);
  } finally {
    for (const file of files) await unlink(join(root,file)).catch(error=>{if (error.code!=='ENOENT') throw error;});
    await rmdir(join(root,'dist'));
    await rmdir(root);
  }
});

test('level and specialization can be changed while preserving reserves and recruit points',()=>{
  const game=create(), team=1, type='cavalry';
  const house=game.villages[team][type], charge=game.upgradeCharge[team];
  assert.equal(setLevel(game,team,type,11).ok,false);
  assert.ok(setLevel(game,team,type,3).ok);
  assert.ok(addReserves(game,team,type,2).ok);
  const reserve=[...house.stock];
  const balance=game.recruitPoints[team];
  assert.ok(setSpecialization(game,team,type,'heavy').ok);
  assert.equal(house.specialization,'heavy');
  assert.equal(game.recruitPoints[team],balance);
  assert.equal(setSpecialization(game,team,type,'pikeman').ok,false);
  assert.equal(house.specialization,'heavy');
  assert.ok(setSpecialization(game,team,type,'scout').ok);
  assert.ok(setLevel(game,team,type,8).ok);
  assert.equal(house.specialization,'scout');
  assert.equal(game.recruitPoints[team],balance);
  assert.deepEqual(house.stock,reserve);
  assert.equal(game.upgradeCharge[team],charge);
  assert.ok(setLevel(game,team,type,0).ok);
  assert.equal(house.specialization,undefined);
  assert.equal(game.recruitPoints[team],balance);
  assert.equal(addReserves(game,team,type,1).ok,false);
});

test('instant generation uses the normal formation and does not spend the original reserve',()=>{
  const game=create(), type='soldier';
  setLevel(game,0,type,4);
  setSpecialization(game,0,type,'pikeman');
  addReserves(game,0,type,2);
  const house=game.villages[0][type], reserve=[...house.stock];
  const placement={troop:type,formation:'line',spawn:'home',x:10,z:30};
  assert.equal(deploySquad(game,0,{...placement,z:0},true).ok,false);
  assert.deepEqual(house.stock,reserve);
  assert.ok(deploySquad(game,0,placement,true).ok);
  const squad=game.squads.at(-1), units=game.units.filter(unit=>unit.squad===squad.id);
  assert.equal(squad.formation,'line');
  assert.ok(squad.hold && units.every(unit=>unit.hold && unit.order===undefined));
  assert.equal(units.length,squadSize(type,4));
  assert.ok(units.every(unit=>unit.level===4 && unit.role==='pikeman'));
  assert.deepEqual(house.stock,reserve);
  assert.ok(deploySquad(game,0,{...placement,x:-10},false).ok);
  assert.deepEqual(house.stock,reserve.slice(1));
});

test('solo card previews and both console deployments use exact coordinates on either side',async()=>{
  const {engine,orders,actions}=await loadDevelopmentPlacement();
  const game=engine.create();
  controlOpponent(()=>{});
  for (const team of [0,1]) {
    assert.ok(setControlledTeam(team));
    const side=team ? -1 : 1;
    const card={action:'deploy',troop:'soldier',spawn:'home',x:10*side,z:-30*side};
    const preview=orders.previewPlayerDeployment(game,team,card);
    assert.deepEqual(preview.route,[{x:card.x,z:card.z}]);
    assert.ok(orders.executeOrder(game,team,card).ok);
    const squad=game.squads.at(-1), units=game.units.filter(unit=>unit.squad===squad.id);
    assert.equal(squad.team,team);
    assert.ok(squad.hold && units.every(unit=>unit.hold && unit.order===undefined));
    assert.deepEqual(units.map(({x,z,type})=>({x,z,type})),preview.positions);
    const house=game.villages[team].soldier, reserve=[...house.stock];
    const placement={...card,formation:'line',x:30*side,z:0};
    assert.ok(actions.deploySquad(game,team,placement,true).ok);
    assert.deepEqual(house.stock,reserve);
    assert.ok(actions.deploySquad(game,team,{...placement,z:card.z},false).ok);
    assert.deepEqual(house.stock,reserve.slice(1));
    assert.equal(game.squads.at(-1).z,card.z);
    assert.equal(engine.deploymentPreview(game,team,0,0,'soldier'),null,'automatic deployment stays restricted');
  }
});

test('relief markers follow each rank after a march and turn without changing the order or the guest view',async()=>{
  const development=await loadDevelopmentPlacement();
  const production={engine:await import('../../dist/game.js?v=breakthrough1'),orders:await import('../../dist/duel-orders.js')};
  function run({engine,orders},team,columns) {
    const game=engine.create({season:'spring'});
    game.units=[];
    game.nextWaveAt=Infinity;
    game.villages[team].soldier={...game.villages[team].soldier,level:1,stock:[18]};
    const send=order=>assert.ok(orders.executeOrder(game,team,order).ok,order.action);
    const tick=n=>{for (let i=0;i<n;i++) engine.step(game,.05);};
    const sign=team ? -1 : 1;
    send({action:'deploy',troop:'soldier',x:0,z:30*sign,formation:'line'});
    const [squad]=game.squads, squads=[squad.id];
    send({action:'rally',squads,x:0,z:17*sign});
    tick(180);
    if (columns===6) {
      send({action:'resize',squad:squad.id,columns});
      tick(160);
    }
    send({action:'turn',squad:squad.id,heading:Math.PI/2});
    tick(125);
    assert.ok(!squad.reforming && game.units.every(unit=>unit.order==='waiting'));
    const file=squad.ids.filter((_,i)=>i%columns===Math.floor(columns/2)).map(id=>game.units.find(u=>u.id===id));
    const places=file.map(({x,z})=>({x,z}));
    assert.ok(file[0].x-file[1].x>1);
    file[0].hp=0;
    const poses=[];
    const marked=new Set();
    const pending=()=>file.findIndex((u,j)=>j>0 && Math.hypot(u.x-places[j-1].x,u.z-places[j-1].z)>.060001);
    for (let i=0;i<40;i++) {
      tick(1);
      if (engine.reliefMarkers) {
        const markers=[...engine.reliefMarkers(game.squads,team,false)];
        assert.deepEqual([...engine.reliefMarkers(game.squads,1-team,false)],[]);
        const j=pending();
        assert.equal(markers.length,j>0 ? 1 : 0);
        if (j>0) {
          const [marker]=markers, target=places[j-1];
          assert.ok(Math.hypot(marker.x-target.x,marker.z-target.z)<.001);
          if (marker.reserve!==undefined) {
            assert.equal(marker.reserve,file[j].id);
            marked.add(j);
          }
        }
      }
      const state=engine.snapshot(game,1-team);
      assert.ok(!('relief' in state.squads[0]) && !('slots' in state.squads[0]));
      poses.push(state.units.map(({x,z,heading})=>[x,z,heading]));
    }
    if (engine.reliefMarkers) assert.equal(marked.size,file.length-1);
    assert.equal(pending(),-1);
    send({action:'rally',squads,x:9,z:17*sign});
    tick(200);
    assert.ok(Math.abs(squad.x-9)<.1 && game.units.every(unit=>unit.order==='waiting'));
    return poses;
  }
  assert.equal(production.engine.reliefMarkers,undefined);
  assert.equal(typeof development.engine.reliefMarkers,'function');
  for (const team of [0,1]) for (const columns of [9,6]) {
    assert.deepEqual(run(development,team,columns),run(production,team,columns));
  }
});

test('a line on the practice field can detour around the western cliff and return on a second order',async()=>{
  const {engine,orders}=await loadDevelopmentPlacement();
  const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
  controlOpponent(()=>{});
  const x=-100;
  assert.ok(orders.executeOrder(game,1,{action:'deploy',troop:'soldier',formation:'line',x,z:-45}).ok);
  const {id:unit,squad}=game.units[0];
  for (const z of [-10,-45]) {
    assert.ok(orders.executeOrder(game,1,{action:'redirect',unit,squad,x,z}).ok);
    let detour=0;
    for (let tick=0;tick<1200;tick++) {
      engine.step(game,.05);
      detour=Math.max(detour,Math.abs(game.squads[0].x-x));
      if (game.units.every(u=>u.order==='waiting')) break;
    }
    assert.ok(detour>5);
    assert.ok(Math.hypot(game.squads[0].x-x,game.squads[0].z-z)<1);
    assert.ok(game.units.every(u=>u.order==='waiting' && Math.abs(u.z-z)<10));
  }
});

test('solo deployment uses the walkable perimeter and rejects collisions without spending anything',async()=>{
  const {engine,orders,actions}=await loadDevelopmentPlacement();
  const game=engine.create({mapSeed:DEFAULT_MAP_SEED});
  controlOpponent(()=>{});
  const card={action:'deploy',troop:'soldier',spawn:'home',x:190,z:0};
  assert.equal(onBattlefield(game.map,card.x,card.z),false);
  assert.ok(orders.executeOrder(game,0,card).ok);
  assert.ok(game.units.every(({x,z,type})=>onBattlefield(game.map,x,z,movementMargin(game.map,troops[type].radius))));
  const line={...card,formation:'line',x:0};
  assert.ok(orders.executeOrder(game,0,line).ok);
  game.barricades.push({x:12,z:0,halfWidth:1,halfDepth:1});
  const [tower]=game.towers;
  const before=structuredClone(game);
  for (const blocked of [
    line,{...line,x:12},{...card,x:0,z:engine.castleZ(game)},
    {...card,x:movementBounds(game.map).halfWidth+1},
    {...card,spawn:tower.id,x:tower.x,z:tower.z}
  ]) {
    assert.equal(orders.previewPlayerDeployment(game,1,blocked),null);
    assert.equal(orders.executeOrder(game,1,blocked).ok,false);
    assert.equal(actions.deploySquad(game,1,blocked,true).ok,false);
  }
  assert.deepEqual(game,before);
});

test('a fresh development duel rejects free placement for the host, console and guest, even on replay',async()=>{
  const {engine,orders,actions}=await loadDevelopmentPlacement();
  engine.create();
  controlOpponent(()=>{});
  const game=engine.create();
  assert.equal(setControlledTeam(1),false);
  const card={action:'deploy',troop:'archer',spawn:'home',x:0,z:0,devFreePlacement:true,id:1,round:3};
  const before=structuredClone(game);
  assert.equal(orders.previewPlayerDeployment(game,0,card),null);
  assert.equal(orders.executeOrder(game,0,card).ok,false);
  assert.equal(actions.deploySquad(game,1,card,true).ok,false);
  const guest=orders.hostOrders(1,3);
  const rejected=guest(game,card);
  assert.equal(rejected.ok,false);
  assert.equal(guest(game,{...card,z:-30}),rejected);
  assert.deepEqual(game,before);
  assert.ok(guest(game,{...card,z:-30,id:2}).ok);
  assert.ok(game.units.every(unit=>unit.team===1 && unit.z<0));
});

test('tower ownership, cooldown, and cleanup can be changed independently',()=>{
  const game=create(), [west,east]=game.towers;
  game.time=30;
  west.owner=0;
  west.readyAt=east.readyAt=game.time+TOWER_COOLDOWN;
  west.capturing=1;
  west.progress=2;
  assert.ok(resetTowers(game,'west','cooldown').ok);
  assert.equal(west.readyAt,game.time);
  assert.equal(east.readyAt,50);
  assert.equal(west.owner,0);
  assert.ok(resetTowers(game,'west','owner').ok);
  assert.equal(west.owner,null);
  assert.equal(west.capturing,null);
  assert.equal(west.progress,0);
  east.owner=1;
  east.contested=true;
  setLevel(game,1,'soldier',1);
  addReserves(game,1,'soldier',2);
  assert.ok(deploySquad(game,1,{troop:'soldier',formation:'line',spawn:'home',x:10,z:-30},false).ok);
  game.arrows.push({id:++game.serial});
  game.barricades.push({id:++game.serial});
  game.mergeable=[[1,2]];
  const {serial,nextWaveAt}=game;
  const hp=[...game.hp], stock=[...game.villages[1].soldier.stock];
  assert.ok(clearBoard(game).ok);
  for (const key of ['units','squads','arrows','barricades','mergeable']) assert.deepEqual(game[key],[]);
  assert.equal(east.contested,false);
  assert.equal(east.owner,1);
  assert.equal(east.readyAt,50);
  assert.equal(game.time,30);
  assert.equal(game.nextWaveAt,nextWaveAt);
  assert.equal(game.serial,serial);
  assert.deepEqual(game.hp,hp);
  assert.deepEqual(game.villages[1].soldier.stock,stock);
});

test('deleting a linked squad removes its orders but preserves the other squad and arrows in flight',()=>{
  const game=create();
  recordMatch(game);
  const originalUnits=[...game.units];
  for (const x of [-10,10]) assert.ok(deploySquad(game,0,{troop:'soldier',formation:'line',spawn:'home',x,z:30},false).ok);
  const [removed,kept]=game.squads;
  assert.ok(hostOrders(0,0)(game,{id:1,round:0,action:'link',squads:[removed.id,kept.id]}).ok);
  game.rallyRoutes={[removed.id]:[{x:0,z:30}]};
  game.pendingMerges=[{team:0,ids:[removed.id,kept.id]}];
  const arrow={sourceSquad:removed.id};
  game.arrows.push(arrow);
  assert.equal(deleteSquad(game,1,removed.id),false);
  assert.ok(deleteSquad(game,0,removed.id));
  assert.deepEqual(game.squads,[kept]);
  assert.ok(game.units.every(unit=>originalUnits.includes(unit) || unit.squad===kept.id));
  assert.equal(kept.moveGroup,undefined);
  assert.deepEqual(game.rallyRoutes,{});
  assert.deepEqual(game.pendingMerges,[]);
  assert.deepEqual(game.arrows,[arrow]);
});

test('development steering exposes its own turn limit without altering mounted motion',async()=>{
  const reply=await request(serveDevelopment,'/dist/mounted-motion.js?v=movement2');
  assert.equal(reply.status,200);
  const {mountedStep}=await import('data:text/javascript;base64,'+Buffer.from(reply.body).toString('base64'));
  const {mountedStep:original}=await import('../../dist/mounted-motion.js');
  const args=[{x:0,z:0,heading:0},3,{bearing:Math.PI/2,remaining:10,budget:.2},.05,()=>true];
  const observed=[];
  assert.deepEqual(mountedStep(...args,undefined,(...data)=>observed.push(data)),original(...args));
  assert.deepEqual(observed,[[0,0,0,1.5,1]]);
  assert.equal((await request(serveGame,'/dev/admin/cavalry-debug.js')).status,404);
  const app=(await request(serveDevelopment,'/dist/app.js')).body;
  assert.match(app,/if \(!inviteId && deleteSquad\(game,controlledTeam,squad\)\)/);
});

test('cavalry debug shows curved movement and allows short pivots before stabilizing',async t=>{
  const [gameReply,motionReply,debugReply]=await Promise.all([
    '/dist/__dev-game.js','/dist/mounted-motion.js','/dev/admin/cavalry-debug.js'
  ].map(path=>request(serveDevelopment,path)));
  for (const reply of [gameReply,motionReply,debugReply]) assert.equal(reply.status,200);
  const motionUrl=moduleUrl(motionReply.body);
  const base=new URL('../../dist/',import.meta.url);
  const gameUrl=moduleUrl(gameReply.body.replace(/from '\.\/([^']+)'/g,(_,name)=>
    `from '${name.startsWith('mounted-motion.js') ? motionUrl : new URL(name,base).href}'`));
  const engine=await import(gameUrl), plain=await import('../../dist/game.js');
  const {setCavalryDebug,drawCavalryDebug}=await import(moduleUrl(
    debugReply.body.replace(/from '\.\.\/\.\.\/dist\/([^']+)'/g,(_,name)=>
      `from '${name==='game.js' ? gameUrl : new URL(name,base).href}'`)));
  setCavalryDebug({trail:true,target:true,velocity:true,turn:true});
  t.after(()=>setCavalryDebug({}));
  const matches=[engine,plain].map(api=>{
    const game=api.create({season:'spring'});
    game.units=[];
    game.nextWaveAt=Infinity;
    game.passiveCombat=true;
    assert.ok(api.deploy(game,0,14,39,'cavalry',true,'free'));
    return {api,game,squad:game.squads.at(-1)};
  });
  const [{game,squad}]=matches;
  const poses=state=>state.units.map(({x,z,heading,order})=>({x,z,heading,order}));
  const radii=[];
  const directions=new Set();
  let trailSegments=0, movingTurns=0, pivots=0;
  const context={beginPath(){},moveTo(){},lineTo(){trailSegments++;},arc(x,z,radius){radii.push(radius);}};
  function tick(count) {
    for (let i=0;i<count;i++) {
      const before=poses(game);
      for (const match of matches) match.api.step(match.game,.05);
      const after=poses(game);
      assert.deepEqual(after,poses(matches[1].game));
      for (const [j,pose] of after.entries()) {
        const previous=before[j], angle=pose.heading-previous.heading;
        const turn=Math.atan2(Math.sin(angle),Math.cos(angle));
        if (Math.abs(turn)<1e-8) continue;
        directions.add(Math.sign(turn));
        if (Math.hypot(pose.x-previous.x,pose.z-previous.z)>1e-8) movingTurns++;
        else pivots++;
      }
      drawCavalryDebug(context,null,game,1,()=>{});
    }
  }
  tick(42);
  for (const scene of matches) assert.ok(scene.api.reform(scene.game,0,scene.squad.id,'line').ok);
  tick(100);
  assert.equal(squad.reforming,false);
  for (const heading of [Math.PI/2,Math.PI*.9]) {
    for (const scene of matches) assert.ok(scene.api.turnSquad(scene.game,0,scene.squad.id,heading).ok);
    for (let i=0;i<160 && squad.reforming;i++) tick(1);
    assert.equal(squad.reforming,false);
    assert.ok(game.units.every(unit=>Math.abs(unit.heading-heading)<=Math.PI/180+1e-8));
  }
  for (const [x,z] of [[27,16],[14,39]]) {
    for (const scene of matches) assert.ok(scene.api.rallySquads(scene.game,0,[scene.squad.id],x,z));
    tick(500);
    assert.ok(game.units.every(unit=>unit.order==='waiting'));
  }
  assert.ok(movingTurns>0 && pivots>0 && trailSegments>0 && radii.length>0);
  assert.deepEqual(directions,new Set([-1,1]));
  assert.ok(radii.every(radius=>radius>=.7-1e-8));
  const stopped=poses(game), turns=radii.length;
  tick(80);
  assert.deepEqual(poses(game),stopped);
  assert.equal(radii.length,turns);
});

test('development towers start locked, unlock independently and preserve capture on relocking',async()=>{
  const source=developmentGame(await readFile(new URL('../../dist/game.js',import.meta.url),'utf8'));
  const base=new URL('../../dist/',import.meta.url).href;
  const moduleSource=source.replaceAll("from './",`from '${base}`);
  const engine=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'));
  const game=engine.create();
  recordMatch(game);
  const [west,east]=game.towers;
  assert.equal(engine.towersUnlocked(game),false);
  assert.ok(setTowerLocked(game,'east',false).ok);
  assert.equal(engine.towersUnlocked(game,west),false);
  assert.equal(engine.towersUnlocked(game,east),true);
  assert.equal(setTowerLocked(game,'unknown',true).ok,false);
  assert.ok(engine.deploy(game,0,0,30,'soldier'));
  for (const unit of game.units.filter(unit=>!unit.militia)) {unit.x=west.x; unit.z=west.z;}
  engine.step(game,1);
  assert.equal(west.progress,0);
  assert.ok(setTowerLocked(game,'west',false).ok);
  engine.step(game,1);
  assert.ok(west.progress>0);
  const progress=west.progress;
  assert.ok(setTowerLocked(game,'west',true).ok);
  engine.step(game,1);
  assert.equal(west.progress,progress);
  west.owner=0;
  assert.equal(engine.deploymentPreview(game,0,west.x,west.z,'soldier',false,{spawn:west.id}),null);
  assert.ok(setTowerLocked(game,'west',false).ok);
  assert.ok(engine.deploymentPreview(game,0,west.x,west.z,'soldier',false,{spawn:west.id}));
  recordMatch(engine.create());
  assert.ok(developmentSession().game.towers.every(tower=>tower.devLocked));
});

test('development point settings affect gain and spending independently for each team',async()=>{
  const source=developmentGame(await readFile(new URL('../../dist/game.js',import.meta.url),'utf8'));
  const base=new URL('../../dist/',import.meta.url).href;
  const engine=await import('data:text/javascript;base64,'+Buffer.from(source.replaceAll("from './",`from '${base}`)).toString('base64'));
  const game=engine.create();
  recordMatch(game);
  game.recruitPoints=[0,0];
  game.villages[0].soldier.stock=[];
  game.villages[1].soldier.stock=[];
  game.devUnlimited=[true,false];
  game.devPointMultiplier=5;
  assert.ok(engine.deploy(game,0,0,30,'soldier'));
  assert.equal(game.recruitPoints[0],0);
  assert.equal(engine.deploy(game,1,0,-30,'soldier'),false);
  engine.step(game,1);
  assert.deepEqual(game.recruitPoints,[5,5]);
});

test('new development matches initialize both camps and default to manual control with militia paused',async()=>{
  const engine=await loadDevelopmentEngine();
  const game=engine.create();
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    assert.equal(house.level,3);
    assert.equal(house.specialization,undefined);
    assert.equal(house.stock.length,5);
    assert.ok(house.stock.every(lot=>lot.count===squadSize(type,3)));
  }
  assert.deepEqual(game.units,[]);
  assert.equal(game.nextWaveAt,Infinity);
  assert.equal(developmentSession().waveDelay,0);
  assert.equal(developmentSession().manual,true);
  const opponent=controlOpponent(()=>assert.fail('The AI should be paused'));
  opponent(game);
  engine.step(game,WAVE_INTERVAL+1);
  assert.deepEqual(game.units,[]);
});

test('enabling either AI releases the opening militia wave for both camps on the next tick',async()=>{
  const engine=await loadDevelopmentEngine();
  for (const team of [0,1]) {
    const game=engine.create();
    controlOpponent(()=>{},()=>{});
    engine.step(game,WAVE_INTERVAL+1);
    assert.deepEqual(game.units,[]);
    assert.ok(setAIControl(team,true));
    const enabledAt=game.time;
    assert.equal(game.nextWaveAt,enabledAt);
    assert.equal(developmentSession().waveDelay,null);
    engine.step(game,.05);
    assert.deepEqual(new Set(game.units.map(unit=>unit.team)),new Set([0,1]));
    assert.ok(game.units.every(unit=>unit.militia && unit.wave===enabledAt));
    assert.equal(game.nextWaveAt,enabledAt+WAVE_INTERVAL);
    assert.ok(setAIControl(team,false));
    assert.equal(game.nextWaveAt,enabledAt+WAVE_INTERVAL);
  }
});

test('time controls pause, slow and accelerate fixed simulation steps without resetting state',()=>{
  const game=create();
  recordMatch(game);
  let decisions=0;
  const tick=()=>{
    for (let count=simulationSteps(game); count>0; count--) { decisions++; step(game,.05); }
  };
  assert.ok(setTimeScale(0));
  for (let i=0;i<20;i++) tick();
  assert.equal(game.time,0);
  assert.equal(decisions,0);
  assert.ok(setTimeScale(.25));
  for (let i=0;i<4;i++) tick();
  assert.equal(game.time,.05);
  assert.ok(setTimeScale(5));
  tick();
  assert.ok(Math.abs(game.time-.3)<1e-9);
  assert.equal(decisions,6);
  assert.equal(game.devTimeScale,5);
  for (const scale of [10,20]) {
    const time=game.time, previousDecisions=decisions;
    assert.ok(setTimeScale(scale));
    tick();
    assert.ok(Math.abs(game.time-time-scale*.05)<1e-9);
    assert.equal(decisions-previousDecisions,scale);
    assert.equal(game.devTimeScale,scale);
  }
  assert.equal(setTimeScale(6),false);
  assert.equal(developmentSession().game,game);
  recordMatch(create());
  assert.equal(developmentSession().timeScale,1);
  assert.equal(developmentSession().game.devTimeScale,1);
});

test('new development rounds reset the weather and freeze noon independently of simulation speed',async()=>{
  const engine=await loadDevelopmentEngine();
  for (const mapSeed of [DEFAULT_MAP_SEED,0,MAX_MAP_SEED]) {
    const game=engine.create({mapSeed,phased:true});
    assert.equal(game.phase,undefined);
    assert.equal(game.season,'spring');
    assert.equal(game.weather.kind,'clear');
    assert.equal(game.weather.previousKind,null);
    assert.equal(game.weather.automatic,false);
    assert.equal(snowCoverAt(game),0);
    assert.equal(timeOfDay(game),720);
    assert.equal(game.devFrozenMinute,720);
    const points=game.recruitPoints[0];
    assert.ok(setTimeScale(20));
    for (let count=simulationSteps(game); count>0; count--) engine.step(game,.05);
    assert.ok(Math.abs(game.time-1)<1e-8);
    assert.ok(game.recruitPoints[0]>points);
    assert.equal(timeOfDay(game),720);
    assert.ok(setTimeOfDay(0));
    engine.step(game,33);
    assert.equal(timeOfDay(game),0);
    assert.ok(setDayFrozen(false));
    assert.ok(setSeasonMode('winter'));
    assert.ok(setWeather(game,'snow'));
    assert.ok(setSnowCover(game,.75));
  }
});

test('day controls affect paused snapshots, resume at the chosen minute and freeze between guest frames',async()=>{
  const engine=await loadDevelopmentEngine();
  const game=engine.create({mapSeed:123});
  engine.step(game,10);
  assert.ok(setTimeScale(0));
  const original=engine.snapshot(game,1);
  const response=await request(serveDevelopment,'/dist/guest-playback.js');
  const {createGuestPlayback}=await import('data:text/javascript;base64,'+Buffer.from(response.body).toString('base64'));
  const playback=createGuestPlayback();
  playback.push(original);
  playback.sample(0);

  assert.ok(setTimeOfDay(1439));
  const next=JSON.parse(JSON.stringify(engine.snapshot(game,1)));
  assert.equal(next.time,original.time);
  assert.equal(next.map.seed,original.map.seed);
  assert.equal(temperatureAt(next),temperatureAt(original));
  assert.equal(simulationSteps(game),0);
  playback.push(next);
  assert.equal(timeOfDay(playback.sample(100)),1439);
  assert.equal(setTimeOfDay(1440),false);
  assert.equal(timeOfDay(game),1439);
  assert.equal(setDayFrozen('no'),false);
  assert.ok(setDayFrozen(false));
  assert.equal(timeOfDay(game),1439);
  assert.equal(game.devFrozenMinute,undefined);
  assert.ok(setTimeScale(1));
  engine.step(game,5);
  assert.equal(timeOfDay(game),5);
  assert.ok(temperatureAt(game)<temperatureAt(next));
  engine.step(game,.25);
  const minute=timeOfDay(game);
  assert.ok(setDayFrozen(true));
  playback.reset();
  playback.push(engine.snapshot(game,1));
  playback.sample(0);
  engine.step(game,.25);
  playback.push(engine.snapshot(game,1));
  const frame=playback.sample(200);
  assert.ok(frame.time>15.25 && frame.time<game.time);
  assert.ok(Math.abs(timeOfDay(frame)-minute)<1e-9);
  assert.ok(Math.abs(timeOfDay(game)-minute)<1e-9);
  assert.ok(setDayFrozen(false));
  engine.step(game,.5);
  assert.ok(Math.abs(timeOfDay(game)-minute-.5*DAY_MINUTES_PER_SECOND)<1e-9);
});

test('development guest playback handles pause and accelerated snapshots',async()=>{
  const response=await request(serveDevelopment,'/dist/guest-playback.js');
  assert.equal(response.status,200);
  const {createGuestPlayback}=await import('data:text/javascript;base64,'+Buffer.from(response.body).toString('base64'));
  const playback=createGuestPlayback();
  const state=(time,devTimeScale,x)=>({time,devTimeScale,units:[{id:1,x,z:0,heading:0}]});
  playback.push(state(0,5,0));
  playback.sample(0);
  playback.push(state(.5,5,5));
  const moving=playback.sample(200);
  assert.ok(moving.units[0].x>0 && moving.units[0].x<5);
  playback.push(state(.5,0,5));
  const paused=playback.sample(250);
  assert.equal(paused.time,.5);
  assert.equal(paused.units[0].x,5);
});

test('manual red orders work in solo and can return control to the AI',()=>{
  const game=create();
  recordMatch(game);
  assert.equal(takeManualControl(true),false);
  assert.equal(manualOrder(developmentSession(),{action:'rally'}).ok,false);
  let decisions=0;
  const opponent=controlOpponent(()=>decisions++);
  opponent(game);
  assert.ok(takeManualControl(true));
  opponent(game);
  assert.equal(decisions,0);
  assert.ok(setLevel(game,1,'soldier',3).ok);
  assert.ok(setSpecialization(game,1,'soldier','shieldbearer').ok);
  assert.ok(deploySquad(game,1,{troop:'soldier',formation:'line',spawn:'home',x:0,z:-30},true).ok);
  const red=game.squads.at(-1);
  assert.ok(deploySquad(game,1,{troop:'archer',formation:'line',spawn:'home',x:20,z:-30},true).ok);
  const archers=game.squads.at(-1);
  const before=JSON.stringify(snapshot(game));
  assert.equal(manualOrder(developmentSession(),{action:'escort',squad:red.id,target:archers.id}).ok,false);
  assert.equal(JSON.stringify(snapshot(game)),before);
  assert.ok(manualOrder(developmentSession(),{action:'rally',squads:[red.id],x:12,z:-18}).ok);
  assert.ok(game.units.filter(unit=>unit.squad===red.id).every(unit=>unit.rallyX===12 && unit.rallyZ===-18));
  assert.ok(takeManualControl(false));
  opponent(game);
  assert.equal(decisions,1);
  recordMatch(create());
  assert.deepEqual({solo:developmentSession().solo,manual:developmentSession().manual},{solo:false,manual:true});
});

test('direct control switches sides without resetting the match and restores AI safely',()=>{
  const game=create(), changes=[];
  bindControlledTeam(team=>changes.push(team));
  recordMatch(game);
  assert.equal(setControlledTeam(1),false);
  let decisions=0;
  const opponent=controlOpponent(()=>decisions++);
  game.time=42;
  assert.ok(setControlledTeam(1));
  opponent(game);
  assert.equal(decisions,0);
  assert.ok(setControlledTeam(0));
  assert.ok(setControlledTeam(1));
  assert.ok(takeManualControl(false));
  assert.equal(developmentSession().controlledTeam,0);
  assert.equal(developmentSession().game,game);
  assert.equal(game.time,42);
  assert.equal(setControlledTeam(1),false);
  opponent(game);
  assert.equal(decisions,1);
  assert.ok(takeManualControl(true));
  assert.ok(setControlledTeam(1));
  recordMatch(create());
  assert.equal(developmentSession().controlledTeam,0);
  assert.deepEqual(changes,[0,1,0,1,0,1,0]);
  bindControlledTeam(()=>{});
});

test('Blue AI deploys on its own side, and AI vs AI enables both sides in the same solo match',()=>{
  const game=create();
  recordMatch(game);
  assert.equal(setAIControl(0,true),false);
  assert.equal(startAIDuel(),false);
  const opponent=controlOpponent(createOpponent(),createOpponent(0));
  assert.ok(setAIControl(0,true));
  assert.equal(developmentSession().controlledTeam,1);
  assert.equal(setControlledTeam(0),false);
  game.time=5;
  opponent(game);
  assert.ok(game.squads.some(squad=>squad.team===0 && squad.z>0));
  assert.ok(!game.squads.some(squad=>squad.team===1));
  assert.ok(startAIDuel());
  assert.equal(developmentSession().game,game);
  assert.equal(game.time,5);
  assert.ok(isAIControlled(0) && isAIControlled(1));
  assert.equal(setControlledTeam(1),false);
  opponent(game);
  assert.ok(game.squads.some(squad=>squad.team===1 && squad.z<0));
  assert.ok(setAIControl(0,false));
  assert.equal(developmentSession().controlledTeam,0);
  recordMatch(create());
  assert.equal(isAIControlled(0),false);
  assert.equal(developmentSession().blueAI,false);
});

test('AI vs AI can start a fresh solo match from the lobby',async()=>{
  const engine=await loadDevelopmentEngine();
  engine.create();
  let finishLoading;
  bindMatchControls({
    canStartSolo:()=>true,
    startSolo(onStart) {
      finishLoading=()=>{
        engine.create();
        controlOpponent(()=>{},()=>{});
        onStart();
      };
    }
  });
  try {
    assert.ok(startAIDuel());
    assert.ok(!isAIControlled(0) && !isAIControlled(1));
    assert.equal(developmentSession().game.nextWaveAt,Infinity);
    finishLoading();
    assert.ok(isAIControlled(0) && isAIControlled(1));
    const {game}=developmentSession();
    assert.equal(game.nextWaveAt,0);
    engine.step(game,.05);
    assert.deepEqual(new Set(game.units.map(unit=>unit.team)),new Set([0,1]));
  } finally {
    bindMatchControls(undefined);
  }
});

test('development interface routes gameplay through the selected team and keeps host and guest roles',async()=>{
  const app=(await request(serveDevelopment,'/dist/app.js')).body;
  const panel=(await request(serveDevelopment,'/dev/admin/panel.js')).body;
  assert.match(app,/mapSeed:team===0 \? DEFAULT_MAP_SEED : undefined/);
  assert.match(app,/game\.devFreePlacement && !game\.towers\.includes\(point\)/);
  assert.match(app,/previewPlayerDeployment\(game,controlledTeam,/);
  assert.match(panel,/players\.onclick=\(\)=>\{\s*setControlledTeam\(1-developmentSession\(\)\.controlledTeam\)/);
  assert.match(panel,/players\.disabled=!solo \|\| blueAI \|\| !manual \|\| game\.winner!==null/);
  assert.match(panel,/setDayFrozen\(field\('day-frozen'\)\.checked\)/);
  assert.match(app,/executeOrder\(game,controlledTeam,command\)/);
  assert.match(app,/renderer\?\.draw\(preview\.showAllTroops \? game : view,controlledTeam,preview,selection\)/);
  assert.match(app,/updateVillage\(houses,game,controlledTeam,/);
  assert.match(app,/if \(team===1\) \{\s*const id=\+\+orderSerial/);
  assert.match(app,/if \(!playing\(\) \|\| team !== 0/);
  assert.match(app,/count=simulationSteps\(game\)/);
  assert.match(app,/const canDeploy = .* !isAIControlled\(controlledTeam\)/);
  assert.match(app,/let controlledTeam=team/);
  assert.match(app,/if \(team===0\) bindMatchControls\(\{/);
  assert.match(app,/if \(ready\) restartDuel\(\);\s*else if \(opponent\) startSolo\(\);\s*else loadMap\(reset\);/);
  assert.equal((await request(serveDevelopment,'/dist/__dev-opponent.js')).status,200);
  assert.match(app,/bindControlledTeam\(side=>\{ controlledTeam=team===1 \? team : side;/);
});

test('public snapshots encode suspended development waves and preserve their host timer',async()=>{
  globalThis.window={};
  try {
    await import('../../dist/peerjs.min.js');
    const game=create();
    recordMatch(game);
    setMilitiaPaused(true);
    const {pack,unpack}=window.peerjs.util;
    const send=async()=>unpack(await pack(developmentSnapshot(snapshot(game))));
    assert.equal((await send()).nextWaveAt,null);
    assert.equal(game.nextWaveAt,Infinity);
    setMilitiaPaused(false);
    assert.equal((await send()).nextWaveAt,game.nextWaveAt);
  } finally {
    delete globalThis.window;
  }
});

test('militia pause freezes both wave timers and resumes without spawning missed waves',async()=>{
  const engine=await loadDevelopmentEngine();
  const game=engine.create();
  assert.ok(setLevel(game,0,'soldier',1).ok);
  setMilitiaPaused(false);
  engine.step(game,3);
  const initialUnits=[...game.units], previousZ=initialUnits[0].z;
  setMilitiaPaused(true);
  setMilitiaPaused(true);
  assert.equal(JSON.parse(JSON.stringify(snapshot(game))).nextWaveAt,null);
  const balance=game.recruitPoints[0];
  for (let i=0;i<600;i++) engine.step(game,.05);
  assert.ok(game.units.every(unit=>initialUnits.includes(unit)));
  assert.notEqual(initialUnits[0].z,previousZ);
  assert.ok(Math.abs(game.recruitPoints[0]-balance-30)<1e-8);

  setMilitiaPaused(false);
  setMilitiaPaused(false);
  const resumedAt=game.time+WAVE_INTERVAL-3;
  assert.equal(game.nextWaveAt,resumedAt);
  engine.step(game,WAVE_INTERVAL-3-.05);
  assert.ok(game.units.every(unit=>initialUnits.includes(unit)));
  engine.step(game,.05);
  const newMilitia=game.units.filter(unit=>!initialUnits.includes(unit));
  assert.deepEqual(new Set(newMilitia.map(unit=>unit.team)),new Set([0,1]));
  assert.ok(newMilitia.every(unit=>unit.militia && unit.wave===resumedAt));
  assert.equal(game.nextWaveAt,resumedAt+WAVE_INTERVAL);

  setMilitiaPaused(true);
  const rematch=engine.create();
  assert.equal(developmentSession().waveDelay,0);
  assert.equal(rematch.nextWaveAt,Infinity);
  assert.deepEqual(rematch.units,[]);
});

function deploySingle(game,team,type,hold=false) {
  assert.ok(setLevel(game,team,type,1).ok);
  game.villages[team][type].stock.push(1);
  assert.ok(deploy(game,team,0,team ? -25 : 25,type,hold));
  return game.units.at(-1);
}

test('passive opponents follow movement orders and collide at their normal enemy clearance',()=>{
  const game=create();
  game.units=[];
  recordMatch(game);
  const blue=deploySingle(game,0,'soldier'), red=deploySingle(game,1,'soldier');
  blue.z=2;
  red.z=-2;
  setPassiveMode(true);
  assert.ok(rallySquads(game,0,[blue.squad],0,-6));
  assert.ok(rallySquads(game,1,[red.squad],0,6));

  const order=hostOrders(1,0)(game,{id:1,round:0,action:'attack',squads:[red.squad],target:blue.id});
  assert.equal(order.ok,false);
  for (let i=0;i<60;i++) step(game,.05);

  const clearance=2*troops.soldier.radius;
  assert.ok(Math.abs(Math.hypot(blue.x-red.x,blue.z-red.z)-clearance)<1e-6);
  assert.deepEqual([blue.team,red.team],[0,1]);
  assert.ok(blue.z<1 && red.z>-1);
  assert.equal(game.squads.length,2);
  assert.deepEqual([blue.hp,red.hp],[troops.soldier.hp,troops.soldier.hp]);
  assert.ok(game.squads.every(group=>!group.engaged));

  setPassiveMode(false);
  for (let i=0;i<20;i++) step(game,.05);
  assert.ok(blue.hp<troops.soldier.hp && red.hp<troops.soldier.hp);
});

test('passive mode clears projectiles, suspends castle and archer fire and resets with the match',()=>{
  const game=create();
  game.units=[];
  recordMatch(game);
  const archer=deploySingle(game,0,'archer',true), soldier=deploySingle(game,1,'soldier');
  archer.z=-CASTLE_Z+5;
  soldier.z=archer.z-3;
  step(game,.05);
  assert.ok(game.arrows.some(arrow=>arrow.source===archer.id));
  assert.ok(game.arrows.some(arrow=>arrow.height===3.3));
  const castles=[...game.hp], charge=[...game.upgradeCharge];

  setPassiveMode(true);
  for (let i=0;i<35;i++) step(game,.05);
  assert.deepEqual(game.arrows,[]);
  assert.deepEqual(game.hp,castles);
  assert.deepEqual(game.upgradeCharge,charge);
  assert.deepEqual([archer.hp,soldier.hp],[troops.archer.hp,troops.soldier.hp]);

  recordMatch(create());
  assert.equal(developmentSession().game.passiveCombat,undefined);
});
