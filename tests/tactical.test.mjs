import assert from 'node:assert/strict';
import test from 'node:test';
import {attackSquads, chooseSpecialization, create as createMatch, deploy, linkSquads, mergeSelectedSquads, mergeSquads, orderTrajectories, previewDeploy, previewFormationResize, resizeSquad,
  rallySquads, redirect, reform, setPikes, setPosture, snapshot, step, troopStats, turnSquad, upgrade, TOWER_UNLOCK_TIME, W, WAVE_INTERVAL} from '../dist/game.js';
import {executeOrder, hostOrders} from '../dist/duel-orders.js';
import {step as stepHostGame} from '../dist/game.js?v=horse-archer1';
import {formationColumns, formationSlots, freeSpacing, rankStep} from '../dist/formations.js';

function create() {
  const game=createMatch();
  // Isolate the formation fixtures from automatically spawned militia and their damage.
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function stock(game, team, type, count, level=1) {
  const house=game.villages[team][type];
  house.level=level;
  house.stock.push(count);
  return house.stock;
}

// The movement scenarios were written for squads of 20 soldiers, 10 archers and 5 riders. They
// keep those sizes so a troop rebalance does not change the geometry they check.
const SCENARIO_SIZE={soldier:20,archer:10,cavalry:5};
function sendSquad(game,{team=0,type='soldier',x=0,z=25,hold=false,formation='line',count=SCENARIO_SIZE[type],level=1}={}) {
  stock(game,team,type,count,level);
  assert.ok(deploy(game,team,x,z*(team ? -1 : 1),type,hold,formation));
  return game.squads.at(-1);
}

function tick(game,count) {
  for (let i=0;i<count;i++) step(game,.05);
}

function enemyArcher(game,team,x,z) {
  sendSquad(game,{team,type:'archer',hold:true,count:1,formation:'free'});
  const enemy=game.units.at(-1);
  Object.assign(enemy,{x,z,hp:100,hit:100});
  return enemy;
}

function align(game,squad) {
  for (const [i,id] of squad.ids.entries()) {
    const unit=game.units.find(unit=>unit.id===id);
    unit.x=squad.x+squad.slots[i][0];
    unit.z=squad.z+squad.slots[i][1];
  }
}

function squadUnits(game,squad) {
  return game.units.filter(unit=>unit.squad===squad.id);
}

function station(game,squad) {
  Object.assign(squad,{defendX:squad.x,defendZ:squad.z});
  for (const unit of squadUnits(game,squad)) {
    Object.assign(unit,{order:'waiting',destination:'point',rallyX:squad.x,rallyZ:squad.z});
  }
}

test('an order trajectory follows the squad, removes passed waypoints and disappears on arrival',()=>{
  const game=create();
  const squad=sendSquad(game,{type:'cavalry',count:1,hold:true,formation:'free',x:0,z:30});
  const [unit]=squadUnits(game,squad);
  assert.deepEqual(orderTrajectories(game,0),[]);
  assert.ok(redirect(game,0,unit.id,12,25,undefined,undefined,[{x:0,z:25}]));
  const [initial]=orderTrajectories(game,0);
  assert.deepEqual(initial,[{x:unit.x,z:unit.z},{x:0,z:25,kind:'move'},{x:12,z:25,kind:'move'}]);
  assert.deepEqual(orderTrajectories(game,1),[]);
  tick(game,50);
  assert.deepEqual(orderTrajectories(game,0),[[{x:unit.x,z:unit.z},{x:12,z:25,kind:'move'}]]);
  tick(game,100);
  assert.deepEqual(orderTrajectories(game,0),[]);
});

test('guests see linked and selected orders with moving targets and different leg colors',()=>{
  const game=create();
  const left=sendSquad(game,{team:1,count:1,hold:true,x:-8,z:32});
  const right=sendSquad(game,{team:1,count:1,hold:true,x:8,z:32});
  const foe=enemyArcher(game,0,0,28);
  const guestRoutes=groupKeys=>orderTrajectories(JSON.parse(JSON.stringify(snapshot(game))),1,groupKeys);
  assert.ok(attackSquads(game,1,[left.id],foe.id));
  assert.deepEqual(guestRoutes()[0].at(-1),{x:0,z:28,kind:'attack'});
  foe.x=6;
  assert.deepEqual(guestRoutes()[0].at(-1),{x:6,z:28,kind:'attack'});
  assert.ok(linkSquads(game,1,[left.id,right.id]));
  assert.ok(redirect(game,1,left.ids[0],foe.x,foe.z,undefined,undefined,[{x:-8,z:-20}],String(foe.squad)));
  const linked=guestRoutes();
  assert.equal(linked.length,2);
  assert.deepEqual(guestRoutes(new Set()),[]);
  assert.deepEqual(guestRoutes(new Set([String(left.id)])),[linked[0]]);
  assert.deepEqual(guestRoutes(new Set([String(right.id)])),[linked[1]]);
  assert.deepEqual(linked.map(points=>points.slice(1).map(({kind})=>kind)),[['move','attack'],['move','attack']]);
  foe.hp=0;
  assert.deepEqual(guestRoutes().map(points=>points.at(-1).kind),['move','move']);
  const tower=game.towers[0];
  assert.ok(redirect(game,1,left.ids[0],tower.x,tower.z));
  assert.deepEqual(guestRoutes().map(points=>points.slice(1).map(({kind})=>kind)),[['tower'],['tower']]);
});

test('a free squad shows the barricade corners chosen by its movement solver',()=>{
  const game=create();
  const squad=sendSquad(game,{hold:true,formation:'free',z:30});
  game.barricades.push({id:++game.serial,team:0,x:0,z:20,halfWidth:1.75,halfDepth:.6,hp:100});
  assert.ok(rallySquads(game,0,[squad.id],0,13));
  for (const ticks of [1,100]) {
    tick(game,ticks);
    const live=snapshot(game).detours[squad.id];
    const [route]=orderTrajectories(game,0);
    assert.ok(live.points.length);
    assert.deepEqual(route[0],live.origin);
    assert.deepEqual(route[1],{...live.points[0],kind:'move'});
    assert.deepEqual(route.at(-1),{x:0,z:13,kind:'move'});
    assert.ok(route.every(({x,z})=>Number.isFinite(x) && Number.isFinite(z)));
  }
});

test('a guest links three mixed squads and a rally on one preserves their offsets and slowest pace',()=>{
  const game=create(), team=1;
  const riders=sendSquad(game,{team,type:'cavalry',formation:'free',x:-9,z:45});
  const archers=sendSquad(game,{team,type:'archer',formation:'line',x:7,z:49});
  const soldiers=sendSquad(game,{team,formation:'block',x:1,z:37});
  const enemy=sendSquad(game,{z:29});
  const squads=[riders,archers,soldiers];
  for (const squad of [...squads,enemy]) station(game,squad);
  tick(game,2);
  const initial=squads.map(({x,z,ids,formation})=>({x,z,ids:[...ids].sort(),formation}));
  const host=hostOrders(team,2);
  const tickHost=count=>{for (let i=0;i<count;i++) stepHostGame(game,.05);};
  const order=(id,action,fields)=>host(game,{id,round:2,action,...fields});
  assert.equal(order(1,'link',{squads:[riders.id,enemy.id]}).ok,false);
  assert.ok(order(2,'link',{squads:squads.map(squad=>squad.id)}).ok);
  assert.equal(new Set(snapshot(game).squads.filter(squad=>squad.team===team).map(squad=>squad.moveGroup)).size,1);
  assert.ok(order(3,'rally',{squads:[riders.id,archers.id],x:-9,z:-25}).ok);
  const limit=troopStats('soldier').speed*.88*.05;
  for (let i=0;i<180;i++) {
    const previous=squads.map(({x,z})=>({x,z}));
    tickHost(1);
    for (const [j,squad] of squads.entries()) {
      assert.ok(Math.hypot(squad.x-previous[j].x,squad.z-previous[j].z)<limit+.005);
      assert.ok(Math.abs((squad.z-riders.z)-(initial[j].z-initial[0].z))<.2);
    }
  }
  tickHost(260);
  assert.ok(Math.hypot(riders.x+9,riders.z+25)<.2);
  for (const [i,squad] of squads.entries()) {
    assert.ok(Math.abs((squad.z-riders.z)-(initial[i].z-initial[0].z))<.2);
    assert.ok(Math.abs((squad.x-riders.x)-(initial[i].x-initial[0].x))<.2);
    assert.deepEqual([...squad.ids].sort(),initial[i].ids);
    assert.equal(squad.formation,initial[i].formation);
  }
  assert.ok(order(4,'unlink',{squads:[riders.id]}).ok);
  assert.ok(order(5,'rally',{squads:[riders.id],x:-9,z:-39}).ok);
  const archerZ=archers.z;
  tickHost(90);
  assert.ok(riders.z<-33);
  assert.equal(archers.z,archerZ);
  assert.equal(archers.moveGroup,soldiers.moveGroup);
});

test('a guest repositions one squad and the edited layout survives a march and combat',()=>{
  const game=create();
  const block=sendSquad(game,{formation:'block',hold:true,count:5,x:-22,z:42});
  const riders=sendSquad(game,{type:'cavalry',formation:'free',hold:true,x:-8,z:42});
  const archers=sendSquad(game,{type:'archer',hold:true,x:12,z:47});
  const squads=[block,riders,archers];
  for (const squad of squads) station(game,squad);
  const host=hostOrders(0,3);
  const tickHost=count=>{for (let i=0;i<count;i++) stepHostGame(game,.05);};
  const order=(id,action,fields)=>host(game,{id,round:3,action,...fields});
  tickHost(2);
  assert.ok(order(1,'link',{squads:squads.map(squad=>squad.id)}).ok);
  const moveGroup=riders.moveGroup;
  const before=[block,archers].map(({x,z})=>({x,z}));
  const move={unit:riders.ids[0],x:-7,z:30,reposition:true};
  assert.equal(order(2,'redirect',{...move,reposition:'true'}).ok,false);
  assert.ok(order(3,'redirect',{...move,waypoints:[{x:0,z:39}]}).ok);
  tickHost(330);
  assert.ok(Math.hypot(riders.x+7,riders.z-30)<.2);
  assert.deepEqual([block,archers].map(({x,z})=>({x,z})),before);
  assert.ok(squads.every(squad=>squad.moveGroup===moveGroup));

  const offsets=squads.map(squad=>({x:squad.x-block.x,z:squad.z-block.z}));
  assert.ok(order(4,'redirect',{unit:block.ids[0],x:-25,z:14}).ok);
  tickHost(550);
  assert.ok(Math.hypot(block.x+25,block.z-14)<.2);
  for (const [i,squad] of squads.entries()) {
    assert.ok(Math.hypot(squad.x-block.x-offsets[i].x,squad.z-block.z-offsets[i].z)<.25);
  }

  const enemy=sendSquad(game,{team:1,hold:true,count:1,x:-27,z:20});
  const [target]=squadUnits(game,enemy);
  Object.assign(target,{hp:1,hit:1000});
  station(game,enemy);
  assert.ok(order(5,'attack',{squads:[block.id],target:target.id}).ok);
  tickHost(1100);
  assert.equal(target.hp,0);
  assert.ok(game.units.every(unit=>unit.order==='waiting'));
  for (const [i,squad] of squads.entries()) {
    assert.ok(Math.hypot(squad.x-block.x-offsets[i].x,squad.z-block.z-offsets[i].z)<.33);
  }
});

test('linked squads keep their offsets after negotiating an obstacle and a waypoint',()=>{
  const game=create();
  const riders=sendSquad(game,{type:'cavalry',formation:'free',x:-7,z:45});
  const infantry=sendSquad(game,{formation:'block',x:7,z:45});
  for (const squad of [riders,infantry]) station(game,squad);
  tick(game,2);
  const initial=infantry.x-riders.x;
  const depth=infantry.z-riders.z;
  game.barricades.push({id:++game.serial,team:0,x:7,z:35,halfWidth:1.75,halfDepth:.6,hp:100});
  assert.ok(executeOrder(game,0,{action:'link',squads:[riders.id,infantry.id]}).ok);
  assert.ok(redirect(game,0,riders.ids[0],-7,13,undefined,undefined,[{x:-7,z:26}]));
  let detour=false, changedLeg=false;
  for (let i=0;i<650;i++) {
    step(game,.05);
    detour ||= Math.abs(infantry.x-7)>.45;
    if (squadUnits(game,riders)[0].rallyZ===13 && !changedLeg) {
      changedLeg=true;
      assert.ok(Math.abs(infantry.z-26-depth)<.2);
    }
  }
  assert.ok(detour && changedLeg);
  assert.ok(Math.abs(infantry.x-riders.x-initial)<.2);
  assert.ok(Math.abs(infantry.z-13-depth)<.2 && Math.abs(riders.z-13)<.2);
});

test('a laterally displaced linked squad regains its spacing and alignment during a march',()=>{
  const game=create();
  const line=sendSquad(game,{x:-8,z:49});
  const block=sendSquad(game,{formation:'block',x:8,z:44});
  const spacing=block.x-line.x, depth=block.z-line.z;
  for (const squad of [line,block]) station(game,squad);
  assert.ok(linkSquads(game,0,[line.id,block.id]));
  assert.ok(rallySquads(game,0,[line.id],-8,3));
  tick(game,20);
  // Reproduce the side displacement left by a detour, after both squads started moving.
  block.x+=4;
  for (const unit of squadUnits(game,block)) unit.x+=4;
  const before=line.z;
  tick(game,220);
  assert.ok(Math.abs(block.x-line.x-spacing)<.35,`Lateral gap: ${block.x-line.x-spacing}; lead z: ${line.z}`);
  assert.ok(Math.abs(block.z-line.z-depth)<.35,`Longitudinal gap: ${block.z-line.z-depth}`);
  assert.ok(line.z<before-3 && line.z>15);
  assert.equal(line.formation,'line');
  assert.equal(block.formation,'block');
  tick(game,500);
  assert.ok(squadUnits(game,line).every(unit=>unit.order==='waiting'));
  const heading=line.angle;
  assert.ok(rallySquads(game,0,[line.id],4,3));
  tick(game,250);
  assert.ok(Math.abs(line.x-4)<.2);
  assert.equal(line.angle,heading);
  assert.ok(Math.abs(block.x-line.x-spacing)<.2);
  assert.ok(Math.abs(block.z-line.z-depth)<.2);
});

test('a guest order engages both battalions, spreads attackers and reforms the survivors',()=>{
  const game=create();
  const block=sendSquad(game,{formation:'block',hold:true,count:9,x:-13,z:23});
  const riders=sendSquad(game,{type:'cavalry',formation:'free',hold:true,x:13,z:28});
  const enemyBlock=sendSquad(game,{team:1,formation:'block',hold:true,count:5,x:-9,z:22});
  const enemyArchers=sendSquad(game,{team:1,type:'archer',hold:true,count:3,x:7,z:23});
  for (const squad of [block,riders,enemyBlock,enemyArchers]) station(game,squad);
  for (let i=0;i<2;i++) stepHostGame(game,.05);
  const spacing=riders.x-block.x, depth=riders.z-block.z;
  const infantry=squadUnits(game,enemyBlock), archers=squadUnits(game,enemyArchers);
  for (const unit of [...infantry,...archers]) Object.assign(unit,{hp:130,hit:1000});
  const host=hostOrders(0,2);
  assert.ok(host(game,{id:1,round:2,action:'link',squads:[block.id,riders.id]}).ok);
  assert.ok(executeOrder(game,1,{action:'link',squads:[enemyBlock.id,enemyArchers.id]}).ok);
  assert.ok(host(game,{id:2,round:2,action:'attack',squads:[block.id],target:infantry[0].id}).ok);
  for (let i=0;i<100;i++) stepHostGame(game,.05);
  assert.ok(block.z<18);
  assert.ok(Math.abs(riders.z-block.z-depth)<.25);
  assert.ok(Math.abs(riders.x-block.x-spacing)<.25);

  for (let i=0;i<800 && (!infantry.some(unit=>unit.hp<130) || !archers.some(unit=>unit.hp<130));i++) {
    stepHostGame(game,.05);
  }
  assert.ok(infantry.some(unit=>unit.hp<130) && archers.some(unit=>unit.hp<130));
  assert.ok(infantry.some(unit=>unit.hp>0) && archers.some(unit=>unit.hp>0));
  assert.ok(maximumRankError(game,block)<rankStep(troopStats('soldier').radius));
  for (const unit of infantry) unit.hp=Math.min(unit.hp,1);
  for (let i=0;i<500 && infantry.some(unit=>unit.hp>0);i++) stepHostGame(game,.05);
  assert.ok(infantry.every(unit=>unit.hp===0));
  const previous=archers.reduce((sum,unit)=>sum+unit.hp,0);
  for (let i=0;i<60;i++) stepHostGame(game,.05);
  assert.ok(archers.reduce((sum,unit)=>sum+unit.hp,0)<previous);
  squadUnits(game,block)[0].hp=0;
  stepHostGame(game,.05);
  for (const unit of archers) unit.hp=Math.min(unit.hp,1);
  for (let i=0;i<900;i++) stepHostGame(game,.05);
  assert.ok(archers.every(unit=>unit.hp===0));
  assert.ok(game.units.every(unit=>unit.order==='waiting'));
  assert.deepEqual([block.formation,riders.formation],['block','free']);
  assert.deepEqual(block.slots,formationSlots('block',8,troopStats('soldier').radius,0));
  assert.ok(Math.abs(riders.x-block.x-spacing)<.25);
  assert.ok(Math.abs(riders.z-block.z-depth)<.25);
  assert.ok(maximumRankError(game,block)<=.06);
});

test('a linked drag route resumes for the whole battalion after an attack checkpoint',()=>{
  const game=create();
  const a=sendSquad(game,{formation:'block',hold:true,count:5,x:-18,z:35});
  const b=sendSquad(game,{type:'cavalry',formation:'free',hold:true,x:-8,z:35});
  const enemy=sendSquad(game,{team:1,hold:true,count:1,x:-19,z:22});
  const [target]=squadUnits(game,enemy);
  target.hp=1;
  target.hit=1000;
  for (const squad of [a,b,enemy]) station(game,squad);
  tick(game,2);
  const spacing=b.x-a.x, depth=b.z-a.z;
  assert.ok(linkSquads(game,0,[a.id,b.id]));
  assert.ok(redirect(game,0,a.ids[0],-18,-34,a.id,undefined,[
    {x:-18,z:20},{x:target.x,z:target.z,target:String(enemy.id)}
  ]));
  tick(game,90);
  assert.ok(Math.abs(b.z-a.z-depth)<.25 && a.z<32);
  assert.equal(target.hp,1);
  tick(game,1300);
  assert.equal(target.hp,0);
  assert.ok(Math.hypot(a.x+18,a.z+34)<.2);
  assert.ok(Math.hypot(b.x-a.x-spacing,b.z-a.z-depth)<.25);
});

test('a new rally cancels the battalion assault for every member',()=>{
  const game=create();
  const a=sendSquad(game,{formation:'block',hold:true,count:5,x:-25,z:31});
  const b=sendSquad(game,{type:'cavalry',formation:'free',hold:true,x:-15,z:31});
  const enemy=sendSquad(game,{team:1,hold:true,count:1,x:-25,z:24});
  const [target]=squadUnits(game,enemy);
  for (const squad of [a,b,enemy]) station(game,squad);
  assert.ok(linkSquads(game,0,[a.id,b.id]));
  assert.ok(attackSquads(game,0,[a.id],target.id));
  tick(game,80);
  assert.ok(a.z<30 && b.z<30);
  assert.ok(rallySquads(game,0,[b.id],-14,38));
  tick(game,320);
  assert.ok(Math.hypot(b.x+14,b.z-38)<.2 && a.z>37);
  assert.equal(target.hp,troopStats('soldier').hp);
  assert.ok([...squadUnits(game,a),...squadUnits(game,b)].every(unit=>unit.order==='waiting'));
});

test('Merge joins selected compatible squads in a battalion and leaves its other squad intact',()=>{
  const game=create();
  const a=sendSquad(game,{x:-3,z:33,count:5,hold:true});
  const b=sendSquad(game,{x:3,z:33,count:5,hold:true});
  const cavalry=sendSquad(game,{x:10,z:36,type:'cavalry',hold:true});
  const order=(action,squads)=>executeOrder(game,0,{action,squads});
  assert.ok(order('link',[a.id,b.id,cavalry.id]).ok);
  assert.equal(order('merge',[a.id,cavalry.id]).ok,false);
  const fused=order('merge',[a.id,b.id]);
  assert.ok(fused.ok);
  for (let i=0;i<240;i++) stepHostGame(game,.05);
  assert.equal(game.squads.length,2);
  const infantry=game.squads.find(squad=>squad.type==='soldier');
  assert.equal(infantry.ids.length,10);
  assert.equal(cavalry.ids.length,5);
  assert.equal(infantry.moveGroup,cavalry.moveGroup);
});

test('a guest widens a Line from three ranks to two and keeps it through orders',()=>{
  const game=create(), team=0;
  const squad=sendSquad(game,{x:-20,z:38,hold:true,count:20});
  station(game,squad);
  const host=hostOrders(team,2);
  const order=(id,action,fields)=>host(game,{id,round:2,action,squad:squad.id,...fields});
  const advance=count=>{for (let i=0;i<count;i++) stepHostGame(game,.05);};
  advance(45);
  assert.equal(new Set(squad.slots.map(([,z])=>z)).size,3);
  const narrow=previewFormationResize(snapshot(game),team,squad.id,-80,0);
  assert.equal(narrow.columns,7);
  assert.equal(narrow.rows,3);
  const deep=previewFormationResize(snapshot(game),team,squad.id,0,80);
  assert.equal(deep.rows,3);
  assert.ok(deep.columns>=2*deep.rows);
  assert.equal(order(7,'resize',{columns:6}).ok,false);
  const preview=previewFormationResize(snapshot(game),team,squad.id,rankStep(troopStats('soldier').radius),0);
  assert.ok(preview.changed && preview.ok);
  assert.equal(preview.positions.length,20);
  assert.equal(preview.rows,2);
  assert.equal(order(1,'resize',{columns:21}).ok,false);
  assert.equal(hostOrders(1,2)(game,{id:1,round:2,action:'resize',squad:squad.id,columns:preview.columns}).ok,false);
  const {x,z}=preview.positions[0];
  game.barricades.push({id:++game.serial,team,x,z,halfWidth:.3,halfDepth:.3,hp:100});
  assert.equal(previewFormationResize(game,team,squad.id,rankStep(troopStats('soldier').radius),0).ok,false);
  assert.equal(order(8,'resize',{columns:preview.columns}).ok,false);
  game.barricades=[];
  assert.ok(order(2,'resize',{columns:preview.columns}).ok);
  advance(160);
  assert.ok(maximumRankError(game,squad)<=.06 && squad.cohesive);
  assert.ok(snapshot(game).units.every(unit=>unit.heading===Math.PI));
  assert.ok(order(3,'turn',{heading:Math.PI/2}).ok);
  advance(210);
  assert.equal(new Set(squad.slots.map(([,z])=>z)).size,2);
  assert.ok(order(4,'rally',{squads:[squad.id],x:-16,z:27}).ok);
  advance(240);
  assert.equal(new Set(squad.slots.map(([,z])=>z)).size,2);
  assert.ok(order(5,'reform',{formation:'block'}).ok);
  advance(210);
  assert.ok(order(6,'reform',{formation:'line'}).ok);
  advance(210);
  assert.equal(new Set(squad.slots.map(([,z])=>z)).size,2);
  assert.equal(squad.formationWidths.line,preview.columns);
});

test('Line uses the narrowest legal front for every supported squad size',()=>{
  assert.equal(formationColumns('line',1,1),1);
  for (let count=2;count<=100;count++) {
    const columns=formationColumns('line',count,1);
    assert.ok(columns>=2*Math.ceil(count/columns));
    assert.ok(columns-1<2*Math.ceil(count/(columns-1)));
  }
});

test('Free refuses resize and ignores legacy sizing on reformation',()=>{
  const game=create(), team=1;
  const squad=sendSquad(game,{team,formation:'free',hold:true,count:12,x:24,z:40});
  station(game,squad);
  tick(game,45);
  squad.formationWidths={free:6};
  assert.equal(previewFormationResize(snapshot(game),team,squad.id,6,0),null);
  assert.equal(resizeSquad(game,team,squad.id,5).ok,false);
  assert.equal(squad.slots,undefined);
  assert.ok(reform(game,team,squad.id,'line').ok);
  tick(game,220);
  assert.ok(reform(game,team,squad.id,'free').ok);
  assert.equal(squad.slots,undefined);
  assert.equal(squad.reforming,false);
  assert.equal(squad.formation,'free');
});

function maximumRankError(game,squad) {
  const cos=Math.cos(squad.angle??0), sin=Math.sin(squad.angle??0);
  return Math.max(...squad.ids.map((id,i)=>{
    const unit=game.units.find(unit=>unit.id===id), [x,z]=squad.slots[i];
    return Math.hypot(unit.x-squad.x-x*cos-z*sin,unit.z-squad.z-z*cos+x*sin);
  }));
}

test('Column and Loose keep their distinct layouts during Link and Merge',()=>{
  const game=create();
  stock(game,0,'soldier',8);
  assert.equal(previewDeploy(game,0,0,32,'soldier','column').ok,false);
  assert.equal(previewDeploy(game,0,0,32,'soldier','shield-wall').ok,false);
  const cavalry=sendSquad(game,{type:'cavalry',formation:'column',hold:true,count:8,x:-12,z:36});
  const archers=sendSquad(game,{type:'archer',formation:'loose',hold:true,count:9,x:11,z:38});
  for (const squad of [cavalry,archers]) station(game,squad);
  assert.ok(new Set(cavalry.slots.map(([,z])=>z)).size>new Set(cavalry.slots.map(([x])=>x)).size);
  assert.equal(archers.slots,undefined);
  const initial=squadUnits(game,archers);
  const gaps=initial.flatMap((unit,i)=>initial.slice(i+1).map(other=>Math.hypot(unit.x-other.x,unit.z-other.z)));
  assert.ok(Math.min(...gaps)>freeSpacing(troopStats('archer').radius));
  assert.equal(previewDeploy(game,0,0,32,'archer','column').ok,false);
  assert.equal(previewDeploy(game,0,0,32,'cavalry','loose').ok,false);
  assert.equal(reform(game,0,cavalry.id,'loose').ok,false);
  assert.equal(reform(game,0,archers.id,'column').ok,false);
  tick(game,45);
  const column=previewFormationResize(game,0,cavalry.id,-3,0);
  assert.ok(column.ok && column.changed && column.rows>column.columns);
  assert.ok(resizeSquad(game,0,cavalry.id,column.columns).ok);
  const loose=previewFormationResize(game,0,archers.id,2,0);
  assert.ok(loose.ok && loose.changed);
  assert.ok(resizeSquad(game,0,archers.id,loose.columns).ok);
  assert.deepEqual(archers.slots.map(([x,z])=>({x:archers.x+x,z:archers.z+z})),loose.positions);
  tick(game,220);
  assert.ok(turnSquad(game,0,archers.id,Math.PI/2).ok);
  tick(game,220);
  assert.ok(linkSquads(game,0,[archers.id,cavalry.id]));
  const offset={x:archers.x-cavalry.x,z:archers.z-cavalry.z};
  assert.ok(rallySquads(game,0,[cavalry.id],-12,27));
  tick(game,400);
  assert.ok(Math.abs(cavalry.z-27)<.2);
  assert.ok(Math.hypot(archers.x-cavalry.x-offset.x,archers.z-cavalry.z-offset.z)<.25);
  assert.equal(archers.slots,undefined);
  assert.ok(maximumRankError(game,cavalry)<=.06);
  const reserve=sendSquad(game,{type:'archer',formation:'free',count:3,x:17,z:30});
  station(game,reserve);
  assert.ok(mergeSelectedSquads(game,0,[archers.id,reserve.id]).ok);
  tick(game,300);
  const merged=game.squads.find(squad=>squad.type==='archer');
  assert.equal(merged.ids.length,12);
  assert.equal(merged.formation,'loose');
  assert.equal(merged.formationWidths.loose,loose.columns);
  assert.equal(merged.moveGroup,cavalry.moveGroup);
});

test('Loose archer groups settle after marching and keep exchanged positions at rest',()=>{
  const game=create(), archers=sendSquad(game,{type:'archer',formation:'loose',hold:true,count:12,x:24,z:37});
  const units=squadUnits(game,archers);
  tick(game,45);
  const preview=previewFormationResize(game,0,archers.id,3,0);
  assert.ok(preview.changed && resizeSquad(game,0,archers.id,preview.columns).ok);
  tick(game,260);
  assert.ok(redirect(game,0,archers.ids[0],26,25,archers.id,undefined,[{x:24,z:33}]));
  tick(game,520);
  assert.equal(archers.slots,undefined);
  assert.ok(units.every(unit=>unit.order==='waiting'));
  assert.ok(Math.hypot(archers.x-26,archers.z-25)<.3);
  const positions=units.map(({x,z})=>({x,z}));
  Object.assign(units[0],positions[1]);
  Object.assign(units[1],positions[0]);
  tick(game,200);
  assert.ok(Math.hypot(units[0].x-positions[1].x,units[0].z-positions[1].z)<.4);
  assert.ok(Math.hypot(units[1].x-positions[0].x,units[1].z-positions[0].z)<.4);
  const settled=units.map(({x,z})=>({x,z}));
  tick(game,100);
  assert.deepEqual(units.map(({x,z})=>({x,z})),settled);
});

test('Shield Wall orders use living composition and keep a separate front after Merge, resize, turn and march',()=>{
  const game=create(), team=0;
  const soldiers=sendSquad(game,{formation:'line',x:-18,z:33,count:5,hold:true,level:3});
  station(game,soldiers);
  assert.equal(reform(game,team,soldiers.id,'shield-wall').ok,false);
  game.villages[team].soldier.specialization='shieldbearer';
  assert.equal(previewDeploy(game,team,-25,38,'soldier','shield-wall',true,{engineer:true}).ok,false);
  const shields=sendSquad(game,{formation:'shield-wall',x:-16,z:36,count:8,hold:true,level:3});
  station(game,shields);
  tick(game,45);
  assert.ok(mergeSelectedSquads(game,team,[shields.id,soldiers.id]).ok);
  tick(game,440);
  const wall=game.squads[0];
  assert.equal(game.squads.length,1);
  assert.equal(wall.formation,'shield-wall');
  assert.equal(wall.ids.length,13);

  function checkFront() {
    const units=squadUnits(game,wall);
    const dx=Math.sin(Math.PI+(wall.angle??0)), dz=Math.cos(Math.PI+(wall.angle??0));
    const distance=unit=>(unit.x-wall.x)*dx+(unit.z-wall.z)*dz;
    const front=units.filter(unit=>unit.role==='shieldbearer').map(distance);
    const back=units.filter(unit=>unit.role!=='shieldbearer').map(distance);
    assert.ok(Math.max(...front)-Math.max(...back)>.8);
    assert.ok(Math.min(...front)>=Math.max(...back)-.12,JSON.stringify({front,back,reforming:wall.reforming,error:maximumRankError(game,wall)}));
    assert.ok(maximumRankError(game,wall)<=.06,JSON.stringify({front,back,reforming:wall.reforming,error:maximumRankError(game,wall)}));
  }
  checkFront();
  const preview=previewFormationResize(snapshot(game),team,wall.id,-2,0);
  assert.ok(preview.changed && preview.ok);
  assert.ok(resizeSquad(game,team,wall.id,preview.columns).ok);
  assert.deepEqual(wall.slots.map(([x,z])=>({x:wall.x+x,z:wall.z+z})),preview.positions);
  tick(game,220);
  checkFront();
  const firstRank=wall.slots[0][1], secondRank=wall.slots[preview.columns][1];
  const byId=new Map(squadUnits(game,wall).map(unit=>[unit.id,unit]));
  const rolesAt=rank=>wall.slots.flatMap(([,z],i)=>z===rank ? [byId.get(wall.ids[i]).role] : []);
  assert.ok(rolesAt(firstRank).every(role=>role==='shieldbearer'));
  assert.equal(rolesAt(secondRank).length,preview.columns);
  assert.ok(rolesAt(secondRank).includes('shieldbearer') && rolesAt(secondRank).includes(undefined));
  assert.ok(turnSquad(game,team,wall.id,-Math.PI/2).ok);
  tick(game,440);
  checkFront();
  const cavalry=sendSquad(game,{team,type:'cavalry',formation:'column',hold:true,x:-2,z:39});
  station(game,cavalry);
  const offset={x:cavalry.x-wall.x,z:cavalry.z-wall.z};
  assert.ok(linkSquads(game,team,[wall.id,cavalry.id]));
  assert.ok(rallySquads(game,team,[wall.id],-26,21));
  tick(game,300);
  assert.ok(Math.hypot(wall.x+26,wall.z-21)<.2);
  assert.ok(Math.hypot(cavalry.x-wall.x-offset.x,cavalry.z-wall.z-offset.z)<.25);
  checkFront();
  for (const unit of squadUnits(game,wall)) if (unit.role==='shieldbearer') unit.hp=0;
  tick(game,1);
  assert.equal(wall.formation,'free');
  assert.equal(wall.slots,undefined);
  assert.equal(reform(game,team,wall.id,'shield-wall').ok,false);
});

function wallReliefFixture(count=8,columns=5) {
  const game=create();
  game.villages[0].soldier.specialization='shieldbearer';
  const wall=sendSquad(game,{formation:'shield-wall',z:33,count,hold:true,level:3});
  tick(game,50);
  if (wall.slots.filter(([,z])=>z<0).length!==columns) assert.ok(resizeSquad(game,0,wall.id,columns).ok);
  tick(game,220);
  assert.ok(maximumRankError(game,wall)<=.06 && !wall.reforming);
  const ranks=wall.slots.map((slot,i)=>({
    slot,unit:game.units.find(unit=>unit.id===wall.ids[i]),
    x:wall.x+slot[0],z:wall.z+slot[1]
  }));
  assert.equal(ranks.filter(rank=>rank.z<wall.z).length,columns);
  return {game,wall,ranks};
}

function wallOccupant(wall,rank) {
  const index=wall.slots.findIndex(([x,z])=>x===rank.slot[0] && z===rank.slot[1]);
  return wall.ids[index];
}

function keepWallUnderFire(game,wall,target) {
  game.arrows.push({target:target.id,team:1,end:game.time,damage:.01,toX:target.x,toZ:target.z});
  tick(game,1);
  assert.ok(wall.engaged);
}

function stationaryWallRanks(wall,ranks) {
  for (const rank of ranks) {
    assert.equal(wallOccupant(wall,rank),rank.unit.id,'An unaffected rank changed its occupant');
    assert.ok(Math.hypot(rank.unit.x-rank.x,rank.unit.z-rank.z)<=.061,'An unaffected rank moved');
  }
}

function awaitWallRelief(game,wall,breach,reserves,unaffected) {
  let openSteps=0;
  for (let i=0;i<100;i++) {
    keepWallUnderFire(game,wall,unaffected[0].unit);
    stationaryWallRanks(wall,unaffected);
    assert.ok(reserves.filter(rank=>Math.hypot(rank.unit.x-rank.x,rank.unit.z-rank.z)>.061).length<=1);
    const occupant=wallOccupant(wall,breach);
    if (occupant!==undefined) {
      const reserve=reserves.find(rank=>rank.unit.id===occupant);
      assert.ok(reserve,'A nearby rear guard must fill the gap');
      assert.ok(Math.hypot(reserve.unit.x-breach.x,reserve.unit.z-breach.z)<=.061);
      assert.equal(wallOccupant(wall,reserve),undefined);
      stationaryWallRanks(wall,reserves.filter(rank=>rank!==reserve));
      assert.ok(openSteps>1,'The replacement must physically travel to the breach');
      return;
    }
    openSteps++;
  }
  assert.fail('The available local reserve did not reach the breach');
}

for (const [formation,columns,rows] of [['line',6,3],['shield-wall',6,3],['block',4,5]]) {
  test(`a ${formation} on Hold passes a vacancy down all ${rows} ranks and can relieve the same file again`,()=>{
    const game=create();
    if (formation==='shield-wall') game.villages[0].soldier.specialization='shieldbearer';
    const squad=sendSquad(game,{formation,z:33,count:columns*rows,hold:true,level:3});
    tick(game,50);
    if (formation!=='block') assert.ok(resizeSquad(game,0,squad.id,columns).ok);
    tick(game,220);
    const ranks=squad.slots.map((slot,i)=>({
      slot,unit:game.units.find(unit=>unit.id===squad.ids[i]),x:squad.x+slot[0],z:squad.z+slot[1]
    }));
    const file=ranks.filter(rank=>rank.x===ranks[Math.floor(columns/2)].x).sort((a,b)=>a.z-b.z);
    const others=ranks.filter(rank=>!file.includes(rank));
    assert.equal(file.length,rows);
    for (let loss=0;loss<2;loss++) {
      file[loss].unit.hp=0;
      const finished=[];
      for (let i=0;i<rows-loss-1;i++) {
        const source={...file[i+1],unit:file[i+1+loss].unit};
        const waiting=file.slice(i+2+loss).map(({unit},j)=>({...file[i+2+j],unit}));
        awaitWallRelief(game,squad,file[i],[source],[...others,...finished,...waiting]);
        finished.push({...file[i],unit:source.unit});
      }
      assert.equal(wallOccupant(squad,file.at(-1)),undefined);
      if (loss) {
        const last=file.at(-1), spacing=rankStep(troopStats('soldier').radius);
        const neighbours=others.filter(r=>r.z===last.z && Math.abs(r.x-last.x)<=spacing+1e-8);
        assert.equal(neighbours.length,2);
        awaitWallRelief(game,squad,file.at(-2),neighbours,[...others.filter(r=>!neighbours.includes(r)),...finished]);
      }
    }
  });
}

test('two losses down the same file let the last guard advance before a diagonal can cut across him',()=>{
  const {game,wall,ranks}=wallReliefFixture(18,6);
  const [front,middle,back]=[2,8,14].map(i=>ranks[i]);
  const unaffected=ranks.filter(r=>![front,middle,back,ranks[13],ranks[15]].includes(r));
  front.unit.hp=middle.unit.hp=0;
  awaitWallRelief(game,wall,middle,[back],[...unaffected,ranks[13],ranks[15]]);
  awaitWallRelief(game,wall,front,[{...middle,unit:back.unit}],[...unaffected,ranks[13],ranks[15]]);
  awaitWallRelief(game,wall,middle,[ranks[13],ranks[15]],[...unaffected,{...front,unit:back.unit}]);
});

test('a middle-rank casualty draws only the guard behind it, leaving the front in place',()=>{
  const {game,wall,ranks}=wallReliefFixture(18,6);
  const [middle,back]=[8,14].map(i=>ranks[i]);
  middle.unit.hp=0;
  awaitWallRelief(game,wall,middle,[back],ranks.filter(r=>r!==middle && r!==back));
});

test('the last rank waits when a barrier blocks the second leg of a relief',()=>{
  const {game,wall,ranks}=wallReliefFixture(18,6);
  const [front,middle,back]=[2,8,14].map(i=>ranks[i]);
  const unaffected=ranks.filter(r=>![front,middle,back].includes(r));
  front.unit.hp=0;
  awaitWallRelief(game,wall,front,[middle],[...unaffected,back]);
  unaffected.push({...front,unit:middle.unit});
  game.barricades.push({id:++game.serial,team:0,x:middle.x,z:middle.z,halfWidth:.1,halfDepth:.1,hp:100});
  for (let i=0;i<30;i++) {
    keepWallUnderFire(game,wall,unaffected[0].unit);
    stationaryWallRanks(wall,[...unaffected,back]);
    assert.equal(wallOccupant(wall,middle),undefined);
  }
  game.barricades=[];
  awaitWallRelief(game,wall,middle,[back],unaffected);
});

test('Hold fills a front gap from its own file, then the adjacent file, until the local reserve runs out',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const [left,nearLeft,breach,nearRight,right,leftRear,centerRear,rightRear]=ranks;
  assert.equal(breach.x,centerRear.x);
  breach.unit.hp=0;
  awaitWallRelief(game,wall,breach,[centerRear],[left,nearLeft,nearRight,right,leftRear,rightRear]);
  // The new occupant and one neighbour are lost during the fire. The other
  // diagonal remains reachable through the centre file.
  centerRear.unit.hp=0;
  leftRear.unit.hp=0;
  awaitWallRelief(game,wall,breach,[rightRear],[left,nearLeft,nearRight,right]);
  rightRear.unit.hp=0;
  for (let i=0;i<100;i++) {
    keepWallUnderFire(game,wall,left.unit);
    assert.equal(wallOccupant(wall,breach),undefined);
    stationaryWallRanks(wall,[left,nearLeft,nearRight,right]);
  }
});

