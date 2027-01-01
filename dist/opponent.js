import {
  CASTLE_Z, LANE_EDGE, castleZ, deploymentLine, laneEdge, canRecruit, chooseSpecialization, deploy, march, placeBarricade,
  reform, setPikes, towersUnlocked, troops, troopStats, squadCost, upgrade, attackSquads, chargeSquad, rallySquadKey, TOWER_UNLOCK_TIME,
  upgradeProgress, upgradesRemaining, openGround, teamView, groundHeight, elevationRangeBonus, concealed,
  isPreparation, matchTime, recruitmentOpen, setPreparationReady, pursuitRadius, setPosture, squadActiveOrder,
  archerReach, rallyGoal, rallySquads, turnSquad
} from './game.js?v=breakthrough1';
import {CLIFF_RISE} from './terrain.js?v=forest-zones1';
import {hasBow,isMounted} from './troop-types.js?v=horse-archer1';

const DEFAULT_ORDER = ['soldier', 'archer', 'cavalry'];
const TOWER_ORDER = ['cavalry', 'soldier', 'archer'];
const TYPES = DEFAULT_ORDER;

// The profiles share the match economy. Continuous simulation scenarios retain the Brutal income probe.
export const AI_DIFFICULTIES = {
  easy: {
    label: 'Easy', description: 'Slow to react and spends upgrades late.',
    firstOrder: 12, orderInterval: 6, tacticsInterval: 1.6, hesitation: .3, upgradeDelay: 30,
    counters: false, randomPick: .5, threatResponse: .4, towers: .5, specialists: false,
    hunt: false, defend: false, smartRoles: false,
    terrain: false, overwatch: false, towerRush: false, ambush: false, incomeBonus: 0
  },
  normal: {
    label: 'Normal', description: 'Reads the front line and counters lopsided armies.',
    firstOrder: 5, orderInterval: 3, tacticsInterval: .4, hesitation: 0, upgradeDelay: 0,
    counters: true, randomPick: 0, threatResponse: 1, towers: 1, specialists: true,
    hunt: false, defend: false, smartRoles: false,
    terrain: false, overwatch: false, towerRush: false, ambush: false, incomeBonus: 0
  },
  hard: {
    label: 'Hard', description: 'Reacts faster, ambushes from the woods, hunts your archers and defends its castle.',
    firstOrder: 4, orderInterval: 2, tacticsInterval: .4, hesitation: 0, upgradeDelay: 0,
    counters: true, randomPick: 0, threatResponse: 1, towers: 1, specialists: true,
    hunt: true, defend: true, smartRoles: false,
    terrain: true, overwatch: false, towerRush: false, ambush: true, incomeBonus: 0
  },
  brutal: {
    label: 'Brutal', description: 'Hard tactics with faster reactions and recruitment decisions.',
    firstOrder: 3, orderInterval: 1.5, tacticsInterval: .3, hesitation: 0, upgradeDelay: 0,
    counters: true, randomPick: 0, threatResponse: 1, towers: 1, specialists: true,
    hunt: true, defend: true, smartRoles: false,
    terrain: true, overwatch: false, towerRush: false, ambush: true, incomeBonus: .25
  }
};
export const DEFAULT_DIFFICULTY = 'normal';
export const difficultyProfile = name => AI_DIFFICULTIES[name] ?? AI_DIFFICULTIES[DEFAULT_DIFFICULTY];

// Matchup hints only: how much one point of enemy strength of the column type calls for the row
// type. They describe mechanics rather than balance (riders charge archers, pikes stop riders,
// archers outrange slow ranks), so the troop stats and the in-match ledger decide the actual mix.
// Pikemen are read apart from other soldiers: they shut down riders but stand still for archers.
const COUNTERS = {
  soldier: {soldier: .3, pike: .2, archer: .2, cavalry: .6, batteringRam: .4},
  archer: {soldier: .5, pike: .7, archer: .3, cavalry: 0, batteringRam: -.7},
  cavalry: {soldier: 0, pike: -.6, archer: .6, cavalry: .2, batteringRam: .7}
};
const CATEGORIES = ['soldier', 'pike', 'archer', 'cavalry', 'batteringRam'];
const category = unit => unit.role === 'pikeman' ? 'pike'
  : isMounted(unit.type) ? 'cavalry' : unit.type === 'catapult' ? 'archer' : unit.type;

// The thresholds below were tuned on the classic field. Generated maps are deeper and wider.
const fieldDepth = game => Math.abs(castleZ(game))/CASTLE_Z;
const fieldWidth = game => laneEdge(game)/LANE_EDGE;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const strength = unit => unit.hp * (1 + .12 * ((unit.level ?? 1) - 1));

function formationFor(game,team,forward,type) {
  const fronts=new Map();
  for (const unit of game.units) {
    if (unit.team===team || unit.militia || unit.z*forward>=12*fieldDepth(game)) continue;
    const front=fronts.get(unit.squad)??{x:0,count:0,melee:!hasBow(unit.type)};
    front.x+=unit.x;
    front.count++;
    fronts.set(unit.squad,front);
  }
  const visible=[...fronts.values()], centers=visible.map(front=>front.x/front.count);
  if (centers.length>1 && Math.max(...centers)-Math.min(...centers)>=6) return 'line';
  if (type==='soldier' && visible.some(front=>front.melee && front.count>=5)) return 'block';
  return 'free';
}

