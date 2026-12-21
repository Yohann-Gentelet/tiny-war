import assert from 'node:assert/strict';
import test from 'node:test';
import {attackSquads, canSee, concealed, create, deploy, mergeSquads, squadActiveOrder, step,
  TOWER_UNLOCK_TIME, troops} from '../dist/game.js?v=horse-archer1';
import {createOpponent} from '../dist/opponent.js';

function field(mapSeed) {
  const game = create({mapSeed});
  game.units = [];
  game.nextWaveAt = Infinity;
  game.upgradeCharge[1] = 0;
  game.time = 10;
  return game;
}

function sentry(game, team, x, z, type = 'soldier') {
  game.villages[team][type].stock = [{count:1}];
  assert.ok(deploy(game, team, x, z, type, true));
  return {squad:game.squads.at(-1), unit:game.units.at(-1)};
}

function position({unit, squad}, x, z) {
  Object.assign(unit, {x, z});
  Object.assign(squad, {x, z, defendX:x, defendZ:z});
}

test('only visible threats change a sentry’s posture, with time to recover sight', () => {
  const game = field(23);
  const player = sentry(game, 0, 0, 80);
  position(player, -19, -80);
  const rider = sentry(game, 1, -26, -80, 'cavalry');
  game.recruitPoints[1] = 0;
  const command = createOpponent(1, {seed:1});
  assert.ok(!canSee(game, 1, player.unit));
  command(game);
  assert.equal(rider.squad.posture, 'hold');

  player.unit.revealedUntil = game.time + 1;
  game.time += .5;
  assert.ok(canSee(game, 1, player.unit));
  const before = structuredClone(player);
  command(game);
  assert.equal(rider.squad.posture, 'assault');
  assert.deepEqual(player, before);
  game.time += 1;
  assert.ok(!canSee(game, 1, player.unit));
  command(game);
  assert.equal(rider.squad.posture, 'assault');
  game.time += 3;
  command(game);
  assert.equal(rider.squad.posture, 'hold');
});

test('a solo squad follows its tower route and can adopt Engage on guard duty', () => {
  const game = field();
  game.time = TOWER_UNLOCK_TIME;
  // Only infantry is available to this AI. The western tower is unguarded.
  game.villages[0].archer.level = game.villages[0].cavalry.level = 0;
  game.recruitPoints[0] = troops.soldier.cost;
  game.upgradeCharge[0] = 0;
  const command = createOpponent(0, {seed:1});
  command(game);
  const squad = game.squads[0], guards = game.units.slice();
  const tower = game.towers.find(tower => tower.id === guards[0].destination);
  assert.ok(tower);
  const player = sentry(game, 1, 0, -30);
  position(player, squad.x, squad.z - 3);
  game.time += .5;
  command(game);
  assert.equal(squad.posture, 'hold');
  assert.ok(guards.every(unit => unit.order === 'tower' && unit.destination === tower.id));
  position(player, 0, -30);
  for (let tick = 0; tick < 600 && guards.some(unit => unit.order === 'tower'); tick++) step(game, .05);
  assert.ok(guards.every(unit => unit.order === 'guard'));
  step(game, .05);
  position(player, tower.x, tower.z);
  command(game);
  assert.equal(squad.posture, 'engage');
  assert.ok(guards.every(unit => unit.order === 'guard' && unit.destination === tower.id));
  assert.equal(player.squad.posture, 'hold');
  assert.ok(attackSquads(game, 0, [squad.id], player.unit.id));
  position(player, 0, -30);
  game.time += 4;
  command(game);
  assert.equal(squadActiveOrder(game, squad.id), 'attack');
  assert.equal(squad.posture, 'engage');
});

test('a nearby threat cannot interrupt a pending merge through a posture change', () => {
  const game = field();
  const a = sentry(game, 1, -8, -30), b = sentry(game, 1, 8, -30);
  const player = sentry(game, 0, 0, 30);
  assert.ok(mergeSquads(game, 1, a.squad.id, b.squad.id).ok);
  position(player, -8, -27);
  game.recruitPoints[1] = 0;
  createOpponent(1, {seed:1})(game);
  assert.equal(squadActiveOrder(game, a.squad.id), 'merge');
  assert.equal(a.squad.posture, 'hold');
});

test('a cavalry ambush keeps its cover until the charge trigger', () => {
  const game = field(7);
  const player = sentry(game, 0, 0, 80);
  // This approach to the red castle passes woods on map 7.
  position(player, -40, -12);
  game.villages[1].soldier.level = game.villages[1].archer.level = 0;
  const command = createOpponent(1, {difficulty:'hard', seed:1});
  command(game);
  const riders = game.squads.at(-1);
  assert.equal(riders.type, 'cavalry');
  assert.ok(concealed(game, riders));
  player.unit.revealedUntil = game.time + 5;
  position(player, riders.x, riders.z + 11);
  game.time += .5;
  assert.ok(canSee(game, 1, player.unit));
  command(game);
  assert.equal(riders.posture, 'hold');
  assert.equal(riders.hold, true);
  assert.equal(riders.chargePhase, undefined);
  position(player, riders.x, riders.z + 8);
  game.time += .5;
  command(game);
  assert.equal(riders.posture, 'hold');
  assert.equal(riders.chargePhase, 'preparing');
});
