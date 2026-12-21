import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archerReach, barricadePreview, CASTLE_Z, chooseSpecialization, create, deploy, deploymentPreview, march,
  orderEscort, placeBarricade, rallySquadKey, redirect, reform, setPikes, setRally, step, troopStats,
  upgrade, squadCost, troops, upgradeProgress, upgradesRemaining, TOWER_UNLOCK_TIME, WAVE_INTERVAL
} from '../dist/game.js';
import {createOpponent} from '../dist/opponent.js';
import {executeOrder, hostOrders} from '../dist/duel-orders.js';

function advance(game, seconds) {
  for (let tick = 0; tick < Math.round(seconds / .05); tick++) step(game, .05);
}

function withUnlockedTowers(game=create()) {
  game.time=TOWER_UNLOCK_TIME;
  game.nextWaveAt=TOWER_UNLOCK_TIME+WAVE_INTERVAL;
  return game;
}

function reserve(game, team, type, count = troopStats(type).size) {
  const house = game.villages[team][type];
  house.level = Math.max(1, house.level);
  house.stock.push({count, trainedAt: game.time});
  return house;
}

test('a squad reforms into existing formations and rejects an unknown formation', () => {
  const game = create();
  reserve(game, 1, 'soldier', 9);
  assert.ok(deploy(game, 1, 0, -26));
  const [squad] = game.squads;
  advance(game, 2);
  assert.equal(reform(game,1,squad.id,'square').ok,false);
  for (const formation of ['block','line','free']) {
    const result=reform(game,1,squad.id,formation);
    assert.ok(result.ok,result.reason);
    assert.equal(squad.formation,formation);
    advance(game, 4);
  }
});

test('group orders link squad moves while keeping each squad and formation', () => {
  const game = create();
  for (const [team,x,type] of [[0,-14,'soldier'],[0,14,'archer'],[1,14,'archer']]) {
    reserve(game,team,type,4);
    assert.ok(deploy(game,team,x,team ? -27 : 27,type));
  }
  const [soldiers,archers,enemy] = game.squads;
  const move = (squad,z) => executeOrder(game,0,{action:'redirect',unit:squad.ids[0],x:0,z});
  assert.equal(executeOrder(game,0,{action:'group',squad:soldiers.id,target:enemy.id}).ok,false);
  assert.ok(executeOrder(game,0,{action:'group',squad:soldiers.id,target:archers.id}).ok);
  assert.ok(move(archers,21).ok);
  assert.ok(game.units.filter(unit=>unit.team===0 && !unit.militia).every(unit=>unit.rallyZ===21));
  assert.equal(game.squads.length,3);
  assert.ok(executeOrder(game,0,{action:'ungroup',squad:archers.id}).ok);
  assert.ok(move(soldiers,18).ok);
  assert.ok(game.units.filter(unit=>unit.squad===archers.id).every(unit=>unit.rallyZ===21));
});

test('castle militia follow both match clocks without any recruited squads', () => {
  const game = create();
  for (const team of [0, 1]) {
    const wave = game.units.filter(unit => unit.team === team);
    assert.equal(wave.length, 6);
    assert.ok(wave.every(unit => unit.militia && unit.level === 1 && unit.type === 'soldier'));
  }
  assert.equal(game.nextWaveAt, WAVE_INTERVAL);
  advance(game, WAVE_INTERVAL - .05);
  assert.equal(game.units.length, 12);
  advance(game, .05);
  assert.equal(game.units.length, 24);
  assert.equal(game.nextWaveAt, 2 * WAVE_INTERVAL);
  assert.ok(game.units.every(unit => unit.militia));
  assert.equal(create().nextWaveAt, WAVE_INTERVAL);
});