function deployWithFormation(game,team,forward,type,x,z,options) {
  const formation=formationFor(teamView(game,team),team,forward,type);
  return (formation!=='free' && deploy(game,team,x,z,type,false,{...options,formation}))
    || deploy(game,team,x,z,type,false,options);
}

function towerSituation(game, team, tower) {
  const enemy = 1 - team;
  const nearby = [0, 0];
  const incoming = [0, 0];
  for (const unit of game.units) {
    if (Math.hypot(unit.x - tower.x, unit.z - tower.z) <= tower.radius + 3) nearby[unit.team]++;
    if (unit.destination === tower.id && unit.order === 'tower') incoming[unit.team]++;
  }
  const threatened = (tower.owner === team || tower.capturing === team)
    && nearby[enemy] > 0 && nearby[enemy] >= nearby[team];
  const open = tower.owner === null && nearby[enemy] === 0 && incoming[enemy] === 0;
  const contestable = tower.owner !== team && nearby[enemy] + incoming[enemy] > 0;
  const guarded = tower.owner !== team && nearby[team] > 0;
  const score = threatened ? 5 : open ? 3 : contestable ? 2 : 0;
  return {tower, threatened, score: incoming[team] || (guarded && !threatened) ? 0 : score};
}

function deployAtHome(game, team, forward, type, destination, threat, rally = false) {
  const edge=laneEdge(game);
  const x = destination === 'castle' ? Math.min(edge,Math.max(-edge,threat?.x ?? 0)) : destination.x;
  const line=deploymentLine(game);
  const front = threat ? threat.z * forward : -line;
  const z = Math.max(castleZ(game,team) * forward + 3, Math.min(-line, front - (type === 'archer' ? 4 : 1)));
  const order = {rally};
  return deployWithFormation(game,team,forward,type,x,z*forward,order)
    || deployWithFormation(game,team,forward,type,x,(-line-6)*forward,order);
}

function commandSpecialists(game, sight, team, forward) {
  const allies = game.units.filter(unit => unit.team === team && unit.squad !== undefined);
  const riders = sight.units.filter(unit => unit.team !== team && isMounted(unit.type));
  const issued = new Set();
  for (const unit of allies) {
    if (!unit.role || issued.has(unit.squad)) continue;
    issued.add(unit.squad);
    if (unit.role === 'pikeman') {
      const brace = riders.some(rider => Math.hypot(unit.x - rider.x, unit.z - rider.z) < (unit.planting ? 12 : 9));
      if (brace !== Boolean(unit.planting)) setPikes(game, team, unit.squad, brace);
    }
    if (unit.role === 'engineer' && unit.engineerReady) {
      for (const [dx, dz] of [[0, 3], [-3, 3], [3, 3]]) {
        if (placeBarricade(game, team, unit.squad, unit.x + dx, unit.z + dz*forward, 'x')) break;
      }
    }
  }
}

// Avoid snapping a point order onto a tower, barricade or castle.
function coverPoint(game, team, {x,z}) {
  const goal = rallyGoal(game, team, x, z);
  return goal?.destination === 'point' && goal.barricade === undefined && goal.x === x && goal.z === z;
}

// A firing position and its screen are independent point orders. Remember only
// each squad's own post, including any adjustment for the terrain or a pivot.
function takePost(game, team, posts, {squad, sample}, {x,z}) {
  const resume = sample.order === 'march';
  if (!rallySquads(game, team, [squad.id], x, z)) return false;
  posts.set(squad, {x:sample.rallyX, z:sample.rallyZ, resume, seen:game.time});
  return true;
}

function nearestShooter(game, shooters, point, margin = 0) {
  let nearest, gap = Infinity;
  for (const shooter of shooters) {
    const range = distance(point, shooter);
    if (range < gap && range <= archerReach(game, shooter, point, true) + margin) {
      nearest = shooter;
      gap = range;
    }
  }
  return nearest;
}

