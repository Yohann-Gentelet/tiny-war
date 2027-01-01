import assert from 'node:assert/strict';
import test from 'node:test';
import {CASTLE_Z,TOWER_UNLOCK_TIME,chargeSquad,create,deploy,linkSquads,march,mergeSelectedSquads,rallySquads,redirect,reform,resizeSquad,setRally,snapshot,step,turnSquad} from '../dist/game.js?v=breakthrough1';
import {hostOrders} from '../dist/duel-orders.js';
import {angleDifference,mountedStep,mountedHeadingTolerance} from '../dist/mounted-motion.js?v=movement2';
import {advanceColumn,columnPath} from '../dist/column-path.js?v=movement2';

function battle() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}
function deployLot(game,team,type,{count=1,formation='free',level=1,role,x=14,z=30}={}) {
  const house=game.villages[team][type];
  house.stock.push(count);
  house.level=level;
  house.specialization=role;
  assert.ok(deploy(game,team,x,team ? -z : z,type,true,formation));
  return game.squads.at(-1);
}
function tick(game,count) { for (let i=0;i<count;i++) step(game,.05); }
function rankError(game,squad) {
  const c=Math.cos(squad.angle??0), s=Math.sin(squad.angle??0);
  return Math.max(...squad.slots.map(([x,z],i)=>{
    const unit=game.units.find(u=>u.id===squad.ids[i]);
    return Math.hypot(unit.x-squad.x-x*c-z*s,unit.z-squad.z-z*c+x*s);
  }));
}
function duel({team=0,level=1,role,type='soldier',count=1}={}) {
  const game=battle(), squad=deployLot(game,team,'cavalry',{role,level,count});
  const enemy=deployLot(game,1-team,type,{level});
  const foe=game.units.at(-1), rider=game.units[0];
  foe.z=enemy.z=(team ? -1 : 1)*18;
  foe.hp=100;
  foe.hit=100;
  return {game,squad,rider,foe,team};
}

for (const dt of [.025,.05,.1]) test('mounted speed, turns, braking and reversal at '+dt+' s',()=>{
  const u={x:0,z:0,heading:0}, limit=3.8;
  let speed=0;
  const move=(x,z)=>{
    const old=speed, oldHeading=u.heading;
    const dx=x-u.x, dz=z-u.z;
    const next=mountedStep(u,speed,{bearing:Math.atan2(dx,dz),remaining:Math.hypot(dx,dz),budget:limit*dt},dt,()=>true);
    Object.assign(u,next);
    speed=next.speed;
    assert.ok(speed<=old+7*dt+1e-8 && speed<=limit);
    assert.ok(Math.abs(angleDifference(u.heading,oldHeading))<=3*dt+1e-7);
    assert.ok(next.travelled<=limit*dt+1e-8);
  };
  for (let i=0;i<2/dt;i++) move(0,20);
  assert.equal(speed,limit);
  const turn=u.heading;
  move(10,u.z);
  assert.ok(Math.abs(u.heading-turn)<2*dt);
  for (let i=0;i<18/dt;i++) move(0,-5);
  assert.ok(Math.hypot(u.x,u.z+5)<.01);
  assert.ok(speed<.01);
});

test('a large mounted step sweeps each segment and loses momentum at a rejected segment',()=>{
  const u={x:0,z:0,heading:0}, segments=[];
  const result=mountedStep(u,3.8,{bearing:0,remaining:10,budget:3.8*.6},.6,(from,to)=>{
    segments.push([from.z,to.z]);
    return to.z<=.41;
  });
  assert.equal(segments.length,3);
  assert.ok(result.z<=.41 && segments.at(-1)[1]>.41);
  assert.equal(result.speed,0);
  const restarted=mountedStep(result,result.speed,{bearing:0,remaining:10-result.z,budget:3.8*.05},.05,()=>true);
  assert.ok(Math.abs(restarted.speed-.35)<1e-8);
});

