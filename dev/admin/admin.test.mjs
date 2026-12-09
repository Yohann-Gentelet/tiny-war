import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, readFile, rmdir, unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {CASTLE_Z, create, deploy, rallySquads, snapshot, squadSize, step, TOWER_COOLDOWN, troops, WAVE_INTERVAL} from '../../dist/game.js';
import {hostOrders} from '../../dist/duel-orders.js';
import {serveGame} from '../../server.mjs';
import {addReserves, clearBoard, deleteSquad, deploySquad, manualOrder, resetTowers, setLevel, setSpecialization, setTowerLocked} from './actions.js';
import {developmentGame, serveDevelopment} from './server.mjs';
import {createCombatLog} from './combat-log.js';
import {bindControlledTeam, controlOpponent, developmentSession, developmentSnapshot, recordMatch, setControlledTeam, setMilitiaPaused, setPassiveMode, setTimeScale, simulationSteps, takeManualControl} from './session.js';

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
  for (const route of ['/dev/admin/panel.js','/dev/admin/panel.css','/dev/admin/session.js','/dev/admin/hitboxes.js','/dist/__dev-game.js','/dist/__dev-art.js','/dist/__dev-opponent.js']) {
    assert.equal((await request(serveGame,route)).status,404);
    assert.equal((await request(serveDevelopment,route)).status,200);
  }
  assert.equal((await request(serveDevelopment,'/dev/admin/server.mjs')).status,404);
  assert.equal((await request(serveDevelopment,'/',{host:'example.org'})).status,403);
  assert.match((await request(serveDevelopment,'/dist/game.js?v=anything')).body,/recordMatch\(game\)/);
  assert.match((await request(serveDevelopment,'/dist/opponent.js')).body,/controlOpponent\(createAI\(\)\)/);
  assert.match((await request(serveDevelopment,'/dist/art.js')).body,/withHitboxes\(canvas,createBattlefield\(canvas,layout\)\)/);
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
  assert.ok(game.units.every(unit=>unit.squad===kept.id));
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

test('development towers unlock independently from the start and preserve capture on relocking',async()=>{
  const source=developmentGame(await readFile(new URL('../../dist/game.js',import.meta.url),'utf8'));
  const base=new URL('../../dist/',import.meta.url).href;
  const moduleSource=source.replaceAll("from './",`from '${base}`);
  const engine=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'));
  const game=engine.create();
  recordMatch(game);
  const [west,east]=game.towers;
  assert.ok(engine.towersUnlocked(game,west));
  assert.ok(engine.towersUnlocked(game,east));
  assert.ok(setTowerLocked(game,'west',true).ok);
  assert.equal(engine.towersUnlocked(game,west),false);
  assert.equal(engine.towersUnlocked(game,east),true);
  assert.equal(setTowerLocked(game,'unknown',true).ok,false);
  assert.ok(engine.deploy(game,0,0,30,'soldier'));
  for (const unit of game.units) {unit.x=west.x; unit.z=west.z;}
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
  assert.ok(developmentSession().game.towers.every(tower=>!tower.devLocked));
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

test('new development matches initialize both camps and default to manual control',()=>{
  const game=create();
  recordMatch(game);
  for (const village of game.villages) for (const [type,house] of Object.entries(village)) {
    assert.equal(house.level,3);
    assert.equal(house.specialization,undefined);
    assert.equal(house.stock.length,5);
    assert.ok(house.stock.every(lot=>lot.count===squadSize(type,3)));
  }
  assert.equal(game.units.length,0);
  assert.equal(game.nextWaveAt,Infinity);
  assert.equal(developmentSession().waveDelay,WAVE_INTERVAL);
  assert.equal(developmentSession().manual,true);
  const opponent=controlOpponent(()=>assert.fail('The AI should be paused'));
  opponent(game);
  recordMatch(create());
  assert.equal(developmentSession().manual,true);
  assert.equal(developmentSession().waveDelay,WAVE_INTERVAL);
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
  assert.equal(setTimeScale(6),false);
  assert.equal(developmentSession().game,game);
  recordMatch(create());
  assert.equal(developmentSession().timeScale,1);
  assert.equal(developmentSession().game.devTimeScale,1);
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

test('development interface routes gameplay through the selected team and keeps host and guest roles',async()=>{
  const app=(await request(serveDevelopment,'/dist/app.js')).body;
  assert.match(app,/executeOrder\(game,controlledTeam,command\)/);
  assert.match(app,/renderer\?\.draw\(view,controlledTeam,preview,selection\)/);
  assert.match(app,/updateVillage\(houses,game,controlledTeam,/);
  assert.match(app,/if \(team===1\) \{\s*const id=\+\+orderSerial/);
  assert.match(app,/if \(!playing\(\) \|\| team !== 0/);
  assert.match(app,/count=simulationSteps\(game\)/);
  assert.match(app,/let controlledTeam=team/);
  assert.match(app,/bindControlledTeam\(side=>\{ controlledTeam=team===1 \? team : side;/);
});

test('public snapshots encode suspended development waves and preserve their host timer',async()=>{
  globalThis.window={};
  try {
    await import('../../dist/peerjs.min.js');
    const game=create();
    recordMatch(game);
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

test('militia pause freezes both wave timers and resumes without spawning missed waves',()=>{
  const game=create();
  const militia=[...game.units];
  recordMatch(game);
  game.units=militia;
  setMilitiaPaused(false);
  assert.ok(setLevel(game,0,'soldier',1).ok);
  step(game,3);
  const initialUnits=[...game.units], previousZ=initialUnits[0].z;
  setMilitiaPaused(true);
  setMilitiaPaused(true);
  assert.equal(JSON.parse(JSON.stringify(snapshot(game))).nextWaveAt,null);
  const balance=game.recruitPoints[0];
  for (let i=0;i<600;i++) step(game,.05);
  assert.ok(game.units.every(unit=>initialUnits.includes(unit)));
  assert.notEqual(initialUnits[0].z,previousZ);
  assert.ok(Math.abs(game.recruitPoints[0]-balance-30)<1e-8);

  setMilitiaPaused(false);
  setMilitiaPaused(false);
  const resumedAt=game.time+WAVE_INTERVAL-3;
  assert.equal(game.nextWaveAt,resumedAt);
  step(game,WAVE_INTERVAL-3-.05);
  assert.ok(game.units.every(unit=>initialUnits.includes(unit)));
  step(game,.05);
  const newMilitia=game.units.filter(unit=>!initialUnits.includes(unit));
  assert.deepEqual(new Set(newMilitia.map(unit=>unit.team)),new Set([0,1]));
  assert.ok(newMilitia.every(unit=>unit.militia && unit.wave===resumedAt));
  assert.equal(game.nextWaveAt,resumedAt+WAVE_INTERVAL);

  setMilitiaPaused(true);
  recordMatch(create());
  assert.equal(developmentSession().waveDelay,WAVE_INTERVAL);
  assert.equal(developmentSession().game.nextWaveAt,Infinity);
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