test('both castles fire four-arrow volleys and spread them across nearby attackers', () => {
  for (const team of [0, 1]) {
    const game = create();
    const side = team ? -1 : 1;
    const attackers = [0, -3, 10].map(x => ({id: ++game.serial, team: 1 - team,
      type: 'soldier', level: 1, x, z: (CASTLE_Z - 5) * side, hp: 60, hit: 0, heading: 0, hold: true}));
    game.units = attackers;
    game.nextWaveAt = Infinity;

    advance(game, .05);
    assert.equal(game.arrows.length, 4);
    assert.equal(new Set(game.arrows.map(arrow => arrow.x)).size, 4);
    assert.ok(game.arrows.every(arrow => arrow.team === team));
    assert.deepEqual(game.arrows.map(arrow => arrow.target), [attackers[0].id, attackers[1].id,
      attackers[0].id, attackers[1].id]);

    advance(game, 1.45);
    assert.deepEqual(attackers.map(unit => unit.hp), [52, 52, 60]);
    assert.equal(game.arrows.length, 0);

    game.units = [attackers[0]];
    advance(game, .05);
    assert.equal(game.arrows.length, 4);
    assert.ok(game.arrows.every(arrow => arrow.target === attackers[0].id));
  }
});

test('militia damage earns no charge, even when trained troops hit the same target', () => {
  const game = create();
  game.upgradeCharge[0] = 0;
  const militia = game.units.find(unit => unit.team === 0);
  const target = game.units.find(unit => unit.team === 1);
  const startingHp = target.hp;
  game.units = [militia, target];
  Object.assign(militia, {x: 0, z: 0, hit: 0});
  Object.assign(target, {x: 0, z: -1.08, hit: 90});
  step(game, .05);
  assert.equal(target.hp, startingHp - 4);
  assert.equal(game.upgradeCharge[0], 0);

  const trained = {...militia, id: ++game.serial, militia: false, x: 0, z: -2.16, heading: 0, hit: 0};
  game.units.push(trained);
  militia.hit = 0;
  step(game, .05);
  assert.equal(target.hp, startingHp - 12);
  assert.equal(game.upgradeCharge[0], 4);
});

test('either team can deploy all three troop types immediately with starting points', () => {
  const game = create();
  assert.deepEqual(game.recruitPoints, [150, 150]);
  for (const team of [0, 1]) {
    const side = team ? -1 : 1;
    let balance = 150;
    for (const [type,x] of [['soldier',-20], ['archer',0], ['cavalry',20]]) {
      const house = game.villages[team][type], count = troopStats(type).size;
      assert.deepEqual(house, {level: 1, stock: []});
      assert.ok(deploy(game, team, x, side*30, type));
      balance -= squadCost(type, house);
      assert.equal(game.recruitPoints[team], balance);
      assert.equal(game.units.filter(unit => unit.team === team && unit.type === type && !unit.militia).length, count);
    }
  }
  const left = 150 - troops.soldier.cost - troops.archer.cost - troops.cavalry.cost;
  assert.deepEqual(game.recruitPoints, [left, left]);
});

test('damage banks multiple upgrades and starts the next before any are spent', () => {
  const game = create();
  const progress = () => upgradeProgress(game.upgradeCharge[0], upgradesRemaining(game, 0));
  assert.deepEqual(progress(), {ready: 1, cost: 650, progress: 0});

  game.arrows.push({target: null, team: 0, damage: 300, end: 0});
  step(game, .05);
  assert.deepEqual(progress(), {ready: 1, cost: 650, progress: 300});
  game.arrows.push({target: null, team: 0, damage: 400, end: 0});
  step(game, .05);
  assert.deepEqual(progress(), {ready: 2, cost: 700, progress: 50});
  assert.equal(game.upgradeCharge[1], 600);

  assert.ok(upgrade(game, 0, 'soldier'));
  assert.equal(game.villages[0].soldier.level, 2);
  assert.deepEqual(progress(), {ready: 1, cost: 700, progress: 50});
  assert.ok(upgrade(game, 0, 'archer'));
  assert.deepEqual(progress(), {ready: 0, cost: 700, progress: 50});
  assert.equal(upgrade(game, 0, 'cavalry'), false);
  assert.equal(game.upgradeCharge[0], 50);
});