for (const duringRelief of [false,true]) {
  test(`a Wall on Hold fills a central breach from a neighbouring file after losing the centre reserve ${duringRelief ? 'in transit' : 'in the initial loss'}`,()=>{
    const {game,wall,ranks}=wallReliefFixture();
    const [left,nearLeft,breach,nearRight,right,leftRear,centerRear,rightRear]=ranks;
    breach.unit.hp=0;
    if (duringRelief) {
      for (let i=0;i<10 && Math.hypot(centerRear.unit.x-centerRear.x,centerRear.unit.z-centerRear.z)<.07;i++) {
        keepWallUnderFire(game,wall,left.unit);
      }
      assert.ok(Math.hypot(centerRear.unit.x-centerRear.x,centerRear.unit.z-centerRear.z)>.06);
      assert.equal(wallOccupant(wall,breach),undefined);
    }
    centerRear.unit.hp=0;
    leftRear.unit.hp=0;
    awaitWallRelief(game,wall,breach,[rightRear],[left,nearLeft,nearRight,right]);
    assert.equal(wallOccupant(wall,centerRear),undefined);
  });
}

test('a Wall with a half-file offset in its rear rank can relieve its front without disturbing the shoulders',()=>{
  const {game,wall,ranks}=wallReliefFixture(7,4);
  const [left,breach,nearRight,right,firstReserve,secondReserve,farRear]=ranks;
  assert.ok(Math.abs(Math.abs(firstReserve.x-breach.x)-rankStep(troopStats('soldier').radius)/2)<1e-8);
  assert.ok(Math.abs(Math.abs(secondReserve.x-breach.x)-rankStep(troopStats('soldier').radius)/2)<1e-8);
  breach.unit.hp=0;
  awaitWallRelief(game,wall,breach,[firstReserve,secondReserve],[left,nearRight,right,farRear]);
});

