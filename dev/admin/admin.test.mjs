import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, readFile, rmdir, unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {timeOfDay} from '../../dist/day-night.js';
import {CASTLE_Z, create, deploy, rallySquads, snapshot, squadSize, step, TOWER_COOLDOWN, troops, WAVE_INTERVAL} from '../../dist/game.js';
import {hostOrders} from '../../dist/duel-orders.js';
import {createOpponent} from '../../dist/opponent.js';
import {chooseSeason} from '../../dist/seasons.js';
import {newVillageProfile} from '../../dist/village-profile.js';
import {createVillageView} from '../../dist/village-map.js';
import {setSnowCover,setWeather,snowCoverAt,temperatureAt} from '../../dist/weather.js';
import {serveGame} from '../../server.mjs';
import {addReserves, clearBoard, clearLocalStorage, deleteSquad, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {developmentGame, serveDevelopment} from './server.mjs';
import {createCombatLog} from './combat-log.js';
import {bindControlledTeam, bindMatchControls, controlOpponent, developmentSession, developmentSnapshot, isAIControlled, MAX_MAP_SEED, recordMatch, setAIControl, setControlledTeam, setMapSeed, setMilitiaPaused, setPassiveMode, setSeasonMode, setShowAllTroops, setTimeOfDay, setTimeScale, setVillageSeasonMode, setVillageSnowCover, setVillageTimeOfDay, setVillageTimeScale, setVillageWeather, showAllTroops, simulationSteps, startAIDuel, takeManualControl, villageSession, wrapVillageView} from './session.js';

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
  assert.doesNotMatch(guest.body,/\/dev\/admin\//);
  for (const route of ['/dev/admin/panel.js','/dev/admin/panel.css','/dev/admin/session.js','/dev/admin/hitboxes.js','/dist/__dev-game.js','/dist/__dev-art.js','/dist/__dev-opponent.js','/dist/__dev-village-map.js']) {
    assert.equal((await request(serveGame,route)).status,404);
    assert.equal((await request(serveDevelopment,route)).status,200);
  }
  assert.equal((await request(serveDevelopment,'/dev/admin/server.mjs')).status,404);
  assert.equal((await request(serveDevelopment,'/',{host:'example.org'})).status,403);
  assert.match((await request(serveDevelopment,'/dist/game.js?v=anything')).body,/recordMatch\(game\)/);
  assert.match((await request(serveDevelopment,'/dist/opponent.js')).body,/controlOpponent\(red,createAI\(0,options\)\)/);
  assert.match((await request(serveDevelopment,'/dist/art.js')).body,/withHitboxes\(canvas,createBattlefield\(canvas,layout\)\)/);
  assert.match((await request(serveDevelopment,'/dist/village-map.js?v=houses1')).body,/wrapVillageView\(createView\(random\)\)/);
});