test('all troop types spend from one pool, which refills during match time', () => {
  const game = create();
  game.recruitPoints[0] = troops.soldier.cost + 16;
  assert.ok(deploy(game, 0, 0, 30, 'soldier'));
  assert.equal(game.recruitPoints[0], 16);
  assert.equal(deploy(game, 0, 10, 30, 'cavalry'), false);
  // Archers cost more than the 16 points left, so the pool refills at one point a second.
  const wait = troops.archer.cost - 16;
  advance(game, wait - .05);
  assert.equal(deploy(game, 0, 10, 30, 'archer'), false);
  advance(game, .05);
  assert.ok(deploy(game, 0, 10, 30, 'archer'));
  assert.ok(Math.abs(game.recruitPoints[0]) < 1e-8);
  assert.ok(Math.abs(game.recruitPoints[1]-(150+wait)) < 1e-8);

  game.villages[0].cavalry.level = 3;
  assert.ok(chooseSpecialization(game, 0, 'cavalry', 'heavy'));
  advance(game, squadCost('cavalry', game.villages[0].cavalry) - .05);
  assert.equal(deploy(game, 0, -20, 36, 'cavalry'), false);
  advance(game, .05);
  assert.ok(deploy(game, 0, -20, 36, 'cavalry'));
  assert.ok(Math.abs(game.recruitPoints[0]) < 1e-8);
  assert.equal(game.units.filter(unit=>unit.role==='heavy').length, troopStats('cavalry',3).size);
});

test('both towers block capture and deployment until five minutes of match time', () => {
  const game = create();
  game.units = [];
  game.nextWaveAt = Infinity;
  for (const [team,tower] of game.towers.entries()) {
    assert.ok(deploy(game,team,tower.x,team ? -23 : 23,'cavalry'));
  }
  advance(game,12);
  step(game,299.5-game.time);
  for (const [team,tower] of game.towers.entries()) {
    assert.equal(tower.owner,null);
    assert.equal(tower.capturing,null);
    assert.equal(tower.progress,0);
    const balance=game.recruitPoints[team];
    tower.owner=team;
    assert.equal(deploy(game,team,tower.x,tower.z,'cavalry',false,{spawn:tower.id}),false);
    assert.equal(game.recruitPoints[team],balance);
    assert.equal(tower.readyAt,0);
    tower.owner=null;
  }

  step(game,1);
  for (const [team,tower] of game.towers.entries()) {
    assert.equal(tower.owner,null);
    assert.equal(tower.capturing,team);
    assert.equal(tower.progress,.5);
  }
  step(game,4.45);
  assert.ok(game.towers.every(tower => tower.owner===null));
  step(game,.05);
  assert.deepEqual(game.towers.map(tower=>tower.owner),[0,1]);
});

test('trained squads claim, contest and recapture a tower with a shared deployment cooldown', () => {
  const game = withUnlockedTowers();
  const [west] = game.towers;
  // Small squads leave room at the tower for a second one while the first stands guard.
  const blue = reserve(game, 0, 'cavalry', 5);
  assert.ok(deploy(game, 0, west.x, 23, 'cavalry', false, {destination: west.id}));
  advance(game, 12);
  assert.equal(west.owner, 0);

  blue.stock.length = 0;
  reserve(game, 0, 'cavalry', 5);
  const options = {spawn: west.id};
  assert.ok(deploy(game, 0, west.x, west.z, 'cavalry', false, options));
  const readyAt = west.readyAt;
  assert.ok(readyAt > game.time);
  reserve(game, 0, 'cavalry', 5);
  assert.equal(deploy(game, 0, west.x, west.z, 'cavalry', false, options), false);
  assert.equal(blue.stock.length, 1);
  assert.equal(west.readyAt, readyAt);

  const red = reserve(game, 1, 'cavalry', 1);
  assert.ok(deploy(game, 1, west.x, -23, 'cavalry', false, {destination: west.id}));
  const raider = game.units.find(unit => unit.team === 1 && !unit.militia);
  const guard = game.units.find(unit => unit.team === 0 && unit.order === 'guard');
  game.units = [guard, raider];
  Object.assign(raider, {x: west.x + 2, z: west.z, hp: 1000, hit: 90});
  Object.assign(guard, {x: west.x - 2, z: west.z, hp: 1000, hit: 90});
  advance(game, 2);
  assert.equal(west.owner, 0);
  assert.equal(west.progress, 0);
  assert.equal(west.readyAt, readyAt);
  game.units = [raider];
  advance(game, 5);
  assert.equal(west.owner, 1);
  assert.equal(west.readyAt, readyAt);
  assert.equal(red.stock.length, 0);
});