test('two front breaches on Hold can consume only one remaining reserve, without shifting the other files',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const [left,first,center,second,right,leftRear,reserve,rightRear]=ranks;
  for (const rank of [first,second,leftRear,rightRear]) rank.unit.hp=0;
  let openSteps=0, filled=undefined;
  for (let i=0;i<160;i++) {
    keepWallUnderFire(game,wall,left.unit);
    assert.equal(wall.ids.length,4);
    stationaryWallRanks(wall,[left,center,right]);
    const occupants=[first,second].filter(rank=>wallOccupant(wall,rank)!==undefined);
    assert.ok(occupants.length<=1);
    if (occupants.length) {
      const [rank]=occupants;
      assert.equal(wallOccupant(wall,rank),reserve.unit.id);
      assert.ok(Math.hypot(reserve.unit.x-rank.x,reserve.unit.z-rank.z)<=.061);
      assert.equal(wallOccupant(wall,reserve),undefined);
      assert.ok(openSteps>1);
      filled??=rank;
      assert.equal(filled,rank);
    } else {
      assert.equal(filled,undefined,'An occupied breach reopened without a casualty');
      openSteps++;
    }
  }
  assert.ok(filled,'The one available reserve must reinforce one of the two breaches');
});

for (const obstacle of ['barricade','barrier','enemy']) {
  const description=obstacle==='enemy' ? 'an enemy in a Wall breach'
    : obstacle==='barrier' ? 'a barrier between two Wall ranks' : 'a barricade in a Wall breach';
  test(`${description} prevents relief until the route clears`,()=>{
    const {game,wall,ranks}=wallReliefFixture();
    const [left,nearLeft,breach,nearRight,right,leftRear,centerRear,rightRear]=ranks;
    breach.unit.hp=0;
    keepWallUnderFire(game,wall,left.unit);
    let blocker;
    if (obstacle!=='enemy') {
      blocker=obstacle==='barrier'
        ? {id:++game.serial,team:0,x:breach.x,z:wall.z,halfWidth:8,halfDepth:.03,hp:100}
        : {id:++game.serial,team:0,x:breach.x,z:breach.z,halfWidth:.15,halfDepth:.15,hp:100};
      game.barricades.push(blocker);
    } else {
      blocker=enemyArcher(game,1,breach.x,breach.z);
      blocker.hp=1000;
    }
    for (let i=0;i<80;i++) {
      keepWallUnderFire(game,wall,left.unit);
      assert.equal(wallOccupant(wall,breach),undefined);
      assert.ok(Math.hypot(centerRear.unit.x-breach.x,centerRear.unit.z-breach.z)>.061);
      stationaryWallRanks(wall,[left,nearLeft,nearRight,right,leftRear,rightRear]);
    }
    if (obstacle!=='enemy') game.barricades=[];
    else blocker.hp=0;
    awaitWallRelief(game,wall,breach,[centerRear],[left,nearLeft,nearRight,right,leftRear,rightRear]);
  });
}

