import assert from 'node:assert/strict';
import test from 'node:test';
import {create,deploy,linkSquads,mergeSelectedSquads,snapshot,splitOptions,splitSquad,step} from '../dist/game.js?v=horse-archer1';
import {executeOrder,hostOrders} from '../dist/duel-orders.js?v=player-placement1';

function field(options) {
  const game=create(options);
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function recruit(game,x,z,formation='block',team=0,count=18) {
  game.villages[team].soldier.stock.push(count);
  assert.ok(deploy(game,team,x,z,'soldier',true,{formation}));
  return game.squads.at(-1);
}

test('a guest splits a linked squad once and both formations settle and accept a new order',()=>{
  const game=field();
  const parent=recruit(game,0,-26,'block',1), ally=recruit(game,16,-26,'line',1);
  assert.ok(linkSquads(game,1,[parent.id,ally.id]));
  const linked=parent.moveGroup;
  const units=game.units.filter(unit=>unit.squad===parent.id);
  units[0].hp=19;
  units[0].role='shieldbearer';
  const properties=units.map(({id,hp,type,level,role})=>({id,hp,type,level,role}));
  const accept=hostOrders(1,5);
  const options=splitOptions(game,1,parent.id);
  assert.deepEqual(new Map(options.map(({key,count})=>[key,count])),new Map([['soldier',17],['soldier:shieldbearer',1]]));
  const order={id:1,round:5,action:'split',squad:parent.id,counts:{soldier:6,'soldier:shieldbearer':1}};
  assert.equal(accept(game,{...order,round:4}),null);
  assert.equal(executeOrder(game,0,order).ok,false);
  const reply=accept(game,JSON.parse(JSON.stringify(order)));
  assert.equal(reply.ok,true,reply.reason);
  assert.deepEqual(accept(game,order),reply);
  const child=game.squads.find(group=>group.id===reply.squadId);
  assert.equal(game.squads.length,3);
  assert.equal(parent.ids.length,11);
  assert.equal(parent.moveGroup,linked);
  assert.equal(ally.moveGroup,linked);
  assert.equal(child.ids.length,7);
  assert.equal(child.moveGroup,undefined);
  assert.equal(child.formation,'free');
  assert.equal(units[0].squad,child.id);
  assert.deepEqual(units.map(({id,hp,type,level,role})=>({id,hp,type,level,role})),properties);
  assert.equal(snapshot(game,1).units.filter(unit=>unit.squad===child.id).length,7);
  const advance=()=>{ for (let i=0;i<500;i++) step(game,.05); };
  advance();
  assert.ok(parent.cohesive && !child.reforming);
  assert.equal(executeOrder(game,1,{action:'rally',squads:[child.id],x:child.x,z:-15}).ok,true);
  advance();
  assert.ok(Math.abs(child.z+15)<3 && !child.reforming);
  assert.equal(parent.moveGroup,linked);
});

test('a merged squad splits by type and drops a formation that requires shields',()=>{
  const game=field();
  const a=recruit(game,-3,25,'line',0,2), b=recruit(game,3,26,'line',0,2);
  const merge=mergeSelectedSquads(game,0,[a.id,b.id]);
  assert.ok(merge.ok);
  for (let i=0;i<200 && game.squads.length!==1;i++) step(game,.05);
  const [parent]=game.squads;
  assert.ok(parent.fromMerge);
  // The current Merge command is homogeneous. Exercise a mixed roster explicitly.
  parent.formation='shield-wall';
  const [bow,shield]=game.units.filter(unit=>unit.squad===parent.id);
  bow.type='archer';
  shield.role='shieldbearer';
  const before=JSON.stringify(game);
  assert.equal(splitSquad(game,0,parent.id,{archer:2}).ok,false);
  assert.equal(splitSquad(game,0,parent.id,{soldier:0}).ok,false);
  assert.equal(JSON.stringify(game),before);
  const result=splitSquad(game,0,parent.id,{archer:1});
  assert.equal(result.ok,true);
  const child=game.squads.at(-1);
  assert.deepEqual(child.ids,[bow.id]);
  assert.equal(child.type,'archer');
  assert.equal(child.formation,'free');
  assert.equal(parent.formation,'shield-wall');
  assert.equal(shield.squad,parent.id);
});

test('staged split keeps both footprints in the deployment area',()=>{
  const game=field({phased:true});
  const parent=recruit(game,0,26);
  const order={action:'split',squad:parent.id,counts:{soldier:8},phaseEndsAt:game.phaseEndsAt};
  assert.equal(executeOrder(game,0,{...order,phaseEndsAt:-1}).ok,false);
  const result=executeOrder(game,0,order);
  assert.equal(result.ok,true,result.reason);
  const child=game.squads.at(-1);
  assert.equal(child.stagingZone,parent.stagingZone);
  assert.ok(game.units.every(unit=>unit.staged));
  assert.ok(parent.cohesive);
  assert.equal(child.formation,'free');
});