function commandCover(game, sight, team, ambushers, posts) {
  const shooters = sight.units.filter(unit => unit.team !== team && unit.hp > 0 && hasBow(unit.type));
  const centers = squadCenters(sight), shields = new Set(), allies = [], occupied = [];
  const moving = new Set(sight.units.filter(unit => unit.team === team && unit.order === 'rally').map(unit => unit.squad));
  for (const squad of sight.squads) {
    if (squad.team !== team || ambushers.has(squad.id)) continue;
    const center = centers.get(squad.id);
    if (!center) continue;
    const unit = center.sample, post = posts.get(squad);
    if (!post && !shooters.length) continue;
    if (squad.moveGroup !== undefined || game.rallyRoutes?.[squad.id]) {
      posts.delete(squad);
      continue;
    }
    const order = squadActiveOrder(game, squad.id);
    if (post) {
      if (unit.rallyX !== post.x || unit.rallyZ !== post.z || order === 'attack' || order === 'merge') {
        posts.delete(squad);
        continue;
      }
      if (unit.role === 'shieldbearer') occupied.push(post);
      // Wait for the last arrival before turning. A short lull or movement
      // just outside bow range should not immediately restart the march.
      const enemy = nearestShooter(game, shooters, post, 2);
      if (enemy) post.seen = game.time;
      if (order !== 'waiting' || moving.has(squad.id) || squad.engaged || squad.reforming) continue;
      if (!enemy && post.resume && game.time - post.seen > 3) {
        if (rallySquads(game, team, [squad.id], 0, castleZ(game, 1 - team))) posts.delete(squad);
      } else if (enemy && unit.role === 'shieldbearer' && !post.turned && squad.formation !== 'circle') {
        const heading = Math.atan2(enemy.x - center.x, enemy.z - center.z);
        if (turnSquad(game, team, squad.id, heading).ok) {
          Object.assign(post, {turned:true, x:unit.rallyX, z:unit.rallyZ});
        }
      }
      continue;
    }
    // Leave tower duty, field orders, reactions and linked movement alone.
    if (squad.reforming || (order !== 'hold' && order !== 'march')) continue;
    center.squad = squad;
    if (unit.role === 'shieldbearer') {
      if (!squad.engaged) shields.add(center);
    } else if (squad.type === 'archer' || order === 'hold') allies.push(center);
  }
  for (const ally of allies) {
    if (!shields.size) break;
    const enemy = nearestShooter(game, shooters, ally);
    if (!enemy) continue;
    const gap = distance(ally, enemy);
    if (gap < 7) continue;
    const marching = ally.sample.order === 'march';
    if (marching && (!coverPoint(game, team, ally)
      || gap > archerReach(game, {...ally.sample, x:ally.x, z:ally.z}, enemy, true))) continue;
    // Leave room for both ranks and stay well inside the interception distance.
    const post = {x:ally.x + 4*(enemy.x-ally.x)/gap, z:ally.z + 4*(enemy.z-ally.z)/gap};
    if (!coverPoint(game, team, post) || occupied.some(other => distance(other, post) < 5)) continue;
    const shield = [...shields].find(shield => distance(shield, post) < 12);
    if (!shield || !takePost(game, team, posts, shield, post)) continue;
    shields.delete(shield);
    if (marching) takePost(game, team, posts, ally, ally);
    occupied.push(post);
  }
}

// A sentry can answer an attack near its post. Leave the actual trigger, pursuit and return to the
// engine. A brief loss of sight (e.g. at the edge of woods) must not reset its posture.
function commandPostures(game, sight, team, ambushers, lastThreat) {
  const busy = new Set(), enemies = [];
  for (const unit of sight.units) {
    if (unit.hp <= 0) continue;
    if (unit.team !== team) enemies.push(unit);
    // The first guard may have arrived while the rest are still marching.
    else if (unit.planting || unit.role === 'engineer'
      || (!unit.hold && unit.order !== 'guard' && unit.order !== 'waiting')) busy.add(unit.squad);
  }
  for (const squad of sight.squads) {
    if (squad.team !== team || (squad.type !== 'soldier' && squad.type !== 'cavalry')
      || squad.chargePhase || busy.has(squad.id) || ambushers.has(squad.id)) continue;
    const active = squadActiveOrder(game, squad.id);
    if (active !== 'hold' && active !== 'guard' && active !== 'waiting') continue;
    const posture = squad.type === 'cavalry' ? 'assault' : 'engage';
    const post = {x:squad.defendX ?? squad.x, z:squad.defendZ ?? squad.z};
    if (enemies.some(enemy => distance(post, enemy) <= pursuitRadius[posture])) {
      lastThreat.set(squad, game.time);
      if (squad.posture !== posture) setPosture(game, team, [squad.id], posture);
    } else if (lastThreat.has(squad) && game.time - lastThreat.get(squad) >= 3) {
      if (squad.posture === 'hold' || setPosture(game, team, [squad.id], 'hold')) lastThreat.delete(squad);
    }
  }
}

// One pass over the field: the deepest incursion, the enemy army by troop type, and our own.
function survey(game, team, forward) {
  const deep = fieldDepth(game), central = 14*fieldWidth(game);
  const view = {
    threat: null, exposedArcher: null, enemyCavalry: false, centralAllies: 0, centralEnemies: 0,
    enemy: {soldier: 0, pike: 0, archer: 0, cavalry: 0, batteringRam: 0},
    own: Object.fromEntries(Object.keys(troops).map(type=>[type,0])),
    enemyTotal: 0, ownTotal: 0, enemyRiders: 0
  };
  for (const unit of game.units) {
    if (unit.hp <= 0) continue;
    const depth = unit.z * forward;
    if (unit.team === team) {
      if (Math.abs(unit.x) < central && depth > -30*deep) view.centralAllies++;
      if (!unit.militia) {
        view.own[unit.type] += strength(unit);
        view.ownTotal += strength(unit);
      }
      continue;
    }
    if (Math.abs(unit.x) < central && depth < 15*deep) view.centralEnemies++;
    if (depth < 0 && (!view.threat || depth < view.threat.z * forward)) view.threat = unit;
    if (unit.type === 'archer' && depth < 3*deep) view.exposedArcher ??= unit;
    if (isMounted(unit.type)) {
      view.enemyCavalry = true;
      view.enemyRiders++;
    }
    if (!unit.militia) {
      view.enemy[category(unit)] += strength(unit);
      view.enemyTotal += strength(unit);
    }
  }
  return view;
}