test('a Wall reserve already in melee keeps its own place until that contact ends',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const [left,nearLeft,breach,nearRight,right,leftRear,centerRear,rightRear]=ranks;
  const foe=enemyArcher(game,1,centerRear.x,centerRear.z+1.01);
  foe.hp=1000;
  for (const rank of [breach,leftRear,rightRear]) rank.unit.hp=0;
  for (let i=0;i<80;i++) {
    keepWallUnderFire(game,wall,left.unit);
    assert.equal(wallOccupant(wall,breach),undefined);
    stationaryWallRanks(wall,[left,nearLeft,nearRight,right,centerRear]);
  }
  assert.ok(foe.hp<1000,'The reserve continued to fight the enemy at its own position');
  foe.hp=0;
  awaitWallRelief(game,wall,breach,[centerRear],[left,nearLeft,nearRight,right]);
});

test('a reserve leaving melee can take over from a neighbour still blocked in its own rank',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const [left,nearLeft,breach,nearRight,right,leftRear,centerRear,rightRear]=ranks;
  const foe=enemyArcher(game,1,centerRear.x,centerRear.z+1.08);
  breach.unit.hp=0;
  tick(game,20);
  assert.ok(foe.hp<100);
  assert.equal(wallOccupant(wall,breach),undefined);
  stationaryWallRanks(wall,[leftRear,centerRear,rightRear]);
  foe.hp=0;
  awaitWallRelief(game,wall,breach,[centerRear],[left,nearLeft,nearRight,right,leftRear,rightRear]);
});

for (const side of [-1,1]) test('two simultaneous losses give the only available neighbour to the constrained file, side '+side,()=>{
  const {game,wall,ranks}=wallReliefFixture(18,9);
  const lost=[4,4+2*side,13,13+2*side,13+3*side];
  for (const index of lost) ranks[index].unit.hp=0;
  tick(game,60);
  for (const [gap,reserve] of [[4,13-side],[4+2*side,13+side]]) {
    const target=ranks[gap], {unit}=ranks[reserve];
    assert.equal(wallOccupant(wall,target),unit.id);
    assert.ok(Math.hypot(unit.x-target.x,unit.z-target.z)<=.061);
  }
  stationaryWallRanks(wall,ranks.filter((_,i)=>!lost.includes(i) && Math.abs(i-13)!==1));
});

test('a Wall guard displaced from its place on Hold keeps its assignment while still alive',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const delayed=ranks[2], unaffected=ranks.filter(rank=>rank!==delayed);
  delayed.unit.z-=1.3;
  for (let i=0;i<80;i++) {
    keepWallUnderFire(game,wall,unaffected[0].unit);
    assert.equal(wall.ids.length,ranks.length);
    assert.equal(wallOccupant(wall,delayed),delayed.unit.id);
    stationaryWallRanks(wall,unaffected);
  }
});

test('a new rally frees a Wall reserve before it has completed its relief',()=>{
  const {game,wall,ranks}=wallReliefFixture();
  const [left,,breach,,,,reserve]=ranks;
  breach.unit.hp=0;
  keepWallUnderFire(game,wall,left.unit);
  for (let i=0;i<10 && Math.hypot(reserve.unit.x-reserve.x,reserve.unit.z-reserve.z)<.07;i++) {
    keepWallUnderFire(game,wall,left.unit);
  }
  assert.ok(Math.hypot(reserve.unit.x-reserve.x,reserve.unit.z-reserve.z)>.06);
  assert.equal(wallOccupant(wall,breach),undefined);
  assert.ok(rallySquads(game,0,[wall.id],0,22));
  tick(game,400);
  assert.ok(Math.abs(wall.z-22)<.12 && maximumRankError(game,wall)<=.06);
  assert.equal(wall.ids.length,7);
  assert.ok(squadUnits(game,wall).every(unit=>unit.order==='waiting'));
});

for (const team of [0,1]) {
  test(`a merged Shield Wall of 44 reforms with the shields coming from the rear (team ${team})`,()=>{
    const game=create();
    const rear=sendSquad(game,{team,formation:'free',x:-40,z:29,count:22,hold:true,level:3});
    game.villages[team].soldier.specialization='shieldbearer';
    const shields=sendSquad(game,{team,formation:'free',x:-35,z:34,count:22,hold:true,level:3});
    tick(game,45);
    assert.ok(reform(game,team,shields.id,'shield-wall').ok);
    tick(game,300);
    assert.ok(mergeSelectedSquads(game,team,[rear.id,shields.id]).ok);
    tick(game,50);
    const wall=game.squads[0];
    assert.equal(wall.ids.length,44);
    assert.ok(reform(game,team,wall.id,'shield-wall').ok);
    tick(game,900);
    assert.equal(wall.reforming,false);
    assert.ok(maximumRankError(game,wall)<=.06);
    const units=squadUnits(game,wall), front=team ? -1 : 1;
    const farthestShield=Math.max(...units.filter(unit=>unit.role==='shieldbearer').map(unit=>unit.z*front));
    const closestSoldier=Math.min(...units.filter(unit=>unit.role!=='shieldbearer').map(unit=>unit.z*front));
    assert.ok(closestSoldier-farthestShield>=-.06);
    const expanded=previewFormationResize(game,team,wall.id,60,0);
    assert.equal(expanded.columns,22);
    assert.equal(expanded.rows,2);
    assert.equal(resizeSquad(game,team,wall.id,23).ok,false);
    assert.ok(resizeSquad(game,team,wall.id,expanded.columns).ok);
    tick(game,900);
    assert.equal(wall.reforming,false);
    const beforeTurn={x:wall.x,z:wall.z};
    assert.ok(turnSquad(game,team,wall.id,Math.PI/2).ok);
    const angle=Math.PI/2-(team ? 0 : Math.PI);
    assert.equal(wall.angle,angle,'the new ranks face the requested direction immediately');
    assert.ok(wall.reforming);
    tick(game,6);
    assert.equal(wall.angle,angle);
    assert.ok(Math.hypot(wall.x-beforeTurn.x,wall.z-beforeTurn.z)<.06);
    tick(game,900);
    assert.equal(wall.reforming,false,`Remaining rank error: ${maximumRankError(game,wall)}`);
    assert.ok(maximumRankError(game,wall)<=.06);
    const frontRanks=wall.ids.slice(0,expanded.columns);
    assert.ok(frontRanks.every(id=>units.find(unit=>unit.id===id).role==='shieldbearer'));
  });
}

for (const from of ['free','line','block']) for (const to of ['free','line','block']) {
  if (from===to) continue;
  test(`a stationary ${from} reforms into ${to} and settles`,()=>{
    const game=create(), squad=sendSquad(game,{formation:from,count:17,z:35});
    station(game,squad);
    tick(game,45);
    assert.ok(reform(game,0,squad.id,to).ok);
    tick(game,160);
    assert.equal(squad.formation,to);
    assert.equal(squad.reforming,false);
    assert.equal(squad.ids.length,17);
    if (to==='free') {
      assert.equal(squad.slots,undefined);
      assert.ok(squadUnits(game,squad).every(unit=>Math.hypot(unit.x-squad.x,unit.z-squad.z)<5));
    } else {
      assert.ok(maximumRankError(game,squad)<=.06);
      assert.ok(squad.cohesive);
    }
  });
}

for (const formation of ['free','line','block','shield-wall']) {
  test(`a ${formation} squad turns in place with a fixed center and collision clearance`,()=>{
    const game=create();
    if (formation==='shield-wall') game.villages[1].soldier.specialization='shieldbearer';
    const squad=sendSquad(game,{formation,team:1,count:17,z:35});
    station(game,squad);
    tick(game,45);
    const units=squadUnits(game,squad);
    const center=()=>[units.reduce((sum,unit)=>sum+unit.x,0)/units.length,units.reduce((sum,unit)=>sum+unit.z,0)/units.length];
    const before=center();
    assert.equal(turnSquad(game,1,squad.id,Infinity).ok,false);
    assert.ok(turnSquad(game,1,squad.id,Math.PI/2).ok);
    assert.equal(squad.angle,Math.PI/2);
    for (let i=0;i<200 && squad.reforming;i++) {
      const positions=units.map(({x,z})=>({x,z}));
      tick(game,1);
      assert.ok(units.every((unit,i)=>Math.hypot(unit.x-positions[i].x,unit.z-positions[i].z)<.22));
      assert.ok(Math.hypot(squad.x-before[0],squad.z-before[1])<1e-8);
    }
    assert.equal(squad.reforming,false);
    const after=center();
    assert.ok(Math.hypot(after[0]-before[0],after[1]-before[1])<.06);
    assert.ok(units.every(unit=>unit.heading===Math.PI/2));
    for (const [i,unit] of units.entries()) for (const other of units.slice(i+1)) {
      assert.ok(Math.hypot(unit.x-other.x,unit.z-other.z)>=2*troopStats('soldier').radius-1e-6);
    }
    if (formation==='free') assert.equal(squad.slots,undefined);
    else assert.ok(maximumRankError(game,squad)<=.06);
  });

  test(`a moving ${formation} squad closes a gap before reaching its rally`,()=>{
    const game=create();
    if (formation==='shield-wall') game.villages[0].soldier.specialization='shieldbearer';
    const squad=sendSquad(game,{formation,count:9,z:37});
    assert.ok(rallySquads(game,0,[squad.id],0,3));
    tick(game,10);
    const units=squadUnits(game,squad);
    const rear=squad.slots ? game.units.find(unit=>unit.id===squad.ids.at(-1)) : units.at(-1);
    rear.z+=formation==='free' ? 8 : 3;
    const gap=()=>formation==='free' ? Math.max(...units.map(u=>u.z))-Math.min(...units.map(u=>u.z)) : maximumRankError(game,squad);
    const before=gap();
    tick(game,1);
    for (let i=0;i<15;i++) {
      const z=squad.z;
      tick(game,10);
      assert.ok(squad.z<z-.1);
    }
    assert.ok(squad.z>18);
    assert.ok(gap()<before*(formation==='free' ? .86 : .04),`${before} → ${gap()}`);
  });

  test(`a marching ${formation} turns without stopping or discarding its waypoints`,()=>{
    const game=create();
    if (formation==='shield-wall') game.villages[0].soldier.specialization='shieldbearer';
    const squad=sendSquad(game,{formation,z:43});
    const units=squadUnits(game,squad);
    assert.ok(redirect(game,0,units[0].id,0,7,squad.id,undefined,[{x:0,z:30}]));
    tick(game,45);
    const initialZ=squad.z;
    assert.ok(turnSquad(game,0,squad.id,Math.PI/2).ok);
    assert.ok(squad.reforming);
    const heading=squad.angle;
    assert.equal(heading,-Math.PI/2);
    for (let i=0;i<5;i++) {
      const z=squad.z;
      tick(game,5);
      assert.ok(squad.z<z-.08);
    }
    assert.ok(squad.z<initialZ-1);
    assert.equal(squad.angle,heading);
    assert.ok(units.every(unit=>unit.rallyZ===30 && unit.order==='rally'));
    assert.deepEqual(game.rallyRoutes[squad.id],[{destination:'point',x:0,z:7}]);
    for (let i=0;i<600 && !units.every(unit=>unit.rallyZ===7 && unit.order==='waiting');i++) tick(game,1);
    assert.equal(squad.reforming,false);
    assert.ok(units.every(unit=>unit.rallyZ===7 && unit.order==='waiting'));
  });
}

for (const formation of ['line','block']) {
  test(`a late front-rank soldier joins an available rear rank while a ${formation} marches`,()=>{
    const game=create(), squad=sendSquad(game,{formation,count:18,z:41});
    const units=squadUnits(game,squad);
    const front=squad.slots.findIndex(([,z])=>z===Math.min(...squad.slots.map(slot=>slot[1])));
    const rear=squad.slots.findIndex(([x,z])=>x===squad.slots[front][0] && z>squad.slots[front][1]);
    assert.ok(rear>front);
    const late=units.find(unit=>unit.id===squad.ids[front]), leader=units.find(unit=>unit.id===squad.ids[rear]);
    const fixed=units.find(unit=>unit!==late && unit!==leader), fixedRank=squad.ids.indexOf(fixed.id);
    assert.ok(rallySquads(game,0,[squad.id],0,4));
    tick(game,10);
    const frontZ=late.z;
    late.z=leader.z+rankStep(troopStats('soldier').radius);
    leader.z=frontZ;
    fixed.stagger=1;
    tick(game,10);
    assert.equal(squad.ids[front],leader.id);
    assert.ok(squad.slots[squad.ids.indexOf(late.id)][1]>squad.slots[front][1]);
    assert.equal(squad.ids[fixedRank],fixed.id);
    tick(game,110);
    assert.ok(maximumRankError(game,squad)<.12);
    assert.ok(squad.z>20);
  });
}

test('a later rally replaces the current movement order during a turn',()=>{
  const game=create(), squad=sendSquad(game,{z:43});
  assert.ok(rallySquads(game,0,[squad.id],0,12));
  tick(game,45);
  const units=squadUnits(game,squad);
  const center=squad.z;
  assert.ok(turnSquad(game,0,squad.id,Math.PI/2).ok);
  tick(game,4);
  assert.ok(squad.z<center-.1);
  assert.ok(units.every(unit=>unit.rallyZ===12));
  assert.ok(rallySquads(game,0,[squad.id],8,10));
  tick(game,40);
  assert.ok(squad.z<center-1);
});

