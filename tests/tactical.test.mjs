import assert from 'node:assert/strict';
import test from 'node:test';
import {create as createMatch, deploy, mergeSquads, previewDeploy, redirect, reform, snapshot, step, troopStats, upgrade} from '../dist/game.js';
import {hostOrders} from '../dist/duel-orders.js';
import {rankStep} from '../dist/formations.js';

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

function sendSquad(game,{team=0,type='soldier',x=0,z=25,hold=false,formation='line',count=troopStats(type).size,level=1}={}) {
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

test('economy preserves old and trained stock, placement, house level and upgrade progress',()=>{
  const game=create();
  step(game,23);
  for (const village of game.villages) for (const house of Object.values(village)) {
    assert.deepEqual(house,{level:0,stock:[],progress:0});
  }
  assert.ok(upgrade(game,0,'soldier'));
  assert.ok(upgrade(game,1,'soldier'));
  assert.equal(upgrade(game,0,'archer'),false);
  step(game,16);
  for (const team of [0,1]) {
    const sign=team ? -1 : 1, house=game.villages[team].soldier;
    const trained=house.stock[0];
    house.stock.unshift(3);
    game.upgradeCharge[team]=650;
    assert.ok(upgrade(game,team,'soldier'));
    assert.ok(Math.abs(house.progress-14.75/15)<1e-8);
    assert.equal(deploy(game,team,0,sign*56),false);
    assert.deepEqual(house.stock,[3,trained]);
    const preview=previewDeploy(game,team,32,sign*20);
    assert.ok(preview.ok);
    assert.ok(deploy(game,team,32,sign*20));
    assert.deepEqual(game.units.filter(unit=>unit.team===team).map(({x,z,type})=>({x,z,type})),preview.positions);
    assert.ok(deploy(game,team,10,sign*30));
    assert.equal(game.units.filter(unit=>unit.team===team && unit.level===2).length,23);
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

  for (const wing of [-1,1]) {
    test(`only the near wing engages and rejoins after a brief contact (team ${team}, flank ${wing})`,()=>{
      const game=create(), group=sendSquad(game,{team});
      const onSide=game.units.filter(unit=>unit.x*wing>4.6);
      const edge=onSide[0];
      const marching=game.units.filter(unit=>unit!==edge).map(unit=>({unit,startZ:unit.z}));
      const enemy=enemyArcher(game,1-team,edge.x+wing*1.099,edge.z);
      step(game,.05);
      assert.equal(enemy.hp,96);
      assert.deepEqual(game.units.filter(unit=>unit.team===team && unit.hit>0).map(unit=>unit.id),[edge.id]);
      for (const {unit,startZ} of marching) {
        assert.ok(Math.abs((unit.z-startZ)/(team ? 1 : -1)-.105)<1e-8);
      }
      tick(game,4);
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
    game.units=game.units.filter(unit=>unit!==enemy);
    tick(game,20);
    assert.equal(game.squads.length,2);
    assert.ok(game.units.includes(wing));
  });
}

test('merge needs a continuous 2 s at the border, explicit order, and preserves every unit',()=>{
  const game=create();
  const a=sendSquad(game,{type:'archer',count:10,hold:true});
  const b=sendSquad(game,{type:'archer',count:12,x:8.84,hold:true,level:3});
  const order=()=>mergeSquads(game,0,a.id,b.id);
  tick(game,39);
  assert.equal(order().ok,false);
  tick(game,1);
  assert.equal(game.squads.length,2);
  assert.deepEqual(game.mergeable,[[a.id,b.id]]);
  b.ids.forEach(id=>{game.units.find(unit=>unit.id===id).x+=.01;});
  assert.equal(order().ok,false);
  tick(game,1);
  align(game,b);
  tick(game,40);
  Object.assign(game.units[0],{hp:8,hit:.37});
  const before=game.units.map(unit=>({...unit}));
  assert.ok(order().ok);
  assert.equal(game.squads.length,1);
  assert.equal(game.squads[0].hold,true);
  assert.deepEqual(game.units,before.map(unit=>({...unit,squad:game.squads[0].id})));
});

test('merge accepts the exact higher-level cap and rejects one extra, posture and changed combat',()=>{
  for (const [extra,hold,combat,expected] of [[0,true,false,true],[1,true,false,false],[0,false,false,false],[0,true,true,false]]) {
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

test('advancing archer squads can merge and continue moving',()=>{
  const game=create();
  const a=sendSquad(game,{type:'archer',count:2,x:-1.5});
  const b=sendSquad(game,{type:'archer',count:2,x:1.5});
  tick(game,40);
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
  assert.ok(Math.abs(block.z-(25-2.1*.88))<1e-8);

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
  tick(cavalryGame,1);
  assert.ok(rider.x>0);
  Object.assign(soldier,{x:rider.x-1.3,z:rider.z});
  Object.assign(archer,{x:rider.x+1.5,z:rider.z});
  tick(cavalryGame,1);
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
  Object.assign(attacker,{type:'soldier',hold:false,hit:0});
  game.villages[1].archer.level=0;
  game.upgradeCharge[1]=0;
  game.arrows.push({target:victim.id,team:1,damage:4,end:.05});
  tick(game,1);
  const loss=(4*.90+4)*(1-troopStats('soldier',10).resistance);
  assert.ok(Math.abs(victim.hp-(20-loss))<1e-8,JSON.stringify(victim));
  assert.ok(Math.abs(game.upgradeCharge[1]-loss)<1e-8);
});

test('a Block holds its ranks under sustained melee and survives the fifth blow',()=>{
  const game=create(), block=sendSquad(game,{formation:'block',count:3});
  const victim=game.units[0];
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
  assert.equal(victim.hp,8);
  assert.ok(Math.abs(victim.hit-.9)<1e-8);
  assert.deepEqual({x:victim.x,z:victim.z},{x:before[0].x,z:before[0].z});
  game.units=game.units.filter(unit=>unit!==foe);
  tick(game,100);
  assert.equal(a.reforming,false);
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
  stock(game,1,'soldier',20);
  stock(game,1,'soldier',20);
  const first={action:'deploy',id:1,round:0,x:0,z:-25,troop:'soldier',formation:'line'};
  assert.ok(previewDeploy(game,1,0,-25,'soldier','line').ok);
  const accepted=host(game,first);
  assert.ok(accepted.ok);
  assert.deepEqual(host(game,{...first,x:20}),accepted);
  assert.equal(game.villages[1].soldier.stock.length,1);
  assert.equal(host(game,{...first,id:2}).ok,false);
  assert.equal(game.villages[1].soldier.stock.length,1);
  assert.equal(hostOrders(1,1)(game,first),null);
  const received=JSON.parse(JSON.stringify(snapshot(game)));
  assert.deepEqual(received.squads[0].ids,game.squads[0].ids);
  assert.deepEqual(received.units,game.units);
  assert.equal(received.squads[0].formation,'line');
  assert.equal(received.squads[0].slots,undefined);
});

for (const team of [0,1]) {
  test(`a Line claims a tower and the host deploys a formed reserve from it (team ${team})`,()=>{
    const game=create(), tower=game.towers[team], host=hostOrders(team,0);
    const squad=sendSquad(game,{team,type:'cavalry',x:tower.x});
    assert.ok(game.units.every(unit=>unit.destination===tower.id && unit.squad===squad.id));
    tick(game,300);
    assert.equal(tower.owner,team);
    const rider=game.units.find(unit=>unit.squad===squad.id);
    assert.ok(redirect(game,team,rider.id,0,team ? 56 : -56,squad.id));
    assert.ok(game.units.every(unit=>unit.destination==='castle'));
    tick(game,70);
    stock(game,team,'cavalry',5);
    const order={id:1,round:0,action:'deploy',troop:'cavalry',formation:'line',spawn:tower.id,x:tower.x,z:tower.z};
    const reply=host(game,order);
    assert.ok(reply.ok,JSON.stringify(reply));
    assert.deepEqual(host(game,order),reply);
    assert.equal(tower.readyAt,game.time+20);
    const shared=snapshot(game);
    assert.equal(shared.towers[team].owner,team);
    assert.equal(shared.squads.at(-1).formation,'line');
    assert.equal(shared.squads.at(-1).ids.length,5);
  });
}
