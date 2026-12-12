import assert from 'node:assert/strict';
import test from 'node:test';
import {canSee, concealed, create, step} from '../dist/game.js';
import {AI_DIFFICULTIES, DEFAULT_DIFFICULTY, createOpponent} from '../dist/opponent.js';

function play(game, commands, seconds) {
  for (let tick = 0; tick < Math.round(seconds / .05); tick++) {
    for (const command of commands) command(game);
    step(game, .05);
  }
  return game;
}

const trained = (game, team) => new Set(game.units.filter(unit => unit.team === team && !unit.militia).map(unit => unit.squad)).size;

test('every difficulty plays both sides of a generated map through the opening', () => {
  for (const difficulty of Object.keys(AI_DIFFICULTIES)) {
    const game = play(create({mapSeed: 77}),
      [createOpponent(0, {difficulty, seed: 3}), createOpponent(1, {difficulty, seed: 4})], 45);
    assert.equal(game.winner, null, difficulty);
    for (const team of [0, 1]) assert.ok(trained(game, team) > 0, `${difficulty} team ${team}`);
  }
});

test('an unknown difficulty falls back to the default profile', () => {
  assert.equal(createOpponent(1, {difficulty: 'impossible'}).difficulty, DEFAULT_DIFFICULTY);
  assert.equal(createOpponent(1).difficulty, DEFAULT_DIFFICULTY);
  assert.equal(createOpponent(1, {difficulty: 'hard'}).difficulty, 'hard');
});

test('easy is slower than hard to spend its opening points', () => {
  // Both run out of points within a minute, so compare the opening seconds.
  const squads = difficulty => {
    const game = create();
    play(game, [createOpponent(1, {difficulty, seed: 9})], 20);
    return trained(game, 1);
  };
  assert.ok(squads('easy') < squads('hard'));
});

test('only brutal earns bonus recruit points', () => {
  const balance = difficulty => {
    const game = create();
    game.nextWaveAt = Infinity;
    const command = createOpponent(1, {difficulty, seed: 1});
    // Before the first order nothing is spent, so the balance shows the income alone.
    for (let tick = 0; tick < 40; tick++) {
      command(game);
      step(game, .05);
    }
    return game.recruitPoints[1];
  };
  assert.ok(Math.abs(balance('hard') - 152) < .01);
  assert.ok(balance('brutal') > balance('hard') + .4);
});

test('the AI reports what it bought and how each troop type traded', () => {
  const blue = createOpponent(0, {difficulty: 'hard', seed: 5}), red = createOpponent(1, {difficulty: 'normal', seed: 6});
  play(create({mapSeed: 5}), [blue, red], 90);
  for (const command of [blue, red]) {
    const report = command.report();
    const bought = Object.values(report.deployed).reduce((sum, count) => sum + count, 0);
    assert.ok(bought > 0);
    for (const value of Object.values(report.efficiency)) assert.ok(value >= .5 && value <= 1.7);
  }
});

test('a favored troop type makes up a larger share of that AI army', () => {
  const share = favor => {
    const command = createOpponent(1, {difficulty: 'normal', seed: 2, favor});
    play(create({mapSeed: 8}), [command, createOpponent(0, {difficulty: 'normal', seed: 3})], 120);
    const {deployed} = command.report();
    return deployed.cavalry / Math.max(1, deployed.soldier + deployed.archer + deployed.cavalry);
  };
  assert.ok(share('cavalry') > share(undefined));
});

test('the AI reacts only to enemies its team can see', () => {
  // On map 23 these woods sit in front of the red castle, inside its sight radius.
  const raid = revealed => {
    const game = create({mapSeed: 23});
    game.units = [];
    game.nextWaveAt = Infinity;
    const raider = {id: ++game.serial, type: 'soldier', level: 1, team: 0, x: -19, z: -80, hp: 60, hit: 0,
      heading: Math.PI, hold: true, destination: 'castle'};
    if (revealed) raider.revealedUntil = 60;
    game.units.push(raider);
    game.time = 6;
    assert.equal(concealed(game, raider), !revealed);
    assert.equal(canSee(game, 1, raider), revealed);
    createOpponent(1, {seed: 1})(game);
    return game.units.some(unit => unit.team === 1 && unit.role === 'engineer');
  };
  assert.equal(raid(false), false);
  assert.equal(raid(true), true);
});
