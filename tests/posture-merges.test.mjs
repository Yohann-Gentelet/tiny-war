import assert from 'node:assert/strict';
import test from 'node:test';
import {create,deploy,linkSquads,mergeSelectedSquads,mergeSquads,orderTrajectories,
  rallySquads,setPosture,snapshot,splitSquad,step} from '../dist/game.js?v=breakthrough1';
import {hostOrders} from '../dist/duel-orders.js';

function field(phased=false) {
  const game=create({phased});
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function recruit(game,x,posture,{team=0,count=1,formation='free'}={}) {
  game.villages[team].soldier.stock.push(count);
  assert.ok(deploy(game,team,x,team ? -26 : 26,'soldier',true,formation));
  const squad=game.squads.at(-1);
  if (squad.posture!==posture) assert.ok(setPosture(game,team,[squad.id],posture));
  return squad;
}

function advance(game,count) {
  for (let i=0;i<count;i++) step(game,.05);
}

const mergeVisible=game=>orderTrajectories(snapshot(game,0),0).some(route=>route.some(point=>point.kind==='merge'));

for (const reverse of [false,true]) {
  test(`an adjacent mixed merge requires an explicit posture (reverse selection: ${reverse})`,()=>{
    const game=field(), a=recruit(game,0,'hold'), b=recruit(game,1.5,'engage');
    const ids=reverse ? [b.id,a.id] : [a.id,b.id];
    const before=JSON.stringify(game);
    for (const invalid of [undefined,null,'advance',true,['hold']]) {
      assert.equal(mergeSquads(game,0,...ids,invalid).ok,false);
      assert.equal(mergeSelectedSquads(game,0,ids,invalid).ok,false);
      assert.equal(JSON.stringify(game),before);
    }
    const merged=mergeSelectedSquads(game,0,ids,'assault');
    assert.ok(merged.ok,merged.reason);
    assert.equal(game.squads[0].id,merged.squadId);
    assert.equal(game.squads[0].posture,'assault');
    assert.equal(game.squads[0].hold,true);
    assert.deepEqual(game.units.map(unit=>unit.squad),[merged.squadId,merged.squadId]);
  });
}

test('a homogeneous merge retains the posture without a choice',()=>{
  const game=field(), a=recruit(game,0,'engage'), b=recruit(game,1.5,'engage');
  assert.equal(mergeSquads(game,0,a.id,b.id,'assault').ok,false);
  assert.ok(mergeSquads(game,0,a.id,b.id).ok);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['engage']);
});

test('one different posture anywhere in a connected selection requires a choice',()=>{
  const game=field(), ids=['hold','hold','engage'].map((posture,i)=>recruit(game,i*1.5,posture).id);
  assert.equal(mergeSelectedSquads(game,0,ids).ok,false);
  assert.ok(mergeSelectedSquads(game,0,ids,'engage').ok);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['engage']);
  assert.equal(game.squads[0].ids.length,3);
});

for (const pair of [false,true]) {
  test(`the host stages one mixed merge and replays both results (pair: ${pair})`,()=>{
    const game=field(true), accept=hostOrders(1,3);
    const a=recruit(game,-7,'assault',{team:1,count:4}), b=recruit(game,7,'hold',{team:1,count:4});
    const request={round:3,id:1,action:'merge',...(pair ? {first:a.id,second:b.id} : {squads:[b.id,a.id]})};
    const before=JSON.stringify(game);
    assert.equal(accept(game,{...request,round:2,posture:'engage'}),null);
    const refused=accept(game,request);
    assert.equal(refused.ok,false);
    assert.deepEqual(accept(game,{...request,posture:'engage'}),refused);
    assert.equal(JSON.stringify(game),before);
    const reply=accept(game,{...request,id:2,posture:'engage'});
    assert.ok(reply.ok,reply.reason);
    assert.deepEqual(accept(game,{...request,id:2,posture:'hold'}),reply);
    assert.equal(game.squads.length,1);
    assert.equal(game.squads[0].id,reply.squadId);
    assert.equal(snapshot(game,1).squads[0].posture,'engage');
    assert.ok(game.units.every(unit=>unit.staged && unit.squad===reply.squadId));
  });
}

function approaching() {
  const game=field(), a=recruit(game,-8,'hold'), b=recruit(game,8,'assault');
  const order=mergeSquads(game,0,a.id,b.id,'engage');
  assert.ok(order.ok,order.reason);
  advance(game,10);
  assert.ok(b.x<8 && b.x>0);
  assert.equal(mergeVisible(game),true);
  assert.equal(game.pendingMerges[0].posture,'engage');
  assert.deepEqual(snapshot(game,1).pendingMerges??[],[]);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['hold','assault']);
  return {game,a,b};
}