test('a turn is rejected when another squad occupies the resulting ranks',()=>{
  const game=create(), squad=sendSquad(game,{z:35});
  const blocker=sendSquad(game,{count:1,z:39.64});
  station(game,squad);
  station(game,blocker);
  tick(game,45);
  const before=structuredClone(squad);
  const result=turnSquad(game,0,squad.id,Math.PI/2);
  assert.equal(result.ok,false);
  assert.match(result.reason,/no room/i);
  assert.deepEqual(squad,before);
});

function alliedPassage(game,mover,blocker,goal,ticks=800,toleratesContact=false) {
  const movers=squadUnits(game,mover), blockers=squadUnits(game,blocker);
  const blockerCenter={x:blocker.x,z:blocker.z};
  const initial=new Map(blockers.map(unit=>[unit.id,{x:unit.x,z:unit.z}]));
  const all=[...movers,...blockers];
  const previous=all.map(({x,z})=>({x,z}));
  const flank=new Set(), threaded=new Set();
  let displaced=0, overlap=0, deformation=0, largestStep=0, slowestAdvance=Infinity;
  let previousCenter=mover.z;
  const direction=Math.sign(goal.z-mover.z);
  assert.ok(rallySquads(game,mover.team,[mover.id],goal.x,goal.z));
  for (let i=0;i<ticks;i++) {
    step(game,.05);
    if (i%10===9) {
      if (Math.abs(mover.z-blocker.z)<4) slowestAdvance=Math.min(slowestAdvance,(mover.z-previousCenter)*direction);
      previousCenter=mover.z;
    }
    for (const [j,{x,z}] of all.entries()) {
      largestStep=Math.max(largestStep,Math.hypot(x-previous[j].x,z-previous[j].z));
      previous[j]={x,z};
    }
    for (const unit of movers) {
      if (Math.abs(unit.z-blocker.z)<1 && Math.abs(unit.x-blocker.x)>2.5) flank.add(Math.sign(unit.x-blocker.x));
      let left=false, right=false;
      for (const ally of blockers) {
        const dx=ally.x-unit.x;
        if (Math.abs(ally.z-unit.z)<.7 && Math.abs(dx)<2.7) {
          left ||= dx<0;
          right ||= dx>0;
        }
        overlap=Math.max(overlap,troopStats(unit.type).radius+troopStats(ally.type).radius
          -Math.hypot(unit.x-ally.x,unit.z-ally.z));
      }
      if (left && right) threaded.add(unit.id);
    }
    for (const unit of blockers) {
      const start=initial.get(unit.id);
      displaced=Math.max(displaced,Math.hypot(unit.x-start.x,unit.z-start.z));
    }
    if (mover.slots) for (const [j,unit] of movers.entries()) {
      const [x,z]=mover.slots[j];
      deformation=Math.max(deformation,Math.hypot(unit.x-mover.x-x,unit.z-mover.z-z));
    }
  }
  assert.ok(movers.every(unit=>unit.squad===mover.id && unit.order==='waiting'));
  assert.ok(blockers.every(unit=>unit.squad===blocker.id));
  assert.ok(Math.hypot(mover.x-goal.x,mover.z-goal.z)<3.5, 'the mover reached its rally');
  assert.ok(overlap<(toleratesContact ? .135 : .002),`maximum overlap: ${overlap}`);
  assert.ok(largestStep<.16,`largest move in one tick: ${largestStep}`);
  if (blocker.formation==='free' && toleratesContact) {
    assert.ok(Math.hypot(blocker.x-blockerCenter.x,blocker.z-blockerCenter.z)<.65);
    assert.ok(blockers.every(unit=>Math.hypot(unit.x-blocker.x,unit.z-blocker.z)<3.5));
  } else assert.ok(blockers.every(unit=>{
    const start=initial.get(unit.id);
    return Math.hypot(unit.x-start.x,unit.z-start.z)<.06;
  }), 'the blocker returned to its ranks');
  return {flank,displaced,deformation,threaded,slowestAdvance,overlap};
}

for (const team of [0,1]) {
  test(`a stationary Line yields to a marching Line and then closes ranks (team ${team})`,()=>{
    const game=create(), side=team ? -1 : 1;
    const mover=sendSquad(game,{team,z:46}), blocker=sendSquad(game,{team,z:32});
    station(game,blocker);
    const result=alliedPassage(game,mover,blocker,{x:0,z:22*side},800,true);
    assert.ok(result.displaced<3, 'the stationary ranks open gaps without clearing the whole lane');
    assert.ok(result.threaded.size>=10, 'most soldiers pass between stationary allies');
    assert.ok(result.slowestAdvance>.45, `the Line keeps walking (minimum .5 s advance: ${result.slowestAdvance})`);
    assert.ok(result.overlap>.03,'crossing briefly permits contact inside the nominal radii');
    assert.ok(mover.cohesive && blocker.cohesive);
  });
}

for (const [team,spacing] of [[0,5],[1,11]]) {
  test(`one rally carries a Line through two stationary Lines ${spacing} tiles apart (team ${team})`,()=>{
    const game=create();
    const side=team ? -1 : 1;
    const marcher=sendSquad(game,{team,z:51}), first=sendSquad(game,{team,z:37});
    const second=sendSquad(game,{team,z:37-spacing});
    station(game,first);
    station(game,second);
    assert.ok(rallySquads(game,team,[marcher.id],0,18*side));
    let slowest=Infinity, prior=marcher.z*side;
    for (let i=0;i<560;i++) {
      step(game,.05);
      if (i%10!==9) continue;
      const position=marcher.z*side;
      if (prior<43 && position>37-spacing-5) slowest=Math.min(slowest,prior-position);
      prior=position;
    }
    assert.ok(Math.abs(marcher.z*side-18)<.2,`marcher stopped at ${marcher.z}`);
    assert.ok(Number.isFinite(slowest) && slowest>.4,`slowest half-second advance: ${slowest}`);
    for (const squad of [first,second]) {
      assert.ok(squad.cohesive);
      assert.ok(squadUnits(game,squad).every((unit,i)=>Math.hypot(unit.x-squad.x-squad.slots[i][0],
        unit.z-squad.z-squad.slots[i][1])<.07));
    }
  });
}

for (const formation of ['line','free']) {
  test(`crossing mobile Line and ${formation} squads keep progressing on perpendicular rallies`,()=>{
    const game=create();
    const a=sendSquad(game,{z:48}), b=sendSquad(game,{x:-17,z:33,formation});
    assert.ok(rallySquads(game,0,[a.id],0,19));
    assert.ok(rallySquads(game,0,[b.id],17,33));
    let slowest=Infinity, x=b.x, z=a.z, nearest=Infinity;
    for (let i=0;i<650;i++) {
      step(game,.05);
      nearest=Math.min(nearest,Math.hypot(a.x-b.x,a.z-b.z));
      if (i%10!==9) continue;
      if (Math.hypot(a.x-b.x,a.z-b.z)<5) slowest=Math.min(slowest,z-a.z,b.x-x);
      x=b.x;
      z=a.z;
    }
    assert.ok(nearest<5,`squads passed too far apart: ${nearest}`);
    assert.ok(Number.isFinite(slowest) && slowest>.4,`slowest half-second advance: ${slowest}`);
    assert.ok(Math.abs(a.z-19)<.2 && Math.abs(b.x-17)<3.6,`final centers: ${a.z}, ${b.x}`);
    assert.ok(game.units.every(unit=>unit.order==='waiting'));
    assert.ok(a.cohesive && (!b.slots || b.cohesive));
  });
}

test('a faster mobile formation overtakes a slower one without replacing either order',()=>{
  const game=create();
  // Riders start at rest and need space to accelerate and complete the pass.
  const riders=sendSquad(game,{z:45,type:'cavalry'}), infantry=sendSquad(game,{z:34});
  assert.ok(rallySquads(game,0,[riders.id],0,9));
  assert.ok(rallySquads(game,0,[infantry.id],0,17));
  let slowest=Infinity, passed=false, before=[riders.z,infantry.z];
  for (let i=0;i<500;i++) {
    step(game,.05);
    passed ||= riders.z<infantry.z && infantry.z>20;
    if (i%10!==9) continue;
    if (Math.abs(riders.z-infantry.z)<4 && infantry.z>20) {
      slowest=Math.min(slowest,before[0]-riders.z,before[1]-infantry.z);
    }
    before=[riders.z,infantry.z];
  }
  assert.ok(passed && slowest>.4,`slowest half-second advance: ${slowest}`);
  assert.ok(Math.abs(riders.z-9)<.2 && Math.abs(infantry.z-17)<.2);
  assert.ok(riders.cohesive && infantry.cohesive);
});

test('a formation change during a crossing lets both groups finish their movement',()=>{
  const game=create();
  const a=sendSquad(game,{z:48}), b=sendSquad(game,{z:24});
  assert.ok(rallySquads(game,0,[a.id],0,19));
  assert.ok(rallySquads(game,0,[b.id],0,48));
  tick(game,114);
  assert.ok(reform(game,0,a.id,'free').ok);
  tick(game,460);
  assert.ok(Math.abs(a.z-19)<3.5 && Math.abs(b.z-48)<.2);
  assert.ok(game.units.every(unit=>unit.order==='waiting'));
  assert.ok(squadUnits(game,a).length===20 && b.cohesive);
});

test('one stationary formation yields to two opposing groups at the same time',()=>{
  const game=create();
  const first=sendSquad(game,{z:49}), second=sendSquad(game,{z:21}), held=sendSquad(game,{z:35});
  station(game,held);
  assert.ok(rallySquads(game,0,[first.id],0,18));
  assert.ok(rallySquads(game,0,[second.id],0,50));
  let slowest=Infinity, previousFirst=first.z, previousSecond=second.z;
  for (let i=0;i<620;i++) {
    step(game,.05);
    if (i%10!==9) continue;
    if (Math.abs(first.z-held.z)<5 && Math.abs(second.z-held.z)<5) {
      slowest=Math.min(slowest,previousFirst-first.z,second.z-previousSecond);
    }
    previousFirst=first.z;
    previousSecond=second.z;
  }
  assert.ok(Number.isFinite(slowest) && slowest>.4,`slowest half-second advance: ${slowest}`);
  assert.ok(Math.abs(first.z-18)<.2 && Math.abs(second.z-50)<.2);
  assert.ok(held.cohesive && squadUnits(game,held).every((unit,i)=>Math.hypot(unit.x-held.x-held.slots[i][0],
    unit.z-held.z-held.slots[i][1])<.07));
});

test('a Line uses both flanks of a rigid Block and reforms on the far side',()=>{
  const game=create();
  const mover=sendSquad(game,{z:47}), blocker=sendSquad(game,{formation:'block',z:33});
  station(game,blocker);
  const result=alliedPassage(game,mover,blocker,{x:0,z:21});
  assert.deepEqual([...result.flank].sort(),[-1,1]);
  assert.ok(result.deformation>2);
  assert.ok(result.displaced<.001);
  assert.ok(mover.cohesive && blocker.cohesive);
});

for (const team of [0,1]) {
  test(`a marching Block keeps its ranks and heading as a Free crowd yields (team ${team})`,()=>{
    const game=create(), side=team ? -1 : 1;
    const block=sendSquad(game,{team,formation:'block',z:48});
    const crowd=sendSquad(game,{team,formation:'free',z:33});
    const troops=squadUnits(game,block), walkers=squadUnits(game,crowd);
    const home={x:crowd.x,z:crowd.z};
    station(game,crowd);
    assert.ok(rallySquads(game,team,[block.id],0,21*side));
    const flanks=new Set();
    let deformation=0, overlap=0, advance=Infinity, previous=block.z;
    for (let i=0;i<500;i++) {
      step(game,.05);
      assert.equal(block.x,0,'the Block follows its original route');
      if (i%10===9) {
        if (Math.abs(block.z-home.z)<4) advance=Math.min(advance,(previous-block.z)*side);
        previous=block.z;
      }
      for (const [j,unit] of troops.entries()) {
        const [x,z]=block.slots[j];
        deformation=Math.max(deformation,Math.hypot(unit.x-block.x-x,unit.z-block.z-z));
        for (const walker of walkers) overlap=Math.max(overlap,1.04-Math.hypot(unit.x-walker.x,unit.z-walker.z));
      }
      if (Math.abs(block.z-home.z)<1.5) for (const walker of walkers) {
        if (Math.abs(walker.x)>2.7) flanks.add(Math.sign(walker.x));
      }
    }
    assert.ok(Math.abs(block.z-21*side)<.2 && block.cohesive);
    assert.ok(advance>.75 && deformation<.12,`advance ${advance}, deformation ${deformation}`);
    assert.ok(overlap<.002,`maximum overlap: ${overlap}`);
    assert.deepEqual([...flanks].sort(),[-1,1]);
    assert.ok(walkers.every(unit=>unit.squad===crowd.id && Math.hypot(unit.x-home.x,unit.z-home.z)<4.2));
    assert.ok(Math.hypot(crowd.x-home.x,crowd.z-home.z)<.65);
  });
}

test('a moving Free crowd flows around a stationary Block and rejoins past it',()=>{
  const game=create();
  const block=sendSquad(game,{formation:'block',z:33});
  const crowd=sendSquad(game,{formation:'free',z:47});
  station(game,block);
  const result=alliedPassage(game,crowd,block,{x:0,z:21});
  assert.deepEqual([...result.flank].sort(),[-1,1]);
  assert.ok(result.displaced<.001);
});

test('a Shield Wall stays rigid while an allied Free crowd detours around it',()=>{
  const game=create();
  game.villages[0].soldier.specialization='shieldbearer';
  const wall=sendSquad(game,{formation:'shield-wall',z:33,hold:true,level:3});
  const crowd=sendSquad(game,{formation:'free',z:47});
  station(game,wall);
  const result=alliedPassage(game,crowd,wall,{x:0,z:21});
  assert.deepEqual([...result.flank].sort(),[-1,1]);
  assert.ok(result.displaced<.001 && maximumRankError(game,wall)<=.06);
});

test('a Loose crowd detours around a rigid ally and settles without fixed places',()=>{
  const game=create();
  const block=sendSquad(game,{formation:'block',hold:true,z:33});
  const archers=sendSquad(game,{type:'archer',formation:'loose',z:47});
  station(game,block);
  const result=alliedPassage(game,archers,block,{x:0,z:21},1000);
  assert.deepEqual([...result.flank].sort(),[-1,1]);
  assert.ok(result.displaced<.001);
  assert.equal(archers.slots,undefined);
});

test('a Block and a Free crowd continue their own rallies when meeting head-on',()=>{
  const game=create();
  const block=sendSquad(game,{formation:'block',z:48});
  const crowd=sendSquad(game,{formation:'free',z:23});
  assert.ok(rallySquads(game,0,[block.id],0,21));
  assert.ok(rallySquads(game,0,[crowd.id],0,48));
  const troops=squadUnits(game,block), walkers=squadUnits(game,crowd);
  for (let i=0;i<580;i++) {
    step(game,.05);
    assert.equal(block.x,0);
    assert.ok(troops.every((unit,j)=>Math.hypot(unit.x-block.x-block.slots[j][0],
      unit.z-block.z-block.slots[j][1])<.12));
  }
  assert.ok(Math.abs(block.z-21)<.2 && walkers.every(unit=>unit.order==='waiting'));
  assert.ok(Math.abs(crowd.z-48)<4 && walkers.every(unit=>unit.squad===crowd.id));
});