test('one March order releases archers behind a passing wave while riders take the opposite flank', () => {
  const game = create();
  reserve(game, 0, 'archer');
  reserve(game, 0, 'cavalry');
  assert.ok(setRally(game, 0, -5, 33));
  assert.ok(deploy(game, 0, -5, 34, 'archer', false, {rally: true}));
  advance(game, WAVE_INTERVAL + 12);
  const archers = game.units.filter(unit => unit.team === 0 && unit.type === 'archer');
  assert.equal(archers.length, 10);
  assert.ok(archers.every(unit => unit.order === 'waiting'));
  assert.equal(game.nextWaveAt, 2 * WAVE_INTERVAL);
  const secondWave = game.units.filter(unit => unit.team === 0 && unit.militia && unit.wave === WAVE_INTERVAL && unit.z < game.rallies[0].z);
  assert.equal(secondWave.length, 6);
  assert.ok(march(game, 0, 'castle'));
  assert.ok(archers.every(unit => unit.order === 'march'));
  assert.equal(march(game, 0, 'castle'), false);
  const east = game.towers.find(tower => tower.id === 'east');
  assert.ok(deploy(game, 0, east.x, 23, 'cavalry', false, {destination: east.id}));
  advance(game, 12);
  assert.equal(east.owner, null);
  assert.ok(game.units.some(unit => unit.destination === east.id && unit.order === 'guard'));
});

test('a blocked tower cannot spend recruit points or start its deployment cooldown', () => {
  const game = withUnlockedTowers();
  const [tower] = game.towers;
  tower.owner = 0;
  const unit = game.units.find(unit => unit.team === 0);
  for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) {
    game.units.push({...unit, id: ++game.serial, x: tower.x + x, z: tower.z + z});
  }
  const options = {spawn: tower.id};
  assert.equal(deploy(game, 0, tower.x, tower.z, 'cavalry', false, options), false);
  assert.equal(game.recruitPoints[0], 150);
  assert.equal(tower.readyAt, 0);
  game.units = [unit];
  assert.ok(deploy(game, 0, tower.x, tower.z, 'cavalry', false, options));
  assert.equal(game.recruitPoints[0], 150 - troops.cavalry.cost);
  assert.ok(tower.readyAt > game.time);
});

test('automatic AI deployment uses the same physical lanes for both teams', () => {
  const game = create();
  for (const team of [0, 1]) {
    const side = team ? -1 : 1;
    for (const [x, destination] of [[game.towers[0].x, 'west'], [0, 'castle'], [game.towers[1].x, 'east']]) {
      reserve(game, team, 'cavalry', 1);
      const preview = deploymentPreview(game, team, x, 24 * side, 'cavalry');
      assert.equal(preview.destination, destination);
      assert.equal(preview.route.at(-1).z, destination === 'castle' ? -CASTLE_Z * side : 0);
      assert.ok(deploy(game, team, x, 24 * side, 'cavalry'));
      assert.equal(game.units.at(-1).destination, destination);
    }
  }
  withUnlockedTowers(game);
  const west = game.towers[0];
  west.owner = 0;
  reserve(game, 0, 'cavalry', 1);
  assert.ok(deploy(game, 0, west.x, west.z, 'cavalry', false, {spawn: west.id}));
  assert.equal(game.units.at(-1).destination, 'castle');
  assert.ok(west.readyAt > game.time);
});

test('reserves hold at home and at an owned tower until ordered to rally', () => {
  for (const team of [0, 1]) {
    const game = withUnlockedTowers();
    const side = team ? -1 : 1;
    const [tower] = game.towers;
    tower.owner = team;
    game.units = [];
    for (const [type, x, z, options] of [
      ['soldier', -20, 34 * side, {}],
      ['archer', 0, 34 * side, {}],
      ['cavalry', 20, 34 * side, {}],
      ['cavalry', tower.x, tower.z, {spawn: tower.id}]
    ]) {
      reserve(game, team, type, 2);
      const preview = deploymentPreview(game, team, x, z, type, true, options);
      assert.equal(preview.route.length, 1);
      assert.ok(deploy(game, team, x, z, type, true, options));
    }
    const positions = () => game.units.map(({x, z}) => ({x, z}));
    const start = positions();
    advance(game, 2);
    assert.deepEqual(positions(), start);

    const [picked] = game.units;
    assert.ok(redirect(game, team, picked.id, -20, 23 * side));
    advance(game, 5);
    const squad = game.units.filter(unit => unit.squad === picked.squad);
    assert.ok(squad.every(unit => !unit.hold && unit.order === 'waiting' && Math.abs(unit.z - 23 * side) <= 3.4));
    assert.deepEqual(positions().slice(squad.length), start.slice(squad.length));

    assert.ok(setRally(game, team, 14, 45 * side));
    assert.ok(game.units.slice(squad.length).every(unit => !unit.hold && unit.order === 'rally'));
    assert.ok(squad.every(unit => unit.order === 'waiting' && unit.rallyZ === 23 * side));
  }
});