test('the development host separates village controls from battle tabs and the combat log',async()=>{
  const [page,script,style]=await Promise.all(
    ['/','/dev/admin/panel.js','/dev/admin/panel.css'].map(path=>request(serveDevelopment,path))
  );
  assert.match(page.body,/id="home-village"[^>]*hidden[\s\S]*src="\/dev\/admin\/panel.js"/);
  assert.doesNotMatch(script.body,/dev-tab-village/);
  assert.match(script.body,/tiny-dev-village[\s\S]*<summary>Console du village<\/summary>[\s\S]*timeAndEnvironmentFieldsets\('village-'\)[\s\S]*id="dev-village-form"[\s\S]*id="dev-village-clear-storage"/);
  assert.match(script.body,/id="dev-camera-pose"[^>]*readonly/);
  const art=await request(serveDevelopment,'/dist/__dev-art.js');
  assert.match(art.body,/export let readVillageCamera/);
  assert.match(art.body,/readVillageCamera=\(\)=>\(\{\s*\.\.\.villageCamera,/);
  assert.doesNotMatch((await request(serveGame,'/art.js')).body,/readVillageCamera/);
  assert.match(style.body,/#home-village\[hidden\] ~ \.tiny-dev-village/);
  for (const target of ['battle','log']) {
    assert.ok(style.body.includes('#home-village:not([hidden]) ~ .tiny-dev-'+target));
  }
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
  const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  const rendererUrl=moduleUrl(artist.body.replaceAll("from './",`from '${dist}`));
  const source=entry.body.replaceAll('./__dev-art.js',rendererUrl)
    .replace('/dev/admin/hitboxes.js',moduleUrl('export function withHitboxes() {}'));
  const [renderer,wrapped]=await Promise.all([import(rendererUrl),import(moduleUrl(source))]);
  assert.equal(wrapped.CITY_KEEP_SETBACK,renderer.CITY_KEEP_SETBACK);
  assert.ok(wrapped.CITY_KEEP_SETBACK>0);
  assert.notEqual(wrapped.battlefield,renderer.battlefield);
});

async function loadDevelopmentEngine() {
  const [entry,engine]=await Promise.all([
    request(serveDevelopment,'/dist/game.js'),
    request(serveDevelopment,'/dist/__dev-game.js')
  ]);
  assert.equal(entry.status,200);
  assert.equal(engine.status,200);
  const base=new URL('../../dist/',import.meta.url).href;
  const instrumentedSource=engine.body.replaceAll("from './",`from '${base}`);
  const engineUrl='data:text/javascript;base64,'+Buffer.from(instrumentedSource).toString('base64');
  const source=entry.body.replaceAll('./__dev-game.js',engineUrl)
    .replace('/dev/admin/session.js',new URL('./session.js',import.meta.url).href);
  return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}

test('changing season updates the current match and publishes a paused snapshot',async()=>{
  const engine=await loadDevelopmentEngine();
  const mapSeed=123, game=engine.create({mapSeed,season:'summer'});
  const seededSeason=create({mapSeed}).season;
  step(game,10);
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
    const winter=engine.create({mapSeed});
    assert.equal(winter.season,'winter');
    assert.equal(temperatureAt(published),temperatureAt(winter));
    assert.deepEqual(published.weather.temperatureLimits,winter.weather.temperatureLimits);
    assert.ok(setSeasonMode('auto'));
    assert.equal(winter.season,seededSeason);
    assert.equal(engine.create({mapSeed}).season,seededSeason);
  } finally {
    bindMatchControls(undefined);
    setSeasonMode('auto');
  }
});

test('applying a map seed starts a fresh match and keeps that seed until cleared',async()=>{
  const engine=await loadDevelopmentEngine();
  const mapSeed=123, original=engine.create({mapSeed});
  step(original,5);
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
    assert.equal(developmentSession().game.map.seed,mapSeed);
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
  const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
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

test('time-of-day controls update paused snapshots and advance with match time',async()=>{
  const game=create({mapSeed:123});
  recordMatch(game);
  setWeather(game,'clear');
  step(game,10);
  assert.ok(setTimeScale(0));
  const original=snapshot(game);
  const response=await request(serveDevelopment,'/dist/guest-playback.js');
  const {createGuestPlayback}=await import('data:text/javascript;base64,'+Buffer.from(response.body).toString('base64'));
  const playback=createGuestPlayback();
  playback.push(original);
  playback.sample(0);

  assert.ok(setTimeOfDay(1439));
  const next=JSON.parse(JSON.stringify(snapshot(game)));
  assert.equal(next.time,original.time);
  assert.equal(next.map.seed,original.map.seed);
  assert.equal(temperatureAt(next),temperatureAt(original));
  assert.equal(simulationSteps(game),0);
  playback.push(next);
  assert.equal(timeOfDay(playback.sample(100)),1439);
  assert.equal(setTimeOfDay(1440),false);
  assert.equal(timeOfDay(game),1439);

  assert.ok(setTimeScale(1));
  step(game,5);
  assert.equal(timeOfDay(game),5);
  assert.ok(temperatureAt(game)<temperatureAt(next));
  const rematch=create({mapSeed:123});
  recordMatch(rematch);
  assert.equal(rematch.dayStart,undefined);
  assert.equal(timeOfDay(rematch),timeOfDay(original)-12);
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
  setLevel(game,1,'soldier',1);
  assert.ok(deploySquad(game,1,{troop:'soldier',formation:'line',spawn:'home',x:0,z:-30},true).ok);
  const red=game.squads.at(-1);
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

test('village console controls time scale, time of day, season, weather and snow cover',()=>{
  const profile=newVillageProfile(4174);
  const draw=wrapVillageView(createVillageView(()=>0));
  try {
    const view=draw(1000,profile);
    assert.equal(villageSession().view,view);
    assert.equal(villageSession().seasonMode,'auto');
    assert.equal(villageSession().timeScale,1);

    assert.ok(setVillageTimeScale(0));
    draw(1050,profile);
    assert.equal(view.time,0);
    assert.equal(setVillageTimeScale(7),false);

    assert.ok(setVillageTimeScale(10));
    draw(1100,profile);
    assert.ok(Math.abs(view.time-.5)<1e-9);
    assert.ok(setVillageTimeScale(0));

    assert.ok(setVillageTimeOfDay(0));
    assert.equal(Math.floor(timeOfDay(view)),0);
    assert.ok(view.dayStart>=0);
    assert.ok(setVillageTimeOfDay(1439));
    assert.equal(Math.floor(timeOfDay(view)),1439);
    assert.equal(setVillageTimeOfDay(1440),false);

    assert.ok(setVillageWeather('thunderstorm'));
    assert.equal(view.weather.kind,'thunderstorm');
    assert.equal(view.weather.automatic,false);
    assert.equal(setVillageWeather('invalid'),false);

    assert.ok(setVillageSnowCover(.6));
    assert.equal(snowCoverAt(view),.6);
    assert.equal(setVillageSnowCover(1.5),false);

    const otherSeason=view.season==='winter' ? 'summer' : 'winter';
    assert.ok(setVillageSeasonMode(otherSeason));
    assert.equal(setVillageSeasonMode('invalid'),false);
    assert.equal(view.season,otherSeason);
    assert.equal(Math.floor(timeOfDay(view)),1439);
    assert.equal(snowCoverAt(view),.6);
    assert.equal(view.weather.kind,'thunderstorm');

    const otherProfile=newVillageProfile(42);
    const nextView=draw(1150,otherProfile);
    assert.notEqual(nextView,view);
    assert.equal(nextView.season,otherSeason);
    assert.ok(setVillageSeasonMode('auto'));
    assert.equal(nextView.season,chooseSeason(undefined,otherProfile.seed));

    assert.ok(setVillageWeather('auto'));
    assert.equal(nextView.weather.automatic,true);
  } finally {
    setVillageSeasonMode('auto');
    setVillageTimeScale(1);
  }
});

test('clearing local storage removes saved entries, reloads and handles blocked storage',()=>{
  const entries=new Map([['tiny-war-village-profile','{}'],['tiny-war-audio','{}']]);
  let reloaded=0;
  assert.ok(clearLocalStorage(
    {clear:()=>entries.clear()},
    {reload:()=>{reloaded++;}}
  ));
  assert.equal(entries.size,0);
  assert.equal(reloaded,1);
  assert.equal(clearLocalStorage({clear(){throw new Error('blocked');}},{reload:()=>{reloaded++;}}),false);
  assert.equal(reloaded,1);
});
