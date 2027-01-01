import assert from 'node:assert/strict';
import test from 'node:test';
import {create,step,snapshot,cavalry,soldier} from '../dist/game.js?v=breakthrough1';
import {executeOrder,hostOrders} from '../dist/duel-orders.js?v=breakthrough1';
import {rankStep} from '../dist/formations.js';
import {createStateSender,createStateReceiver} from '../dist/state-sync.js';

const dt=.05;
// Seed 27 has an open, nearly level clearing around this point.
const fileX=-42,frontZ=-10;

function battle(phased) {
  const game=create({phased,season:'summer',mapSeed:27});
  const guest=hostOrders(1,1);
  let id=0;
  function order(team,command) {
    const message={...command,round:1,id:++id};
    const result=team ? guest(game,message) : executeOrder(game,team,message);
    assert.ok(result.ok,command.action+' '+result.reason);
    return message;
  }
  function deploy(team,troop,count,formation) {
    game.villages[team][troop].stock.push({count});
    order(team,{action:'deploy',troop,formation,x:0,z:team ? -45 : 45});
    const squad=game.squads.at(-1);
    assert.equal(squad.ids.length,count);
    return squad;
  }
  function start() {
    if (phased) {
      for (const team of [0,1]) order(team,{action:'preparation-ready',phaseEndsAt:game.phaseEndsAt,ready:true});
      assert.equal(game.phase,'battle');
    }
    for (let i=0;i<60;i++) step(game,dt);
  }
  // Translate settled formations without moving their individual slots or changing orders.
  function place(squad,z) {
    const members=game.units.filter(u=>u.squad===squad.id);
    for (const unit of members) {
      const [xOffset,zOffset]=squad.slots[squad.ids.indexOf(unit.id)];
      assert.ok(Math.hypot(unit.x-squad.x-xOffset,unit.z-squad.z-zOffset)<.13);
      unit.x=fileX+xOffset;
      unit.z=z+zOffset;
    }
    Object.assign(squad,{x:fileX,z,defendX:fileX,defendZ:z});
    return members;
  }
  // Refresh host visibility after translating the ranks, before targeting.
  function refreshSight() {
    for (let i=0;i<5;i++) step(game,dt);
  }
  const sender=createStateSender(),receiver=createStateReceiver();
  function publish() {
    const packet=sender.update(1,snapshot(game,1));
    return receiver.update(JSON.parse(JSON.stringify(packet)));
  }
  return {game,order,deploy,start,place,refreshSight,guest,publish};
}

test('guest cavalry charges through a surviving line in a phased duel',()=>{
  const {game,order,deploy,start,place,refreshSight,guest,publish}=battle(true);
  const line=deploy(0,'soldier',9,'line');
  const riders=deploy(1,'cavalry',3,'line');
  order(0,{action:'resize',squad:line.id,columns:9});
  start();
  const guards=place(line,frontZ);
  const horses=place(riders,frontZ-12);
  refreshSight();
  assert.ok(guards.every(u=>u.z===frontZ));
  const target=guards.find(u=>u.x===fileX);
  assert.ok(publish().units.some(u=>u.id===target.id));
  order(1,{action:'posture',squads:[riders.id],posture:'assault'});
  const request=order(1,{action:'charge',squad:riders.id,target:target.id});
  for (let i=0;i<140;i++) {
    step(game,dt);
    if (i===40) {
      assert.equal(riders.chargePhase,'charging');
      assert.ok(guest(game,{...request}).ok);
      assert.equal(riders.chargePhase,'charging');
    }
    if (horses.every(u=>u.z>frontZ+cavalry.radius+soldier.radius)) {
      const view=publish();
      for (const horse of horses) assert.equal(view.units.find(u=>u.id===horse.id).z,horse.z);
      assert.ok(horses.every(u=>u.hp>0 && Math.abs(u.x-fileX)<4*rankStep(soldier.radius)));
      assert.ok(guards.every(u=>u.hp>0));
      return;
    }
  }
  assert.fail('Cavalry stopped before clearing the line');
});

test('a guest infantry block pushes a living guard off its post in continuous play',()=>{
  const {game,order,deploy,start,place,refreshSight,publish}=battle(false);
  const line=deploy(0,'soldier',3,'line');
  const block=deploy(1,'soldier',9,'block');
  start();
  const guards=place(line,frontZ);
  const center=guards.find(u=>u.x===fileX);
  const soldiers=place(block,frontZ-2*soldier.radius-rankStep(soldier.radius));
  refreshSight();
  order(1,{action:'posture',squads:[block.id],posture:'assault'});
  order(1,{action:'attack',squads:[block.id],target:center.id});
  assert.ok(publish().units.some(u=>u.id===center.id));
  for (let i=0;i<60;i++) step(game,dt);
  assert.ok(soldiers.some(u=>u.z>frontZ-soldier.radius));
  assert.ok(center.hp>0 && center.z>frontZ+.5);
  assert.equal(publish().units.find(u=>u.id===center.id).z,center.z);
});
