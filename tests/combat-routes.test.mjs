import assert from 'node:assert/strict';
import test from 'node:test';
import {executeOrder,hostOrders} from '../dist/duel-orders.js';
import {create,orderTrajectories,snapshot,step} from '../dist/game.js?v=horse-archer1';

function encounter(linked) {
  const game=create({season:'summer'});
  game.units=[];
  game.nextWaveAt=Infinity;
  const guest=hostOrders(1,1);
  let id=0;
  function order(command) {
    assert.ok(guest(game,{...command,round:1,id:++id}).ok,command.action);
  }
  function deploy(team,z) {
    game.villages[team].soldier.stock.push(1);
    const command={action:'deploy',troop:'soldier',formation:'line',x:0,z};
    if (team) order(command);
    else assert.ok(executeOrder(game,team,command).ok);
    return game.units.at(-1);
  }
  const lead=deploy(1,-25), allies=[lead];
  if (linked) {
    allies.push(deploy(1,-30));
    order({action:'link',squads:allies.map(unit=>unit.squad)});
  }
  const blocker=deploy(0,21), target=deploy(0,25);
  blocker.hp=target.hp=8;
  const checkpoint=unit=>({x:unit.x,z:unit.z,target:String(unit.squad)});
  // The second checkpoint will already be dead when the first is cleared.
  order({action:'redirect',unit:lead.id,squad:lead.squad,x:8,z:14,
    waypoints:[checkpoint(target),checkpoint(blocker),{x:8,z:25}]});
  function until(predicate,message) {
    for (let i=0;i<800 && !predicate();i++) step(game,.05);
    assert.ok(predicate(),message);
  }
  const at=(x,z,tolerance=.25)=>allies.every((unit,i)=>Math.hypot(unit.x-x,unit.z-z+5*i)<tolerance);
  const settled=(x,z)=>at(x,z) && allies.every(unit=>unit.order==='waiting');
  until(()=>blocker.hp<8,'The interposed soldier must be hit');
  assert.ok(blocker.hp>0,'The blocker must survive the first blow');
  assert.equal(target.hp,8);
  const routes=orderTrajectories(snapshot(game,1),1);
  assert.equal(routes.length,allies.length);
  for (const route of routes) assert.deepEqual(route[1],{x:target.x,z:target.z,kind:'attack'});
  return {order,lead,blocker,target,until,at,settled};
}

for (const linked of [false,true]) {
  const group=linked ? 'battalion' : 'squad';
  test(`a ${group} clears a blocker, resumes its attack and completes the remaining route`,()=>{
    const {order,lead,blocker,target,until,at,settled}=encounter(linked);
    until(()=>blocker.hp===0,'The blocker survived');
    assert.equal(target.hp,8);
    until(()=>target.hp===0,'The original attack was lost');
    until(()=>at(8,25,.81),'The regrouped attackers skipped the bend');
    until(()=>settled(8,14),'The route did not finish in formation');
    order({action:'rally',squads:[lead.squad],x:14,z:14});
    until(()=>settled(14,14),'The next order failed');
  });

  test(`a replacement order cancels the ${group} route during contact`,()=>{
    const {order,lead,target,until,settled}=encounter(linked);
    order({action:'rally',squads:[lead.squad],x:0,z:10});
    until(()=>settled(0,10),'The attackers failed to follow the replacement order');
    assert.equal(target.hp,8);
  });
}