for (const team of [0,1]) for (const level of [1,5,10]) {
  test('one charge bonus per rider, level '+level+', team '+team,()=>{
    const {game,squad,rider,foe}=duel({team,level,type:'archer'});
    const before=game.upgradeCharge[team], host=hostOrders(team,2);
    const order={id:1,round:2,action:'charge',squad:squad.id,target:foe.id};
    assert.equal(host(game,order).ok,true);
    assert.equal(host(game,order).ok,true);
    assert.equal(squad.chargePhase,'preparing');
    let armed=false;
    for (let i=0;i<200 && foe.hp===100;i++) {
      tick(game,1);
      armed ||= squad.chargePhase==='charging';
    }
    assert.ok(armed);
    const attack=4+.5*(level-1)+2, resistance=.018*(level-1);
    const first=(attack+4)*(1-resistance);
    assert.ok(Math.abs(100-foe.hp-first)<1e-7);
    assert.ok(Math.abs(game.upgradeCharge[team]-before-first)<1e-7);
    const last=foe.hp;
    // On a successful pass the next blow comes after the turn, on the far
    // side. It still uses ordinary melee damage even after recovery ends.
    let cleared=false;
    for (let i=0;i<180 && foe.hp===last;i++) {
      tick(game,1);
      cleared ||= (rider.z-foe.z)*(team ? 1 : -1)>4;
    }
    assert.ok(cleared);
    assert.ok(Math.abs(last-foe.hp-attack*(1-resistance))<1e-7);
    const json=JSON.stringify(snapshot(game));
    for (const key of ['columnTrace','mountedSpeed','columnTargets','progressAt','riders','travelled']) assert.ok(!json.includes('"'+key+'"'));
    assert.ok(rider.hp>0);
  });
}

test('host rejects invalid charges atomically and cancels an accepted charge on a new rally',()=>{
  const {game,squad,foe,rider}=duel();
  const host=hostOrders(0,1);
  const send=(id,fields={})=>host(game,{id,round:1,action:'charge',squad:squad.id,target:foe.id,...fields});
  for (const [i,fields] of [{target:rider.id},{target:999},{squad:foe.squad}].entries()) {
    const before=JSON.stringify(game);
    assert.equal(send(i+1,fields).ok,false);
    assert.equal(JSON.stringify(game),before);
  }
  assert.equal(send(5).ok,true);
  tick(game,22);
  assert.equal(send(6).ok,false);
  assert.equal(squad.chargePhase,'charging');
  assert.ok(rallySquads(game,0,[squad.id],30,25));
  assert.equal(squad.chargePhase,'recovering');
  assert.equal(send(7).ok,false);
  tick(game,101);
  assert.equal(squad.chargePhase,undefined);
  const ally=deployLot(game,0,'soldier',{x:38});
  assert.ok(linkSquads(game,0,[squad.id,ally.id]));
  assert.equal(send(8).ok,false);
});

for (const reverse of [false,true]) test('planted pikes cancel same-tick charge impact, reversed='+reverse,()=>{
  const {game,squad,foe,rider}=duel();
  if (reverse) game.units.reverse();
  assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  for (let i=0;i<160 && Math.hypot(foe.x-rider.x,foe.z-rider.z)>1.35000001;i++) tick(game,1);
  assert.equal(foe.hp,100);
  Object.assign(foe,{role:'pikeman',planted:true,planting:true,setup:2,hit:0});
  tick(game,1);
  assert.equal(foe.hp,96);
  assert.equal(rider.stagger,1.2);
});

for (const charged of [true,false]) test('heavy riders against clustered militia, charge='+charged,()=>{
  const {game,squad,foe,rider}=duel({role:'heavy'});
  delete foe.squad;
  game.squads=game.squads.filter(g=>g===squad);
  Object.assign(foe,{militia:true,wave:1});
  const flanks=[-1.6,1.6].map(dx=>({...foe,id:++game.serial,x:foe.x+dx,z:foe.z-.5}));
  game.units.push(...flanks);
  if (charged) assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  else rider.z=foe.z+1.3;
  for (let i=0;i<160 && foe.hp===100;i++) tick(game,1);
  assert.equal(foe.hp,charged?87:95);
  assert.deepEqual(flanks.map(u=>u.hp),charged?[94,94]:[100,100]);
});

test('column trace remains bounded and only records accepted segments',()=>{
  const squad={team:1,x:0,z:0,slots:[[-.8,1.6],[.8,1.6],[-.8,0],[.8,0],[0,-1.6]]};
  const members=squad.slots.map(([x,z])=>({x,z}));
  const path=columnPath(squad,members), capacity=path.capacity;
  const options={fits:()=>true,detour:()=>null,radius:.74};
  const goal={x:0,z:300};
  const before=structuredClone(path.head);
  assert.equal(advanceColumn(path,squad,members,goal,.1,{...options,fits:()=>false}),undefined);
  assert.deepEqual(path.head,before);
  for (let i=0;i<2000;i++) {
    const result=advanceColumn(path,squad,members,goal,.1,options);
    Object.assign(squad,{x:result.x,z:result.z});
  }
  assert.equal(path.count,capacity);
  assert.equal(path.points.length,capacity);
  assert.ok(path.head.s>199);
});