test('holding soldiers defend within reach and holding archers use their longer range', () => {
  const game = create();
  game.units = [];
  reserve(game, 0, 'soldier', 1);
  reserve(game, 0, 'archer', 1);
  reserve(game, 1, 'soldier', 2);
  assert.ok(deploy(game, 0, 0, 28, 'soldier', true));
  assert.ok(deploy(game, 0, 14, 34, 'archer', true));
  assert.ok(deploy(game, 1, 0, -28, 'soldier', true));
  const [soldier, , meleeTarget, rangedTarget] = game.units;
  const startingHp = meleeTarget.hp;
  Object.assign(meleeTarget, {x: 0, z: 24});
  Object.assign(rangedTarget, {x: 14, z: 22});
  step(game, .05);
  assert.equal(soldier.z, 28);
  assert.equal(meleeTarget.hp, startingHp);
  assert.ok(game.arrows.some(arrow => arrow.target === rangedTarget.id));

  meleeTarget.z = 26.9;
  step(game, .05);
  assert.equal(soldier.z, 28);
  assert.equal(meleeTarget.hp, startingHp - 4);
});

test('Arbalète deploys as an archer role and fires heavier bolts farther apart', t => {
  t.mock.method(Math,'random',()=>.99);

  function volleys(role, distance) {
    const game = create();
    game.units = [];
    game.nextWaveAt = Infinity;
    const guestOrder = hostOrders(1,1);
    const specialize = {round:1,id:1,action:'specialize',troop:'archer',role};
    const house = reserve(game,1,'archer',1);
    if (role) assert.equal(guestOrder(game,specialize).ok,false);
    house.level = 3;
    if (role) {
      assert.equal(guestOrder(game,{...specialize,id:2}).ok,true);
      assert.equal(guestOrder(game,specialize).ok,false);
    }
    assert.equal(guestOrder(game,{round:1,id:3,action:'deploy',troop:'archer',x:14,z:-30}).ok,true);
    reserve(game,0,'soldier',1);
    assert.ok(deploy(game,0,14,30,'soldier',true));
    const [shooter,target] = game.units;
    assert.equal(shooter.role,role);
    target.z = shooter.z + distance;
    game.squads[1].z = target.z;

    const shots = [];
    for (let tick=0;tick<110;tick++) {
      step(game,.05);
      const arrow=game.arrows.find(arrow=>arrow.source===shooter.id && arrow.target===target.id);
      if (arrow && arrow.id!==shots.at(-1)?.id) shots.push(arrow);
    }
    return {shots,damage:troops.soldier.hp-target.hp,range:archerReach(game,shooter,target,false),
      holdRange:archerReach(game,shooter,target,true)};
  }

  const normal=volleys(undefined,4), arbalete=volleys('arbalete',4);
  assert.equal(normal.shots[0].damage,troopStats('archer',3).attack);
  assert.equal(arbalete.shots[0].damage,normal.shots[0].damage+17);
  assert.ok(arbalete.damage>normal.damage);
  assert.equal(normal.shots.length,5);
  assert.equal(arbalete.shots.length,2);
  const reload=arbalete.shots[1].start-arbalete.shots[0].start;
  assert.ok(Math.abs(reload-5)<=.05+1e-8);
  assert.equal(arbalete.range,normal.range+6);
  assert.equal(arbalete.holdRange,normal.holdRange+6);
  assert.equal(volleys(undefined,19).shots.length,0);
  const distant=volleys('arbalete',19);
  assert.equal(distant.shots[0].missed,false);
  assert.ok(Math.abs(distant.damage-arbalete.shots[0].damage)<1e-8);
});