test('the approach applies the choice only on arrival and releases the merged squad for a new order',()=>{
  const {game}=approaching();
  advance(game,180);
  assert.deepEqual(game.pendingMerges,[]);
  assert.equal(mergeVisible(game),false);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['engage']);
  const [merged]=game.squads;
  assert.ok(rallySquads(game,0,[merged.id],merged.x,16));
  advance(game,150);
  assert.ok(Math.abs(merged.z-16)<4 && game.units.every(unit=>unit.order==='waiting'));
  assert.equal(merged.posture,'engage');
});

test('a repeated posture or a change to the chosen posture keeps the approach',()=>{
  const {game,a,b}=approaching();
  assert.ok(setPosture(game,0,[b.id],b.posture));
  assert.ok(setPosture(game,0,[a.id],'engage'));
  assert.equal(mergeVisible(game),true);
  advance(game,180);
  assert.deepEqual(game.squads.map(squad=>squad.posture),['engage']);
});

test('new contact at the meeting point prevents the pending choice from being applied',()=>{
  const {game,a,b}=approaching();
  recruit(game,0,'hold',{team:1});
  Object.assign(game.units[1],{x:a.x+1.5,z:a.z});
  Object.assign(game.units[2],{x:a.x,z:a.z-1.08});
  step(game,.05);
  assert.deepEqual(game.pendingMerges,[]);
  assert.ok(game.squads.includes(a) && game.squads.includes(b));
  assert.deepEqual([a.posture,b.posture],['hold','assault']);
});

for (const interruption of ['combat','rally','posture']) {
  test(`${interruption} cancels the entire pending merge and its route`,()=>{
    const {game,a,b}=approaching();
    if (interruption==='combat') {
      recruit(game,0,'hold',{team:1});
      Object.assign(game.units.at(-1),{x:a.x,z:a.z-1.08});
      step(game,.05);
      assert.ok(a.engaged);
    } else if (interruption==='rally') {
      assert.ok(rallySquads(game,0,[a.id],a.x,16));
    } else {
      assert.ok(setPosture(game,0,[b.id],'hold'));
    }
    assert.deepEqual(game.pendingMerges,[]);
    assert.equal(mergeVisible(game),false);
    assert.equal(a.posture,'hold');
    assert.equal(b.posture,interruption==='posture' ? 'hold' : 'assault');
    assert.ok(game.squads.includes(a) && game.squads.includes(b));
  });
}

for (const phased of [false,true]) {
  test(`link preserves separate postures and split inherits the parent's (preparation: ${phased})`,()=>{
    const game=field(phased), a=recruit(game,-8,'assault',{count:8}), b=recruit(game,8,'hold');
    assert.ok(linkSquads(game,0,[a.id,b.id]));
    const result=splitSquad(game,0,a.id,{soldier:3});
    assert.ok(result.ok,result.reason);
    const child=game.squads.find(group=>group.id===result.squadId);
    assert.equal(a.moveGroup,b.moveGroup);
    assert.equal(child.moveGroup,undefined);
    assert.deepEqual([a.posture,b.posture,child.posture],['assault','hold','assault']);
  });
}

function remnant(game,posture) {
  const source=recruit(game,0,posture,{count:8});
  for (const unit of game.units.slice(1)) unit.hp=0;
  Object.assign(game.units[0],{x:0,z:26});
  step(game,.05);
  return source;
}

test('a change at the receiving end stops an automatic approach immediately',()=>{
  const game=field(), source=remnant(game,'assault'), target=recruit(game,10,'assault');
  advance(game,45);
  const before=source.x;
  assert.ok(before>0);
  assert.ok(setPosture(game,0,[target.id],'engage'));
  step(game,.05);
  assert.equal(source.x,before);
  advance(game,140);
  assert.equal(game.units[0].squad,source.id);
});

for (const posture of ['hold','engage','assault']) {
  test(`${posture} survivors only reinforce matching squads and respect the defended point`,()=>{
    for (const [x,other,joins] of [[1.5,posture,true],[1.5,posture==='hold' ? 'assault' : 'hold',false],[10,posture,posture==='assault']]) {
      const game=field(), source=remnant(game,posture);
      const target=recruit(game,x,other);
      const point=[target.defendX,target.defendZ];
      advance(game,180);
      assert.equal(game.units[0].squad,joins ? target.id : source.id);
      assert.equal(target.posture,other);
      assert.deepEqual([target.defendX,target.defendZ],point);
      if (!joins) assert.ok(Math.abs(source.x)<.01);
    }
  });
}
