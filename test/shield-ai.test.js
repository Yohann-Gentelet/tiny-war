import assert from 'node:assert/strict';
import test from 'node:test';
import {canSee, chooseSpecialization, create, deploy, rallySquads, squadActiveOrder, step} from '../dist/game.js?v=breakthrough1';
import {createOpponent} from '../dist/opponent.js';
import {shieldTarget} from '../dist/specializations.js';

function field(mapSeed) {
  const game=create({mapSeed,season:'summer'});
  game.units=[];
  game.nextWaveAt=Infinity;
  game.time=10;
  game.passiveCombat=true;
  return game;
}

function squad(game,team,type,count,x,z,hold) {
  game.villages[team][type].stock=[{count}];
  assert.ok(deploy(game,team,x,z,type,hold,{destination:'castle'}));
  return game.squads.at(-1);
}

function members(game,squad) {
  return game.units.filter(unit=>unit.squad===squad.id);
}

function relocate(game,squad,x,z) {
  for (const unit of members(game,squad)) {
    unit.x+=x-squad.x;
    unit.z+=z-squad.z;
  }
  Object.assign(squad,{x,z,defendX:x,defendZ:z});
}

function useShieldbearers(game) {
  game.villages[1].soldier.level=3;
  assert.ok(chooseSpecialization(game,1,'soldier','shieldbearer'));
}

function opponent(game) {
  game.recruitPoints.fill(0);
  game.upgradeCharge.fill(0);
  return createOpponent(1,{difficulty:'normal',seed:1});
}

function scene(hold=false) {
  const game=field();
  const archers=squad(game,1,'archer',10,0,-32,hold);
  useShieldbearers(game);
  const shields=squad(game,1,'soldier',18,6,-28,false);
  const enemies=squad(game,0,'archer',10,0,32,true);
  relocate(game,enemies,0,-19);
  return {game,archers,shields,enemies,command:opponent(game)};
}

function order(game,squad) {
  return squadActiveOrder(game,squad.id);
}

function goal(game,squad) {
  const units=members(game,squad), {rallyX:x,rallyZ:z}=units[0];
  assert.ok(units.every(unit=>unit.rallyX===x && unit.rallyZ===z));
  return {x,z};
}

function advance(game,ticks,command) {
  for (let i=0;i<ticks;i++) {
    step(game,.05);
    command?.(game);
  }
}

test('AI archers and shieldbearers marching into visible fire take independent positions with actual cover',()=>{
  const {game,archers,shields,enemies,command}=scene();
  assert.equal(order(game,archers),'march');
  assert.equal(order(game,shields),'march');
  command(game);
  assert.equal(order(game,archers),'rally');
  assert.equal(order(game,shields),'rally');
  const firingPost=goal(game,archers), screen=goal(game,shields);
  assert.ok(screen.z>firingPost.z && screen.z<enemies.z);
  assert.notDeepEqual(firingPost,screen);

  advance(game,120,command);
  assert.equal(order(game,archers),'waiting');
  assert.equal(order(game,shields),'waiting');
  const defendingArchers=members(game,archers), shooters=members(game,enemies);
  assert.equal(defendingArchers.length,10);
  assert.equal(shooters.length,10);
  const neighbors=(point,radius)=>game.units.filter(unit=>Math.hypot(unit.x-point.x,unit.z-point.z)<=radius);
  for (const archer of defendingArchers) {
    assert.ok(shooters.some(shooter=>shieldTarget(shooter,archer,neighbors).squad===shields.id),
      `archer ${archer.id} has no interceptable shot`);
  }

  // Give all shieldbearers time to arrive and turn toward the visible shooter.
  advance(game,240,command);
  const settledScreen=goal(game,shields);
  assert.ok(Math.hypot(settledScreen.x-screen.x,settledScreen.z-screen.z)<3);
  assert.ok(members(game,shields).every(unit=>unit.order==='waiting'));
  const positions=members(game,shields).map(unit=>({x:unit.x,z:unit.z}));
  const archersZ=archers.z;
  assert.ok(rallySquads(game,1,[archers.id],0,-45));
  const newFiringPost=goal(game,archers);
  for (let i=0;i<6;i++) {
    advance(game,10,command);
    assert.deepEqual(goal(game,archers),newFiringPost);
    assert.deepEqual(goal(game,shields),settledScreen);
    for (const [index,unit] of members(game,shields).entries()) {
      const drift=Math.hypot(unit.x-positions[index].x,unit.z-positions[index].z);
      assert.ok(drift<.1,`shieldbearer ${unit.id} moved ${drift} tiles from its own position after the archers' order`);
    }
  }
  assert.ok(archers.z<archersZ-2);
});

test('AI shieldbearers take a screen in front of archers already holding their ground',()=>{
  const {game,archers,shields,command}=scene(true);
  command(game);
  assert.equal(order(game,archers),'hold');
  assert.equal(order(game,shields),'rally');
  assert.deepEqual(goal(game,archers),{x:undefined,z:undefined});
  assert.ok(goal(game,shields).z>archers.z);
});

for (const type of ['archers','shields']) {
  test(`AI cover respects an existing explicit ${type} field order`,()=>{
    const scenario=scene();
    const {game,command}=scenario;
    const ordered=scenario[type], other=scenario[type==='archers' ? 'shields' : 'archers'];
    assert.ok(rallySquads(game,1,[ordered.id],-12,-34));
    const destination=goal(game,ordered);
    command(game);
    assert.deepEqual(goal(game,ordered),destination);
    assert.equal(order(game,other),'march');
  });
}

test('AI shields only respond once a concealed ranged threat is visible',()=>{
  const game=field(23);
  const archers=squad(game,1,'archer',1,-26,-80,true);
  useShieldbearers(game);
  const shields=squad(game,1,'soldier',1,-27,-76,false);
  const enemies=squad(game,0,'archer',1,0,80,true);
  relocate(game,enemies,-19,-80);
  const [shooter]=members(game,enemies);
  const command=opponent(game);
  assert.equal(canSee(game,1,shooter),false);
  command(game);
  assert.equal(order(game,archers),'hold');
  assert.equal(order(game,shields),'march');

  shooter.revealedUntil=game.time+2;
  game.time+=.5;
  assert.equal(canSee(game,1,shooter),true);
  command(game);
  assert.equal(order(game,archers),'hold');
  assert.equal(order(game,shields),'rally');
  assert.deepEqual(goal(game,shields),{x:-22,z:-80});
});