for (const team of [0,1]) for (const width of [1,2]) test('Column follows bends, handles a loss and settles, team '+team+' width '+width,()=>{
  const game=battle(), side=team ? -1 : 1;
  const g=deployLot(game,team,'cavalry',{count:8,formation:'column',x:0,z:44});
  tick(game,42);
  if (width===1) {
    assert.ok(resizeSquad(game,team,g.id,1).ok);
    tick(game,450);
    assert.equal(g.reforming,false);
  }
  const first=g.ids[0],last=g.ids.at(-1);
  assert.ok(redirect(game,team,first,3,10*side,g.id,undefined,[{x:0,z:32*side},{x:12,z:25*side}]));
  let curved=false;
  for (let i=0;i<1000;i++) {
    tick(game,1);
    const head=game.units.find(u=>u.id===first),tail=game.units.find(u=>u.id===last);
    if (head && tail && Math.abs(angleDifference(head.heading,tail.heading))>.25 && head.x>1) curved=true;
    if (i===210) head.hp=0;
  }
  assert.ok(curved);
  assert.equal(g.ids.length,7);
  assert.ok(Math.hypot(g.x-3,g.z-10*side)<.2,JSON.stringify([g.x,g.z]));
  assert.ok(game.units.every(u=>u.order==='waiting'));
  assert.ok(rankError(game,g)<=.06);
});

test('mounted line turns around a fixed center and settles to the requested heading',()=>{
  const game=battle(),g=deployLot(game,0,'cavalry',{formation:'line',count:8});
  tick(game,42);
  const x=game.units.reduce((sum,u)=>sum+u.x,0)/game.units.length;
  const z=game.units.reduce((sum,u)=>sum+u.z,0)/game.units.length;
  assert.ok(turnSquad(game,0,g.id,Math.PI/2).ok);
  assert.equal(g.angle,-Math.PI/2);
  tick(game,500);
  assert.equal(g.reforming,false);
  assert.ok(Math.hypot(g.x-x,g.z-z)<.001);
  assert.ok(game.units.every(u=>Math.abs(angleDifference(u.heading,Math.PI/2))<=mountedHeadingTolerance));
});

for (const formation of ['line','column','skein']) {
  test(`mounted riders finish a ${formation} reform only once their slots and headings agree`,()=>{
    for (const team of [0,1]) {
      const game=battle(),squad=deployLot(game,team,'cavalry',{count:8,x:14,z:38});
      const heading=team ? -.6 : 2.5;
      tick(game,42);
      assert.ok(turnSquad(game,team,squad.id,heading).ok);
      for (let i=0;i<200 && squad.reforming;i++) tick(game,1);
      assert.ok(!squad.reforming);
      assert.ok(reform(game,team,squad.id,formation).ok);
      const aligned=()=>game.units.every(unit=>Math.abs(angleDifference(heading,unit.heading))<=mountedHeadingTolerance+1e-8);
      let correctingHeading=false;
      for (let i=0;i<240 && squad.reforming;i++) {
        tick(game,1);
        if (rankError(game,squad)<=.06 && !aligned()) {
          assert.ok(squad.reforming,'Position alone completed the reform');
          correctingHeading=true;
        }
      }
      assert.ok(correctingHeading);
      assert.ok(!squad.reforming && aligned());
      assert.ok(rankError(game,squad)<=.06+1e-8);
      const poses=()=>game.units.map(({x,z,heading})=>[x,z,heading]);
      const finished=poses();
      tick(game,40);
      assert.deepEqual(poses(),finished);
      assert.ok(reform(game,team,squad.id,'free').ok);
      assert.equal(squad.slots,undefined);
      assert.ok(!squad.reforming);
      assert.deepEqual(poses(),finished);
    }
  });
}