// Credits enemy HP lost to the nearest trained ally that could have dealt it, and charges each
// type for the HP it loses, in recruit points. Damage near militia, towers and castles stays uncredited.
function createLedger(team) {
  const totals = () => Object.fromEntries(Object.keys(troops).map(type => [type, 0]));
  const dealt = totals(), lost = totals(), deployed = totals(), spent = totals();
  let health = new Map(), castle = null;
  const reach = unit => {
    const stats = troopStats(unit.type, unit.level ?? 1);
    return (hasBow(unit.type) ? stats.holdRange + 4 : stats.range) + 1.5;
  };
  function observe(game) {
    // Militia are candidates too, so a blow they most likely struck is not credited to trained troops.
    const allies = game.units.filter(unit => unit.team === team && unit.hp > 0);
    const credit = (x, z, amount) => {
      let best = null, gap = Infinity;
      for (const ally of allies) {
        const d = Math.hypot(ally.x - x, ally.z - z);
        if (d <= reach(ally) && d < gap) {
          gap = d;
          best = ally;
        }
      }
      if (best && !best.militia) dealt[best.type] += amount;
    };
    const next = new Map();
    for (const unit of game.units) next.set(unit.id, unit);
    for (const [id, before] of health) {
      const unit = next.get(id);
      const drop = before.hp - Math.max(0, unit?.hp ?? 0);
      if (drop <= 0) continue;
      if (before.team === team) {
        if (!before.militia) lost[before.type] += drop * troops[before.type].cost / (troopStats(before.type).size * troops[before.type].hp);
      } else credit(unit?.x ?? before.x, unit?.z ?? before.z, drop);
    }
    const enemyCastle = game.hp[1 - team];
    if (castle !== null && enemyCastle < castle) {
      const z = castleZ(game, 1 - team);
      credit(0, z, castle - enemyCastle);
    }
    castle = enemyCastle;
    health = new Map(game.units.map(unit => [unit.id, {hp: unit.hp, team: unit.team, militia: unit.militia, type: unit.type, x: unit.x, z: unit.z}]));
  }
  // Damage dealt per point lost, relative to the army average, with a prior worth about one squad.
  function efficiency() {
    const totalDealt = TYPES.reduce((sum, type) => sum + dealt[type], 0);
    const totalLost = TYPES.reduce((sum, type) => sum + lost[type], 0);
    const average = totalLost > 1 ? Math.max(.5, totalDealt / totalLost) : 3;
    const prior = 40;
    return Object.fromEntries(TYPES.map(type => {
      const rate = (dealt[type] + prior * average) / (lost[type] + prior);
      return [type, Math.min(1.7, Math.max(.5, Math.sqrt(rate / average)))];
    }));
  }
  return {observe, efficiency, dealt, lost, deployed, spent};
}

// How strongly each troop type answers the enemy army, from the matchup hints above.
function counterScores(view) {
  const enemyTotal = Math.max(1, view.enemyTotal), counter = {};
  for (const type of TYPES) {
    counter[type] = 0;
    for (const other of CATEGORIES) counter[type] += COUNTERS[type][other] * view.enemy[other] / enemyTotal;
  }
  return counter;
}

function bestOf(desire, allowed) {
  return allowed.reduce((best, type) => desire[type] > desire[best] ? type : best, allowed[0]);
}

// Upgrades the house the AI is about to recruit from, so the next squad gains at once. The bench
// measured this ahead of spreading upgrades by the army's target mix.
function upgradeNext(game, team, village, centerOrder, order) {
  const locked = centerOrder.find(type => village[type].level === 0);
  if (locked) return upgrade(game, team, locked);
  const nextRole = order.find(type => village[type].level < 3);
  if (nextRole) return upgrade(game, team, nextRole);
  for (const choice of order) if (upgrade(game, team, choice)) return true;
  return false;
}