test('a dense crowd near the field edge yields along the open flank',()=>{
  const game=create();
  const x=W/2-3;
  const block=sendSquad(game,{x,formation:'block',z:48});
  const crowd=sendSquad(game,{x,formation:'free',z:33,count:60});
  const home={x:crowd.x,z:crowd.z}, walkers=squadUnits(game,crowd), ranks=squadUnits(game,block);
  station(game,crowd);
  assert.ok(rallySquads(game,0,[block.id],x,21));
  let overlap=0;
  for (let i=0;i<500;i++) {
    step(game,.05);
    for (const unit of walkers) {
      assert.ok(Math.abs(unit.x)<=W/2-troopStats(unit.type).radius+1e-8);
      for (const rank of ranks) overlap=Math.max(overlap,1.04-Math.hypot(unit.x-rank.x,unit.z-rank.z));
    }
  }
  assert.ok(overlap<.018,`maximum contact error at the edge: ${overlap}`);
  assert.ok(block.cohesive && Math.hypot(block.x-x,block.z-21)<.2);
  assert.ok(Math.hypot(crowd.x-home.x,crowd.z-home.z)<1);
  assert.ok(walkers.every(unit=>unit.squad===crowd.id && Math.hypot(unit.x-crowd.x,unit.z-crowd.z)<6));
});

test('a Block detours around another Block as a whole, including near the field edge',()=>{
  const game=create();
  const x=W/2-3;
  const mover=sendSquad(game,{x,z:48,formation:'block'}), blocker=sendSquad(game,{x,z:33,formation:'block'});
  station(game,blocker);
  const result=alliedPassage(game,mover,blocker,{x,z:20},1000);
  assert.deepEqual([...result.flank],[-1]);
  assert.ok(result.deformation<.2,`maximum deformation: ${result.deformation}`);
  assert.ok(result.displaced<.001);
});

test('an archer group on Hold clears a passage without losing its ground or posture',()=>{
  const game=create();
  const mover=sendSquad(game,{z:47}), blocker=sendSquad(game,{z:33,formation:'free',type:'archer',hold:true});
  const result=alliedPassage(game,mover,blocker,{x:0,z:20},800,true);
  assert.ok(result.displaced<3 && result.threaded.size>=3);
  assert.ok(result.slowestAdvance>.45);
  assert.ok(squadUnits(game,blocker).every(unit=>unit.hold && unit.order===undefined));
});

test('allied units at rest retain their full collision radii outside a passage',()=>{
  const game=create();
  sendSquad(game,{z:32,x:0,count:1,formation:'free',type:'archer',hold:true});
  sendSquad(game,{z:32,x:4,count:1,formation:'free',type:'archer',hold:true});
  const [a,b]=game.units;
  b.x=a.x+.85;
  step(game,.05);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=2*troopStats('archer').radius-1e-6);
});

test('a Line passes holding archers without restarting when castle militia enter its ranks',()=>{
  const game=createMatch();
  tick(game,(WAVE_INTERVAL+1)*20);
  const archers=sendSquad(game,{z:34,formation:'free',type:'archer',hold:true});
  const line=sendSquad(game,{z:44});
  let deepest=line.z, largestReversal=0;
  for (let i=0;i<300;i++) {
    step(game,.05);
    deepest=Math.min(deepest,line.z);
    largestReversal=Math.max(largestReversal,line.z-deepest);
  }
  assert.ok(largestReversal<.4);
  assert.ok(line.z<25 && line.cohesive);
  assert.ok(squadUnits(game,archers).every(unit=>unit.hold && Math.abs(unit.x)<2.5));
});

test('holding archers recover their nominal Line after repeated passages',()=>{
  const game=create();
  const held=sendSquad(game,{z:33,type:'archer',hold:true});
  const expected=squadUnits(game,held).map(({x,z})=>({x,z}));
  // The held formation was shoved off its nominal slots before anyone crossed it.
  for (const unit of squadUnits(game,held)) unit.x+=.6;
  const first=sendSquad(game,{z:45}), second=sendSquad(game,{z:51});
  station(game,second);
  assert.ok(rallySquads(game,0,[first.id],0,22));
  tick(game,170);
  assert.ok(rallySquads(game,0,[second.id],0,25));
  tick(game,440);
  assert.ok(Math.abs(first.z-22)<.2 && Math.abs(second.z-25)<.2);
  assert.ok(held.cohesive);
  assert.ok(squadUnits(game,held).every((unit,i)=>unit.hold
    && Math.hypot(unit.x-expected[i].x,unit.z-expected[i].z)<.05));
});

test('Free soldiers use a narrow opening or go around its walls and regroup with room',()=>{
  const game=create();
  const crowd=sendSquad(game,{formation:'free',z:46}), units=squadUnits(game,crowd);
  function averageNearestDistance() {
    return units.reduce((sum,unit)=>sum+Math.min(...units.filter(mate=>mate!==unit)
      .map(mate=>Math.hypot(unit.x-mate.x,unit.z-mate.z))),0)/units.length;
  }
  assert.ok(averageNearestDistance()>rankStep(.52)+.12,'Free deployment has a looser footprint');
  for (const x of [-4,4]) {
    game.barricades.push({id:++game.serial,team:0,x,z:34,halfWidth:3,halfDepth:.6,hp:100});
  }
  assert.ok(rallySquads(game,0,[crowd.id],0,22));
  const paths=new Set(), radius=troopStats('soldier').radius;
  for (let i=0;i<640;i++) {
    step(game,.05);
    for (const unit of units) {
      if (Math.abs(unit.z-34)>.55) continue;
      assert.ok(game.barricades.every(wall=>Math.abs(unit.x-wall.x)>=wall.halfWidth+radius-1e-6));
      paths.add(Math.abs(unit.x)<1 ? 'gap' : Math.sign(unit.x));
    }
  }
  assert.ok(paths.has('gap') && paths.size>1,'the group uses the gap and at least one exterior route');
  assert.ok(units.every(unit=>unit.squad===crowd.id && unit.order==='waiting'));
  assert.ok(units.every(unit=>Math.hypot(unit.x-crowd.x,unit.z-crowd.z)<5));
  assert.ok(averageNearestDistance()>freeSpacing(radius)-.12);
});

test('a friendly squad in combat stays in place while the moving Line takes both flanks',()=>{
  const game=create();
  const mover=sendSquad(game,{z:47}), blocker=sendSquad(game,{z:33,formation:'free',type:'archer',hold:true});
  enemyArcher(game,1,13,33);
  for (const unit of squadUnits(game,blocker)) unit.hit=100;
  const result=alliedPassage(game,mover,blocker,{x:0,z:20});
  assert.ok(blocker.engaged);
  assert.ok(result.displaced<.001);
  assert.deepEqual([...result.flank].sort(),[-1,1]);
});

test('a Line of planted pikes stays rigid as allies go around it',()=>{
  const game=create();
  const mover=sendSquad(game,{z:47});
  game.villages[0].soldier.level=3;
  assert.ok(chooseSpecialization(game,0,'soldier','pikeman'));
  const blocker=sendSquad(game,{z:33,level:3});
  assert.ok(setPikes(game,0,blocker.id,true));
  const result=alliedPassage(game,mover,blocker,{x:0,z:20});
  assert.ok(result.displaced<.001);
  assert.deepEqual([...result.flank].sort(),[-1,1]);
  assert.ok(squadUnits(game,blocker).every(unit=>unit.planted));
});

for (const formation of ['free','line','block']) {
  test(`two opposing allied ${formation} squads resume their own orders after meeting`,()=>{
    const game=create();
    const a=sendSquad(game,{z:49,formation}), b=sendSquad(game,{z:22,formation});
    assert.ok(rallySquads(game,0,[a.id],0,21));
    assert.ok(rallySquads(game,0,[b.id],0,49));
    let overlap=0, slowest=Infinity, previousA=a.z, previousB=b.z;
    for (let i=0;i<850;i++) {
      step(game,.05);
      if (i%10===9) {
        if (Math.abs(a.z-b.z)<5) slowest=Math.min(slowest,previousA-a.z,b.z-previousB);
        previousA=a.z;
        previousB=b.z;
      }
      for (const first of squadUnits(game,a)) for (const second of squadUnits(game,b)) {
        overlap=Math.max(overlap,2*troopStats('soldier').radius-Math.hypot(first.x-second.x,first.z-second.z));
      }
    }
    assert.ok(overlap<(formation==='block' ? .002 : .135),`maximum overlap: ${overlap}`);
    if (formation!=='block') assert.ok(slowest>.4,`slowest half-second advance: ${slowest}`);
    assert.ok(Math.abs(a.z-21)<3.5 && Math.abs(b.z-49)<3.5,`centers: ${a.z}, ${b.z}`);
    assert.ok(game.units.every(unit=>unit.order==='waiting'));
  });
}

test('a Block clears two closely spaced Blocks while retaining its ranks',()=>{
  const game=create();
  const mover=sendSquad(game,{z:49,formation:'block'});
  const rear=sendSquad(game,{z:37,formation:'block'}), front=sendSquad(game,{z:30,formation:'block'});
  station(game,rear);
  station(game,front);
  const result=alliedPassage(game,mover,rear,{x:0,z:20},1000);
  assert.ok(result.deformation<.2);
  assert.equal(result.flank.size,1);
});

test('a Block chooses the open flank when a second ally occupies the other',()=>{
  const game=create();
  const mover=sendSquad(game,{z:49,formation:'block'});
  const blocker=sendSquad(game,{z:34,formation:'block'}), flank=sendSquad(game,{x:6.5,z:34,formation:'block'});
  station(game,blocker);
  station(game,flank);
  const result=alliedPassage(game,mover,blocker,{x:0,z:20},850);
  assert.deepEqual([...result.flank],[-1]);
  assert.ok(result.deformation<.2);
});

test('a blocked detour holds a rigid formation until a path opens',()=>{
  const game=create();
  const x=W/2-3;
  const mover=sendSquad(game,{x,z:48,formation:'block'}), blocker=sendSquad(game,{x,z:33,formation:'block'});
  station(game,blocker);
  game.barricades.push({id:++game.serial,team:0,x:x-29,z:33,halfWidth:25,halfDepth:2,hp:100});
  assert.ok(rallySquads(game,0,[mover.id],x,21));
  tick(game,360);
  assert.ok(squadUnits(game,mover).every(unit=>unit.z>36.2));
  assert.ok(mover.cohesive && blocker.cohesive);
  game.barricades=[];
  tick(game,500);
  assert.ok(Math.abs(mover.z-21)<.2);
  assert.ok(mover.cohesive && blocker.cohesive);
});

test('a new order releases the stationary squad before the passage finishes',()=>{
  const game=create();
  const mover=sendSquad(game,{z:46}), blocker=sendSquad(game,{z:32});
  station(game,blocker);
  assert.ok(rallySquads(game,0,[mover.id],0,21));
  const initial=squadUnits(game,blocker).map(({x,z})=>({x,z}));
  tick(game,120);
  assert.ok(squadUnits(game,blocker).some((unit,i)=>Math.abs(unit.x-initial[i].x)>.5));
  assert.ok(rallySquads(game,0,[mover.id],0,50));
  tick(game,300);
  assert.ok(Math.abs(mover.z-50)<.2);
  assert.ok(blocker.cohesive);
  assert.ok(squadUnits(game,blocker).every(unit=>Math.abs(unit.x)<4.7));
});
test('placement and upgrades preserve recruit points until a squad deploys',()=>{
  const game=create();
  step(game,23);
  for (const village of game.villages) for (const house of Object.values(village)) {
    assert.deepEqual(house,{level:1,stock:[]});
  }
  assert.deepEqual(game.recruitPoints,[173,173]);
  for (const team of [0,1]) {
    const sign=team ? -1 : 1, house=game.villages[team].soldier;
    assert.ok(upgrade(game,team,'soldier'));
    assert.equal(upgrade(game,team,'archer'),false);
    assert.equal(deploy(game,team,0,sign*56),false);
    assert.equal(game.recruitPoints[team],173);
    const preview=previewDeploy(game,team,32,sign*20);
    assert.ok(preview.ok);
    assert.equal(game.recruitPoints[team],173);
    assert.ok(deploy(game,team,32,sign*20));
    assert.deepEqual(game.units.filter(unit=>unit.team===team).map(({x,z,type})=>({x,z,type})),preview.positions);
    assert.ok(deploy(game,team,10,sign*30));
    assert.equal(game.units.filter(unit=>unit.team===team && unit.level===2).length,2*troopStats('soldier',2).size);
    assert.equal(game.recruitPoints[team],113);
    assert.deepEqual(house.stock,[]);
  }
});

for (const team of [0,1]) {
  test(`placement mirrors the entire Line and conserves a refused lot (team ${team})`,()=>{
    const game=create(), side=team ? -1 : 1;
    const queue=stock(game,team,'soldier',{count:20,trainedAt:1});
    const preview=previewDeploy(game,team,0,side*20,'soldier','line');
    assert.ok(preview.ok);
    assert.ok(Math.abs(Math.max(...preview.positions.map(p=>p.x))-Math.min(...preview.positions.map(p=>p.x))-9.28)<1e-8);
    assert.ok(preview.positions.every(p=>p.z*side>=20.52-1e-8));
    const blocker=preview.positions[0];
    sendSquad(game,{team,formation:'free',type:'archer',x:blocker.x,z:blocker.z*side,count:1,hold:true});
    assert.equal(previewDeploy(game,team,0,side*20,'soldier','line').ok,false);
    assert.equal(deploy(game,team,0,side*20,'soldier',false,'line'),false);
    assert.deepEqual(queue,[{count:20,trainedAt:1}]);
    assert.equal(previewDeploy(game,team,0,side*20,'soldier','free').ok,true);
    assert.ok(deploy(game,team,32,side*30,'soldier',false,'line'));
    assert.deepEqual(queue,[]);
  });

  for (const wing of [-1,1]) for (const gap of [1.06,1.099]) {
    test(`only the near wing engages and rejoins after a brief contact (team ${team}, flank ${wing}, gap ${gap})`,()=>{
      const game=create(), group=sendSquad(game,{team});
      const onSide=game.units.filter(unit=>unit.x*wing>4.6);
      const edge=onSide[0];
      const marching=game.units.filter(unit=>unit!==edge).map(unit=>({unit,startZ:unit.z}));
      const enemy=enemyArcher(game,1-team,edge.x+wing*gap,edge.z);
      step(game,.05);
      assert.equal(enemy.hp,100,'The edge soldier must first turn to face the flank');
      assert.ok(Math.sin(edge.heading)*wing>0);
      for (const {unit,startZ} of marching) {
        assert.ok(Math.abs((unit.z-startZ)/(team ? 1 : -1)-troopStats('soldier').speed*.05)<1e-8);
      }
      tick(game,4);
      // At the old outer limit the marching rank carries the soldier out of
      // reach before the pivot finishes. No hit is reserved at first contact.
      const staysInReach=gap===1.06;
      assert.equal(Math.hypot(edge.x-enemy.x,edge.z-enemy.z)<=1.1,staysInReach);
      assert.equal(enemy.hp,staysInReach ? 96 : 100);
      assert.deepEqual(game.units.filter(unit=>unit.team===team && unit.hit>0).map(unit=>unit.id),staysInReach ? [edge.id] : []);
      game.units=game.units.filter(unit=>unit!==enemy);
      tick(game,40);
      assert.equal(game.squads.length,1);
      assert.equal(game.squads[0],group);
      const [x,z]=group.slots[group.ids.indexOf(edge.id)];
      assert.ok(Math.hypot(edge.x-group.x-x,edge.z-group.z-z)<=rankStep(.52));
    });
  }
}