for (const team of [0,1]) test('opposite mounted columns finish passing a dense friendly crowd, team '+team,()=>{
  const game=battle(), side=team ? -1 : 1;
  game.passiveCombat=true;
  const first=deployLot(game,team,'cavalry',{formation:'column',count:8,x:0,z:49});
  const crowd=deployLot(game,team,'soldier',{count:20,x:0,z:36});
  const second=deployLot(game,team,'cavalry',{formation:'column',count:8,x:0,z:22});
  tick(game,42);
  assert.ok(rallySquads(game,team,[first.id],0,10*side));
  assert.ok(rallySquads(game,team,[second.id],0,49*side));
  tick(game,750);
  for (const [squad,z] of [[first,10],[second,49]]) {
    assert.ok(Math.hypot(squad.x,squad.z-z*side)<.12);
    assert.ok(game.units.filter(u=>u.squad===squad.id).every(u=>u.order==='waiting'));
    assert.ok(rankError(game,squad)<=.06, 'Nominal ranks at arrival');
  }
  assert.ok(Math.hypot(crowd.x,crowd.z-36*side)<.65);
});

test('a mounted Line keeps its Turn heading after a completed rally',()=>{
  const game=battle();
  game.passiveCombat=true;
  const squad=deployLot(game,0,'cavalry',{formation:'line',count:8,x:14,z:39});
  assert.ok(rallySquads(game,0,[squad.id],27,16));
  tick(game,644);
  assert.ok(game.units.every(unit=>unit.order==='waiting'));
  const heading=Math.PI/2;
  assert.ok(turnSquad(game,0,squad.id,heading).ok);
  const pivot={x:squad.x,z:squad.z};
  assert.ok(Math.hypot(pivot.x-27,pivot.z-16)>.12);
  assert.ok(game.units.every(unit=>unit.rallyX===pivot.x && unit.rallyZ===pivot.z));
  for (let i=0;i<500 && squad.reforming;i++) tick(game,1);
  assert.equal(squad.reforming,false);
  const poses=()=>game.units.map(({x,z,heading})=>[x,z,heading]);
  const atFinish=poses();
  tick(game,120);
  assert.deepEqual({x:squad.x,z:squad.z},pivot);
  assert.deepEqual(poses(),atFinish);
  assert.ok(game.units.every(unit=>unit.order==='waiting'
    && Math.abs(angleDifference(unit.heading,heading))<=mountedHeadingTolerance));
  assert.ok(rankError(game,squad)<=.06);
  assert.ok(rallySquads(game,0,[squad.id],37,16));
  tick(game,20);
  assert.ok(squad.x>pivot.x+1);
  assert.ok(game.units.every(unit=>unit.rallyX===37 && unit.rallyZ===16));
});

test('a mounted Turn crosses zero in either direction and accepts a small cap error',()=>{
  const game=battle(),squad=deployLot(game,0,'cavalry',{formation:'line'});
  const [rider]=game.units;
  const radians=degrees=>degrees*Math.PI/180;
  tick(game,42);
  const {x,z}=rider;
  const turnTo=(degrees,sign)=>{
    assert.ok(turnSquad(game,0,squad.id,radians(degrees)).ok);
    for (let i=0;i<60 && squad.reforming;i++) {
      const before=rider.heading;
      tick(game,1);
      if (sign) assert.ok(angleDifference(rider.heading,before)*sign>=-1e-8);
      assert.deepEqual([rider.x,rider.z],[x,z]);
    }
    assert.equal(squad.reforming,false);
    assert.ok(Math.abs(angleDifference(radians(degrees),rider.heading))<=mountedHeadingTolerance);
  };
  turnTo(-10);
  turnTo(10,1);
  turnTo(-10,-1);
  const atRest=rider.heading;
  turnTo(atRest*180/Math.PI+.5);
  tick(game,80);
  assert.equal(rider.heading,atRest);
});

test('a moving Column turns, preserves its checkpoints and reaches the board edge',()=>{
  const game=battle(), squad=deployLot(game,0,'cavalry',{formation:'column',count:8,x:57,z:39});
  game.passiveCombat=true;
  tick(game,42);
  assert.ok(redirect(game,0,squad.ids[0],88,10,squad.id,undefined,[{x:60,z:24},{x:73,z:16}]));
  tick(game,28);
  const position={x:squad.x,z:squad.z}, route=structuredClone(game.rallyRoutes[squad.id]);
  assert.ok(turnSquad(game,0,squad.id,-Math.PI/2).ok);
  assert.equal(squad.angle,-3*Math.PI/2);
  assert.equal(turnSquad(game,0,squad.id,0).ok,false);
  assert.deepEqual(game.rallyRoutes[squad.id],route);
  tick(game,12);
  assert.ok(Math.hypot(squad.x-position.x,squad.z-position.z)>.1);
  tick(game,1100);
  assert.equal(game.rallyRoutes,undefined);
  assert.ok(game.units.every(u=>Math.abs(u.x)<=89.26 && u.order==='waiting'));
  assert.ok(Math.hypot(squad.x-88,squad.z-10)<3.2);
  assert.ok(rankError(game,squad)<=.06);
});