function chooseRoles(game, team, village, view, useFlank, smart, random) {
  const riders = view.enemy.cavalry / Math.max(1, view.enemyTotal);
  const archers = view.enemy.archer / Math.max(1, view.enemyTotal);
  const pick = (type, options) => options[Math.floor(random() * options.length)];
  const roles = random ? {
    soldier: pick('soldier', ['pikeman', 'shieldbearer']),
    archer: pick('archer', ['skirmisher', 'longbow']),
    cavalry: pick('cavalry', ['scout', 'heavy'])
  } : smart ? {
    // Pikes only pay when riders are a real share of the enemy army. Shields blunt archer fire.
    soldier: riders > .22 || view.enemyRiders >= 8 ? 'pikeman' : 'shieldbearer',
    archer: riders > .3 ? 'skirmisher' : 'longbow',
    cavalry: archers > .3 || game.time < TOWER_UNLOCK_TIME + 60 && game.towers.some(tower => tower.owner !== team)
      ? 'scout' : 'heavy'
  } : {
    soldier: view.enemyCavalry ? 'pikeman' : 'shieldbearer',
    archer: view.enemyCavalry ? 'skirmisher' : 'longbow',
    cavalry: useFlank || game.towers.some(tower => tower.owner === null) ? 'scout' : 'heavy'
  };
  for (const [type, role] of Object.entries(roles)) {
    const house = village[type];
    if (house.level >= 3 && !house.specialization) chooseSpecialization(game, team, type, role);
  }
}

// Ground height at a battlefield point, or null on the flat classic field.
const heightOf = game => game.map?.relief ? (x, z) => groundHeight(game, {x, z}) : null;

// The best home ground for archers holding position: the most range gained over the approach in
// front of it (which also makes melee troops climb to reach them), near the front of home ground
// and the lane the AI wants to cover, and apart from other archers already holding.
function overwatchSpot(game, team, forward, aimX, taken) {
  if (!game.map?.relief) return null;
  const line = deploymentLine(game), back = Math.abs(castleZ(game, team)) - 6, reach = .5 * laneEdge(game);
  let best = null, bestScore = -Infinity;
  for (let depth = line + 2; depth <= Math.min(back, line + 16); depth += 2) {
    for (let x = aimX - reach; x <= aimX + reach; x += 3) {
      const z = -depth * forward;
      if (taken.some(spot => Math.hypot(spot.x - x, spot.z - z) < 12) || !openGround(team, x, z, game)) continue;
      const gain = elevationRangeBonus(game, {x, z}, {x, z: z + 12 * forward});
      if (gain < 1.5) continue;
      const score = 2 * gain - .15 * Math.abs(x - aimX) - .2 * (depth - line);
      if (score > bestScore) {
        bestScore = score;
        best = {x, z};
      }
    }
  }
  return best;
}

function squadCenters(game) {
  const centers = new Map();
  for (const unit of game.units) {
    if (unit.hp <= 0 || unit.squad === undefined) continue;
    const center = centers.get(unit.squad) ?? {x: 0, z: 0, count: 0, team: unit.team, type: unit.type, sample: unit};
    center.x += unit.x;
    center.z += unit.z;
    center.count++;
    centers.set(unit.squad, center);
  }
  for (const center of centers.values()) {
    center.x /= center.count;
    center.z /= center.count;
  }
  return centers;
}

// Hard tactics: riders go after archers, and squads behind a raid on the castle turn on the raiders.
function commandArmy(game, sight, team, forward, profile, memory, ambushers) {
  const deep = fieldDepth(game);
  const enemies = sight.units.filter(unit => unit.team !== team && unit.hp > 0);
  if (!enemies.length) return;
  const centers = squadCenters(game);
  const pikes = enemies.filter(unit => unit.role === 'pikeman');
  const height = profile.terrain ? heightOf(game) : null;
  // Raiders are enemies close to our castle. Squads already behind them turn back; the rest keep
  // their attack, since recalling the whole army for every skirmish stalls the offensive.
  const castle = {x: 0, z: castleZ(game, team)};
  const raiders = profile.defend ? enemies.filter(unit => distance(unit, castle) < 24 * deep) : [];
  const raidDepth = Math.max(...raiders.map(unit => unit.z * forward), -Infinity);
  for (const squad of game.squads) {
    if (squad.team !== team || squad.reforming || squad.engaged || ambushers.has(squad.id)) continue;
    const center = centers.get(squad.id);
    if (!center) continue;
    const previous = memory.get(squad.id);
    const targetAlive = previous && enemies.some(unit => unit.id === previous.target);
    if (targetAlive && game.time < previous.until) continue;

    let target = null, charge = false;
    if (profile.hunt && squad.type === 'cavalry' && !squad.chargePhase) {
      // Archers within a long ride, away from planted pikes.
      let best = Infinity;
      for (const unit of enemies) {
        if (unit.type !== 'archer') continue;
        const gap = distance(center, unit);
        if (gap > 26 * deep) continue;
        const guarded = pikes.some(pike => distance(pike, unit) < 4);
        // Archers perched well above the riders cost a long climb under fire.
        const perched = height && height(unit.x, unit.z) - height(center.x, center.z) >= CLIFF_RISE;
        const score = gap + (guarded ? 18 : 0) + (perched ? 14 : 0);
        if (score < best) {
          best = score;
          target = unit;
        }
      }
      charge = Boolean(target);
    }
    if (!target && raiders.length && center.z * forward < raidDepth + 10 * deep) {
      let best = Infinity;
      for (const unit of raiders) {
        const gap = distance(center, unit);
        if (gap < 28 * deep && gap < best) {
          best = gap;
          target = unit;
        }
      }
    }
    if (!target) continue;
    const key = rallySquadKey(target);
    if (previous?.key === key && targetAlive) {
      previous.until = game.time + 4;
      continue;
    }
    const ok = (charge && chargeSquad(game, team, squad.id, target.id).ok) || attackSquads(game, team, [squad.id], target.id);
    if (ok) memory.set(squad.id, {target: target.id, key, until: game.time + 5});
  }
  for (const id of memory.keys()) if (!centers.has(id)) memory.delete(id);
}

