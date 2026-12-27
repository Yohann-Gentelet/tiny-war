import assert from 'node:assert/strict';
import {fixture} from './combat-reference.mjs';
import {rankStep} from '../dist/formations.js';

export function breach(runtime,{team=0,reversed=false,type='soldier',losses=1,distance=1.15,rows=2}={}) {
  const {game,deploy,order,place,engine}=fixture(runtime,team);
  const side=team ? -1 : 1;
  const spacing=rankStep(engine.troopStats('soldier',1).radius);
  const attack=()=>deploy(1-team,{type,formation:'free'});
  const defend=()=>deploy(team,{count:rows*9});
  const [line,enemy]=reversed ? [attack(),defend()].reverse() : [defend(),attack()];
  game.time=4;
  if (rows===1) {
    order(team,{action:'resize',squad:line.id,columns:9});
    for (let i=0;i<200 && line.reforming;i++) engine.step(game,.05);
    assert.ok(!line.reforming);
  }

  const guards=place(line,0,side*(rows-1)*spacing/2);
  order(team,{action:'posture',squads:[line.id],posture:'hold'});
  const [target]=place(deploy(team,{type:'archer',formation:'free'}),0,side*5);
  const [unit]=place(enemy,0,-side*distance);
  order(1-team,{action:'posture',squads:[enemy.id],posture:'assault'});
  order(1-team,{action:'attack',squads:[enemy.id],target:target.id});
  for (const u of game.units) u.hit=100;
  const front=guards.filter(u=>Math.abs(u.z)<.06);
  assert.equal(front.length,9);
  for (const u of front) if (Math.abs(u.x)<losses*spacing/2) u.hp=0;
  const relief=guards.find(u=>Math.abs(u.x)<1e-6 && u.z*side>.5);
  return {game,unit,relief,side,guards,spacing};
}

export function rush(runtime,{isolated=false,guest=false}={}) {
  const {game,deploy,place,order}=fixture(runtime,0);
  game.time=4;
  const line=deploy(0,{count:isolated ? 1 : 18});
  const guards=place(line,0,isolated ? 0 : .58);
  const squad=deploy(1,{count:2});
  const attackers=place(squad,.58,-1.1);
  const center=guards[isolated ? 0 : 4];
  assert.ok(Math.hypot(center.x,center.z)<1e-6);
  if (!isolated) center.hp=1;
  const accept=guest && runtime.hostOrders(1,7);
  const commands=[
    {action:'posture',squads:[squad.id],posture:'assault'},
    {action:'attack',squads:[squad.id],target:center.id}
  ];
  for (const [index,command] of commands.entries()) {
    if (!guest) order(1,command);
    else {
      const message={...command,id:index+1,round:7};
      const response=accept(game,message);
      assert.ok(response.ok);
      assert.strictEqual(accept(game,structuredClone(message)),response);
    }
  }
  return {game,guards,attackers,deploy,place};
}