test('a blocked mounted column clears the same route when the barricade is removed',()=>{
  const game=battle(), squad=deployLot(game,0,'cavalry',{formation:'column',count:8,x:4,z:48});
  game.passiveCombat=true;
  game.barricades.push({id:++game.serial,team:0,x:0,z:34,halfWidth:89,halfDepth:.4,hp:100});
  assert.ok(rallySquads(game,0,[squad.id],4,12));
  tick(game,200);
  assert.ok(game.units.every(u=>u.z>=35.14-1e-8));
  game.barricades=[];
  tick(game,600);
  assert.ok(Math.hypot(squad.x-4,squad.z-12)<.12);
  assert.ok(rankError(game,squad)<=.06);
});

test('a mounted Column comes to rest after catching its slots and moves on a new rally',()=>{
  const game=battle(),squad=deployLot(game,0,'cavalry',{formation:'column',count:8,x:14,z:39});
  game.passiveCombat=true;
  assert.ok(rallySquads(game,0,[squad.id],27,16));
  tick(game,280);
  assert.ok(Math.hypot(squad.x-27,squad.z-16)<.12);
  assert.ok(game.units.every(u=>u.order==='waiting'));
  const poses=()=>game.units.map(({x,z,heading})=>[x,z,heading]);
  const stopped=poses();
  for (let i=0;i<80;i++) {
    tick(game,1);
    assert.deepEqual(poses(),stopped);
  }
  assert.ok(rankError(game,squad)<=.006+1e-8);
  assert.ok(rallySquads(game,0,[squad.id],35,8));
  tick(game,280);
  assert.ok(Math.hypot(squad.x-35,squad.z-8)<.12);
  assert.ok(game.units.every(u=>u.order==='waiting'));
});

test('a Column can stop after a short rally, reverse and claim a tower',()=>{
  const game=battle(), tower=game.towers[0];
  game.time=TOWER_UNLOCK_TIME;
  game.passiveCombat=true;
  const squad=deployLot(game,0,'cavalry',{formation:'column',count:8,x:tower.x,z:31});
  assert.ok(rallySquads(game,0,[squad.id],tower.x,32));
  tick(game,360);
  assert.ok(Math.abs(squad.z-32)<.12 && rankError(game,squad)<=.06);
  const stopped=game.units.map(({x,z})=>[x,z]);
  tick(game,40);
  assert.deepEqual(game.units.map(({x,z})=>[x,z]),stopped);
  assert.ok(rallySquads(game,0,[squad.id],tower.x,tower.z));
  tick(game,500);
  assert.equal(tower.owner,0);
  assert.ok(rankError(game,squad)<=.06);
});

test('the charge rejects passive mode, preserves validation on pause and recovers when its target disappears',()=>{
  const {game,squad,foe,rider}=duel();
  game.passiveCombat=true;
  const before=JSON.stringify(game);
  assert.equal(chargeSquad(game,0,squad.id,foe.id).ok,false);
  assert.equal(JSON.stringify(game),before);
  delete game.passiveCombat;
  assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  const paused=JSON.stringify(game);
  step(game,0);
  assert.equal(JSON.stringify(game),paused);
  const ally=deployLot(game,0,'cavalry',{x:40});
  const serial=game.serial;
  assert.equal(linkSquads(game,0,[squad.id,ally.id]),false);
  assert.equal(mergeSelectedSquads(game,0,[squad.id,ally.id]).ok,false);
  assert.equal(game.serial,serial);
  tick(game,22);
  foe.hp=0;
  tick(game,2);
  assert.equal(squad.chargePhase,'recovering');
  assert.equal(rider.hp,78);
  tick(game,101);
  assert.equal(squad.chargePhase,undefined);
  assert.equal(chargeSquad(game,0,squad.id,foe.id).ok,false);
});