// Early tower grab: before towers unlock, send riders to the nearest tower nobody of ours is heading
// for, so they stand on it when capture opens. The window opens 40 s ahead of the ride, so there is
// time to catch a moment when riders are affordable, and they arrive with margin.
function rushTarget(game, team, forward) {
  if (towersUnlocked(game)) return null;
  const line = deploymentLine(game), castle = {x: 0, z: castleZ(game, team)};
  const towers = [...game.towers].sort((a, b) => distance(a, castle) - distance(b, castle));
  for (const tower of towers) {
    const ride = distance({x: tower.x, z: -line * forward}, tower) / troops.cavalry.speed;
    if (matchTime(game) < TOWER_UNLOCK_TIME - (1.5 * ride + 46)) continue;
    if (game.units.some(unit => unit.team === team && unit.destination === tower.id)) continue;
    return tower;
  }
  return null;
}

// Woods on our home ground, where a squad can deploy and stay hidden. Sampled once per map.
const homeWoods = new WeakMap();
function woodsOnHomeGround(game, team, forward) {
  let cache = homeWoods.get(game.map);
  if (!cache) homeWoods.set(game.map, cache = []);
  if (!cache[team]) {
    const cells = [], line = deploymentLine(game), back = Math.abs(castleZ(game, team)) - 4;
    const halfWidth = 3 * laneEdge(game);
    for (let depth = line + 2; depth <= back; depth += 3) {
      for (let x = -halfWidth; x <= halfWidth; x += 3) {
        const point = {x, z: -depth * forward};
        if (openGround(team, point.x, point.z, game) && concealed(game, point)) cells.push(point);
      }
    }
    cache[team] = cells;
  }
  return cache[team];
}

function segmentOffset(point, from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.z - from.z) * dz) / length)) : 0;
  return {t, gap: Math.hypot(point.x - from.x - t * dx, point.z - from.z - t * dz)};
}