test('a rally dropped on a squad chases its survivors and then holds', () => {
  const game = create();
  game.units = [];
  game.nextWaveAt = Infinity;
  reserve(game, 0, 'cavalry', 1);
  reserve(game, 1, 'soldier', 2);
  reserve(game, 1, 'soldier', 1);
  assert.ok(deploy(game, 0, -15, 25, 'cavalry', true));
  assert.ok(deploy(game, 1, -15, -25, 'soldier', true));
  assert.ok(deploy(game, 1, -20, -25, 'soldier', true));
  const [rider, first, survivor, decoy] = game.units;
  Object.assign(first, {x: -15, z: 22, hp: 4, hit: 100});
  Object.assign(survivor, {x: -15, z: 12, hp: 4, hit: 100});
  Object.assign(decoy, {x: -14, z: 25, hit: 100});
  assert.equal(redirect(game, 0, rider.id, rider.x, rider.z, rider.squad, undefined, [], rallySquadKey(rider)), false);
  assert.ok(redirect(game, 0, rider.id, first.x, first.z, rider.squad, undefined, [], rallySquadKey(first)));
  advance(game, 1);
  assert.ok(!game.units.includes(first));
  assert.equal(rider.order, 'focus');
  assert.equal(decoy.hp, troopStats('soldier').hp);

  Object.assign(survivor, {x: -5, z: 15});
  advance(game, 5);
  assert.ok(!game.units.includes(survivor));
  assert.equal(rider.order, 'waiting');
  assert.ok(Math.hypot(rider.x - survivor.x, rider.z - survivor.z) < 1.5);
});

test('an attack checkpoint waits for every enemy and skips an already eliminated target', () => {
  const game = create();
  game.units = [];
  game.nextWaveAt = Infinity;
  reserve(game, 1, 'soldier', 1);
  reserve(game, 0, 'soldier', 2);
  reserve(game, 0, 'soldier', 1);
  assert.ok(deploy(game, 1, -12, -25, 'soldier', true));
  assert.ok(deploy(game, 0, -12, 25, 'soldier', true));
  assert.ok(deploy(game, 0, -18, 25, 'soldier', true));
  const [attacker, first, survivor, eliminated] = game.units;
  Object.assign(attacker, {hit: 100});
  Object.assign(first, {x: -12, z: -22, hit: 100});
  Object.assign(survivor, {x: -12, z: -15, hit: 100});
  const attack = {x: first.x, z: first.z, target: rallySquadKey(first)};
  const cleared = {x: eliminated.x, z: eliminated.z, target: rallySquadKey(eliminated)};
  game.units.pop();
  const ground = {x: 0, z: -25};
  assert.ok(redirect(game, 1, attacker.id, 0, -30, attacker.squad, undefined, [attack, cleared, ground]));
  advance(game, 2);
  assert.equal(attacker.order, 'focus');
  assert.ok(Math.hypot(attacker.x - first.x, attacker.z - first.z) < 1.2);

  first.hp = 0;
  advance(game, 4);
  assert.equal(attacker.order, 'focus');
  assert.ok(Math.hypot(attacker.x - survivor.x, attacker.z - survivor.z) < 1.2);

  survivor.hp = 0;
  advance(game, .15);
  assert.equal(attacker.order, 'rally');
  assert.equal(attacker.rallyX, ground.x);
  assert.equal(attacker.rallyZ, ground.z);
});