for (const gapAtThreshold of [2.99,3]) {
  test(`a singleton needs both thresholds to split (gap at 3 s: ${gapAtThreshold})`,()=>{
    const game=create(), main=sendSquad(game,{count:2});
    assert.ok(setPosture(game,0,[main.id],'engage'));
    const [wing,marching]=game.units;
    const enemy=enemyArcher(game,1,wing.x-1.10,wing.z);
    const place=(gap)=>{
      Object.assign(wing,{x:-5,z:0});
      Object.assign(enemy,{x:-6.10,z:0});
      Object.assign(marching,{x:-5+gap,z:.105});
      Object.assign(main,{x:marching.x-main.slots[1][0],z:.105});
    };
    for (let i=0;i<59;i++) {
      place(3.2);
      step(game,.05);
    }
    assert.equal(game.squads.filter(group=>group.team===0).length,1);
    place(gapAtThreshold);
    step(game,.05);
    if (gapAtThreshold<3) {
      assert.equal(game.squads.filter(group=>group.team===0).length,1);
      place(3);
      step(game,.05);
    }
    const squads=game.squads.filter(group=>group.team===0);
    assert.deepEqual(squads.map(group=>group.ids),[[marching.id],[wing.id]]);
    assert.deepEqual(squads.map(group=>group.posture),['engage','engage']);
    game.units=game.units.filter(unit=>unit!==enemy);
    tick(game,20);
    assert.equal(game.squads.length,2);
    assert.ok(game.units.includes(wing));
  });
}

test('adjacent archers merge on an explicit order and preserve every unit',()=>{
  const game=create();
  const a=sendSquad(game,{type:'archer',count:10,hold:true});
  const b=sendSquad(game,{type:'archer',count:12,x:8.84,hold:true,level:3});
  const order=()=>mergeSquads(game,0,a.id,b.id);
  tick(game,1);
  assert.equal(game.squads.length,2);
  Object.assign(game.units[0],{hp:8,hit:.37});
  const before=game.units.map(unit=>({...unit}));
  assert.ok(order().ok);
  assert.equal(game.squads.length,1);
  assert.equal(game.squads[0].hold,true);
  assert.deepEqual(game.units,before.map(unit=>({...unit,squad:game.squads[0].id})));
});

for (const formation of ['free','line']) {
  test(`distant holding archers regroup in ${formation} without moving the receiving squad`,()=>{
    const game=create(), host=hostOrders(0,0);
    const a=sendSquad(game,{type:'archer',x:-14,hold:true,formation});
    const b=sendSquad(game,{type:'archer',x:14,hold:true,formation});
    const aUnits=squadUnits(game,a), positions=aUnits.map(({x,z})=>({x,z}));
    const bUnits=squadUnits(game,b);
    const order={id:1,round:0,action:'merge',squads:[a.id,b.id]};
    const result=host(game,order);
    assert.ok(result.ok);
    assert.equal(result.squadId,undefined);
    assert.equal(game.squads.length,2);
    assert.ok(game.squads.every(squad=>!squad.fromMerge));
    for (let i=0;i<420 && game.squads.length===2;i++) {
      assert.deepEqual(aUnits.map(({x,z})=>({x,z})),positions);
      tick(game,1);
    }
    assert.equal(game.squads.length,1);
    assert.equal(game.squads[0].ids.length,20);
    assert.equal(snapshot(game).squads[0].fromMerge,true);
    assert.ok(bUnits.every(unit=>unit.hold));
    assert.deepEqual(game.pendingMerges,[]);
  });
}

test('a rally replaces a pending merge for the whole selection',()=>{
  const game=create();
  const a=sendSquad(game,{x:-14}), b=sendSquad(game,{x:14});
  assert.ok(mergeSquads(game,0,a.id,b.id).ok);
  assert.ok(rallySquads(game,0,[b.id],12,33));
  tick(game,100);
  assert.equal(game.squads.length,2);
  assert.deepEqual(game.pendingMerges,[]);
});

test('merge allows mixed levels and rejects incompatible posture or newly acquired targets',()=>{
  for (const [extra,hold,combat,expected] of [[0,true,false,true],[1,true,false,true],[0,false,false,false],[0,true,true,false]]) {
    const game=create();
    const a=sendSquad(game,{type:'archer',count:14,hold:true});
    const b=sendSquad(game,{type:'archer',count:12+extra,x:9,hold,level:4});
    if (!hold) {
      // Keep the moving squad adjacent through the eligibility window.
      for (let i=0;i<40;i++) {b.z=a.z;align(game,b);tick(game,1);}
    } else tick(game,40);
    if (combat) enemyArcher(game,1,-1,22);
    const result=mergeSquads(game,0,a.id,b.id);
    assert.equal(result.ok,expected,JSON.stringify(result));
  }
});

test('manual fusion joins a neighboring chain of three infantry formations over 40 soldiers',()=>{
  const game=create();
  const line=sendSquad(game,{x:-8});
  const block=sendSquad(game,{formation:'block'});
  const free=sendSquad(game,{formation:'free',x:6});
  for (const group of [line,block,free]) station(game,group);
  const ids=[line.id,block.id,free.id];
  assert.equal(game.squads.length,3);
  const result=mergeSelectedSquads(game,0,ids);
  assert.ok(result.ok,JSON.stringify(result));
  assert.equal(game.squads[0].formation,'line');
  assert.equal(game.squads[0].ids.length,60);
  assert.ok(game.units.every(unit=>unit.squad===result.squadId));
});

test('the 100-troop limit applies to the whole merge order',()=>{
  const game=create();
  const first=sendSquad(game,{count:51,x:-11}), second=sendSquad(game,{count:50,x:11});
  const result=mergeSelectedSquads(game,0,[first.id,second.id]);
  assert.match(result.reason,/100/);
  assert.equal(game.squads.length,2);
});

test('mixed troop types rally to one point and remain separate squads',()=>{
  const game=create(), host=hostOrders(0,0);
  const line=sendSquad(game,{x:-5}), cavalry=sendSquad(game,{type:'cavalry',x:5,z:35});
  const enemy=sendSquad(game,{team:1,x:5});
  const squads=[line.id,cavalry.id], before=game.units.map(unit=>unit.order);
  const order={id:1,round:0,action:'rally',squads:[...squads,enemy.id],x:0,z:30};
  assert.equal(host(game,order).ok,false);
  assert.deepEqual(game.units.map(unit=>unit.order),before);
  assert.equal(mergeSelectedSquads(game,0,squads).ok,false);
  assert.ok(host(game,{...order,id:2,squads}).ok);
  assert.equal(game.squads.length,3);
  for (const squad of [line,cavalry]) {
    assert.ok(squadUnits(game,squad).every(unit=>unit.rallyX===order.x && unit.rallyZ===order.z));
  }
  assert.ok(squadUnits(game,enemy).every(unit=>unit.rallyX===undefined));
});

for (const team of [0,1]) {
  test(`both wings engage a Block and remain in their Line (team ${team})`,()=>{
    const game=create(), line=sendSquad(game,{team}), block=sendSquad(game,{team:1-team,formation:'block'});
    const direction=team ? -1 : 1;
    line.z=4*direction;
    block.z=-1*direction;
    align(game,line);
    align(game,block);
    for (const unit of squadUnits(game,block)) unit.hp=100;
    const [left,right]=[squadUnits(game,line).find(unit=>unit.x<-4.6),squadUnits(game,line).find(unit=>unit.x>4.6)];
    let leftFought=false, rightFought=false;
    for (let i=0;i<80;i++) {
      tick(game,1);
      leftFought ||= left.hit>0;
      rightFought ||= right.hit>0;
    }
    assert.ok(leftFought && rightFought);
    assert.ok(Math.abs(left.x+4.64)>.2 && Math.abs(right.x-4.64)>.2);
    assert.equal(game.squads.filter(squad=>squad.team===team).length,1);
    assert.equal(left.squad,line.id);
    assert.equal(right.squad,line.id);
    assert.ok(line.cohesive);
  });
}

test('a soldier prioritizes the engaged Block over a nearer independent enemy',()=>{
  const game=create(), line=sendSquad(game), block=sendSquad(game,{team:1,formation:'block'});
  Object.assign(line,{x:0,z:3.5});
  Object.assign(block,{x:0,z:-1});
  align(game,line);
  align(game,block);
  tick(game,7);
  const opponents=squadUnits(game,block);
  const attacker=squadUnits(game,line).find(unit=>opponents.some(foe=>Math.hypot(unit.x-foe.x,unit.z-foe.z)<=1.12+1e-8));
  assert.ok(attacker);
  for (const unit of squadUnits(game,line)) unit.hit=100;
  attacker.hit=0;
  const nearest=enemyArcher(game,1,attacker.x+.5,attacker.z+.5);
  const before=opponents.reduce((total,foe)=>total+foe.hp,0);
  tick(game,1);
  assert.equal(nearest.hp,100);
  assert.ok(opponents.reduce((total,foe)=>total+foe.hp,0)<before);
});

for (const [posture,limit] of [['hold',0],['engage',4],['assault',9]]) {
  test(posture+' responds to a left-wing attack and a series of short withdrawals',()=>{
    const game=create(), line=sendSquad(game,{count:9,hold:true});
    line.z=20;
    align(game,line);
    station(game,line);
    const wing=squadUnits(game,line).filter(unit=>unit.x>1.5);
    const positions=wing.map(({x,z})=>({x,z}));
    const bait=enemyArcher(game,1,-2,18.95);
    bait.hp=1000;
    assert.ok(setPosture(game,0,[line.id],posture));
    let maximum=0,support=0;
    for (let i=0;i<320;i++) {
      if (i>=30 && i<200 && i%5===0) bait.z-=.39;
      tick(game,1);
      maximum=Math.max(maximum,Math.hypot(line.x,line.z-20));
      wing.forEach((unit,i)=>{
        support=Math.max(support,Math.hypot(unit.x-positions[i].x,unit.z-positions[i].z));
      });
      assert.equal(game.squads.filter(squad=>squad.team===0).length,1);
      if (posture!=='assault') assert.deepEqual([line.defendX,line.defendZ],[0,20]);
    }
    assert.ok(bait.hp<1000);
    assert.ok(Math.abs(maximum-limit)<.01);
    assert.equal(support>1,posture!=='hold');
    assert.ok(Math.hypot(line.x-line.defendX,line.z-line.defendZ)<.12);
    if (posture==='assault') assert.ok(line.defendZ<14 && line.defendZ>bait.z+5);
    assert.ok(line.cohesive);
  });
}

test('Hold keeps the entire Line on station under ranged fire',t=>{
  t.mock.method(Math,'random',()=>.99);
  const game=create(), line=sendSquad(game,{count:9});
  line.z=20;
  align(game,line);
  station(game,line);
  const shooter=enemyArcher(game,1,0,7);
  const positions=()=>squadUnits(game,line).map(({x,z})=>[x,z]);
  const before=positions();
  shooter.hit=0;
  tick(game,25);
  assert.ok(squadUnits(game,line).some(unit=>unit.hp<troopStats('soldier').hp));
  tick(game,150);
  assert.equal(shooter.hp,100);
  assert.equal(game.squads.filter(squad=>squad.team===0).length,1);
  assert.deepEqual(positions(),before);
});

test('Assault reacts to a visible shooter but cannot chain shots into an unlimited march',()=>{
  const game=create(), line=sendSquad(game,{count:1,hold:true,formation:'free'});
  const shooter=enemyArcher(game,1,0,18), [defender]=squadUnits(game,line);
  assert.ok(setPosture(game,0,[line.id],'assault'));
  const shot=()=>game.arrows.push({target:defender.id,team:1,damage:1,end:game.time+.05,
    source:shooter.id,sourceSquad:shooter.squad});
  shot();
  tick(game,75);
  assert.ok(shooter.hp<100);
  shooter.z=5;
  for (let i=0;i<15;i++) {
    shot();
    tick(game,15);
    assert.ok(defender.z>=16-1e-6);
  }
  assert.ok(Math.abs(line.defendZ-16)<.1);
});

test('a later projectile cannot divert an explicit group attack',()=>{
  const game=create(), line=sendSquad(game,{count:9});
  const chosen=enemyArcher(game,1,-9,21), shooter=enemyArcher(game,1,0,12);
  const victim=squadUnits(game,line)[0];
  assert.ok(setPosture(game,0,[line.id],'assault'));
  assert.ok(attackSquads(game,0,[line.id],chosen.id));
  game.arrows.push({target:victim.id,team:1,damage:2,end:.05,source:shooter.id,sourceSquad:shooter.squad});
  tick(game,140);
  assert.ok(chosen.hp<100);
  assert.equal(shooter.hp,100);
});

test('a residual squad rejoins the closest compatible ally and leaves an intact cavalry lot alone',()=>{
  const game=create();
  const source=sendSquad(game,{formation:'free',x:0});
  const near=sendSquad(game,{formation:'free',x:8,z:26});
  const far=sendSquad(game,{formation:'free',x:-18});
  const cavalry=sendSquad(game,{type:'cavalry',formation:'free',x:17,z:22});
  const otherCavalry=sendSquad(game,{type:'cavalry',formation:'free',x:23,z:22});
  for (const group of [source,near,far,cavalry,otherCavalry]) station(game,group);
  assert.ok(setPosture(game,0,[source.id,near.id,far.id],'assault'));
  const members=squadUnits(game,source), survivors=members.slice(0,3);
  for (const unit of members.slice(3)) unit.hp=0;
  tick(game,35);
  assert.ok(survivors.every(unit=>unit.squad===source.id));
  tick(game,130);
  assert.ok(survivors.every(unit=>unit.squad===near.id));
  assert.equal(far.ids.length,20);
  assert.ok(game.squads.includes(cavalry) && game.squads.includes(otherCavalry));
});