for (const action of ['march','general rally','passive mode']) test(action+' cancels the accepted charge',()=>{
  const {game,squad,rider,foe}=duel();
  if (action==='march') Object.assign(rider,{order:'waiting',hold:false});
  assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  if (action==='march') assert.ok(march(game,0));
  else if (action==='general rally') assert.ok(setRally(game,0,20,35));
  else game.passiveCombat=true;
  tick(game,2);
  assert.equal(squad.chargePhase,'recovering');
  assert.equal(foe.hp,100);
});

test('the charge targets surviving members, then cannot arm rear riders after the impact window',()=>{
  const game=battle(), squad=deployLot(game,0,'cavalry',{count:3,formation:'column',x:14,z:39});
  const enemy=deployLot(game,1,'soldier',{count:2,formation:'block',x:14,z:30});
  const [front,middle,rear]=squad.ids.map(id=>game.units.find(u=>u.id===id));
  const [chosen,survivor]=enemy.ids.map(id=>game.units.find(u=>u.id===id));
  Object.assign(chosen,{x:14,z:17,hp:100,hit:100});
  Object.assign(survivor,{x:14,z:18,hp:100,hit:100});
  // Keep the survivor's defended slot with the relocated fixture. After
  // the breakthrough it will otherwise march back to the deployment zone.
  const [dx,dz]=enemy.slots[enemy.ids.indexOf(survivor.id)];
  enemy.defendX=enemy.x=survivor.x-dx;
  enemy.defendZ=enemy.z=survivor.z-dz;
  Object.assign(middle,{x:37,z:40});
  Object.assign(rear,{x:68,z:39});
  assert.ok(chargeSquad(game,0,squad.id,chosen.id).ok);
  chosen.hp=0;
  for (let i=0;i<180 && survivor.hp===100;i++) tick(game,1);
  assert.equal(survivor.hp,92);
  assert.equal(squad.chargePhase,'melee');
  assert.ok(Math.hypot(rear.x-survivor.x,rear.z-survivor.z)>10);
  for (const rider of [front,middle]) Object.assign(rider,{x:rider.x+25,hit:100,stagger:100});
  for (let i=0;i<500 && survivor.hp===92;i++) tick(game,1);
  assert.equal(survivor.hp,88);
  assert.equal(squad.chargePhase,undefined);
});

test('the first charge hit against a cohesive Block uses the same protection and economic credit',()=>{
  const game=battle(), riderGroup=deployLot(game,0,'cavalry',{x:14,z:40});
  const block=deployLot(game,1,'soldier',{count:4,formation:'block',x:14,z:28});
  const enemies=game.units.filter(u=>u.squad===block.id);
  for (const foe of enemies) { foe.hp=100; foe.hit=100; }
  const meter=game.upgradeCharge[0];
  assert.ok(chargeSquad(game,0,riderGroup.id,enemies[0].id).ok);
  for (let i=0;i<400 && enemies.every(u=>u.hp===100);i++) tick(game,1);
  const damage=enemies.reduce((loss,u)=>loss+100-u.hp,0);
  assert.ok(Math.abs(damage-7.2)<1e-7,String(damage));
  assert.ok(Math.abs(game.upgradeCharge[0]-meter-damage)<1e-7);
});

test('a castle loss clears the active charge and prevents new ones',()=>{
  const {game,squad,foe}=duel();
  assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  const attacker=deployLot(game,1,'soldier',{x:0,z:30});
  Object.assign(game.units.find(u=>u.squad===attacker.id),{z:CASTLE_Z-2,hold:false,destination:'castle',order:'march'});
  game.hp[0]=1;
  tick(game,1);
  assert.equal(game.winner,1);
  assert.equal(squad.chargePhase,undefined);
  assert.equal(chargeSquad(game,0,squad.id,foe.id).ok,false);
});

test('a lethal charge credits only the remaining hit points',()=>{
  const {game,squad,foe}=duel({type:'archer'});
  foe.hp=7;
  const credit=game.upgradeCharge[0];
  assert.ok(chargeSquad(game,0,squad.id,foe.id).ok);
  for (let i=0;i<200 && game.units.includes(foe);i++) tick(game,1);
  assert.ok(!game.units.includes(foe));
  assert.equal(game.upgradeCharge[0]-credit,7);
  tick(game,1);
  assert.equal(squad.chargePhase,'recovering');
});