test('drag orders rally a friendly squad and snap to a tower or the enemy castle', () => {
  const game = withUnlockedTowers();
  const [west] = game.towers;
  const rallyX = west.x + 4;
  reserve(game, 0, 'cavalry', 5);
  assert.ok(deploy(game, 0, rallyX - 1, 24, 'cavalry'));
  const riders = game.units.filter(unit => unit.type === 'cavalry');
  const [picked] = riders;
  assert.equal(redirect(game, 1, picked.id, rallyX, 12), false);
  assert.equal(redirect(game, 0, picked.id, Infinity, 12), false);
  assert.ok(redirect(game, 0, picked.id, rallyX, 12));
  assert.ok(riders.every(unit => unit.rallyX === rallyX && unit.rallyZ === 12 && unit.order === 'rally'));
  advance(game, 5);
  assert.ok(riders.every(unit => unit.order === 'waiting' && Math.hypot(unit.x-rallyX,unit.z-12) < 4.5));

  assert.ok(redirect(game, 0, picked.id, west.x-1, west.z+1));
  assert.ok(riders.every(unit => unit.destination === west.id && unit.rallyX === undefined));
  advance(game, 10);
  assert.equal(west.owner, 0);
  assert.ok(redirect(game, 0, picked.id, 0, -CASTLE_Z));
  assert.ok(riders.every(unit => unit.order === 'march' && unit.destination === 'castle'));
  assert.ok(redirect(game, 0, picked.id, 0, CASTLE_Z));
  assert.ok(riders.every(unit => unit.order === 'rally' && unit.rallyZ === CASTLE_Z));
});

test('a rally route moves the whole squad through each waypoint before holding at the end', () => {
  const game = create();
  game.units = [];
  game.nextWaveAt = Infinity;
  reserve(game, 0, 'archer');
  assert.ok(deploy(game, 0, -12, 30, 'archer', true));
  const [picked] = game.units;
  const waypoints = [{x: -12, z: 22}, {x: 12, z: 22}];
  assert.ok(redirect(game, 0, picked.id, 12, 30, undefined, undefined, waypoints));

  for (const [index, waypoint] of waypoints.entries()) {
    let ticks = 0;
    while (picked.rallyX === waypoint.x && picked.rallyZ === waypoint.z && ticks++ < 400) {
      assert.ok(game.units.every(unit => unit.order === 'rally'));
      step(game, .05);
    }
    assert.ok(game.units.every(unit => Math.hypot(unit.x - waypoint.x, unit.z - waypoint.z) < 2.2));
    const next = waypoints[index + 1] ?? {x: 12, z: 30};
    assert.ok(game.units.every(unit => unit.rallyX === next.x && unit.rallyZ === next.z));
  }
  advance(game, 8);
  assert.ok(game.units.every(unit => unit.order === 'waiting'));
});

test('a formed squad can route to a tower and a new order replaces its pending waypoints', () => {
  const game = withUnlockedTowers();
  game.units = [];
  game.nextWaveAt = Infinity;
  reserve(game, 1, 'cavalry');
  const [west] = game.towers;
  assert.ok(deploy(game, 1, west.x, -24, 'cavalry', false, {formation:'line'}));
  const [picked] = game.units;
  const waypoints = [{x: west.x - 2, z: -13}];
  const [squad] = game.squads;
  assert.ok(redirect(game, 1, picked.id, west.x, west.z, undefined, undefined, waypoints));
  assert.equal(redirect(game, 1, picked.id, 12, -30, undefined, undefined, [{x: 0, z: -CASTLE_Z}]), false);
  assert.ok(game.units.every(unit => unit.rallyZ === -13));
  advance(game, 12);
  assert.equal(west.owner, 1);
  assert.equal(squad.formation, 'line');
  assert.ok(game.units.every(unit => unit.order === 'guard'));

  assert.ok(redirect(game, 1, picked.id, 0, -21, undefined, undefined, waypoints));
  assert.ok(redirect(game, 1, picked.id, west.x - 2, -10));
  advance(game, 8);
  assert.ok(game.units.every(unit => unit.order === 'waiting' && unit.rallyZ === -10));
});

test('redirecting one militia soldier moves its entire friendly wave', () => {
  const game = create();
  const wave = game.units.filter(unit => unit.team === 0);
  const [first] = wave;
  assert.ok(redirect(game, 0, first.id, 15, 41));
  assert.ok(wave.every(unit => unit.order === 'rally' && unit.rallyX === 15 && unit.rallyZ === 41));
  assert.ok(game.units.filter(unit => unit.team === 1).every(unit => unit.order === 'march'));
  advance(game, WAVE_INTERVAL);
  assert.equal(game.nextWaveAt, 2 * WAVE_INTERVAL);
  const nextWave = game.units.filter(unit => unit.wave === WAVE_INTERVAL);
  assert.ok(nextWave.length && nextWave.every(unit => unit.order === 'march'));
});