test('a remnant holds its order when no compatible reinforcement exists',()=>{
  const game=create(), source=sendSquad(game,{formation:'free'});
  const archers=sendSquad(game,{type:'archer',x:8,hold:true});
  station(game,source);
  for (const unit of squadUnits(game,source).slice(2)) unit.hp=0;
  tick(game,120);
  assert.equal(source.ids.length,2);
  assert.equal(archers.ids.length,10);
  assert.ok(squadUnits(game,source).every(unit=>unit.order==='waiting'));
});

test('a manual rally overrides a remnant on its way to reinforce an ally',()=>{
  const game=create(), source=sendSquad(game,{formation:'free'});
  const ally=sendSquad(game,{formation:'free',x:10,z:30});
  assert.ok(setPosture(game,0,[source.id,ally.id],'assault'));
  station(game,source);
  station(game,ally);
  for (const unit of squadUnits(game,source).slice(3)) unit.hp=0;
  tick(game,53);
  const before=source.x;
  assert.ok(rallySquads(game,0,[source.id],-12,30));
  tick(game,65);
  assert.ok(source.x<before-3);
  assert.equal(source.ids.length,3);
  assert.equal(ally.ids.length,20);
});

for (const team of [0,1]) {
  test(`a Line reassigns ranks on a long lateral rally and keeps its final axis (team ${team})`,()=>{
    const game=create(), line=sendSquad(game,{team});
    const goal={x:14,z:line.z};
    assert.ok(rallySquads(game,team,[line.id],goal.x,goal.z));
    const members=squadUnits(game,line), previous=members.map(unit=>({x:unit.x,z:unit.z}));
    const previousRanks=[...line.ids];
    tick(game,1);
    assert.notDeepEqual(line.ids,previousRanks);
    assert.ok(members.every((unit,i)=>Math.hypot(unit.x-previous[i].x,unit.z-previous[i].z)<=.106));
    tick(game,260);
    assert.ok(Math.abs(line.angle-(team ? Math.PI/2 : -Math.PI/2))<.03);
    assert.ok(Math.hypot(line.x-goal.x,line.z-goal.z)<.15);
    const facing=line.angle;
    tick(game,40);
    assert.equal(line.angle,facing);
    assert.ok(line.cohesive);
    assert.ok(Math.max(...members.map(unit=>unit.z))-Math.min(...members.map(unit=>unit.z))>9);
  });
}

test('a formed squad stops short of an edge with room for its rotated ranks',()=>{
  const edge=W/2;
  const game=create(), line=sendSquad(game,{x:edge-13});
  assert.ok(rallySquads(game,0,[line.id],edge-.2,45));
  tick(game,420);
  assert.ok(line.cohesive);
  assert.ok(line.x<edge-.6 && line.z>42);
  const members=squadUnits(game,line);
  assert.ok(members.every(unit=>unit.x<=edge-troopStats(unit.type).radius+1e-8 && unit.order==='waiting'));
  const rotation=line.angle;
  tick(game,30);
  assert.equal(line.angle,rotation);
});

for (const [formation,x,z] of [['line',4,25],['line',0,29],['line',0,44],['block',16,25]]) {
  test(`${formation} keeps its ranks moving toward ${x}, ${z}`,()=>{
    const game=create(), squad=sendSquad(game,{formation});
    const ranks=[...squad.ids], angle=squad.angle??0;
    assert.ok(rallySquads(game,0,[squad.id],x,z));
    tick(game,240);
    assert.deepEqual(squad.ids,ranks);
    assert.equal(squad.angle??0,angle);
    assert.ok(Math.hypot(squad.x-x,squad.z-z)<.15);
    assert.ok(squad.cohesive);
    if (formation==='block') assert.ok(squadUnits(game,squad).every(unit=>Math.sin(unit.heading)>.9));
  });
}

test('advancing archer squads can merge and continue moving',()=>{
  const game=create();
  const a=sendSquad(game,{type:'archer',count:2,x:-1.5});
  const b=sendSquad(game,{type:'archer',count:2,x:1.5});
  tick(game,40);
  for (const unit of squadUnits(game,b)) {
    unit.order='waiting';
    unit.rallyX=unit.x;
    unit.rallyZ=unit.z;
  }
  const merge=mergeSquads(game,0,a.id,b.id);
  assert.ok(merge.ok);
  const merged=game.squads.find(group=>group.id===merge.squadId);
  assert.equal(merged.hold,false);
  const z=merged.z;
  tick(game,60);
  assert.equal(merged.reforming,false);
  assert.ok(merged.z<z-1);
});

test('walk speed, range and cavalry preference keep their tactical differences',()=>{
  const blockGame=create(), block=sendSquad(blockGame,{formation:'block',count:1});
  tick(blockGame,20);
  assert.ok(Math.abs(block.z-(25-troopStats('soldier').speed*.88))<1e-8);

  const game=create();
  sendSquad(game,{type:'archer',hold:true,count:1,x:-9});
  sendSquad(game,{type:'archer',hold:false,count:1,x:9});
  enemyArcher(game,1,-9,12);
  enemyArcher(game,1,9,12);
  tick(game,1);
  assert.equal(game.arrows.filter(arrow=>arrow.team===0).length,1);
  assert.equal(game.arrows.find(arrow=>arrow.team===0).x,-9);

  const cavalryGame=create();
  sendSquad(cavalryGame,{type:'cavalry',count:1});
  const rider=cavalryGame.units[0];
  const archer=enemyArcher(cavalryGame,1,3,25);
  const soldier=enemyArcher(cavalryGame,1,-2,25);
  Object.assign(soldier,{type:'soldier',hold:false});
  for (let i=0;i<8 && rider.x<=0;i++) tick(cavalryGame,1);
  assert.ok(rider.x>0);
  Object.assign(soldier,{x:rider.x-1.3,z:rider.z});
  Object.assign(archer,{x:rider.x+1.5,z:rider.z});
  tick(cavalryGame,1);
  assert.equal(soldier.hp,100,'The mounted attacker is still facing away');
  for (let i=0;i<30 && soldier.hp===100;i++) tick(cavalryGame,1);
  assert.equal(soldier.hp,96);
  assert.equal(archer.hp,100);
});

test('projectiles retain target ids, award only effective damage and preserve simultaneous castle loss',()=>{
  const game=create();
  sendSquad(game,{count:1});
  const unit=game.units[0];
  unit.hp=3;
  game.upgradeCharge[1]=0;
  game.arrows.push({target:unit.id,team:1,damage:4,end:0});
  tick(game,1);
  assert.equal(game.units.length,0);
  assert.equal(game.upgradeCharge[1],3);
  game.arrows.push({target:unit.id,team:1,damage:4,end:0});
  tick(game,1);
  assert.equal(game.upgradeCharge[1],3);
  game.hp=[3,3];
  game.arrows.push({target:null,team:0,damage:4,end:0},{target:null,team:1,damage:4,end:0});
  tick(game,1);
  assert.deepEqual(game.hp,[0,0]);
  assert.equal(game.winner,2);
});

test('Block applies protection to melee once, leaves arrows alone, and earns effective damage',()=>{
  const game=create(), block=sendSquad(game,{formation:'block',count:3,level:10});
  const victim=game.units[block.ids.indexOf(game.units[0].id)];
  const attacker=enemyArcher(game,1,victim.x-1.1,victim.z);
  Object.assign(attacker,{type:'soldier',hold:false,heading:Math.PI/2,hit:0});
  game.villages[1].archer.level=0;
  game.upgradeCharge[1]=0;
  game.arrows.push({target:victim.id,team:1,damage:4,end:.05});
  tick(game,1);
  const {hp,resistance}=troopStats('soldier',10);
  const loss=(4*.90+4)*(1-resistance);
  assert.ok(Math.abs(victim.hp-(hp-loss))<1e-8,JSON.stringify(victim));
  assert.ok(Math.abs(game.upgradeCharge[1]-loss)<1e-8);
});

test('a Block holds its ranks under sustained melee and survives the fifth blow',()=>{
  const game=create(), block=sendSquad(game,{formation:'block',count:3});
  const victim=game.units[0];
  victim.hp=20;
  const attacker=enemyArcher(game,1,victim.x-1.1,victim.z);
  Object.assign(attacker,{type:'soldier',hold:false,hit:0});
  let hits=0;
  for (let i=0;i<120 && hits<6;i++) {
    const before=victim.hp;
    tick(game,1);
    if (victim.hp>=before) continue;
    hits++;
    if (hits===5) {
      assert.ok(Math.abs(victim.hp-2)<1e-8);
      assert.ok(block.cohesive);
    }
  }
  assert.equal(hits,6);
  assert.equal(victim.hp,0);
});

test('cohesion changes after 0.5 s, survives losses, and removes an empty squad',()=>{
  const game=create(), group=sendSquad(game,{formation:'block',count:4});
  const backup=group.slots.map(slot=>[...slot]);
  function scatter() {
    for (const unit of game.units.slice(0,3)) unit.x+=7;
  }
  scatter();
  tick(game,9);
  assert.equal(group.cohesive,true);
  tick(game,1);
  assert.equal(group.cohesive,false);
  align(game,group);
  tick(game,9);
  assert.equal(group.cohesive,false);
  tick(game,1);
  assert.equal(group.cohesive,true);
  game.units[1].hp=0;
  tick(game,1);
  assert.deepEqual(group.slots,[backup[0],backup[2],backup[3]]);
  for (const unit of game.units) unit.hp=0;
  tick(game,1);
  assert.equal(game.squads.length,0);
});

test('reformation preserves positions, held stance, cooldown and a projectile through combat',()=>{
  const game=create(), a=sendSquad(game,{type:'archer',hold:true,formation:'free'});
  step(game,1.99);
  assert.equal(reform(game,0,a.id,'line').ok,false);
  tick(game,2);
  const anchor={x:a.x,z:a.z}, before=game.units.map(unit=>({...unit}));
  const victim=game.units[0];
  victim.hit=1;
  game.arrows.push({target:victim.id,team:1,damage:4,end:game.time+.09});
  assert.ok(reform(game,0,a.id,'line').ok);
  assert.equal(reform(game,0,a.id,'free').ok,false);
  assert.deepEqual(game.units.map(({x,z})=>({x,z})),before.map(({x,z})=>({x,z})));
  const foe=enemyArcher(game,1,a.x,15);
  tick(game,2);
  assert.equal(a.reforming,true);
  assert.equal(victim.hp,before[0].hp-4);
  assert.ok(Math.abs(victim.hit-.9)<1e-8);
  assert.deepEqual({x:victim.x,z:victim.z},{x:before[0].x,z:before[0].z});
  game.units=game.units.filter(unit=>unit!==foe);
  tick(game,100);
  assert.equal(a.reforming,false);
  assert.ok(maximumRankError(game,a)<=.06);
  assert.deepEqual({x:a.x,z:a.z},anchor);
  assert.equal(victim.hold,true);
});

for (const team of [0,1]) {
  test(`a full Block reforms into Line, resumes its march and attacks the castle (team ${team})`,()=>{
    const game=create(), squad=sendSquad(game,{team,formation:'block'});
    tick(game,180);
    assert.ok(reform(game,team,squad.id,'line').ok);
    tick(game,160);
    assert.equal(squad.reforming,false);
    tick(game,840);
    assert.ok(game.hp[1-team]<1000);
  });

  test(`a Line behind its castle detours without crossing its footprint (team ${team})`,()=>{
    const game=create(), squad=sendSquad(game,{team,z:59,count:4});
    for (let i=0;i<200;i++) {
      tick(game,1);
      for (const unit of game.units) {
        const castle=team ? -56 : 56;
        assert.ok(Math.abs(unit.x)>=3.22-1e-8 || Math.abs(unit.z-castle)>=2.37-1e-8);
      }
    }
    assert.ok(game.units.every(unit=>unit.z*(team ? -1 : 1)<53.63));
    assert.ok(squad.cohesive);
  });
}

test('host revalidates stale placement, deduplicates orders and rejects previous rounds',()=>{
  const game=create(), host=hostOrders(1,0);
  game.recruitPoints[1]=60;
  const first={action:'deploy',id:1,round:0,x:0,z:-25,troop:'soldier',formation:'line'};
  assert.ok(previewDeploy(game,1,0,-25,'soldier','line').ok);
  const accepted=host(game,first);
  assert.ok(accepted.ok);
  assert.deepEqual(host(game,{...first,x:20}),accepted);
  assert.equal(game.recruitPoints[1],30);
  assert.equal(host(game,{...first,id:2}).ok,false);
  assert.equal(game.recruitPoints[1],30);
  assert.ok(host(game,{...first,id:3,x:20}).ok);
  assert.equal(host(game,{...first,id:4,x:-20}).ok,false);
  assert.deepEqual(game.recruitPoints,[150,0]);
  assert.equal(hostOrders(1,1)(game,first),null);
  const received=JSON.parse(JSON.stringify(snapshot(game)));
  assert.deepEqual(received.squads[0].ids,game.squads[0].ids);
  assert.deepEqual(received.units,game.units);
  assert.deepEqual(received.recruitPoints,[150,0]);
  assert.equal(received.squads[0].formation,'line');
  assert.equal(received.squads[0].slots,undefined);
});

for (const team of [0,1]) {
  test(`a Line claims a tower and the host deploys a formed reserve from it (team ${team})`,()=>{
    const game=create(), tower=game.towers[team], host=hostOrders(team,0);
    game.time=TOWER_UNLOCK_TIME;
    const squad=sendSquad(game,{team,type:'cavalry',x:tower.x});
    assert.ok(game.units.every(unit=>unit.destination===tower.id && unit.squad===squad.id));
    tick(game,300);
    assert.equal(tower.owner,team);
    const rider=game.units.find(unit=>unit.squad===squad.id);
    assert.ok(redirect(game,team,rider.id,0,team ? 56 : -56,squad.id));
    assert.ok(game.units.every(unit=>unit.destination==='castle'));
    stock(game,team,'cavalry',5);
    // The departure clears the spawn footprint once the riders have ridden their turns.
    const clear=()=>previewDeploy(game,team,tower.x,tower.z,'cavalry','line',false,{spawn:tower.id}).ok;
    assert.equal(clear(),false);
    for (let i=0;i<120 && !clear();i++) tick(game,1);
    assert.ok(clear());
    const order={id:1,round:0,action:'deploy',troop:'cavalry',formation:'line',spawn:tower.id,x:tower.x,z:tower.z};
    const reply=host(game,order);
    assert.ok(reply.ok,JSON.stringify(reply));
    assert.deepEqual(host(game,order),reply);
    assert.equal(tower.readyAt,game.time+20);
    const shared=snapshot(game);
    assert.equal(shared.towers[team].owner,team);
    assert.equal(shared.squads.at(-1).formation,'line');
    assert.equal(shared.squads.at(-1).ids.length,5);
    assert.ok(shared.squads.at(-1).hold);
    assert.ok(shared.units.filter(unit=>unit.squad===shared.squads.at(-1).id).every(unit=>unit.hold && unit.order===undefined));
  });
}