// A hidden spot beside the path of the nearest advancing enemy army toward our castle: far enough
// off the path that passing troops do not spot it, close enough for archers to shoot or riders to
// charge, and ahead of the enemy so it is in place before they arrive.
function ambushSpot(game, sight, team, forward, type, level) {
  if (!game.map) return null;
  const deep = fieldDepth(game), castle = {x: 0, z: castleZ(game, team)};
  let lead = null;
  for (const unit of sight.units) {
    if (unit.team === team || unit.militia || unit.hp <= 0) continue;
    if (!lead || distance(unit, castle) < distance(lead, castle)) lead = unit;
  }
  if (!lead || lead.z * forward > 15 * deep) return null;
  const reach = type === 'archer' ? troopStats('archer', level).holdRange - 1 : 12;
  const ideal = type === 'archer' ? Math.min(11, reach - 1) : 9;
  const ahead = distance(lead, castle) - 4;
  let best = null, bestScore = -Infinity;
  for (const cell of woodsOnHomeGround(game, team, forward)) {
    if (distance(cell, castle) >= ahead) continue;
    const {t, gap} = segmentOffset(cell, lead, castle);
    if (gap < 7 || gap > reach || t <= .1 || t >= .9) continue;
    const score = -Math.abs(gap - ideal) - 6 * Math.abs(t - .4);
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

// Squads lying in ambush hold still in the woods. Riders charge once enemies come within 10 tiles;
// archers fire from cover and rejoin the fight once the enemy has passed.
function commandAmbushes(game, sight, team, ambushers) {
  const enemies = sight.units.filter(unit => unit.team !== team && unit.hp > 0);
  const centers = squadCenters(game);
  for (const [id, ambush] of ambushers) {
    const center = centers.get(id);
    if (!center) {
      ambushers.delete(id);
      continue;
    }
    let nearest = null;
    for (const unit of enemies) if (!nearest || distance(center, unit) < distance(center, nearest)) nearest = unit;
    const gap = nearest ? distance(center, nearest) : Infinity;
    if (ambush.type === 'cavalry') {
      if (gap <= 10 && (chargeSquad(game, team, id, nearest.id).ok || attackSquads(game, team, [id], nearest.id))) {
        ambushers.delete(id);
      }
      continue;
    }
    if (gap <= troopStats('archer', center.sample.level ?? 1).holdRange + 2) ambush.contact = game.time;
    const waited = game.time - ambush.since, quiet = game.time - (ambush.contact ?? ambush.since);
    if (waited > 25 && quiet > (ambush.contact ? 12 : 60) && nearest && gap < 45
      && attackSquads(game, team, [id], nearest.id)) ambushers.delete(id);
  }
}

function seededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2**32;
}

// `favor` and `tweaks` are probes for tests/ai-balance.mjs: half of the AI's squads become the
// favored troop, and tweaks override single profile fields.
export function createOpponent(team = 1, {difficulty = DEFAULT_DIFFICULTY, seed, favor, tweaks} = {}) {
  const profile = {...difficultyProfile(difficulty), ...tweaks};
  const random = seededRandom(seed ?? Math.floor(Math.random() * 2**32));
  // Measure depth along each team's advance so home ground is always negative.
  const forward = team === 0 ? -1 : 1;
  // The first order comes up to a fifth early, so two AIs never open on the same tick.
  let nextOrder = profile.firstOrder * (.8 + .2 * random());
  let nextTactics = nextOrder;
  let lastStation = 'castle';
  let nextCenter = 0;
  let releaseAt = null;
  let upgradeReadySince = null;
  let lastTime = null;
  const targets = new Map();
  const ambushers = new Map();
  const lastThreat = new WeakMap();
  const posts = new WeakMap();
  const ledger = createLedger(team);
  const command = function command(game) {
    if (game.winner !== null || (isPreparation(game) && game.preparationReady[team])) return;
    if (!game.phase && profile.incomeBonus) {
      if (lastTime !== null && game.time > lastTime) game.recruitPoints[team] += (game.time - lastTime) * profile.incomeBonus;
      lastTime = game.time;
    }
    if (!isPreparation(game) && game.time >= nextTactics) {
      nextTactics = game.time + profile.tacticsInterval;
      ledger.observe(game);
      // The AI reads only what its team sees, so fog of war hides the player from it as well.
      const sight = teamView(game, team);
      if (profile.specialists) {
        commandSpecialists(game, sight, team, forward);
        commandCover(game, sight, team, ambushers, posts);
      }
      commandPostures(game, sight, team, ambushers, lastThreat);
      if (ambushers.size) commandAmbushes(game, sight, team, ambushers);
      if (profile.hunt || profile.defend) commandArmy(game, sight, team, forward, profile, targets, ambushers);
    }
    if (!isPreparation(game) && releaseAt !== null && game.time + 1e-8 >= releaseAt) {
      if (march(game, team, 'castle') || !game.units.some(unit => unit.team === team && unit.order === 'rally')) {
        releaseAt = null;
      }
    }
    const now=matchTime(game);
    if (!recruitmentOpen(game) || now < nextOrder) return;
    // A little jitter keeps the AI from acting on a fixed beat the player could learn.
    nextOrder = now + profile.orderInterval * (.85 + .3 * random());
    if (profile.hesitation && random() < profile.hesitation) return;
    const sight = teamView(game, team);
    if (!isPreparation(game)) {
      for (const squad of game.squads) {
        if (squad.team!==team || squad.engaged || squad.reforming || squad.z*forward>-deploymentLine(game)) continue;
        const formation=formationFor(sight,team,forward,squad.type);
        if (formation!=='free' && formation!==squad.formation && reform(game,team,squad.id,formation).ok) break;
      }
    }
    const village = game.villages[team];
    const view = survey(sight, team, forward);
    const {threat, exposedArcher} = view;
    const deep = fieldDepth(game);
    const counter = counterScores(view);

    const situations = towersUnlocked(game) && random() < profile.towers
      ? game.towers.map(tower => towerSituation(sight, team, tower)).sort((a, b) => b.score - a.score)
      : [];
    // Riders go only when already affordable: saving for them starved the main army in the bench.
    const rush = profile.towerRush && canRecruit(game, team, 'cavalry') ? rushTarget(game, team, forward) : null;
    const flank = rush ? {tower: rush, threatened: false} : situations.find(({score}) => score > 0);
    const castleUnderPressure = (threat && threat.z * forward < castleZ(game,team) * forward + 16*deep)
      || view.centralEnemies > view.centralAllies + 12;
    const useFlank = flank && !castleUnderPressure && (rush || flank.threatened || lastStation === 'castle');
    const rotation = [...DEFAULT_ORDER.slice(nextCenter), ...DEFAULT_ORDER.slice(0,nextCenter)];
    let centerOrder = exposedArcher ? TOWER_ORDER : rotation;
    if (profile.randomPick && random() < profile.randomPick) {
      const first = TYPES[Math.floor(random() * TYPES.length)];
      centerOrder = [first, ...TYPES.filter(type => type !== first)];
    } else if (profile.counters && view.enemyTotal > 0) {
      // Follow the rotation unless one counter clearly stands out. A fixed mix measured better than
      // chasing counters or the ledger, which collapsed the army into one troop type.
      const best = bestOf(counter, TYPES);
      if (counter[best] - counter[centerOrder[0]] > .25) centerOrder = [best, ...centerOrder.filter(type => type !== best)];
    }
    if (TYPES.includes(favor) && random() < .5) centerOrder = [favor, ...centerOrder.filter(choice => choice !== favor)];
    const order = useFlank ? TOWER_ORDER : centerOrder;

    const ready = upgradeProgress(game.upgradeCharge[team], upgradesRemaining(game, team)).ready > 0;
    upgradeReadySince = ready ? upgradeReadySince ?? now : null;
    if (!profile.upgradeDelay || (upgradeReadySince !== null && now - upgradeReadySince >= profile.upgradeDelay)) {
      const spent = profile.randomPick
        ? upgrade(game, team, TYPES[Math.floor(random() * TYPES.length)])
        : upgradeNext(game, team, village, centerOrder, order);
      if (spent) upgradeReadySince = null;
    }
    chooseRoles(game, team, village, view, useFlank, profile.smartRoles, profile.randomPick ? random : null);

    // Save for the preferred squad so cheaper troops cannot consume its budget.
    const type = order.find(choice => village[choice].level>0);
    if (!type || !canRecruit(game,team,type)) {
      if (isPreparation(game) && upgradeReadySince===null) setPreparationReady(game,team,true);
      return;
    }
    const price = squadCost(type, village[type]) || troops[type].cost;
    const soldier = village.soldier;
    const reserve = soldier.stock.length;
    const canSpareSoldiers = reserve>1 || game.recruitPoints[team]>=(2-reserve)*troops.soldier.cost;
    if (profile.specialists && castleUnderPressure && type === 'soldier' && canSpareSoldiers
      && !game.units.some(unit => unit.team === team && unit.role === 'engineer' && unit.engineerReady)) {
      const x = threat?.x ?? 0;
      // Three quarters of the way back to the castle, and always behind the deployment line.
      // Where that ground is a cliff or a river, step forward toward the line.
      const line = -deploymentLine(game), home = Math.min(line, .75*castleZ(game,team)*forward);
      for (const share of [1, .75, .5, .25, 0]) {
        if (deploy(game, team, x, (line+(home-line)*share)*forward, 'soldier', false, {engineer: true})) return;
      }
    }
    if (useFlank && deployAtHome(game, team, forward, type, flank.tower, null)) {
      ledger.deployed[type]++;
      ledger.spent[type] += price;
      lastStation = flank.tower.id;
      return;
    }

    if (!castleUnderPressure) {
      for (const {tower} of situations) {
        if (tower.owner !== team || tower.contested || tower.readyAt > now) continue;
        if (deployWithFormation(game,team,forward,type,tower.x,tower.z,{spawn:tower.id,destination:'castle'})) {
          ledger.deployed[type]++;
          ledger.spent[type] += price;
          lastStation = tower.id;
          return;
        }
      }
    }
    // Archers deployed just before a militia wave wait at the rally point and leave behind it.
    const waveSoon = Number.isFinite(game.nextWaveAt) && game.nextWaveAt - game.time < 4;
    const rally = !castleUnderPressure
      && type === 'archer' && waveSoon && releaseAt === null;
    // Ambush: hide one archer or rider squad in woods beside the path of an advancing enemy army.
    if (profile.ambush && !ambushers.size && (type === 'archer' || type === 'cavalry')) {
      const spot = ambushSpot(game, sight, team, forward, type, village[type].level);
      if (spot && deploy(game, team, spot.x, spot.z, type, true)) {
        const squad = game.squads.at(-1);
        ambushers.set(squad.id, {type, since: game.time});
        ledger.deployed[type]++;
        ledger.spent[type] += price;
        return;
      }
    }
    // Overwatch: when defending, post one archer squad on high ground on our side of the field.
    // Holding archers do not join the push, and without a height bonus to range the bench measured
    // it as a loss, so no profile enables it yet. Try it with `hard+overwatch=true`.
    const defending = castleUnderPressure || view.enemyTotal > 1.25 * Math.max(1, view.ownTotal);
    if (profile.overwatch && type === 'archer' && defending) {
      const holding = game.squads.filter(squad => squad.team === team && squad.type === 'archer' && squad.hold);
      if (!holding.length) {
        const edge = laneEdge(game);
        const spot = overwatchSpot(game, team, forward, Math.max(-edge, Math.min(edge, threat?.x ?? 0)), holding);
        if (spot && deploy(game, team, spot.x, spot.z, 'archer', true)) {
          ledger.deployed.archer++;
          ledger.spent.archer += price;
          return;
        }
      }
    }
    const respond = random() < profile.threatResponse;
    let aim = (type === 'cavalry' && exposedArcher) || (respond ? threat : null);
    if (!respond && !aim) {
      const edge = laneEdge(game);
      aim = {x: (random() * 2 - 1) * edge, z: -deploymentLine(game) * forward};
    }
    if (deployAtHome(game, team, forward, type, 'castle', aim, rally)) {
      ledger.deployed[type]++;
      ledger.spent[type] += price;
      lastStation = 'castle';
      nextCenter = (DEFAULT_ORDER.indexOf(type)+1)%DEFAULT_ORDER.length;
      if (rally) releaseAt = game.nextWaveAt + 5;
    }
  };
  command.difficulty = AI_DIFFICULTIES[difficulty] ? difficulty : DEFAULT_DIFFICULTY;
  // Read by the balance harness: squads deployed, and the damage ledger by troop type.
  command.report = () => ({deployed: {...ledger.deployed}, spent: {...ledger.spent}, dealt: {...ledger.dealt}, lost: {...ledger.lost},
    efficiency: ledger.efficiency()});
  return command;
}