test('choosing a role applies to queued squads and leaves existing troops alone', () => {
  const game = create();
  const house = reserve(game, 0, 'soldier', 2);
  assert.equal(chooseSpecialization(game, 0, 'soldier', 'shieldbearer'), false);
  assert.ok(deploy(game, 0, -6, 25, 'soldier'));
  const troops = game.units.filter(unit => unit.squad !== undefined);
  house.level = 3;
  reserve(game, 0, 'soldier', 2);
  reserve(game, 0, 'archer', 2);
  assert.ok(chooseSpecialization(game, 0, 'soldier', 'shieldbearer'));
  assert.equal(chooseSpecialization(game, 0, 'soldier', 'pikeman'), false);
  assert.ok(deploy(game, 0, 6, 25, 'soldier'));
  assert.ok(deploy(game, 0, 6, 28, 'archer'));
  const shield = game.units.find(unit => unit.role === 'shieldbearer');
  const archers = game.units.find(unit => unit.type === 'archer').squad;
  assert.ok(troops.every(unit => unit.role === undefined && unit.level === 1));
  assert.equal(orderEscort(game, 1, shield.squad, archers), false);
  assert.ok(orderEscort(game, 0, shield.squad, archers));
  assert.equal(shield.escort, archers);
});

test('planted pikes punish oncoming cavalry', () => {
  const game = create();
  reserve(game, 0, 'soldier', 1).level = 3;
  reserve(game, 1, 'cavalry', 1);
  assert.ok(chooseSpecialization(game, 0, 'soldier', 'pikeman'));
  assert.ok(deploy(game, 0, 0, 25, 'soldier'));
  assert.ok(deploy(game, 1, 0, -25, 'cavalry'));
  const pike = game.units.find(unit => unit.role === 'pikeman');
  const rider = game.units.find(unit => unit.type === 'cavalry');
  assert.ok(setPikes(game, 0, pike.squad, true));
  advance(game, 1.25);
  assert.ok(pike.planted);
  Object.assign(pike, {x: 0, z: 0});
  Object.assign(rider, {x: 0, z: -2.4});
  advance(game, .05);
  assert.ok(rider.stagger > 0);
  assert.ok(rider.hp < troopStats('cavalry').hp - 6);
});

test('engineers get one barricade that allies detour around and enemies can destroy', () => {
  const game = create();
  reserve(game, 0, 'soldier');
  assert.ok(deploy(game, 0, 11, 25, 'soldier', false, {engineer: true}));
  const engineers = game.units.filter(unit => unit.role === 'engineer');
  assert.equal(engineers.length, 3);
  assert.equal(barricadePreview(game, 0, engineers[0].squad, 11, 22).legal, true);
  assert.ok(placeBarricade(game, 0, engineers[0].squad, 11, 22));
  assert.equal(placeBarricade(game, 0, engineers[0].squad, 18, 22), false);
  const [wall] = game.barricades;
  assert.ok(wall.hp > 0);
  assert.equal(wall.halfWidth * 2, 6);
  assert.equal(game.villages[0].soldier.stock.length, 0);
  game.units = engineers;
  advance(game, 8);
  assert.ok(engineers.every(unit => unit.z < wall.z));
  assert.equal(game.barricades[0], wall);

  reserve(game, 1, 'cavalry');
  assert.ok(deploy(game, 1, 0, -25, 'cavalry'));
  const rider = game.units.find(unit => unit.type === 'cavalry');
  assert.ok(rider);
  game.units = [rider];
  // Isolate a rider facing the obstacle on a castle route.
  Object.assign(wall, {x: 0, z: 0, hp: 4});
  Object.assign(rider, {x: 0, z: -2});
  advance(game, 1);
  assert.equal(game.barricades.length, 0);
});

test('the solo opponent attacks the center before it can contest a tower', () => {
  const game = create();
  const opponent = createOpponent();
  const orders = () => game.units.filter(unit => unit.team === 1 && !unit.militia).map(unit => unit.destination);

  step(game,5);
  opponent(game);
  assert.ok(orders().length > 0);
  assert.ok(orders().every(destination => destination === 'castle'));

  withUnlockedTowers(game);
  opponent(game);
  assert.ok(orders().some(destination => ['west','east'].includes(destination)));
});
