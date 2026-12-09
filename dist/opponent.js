import {
  castleZ, deploymentLine, laneEdge, canRecruit, chooseSpecialization, deploy, march, orderEscort, placeBarricade,
  reform, setPikes, towersUnlocked, troops, upgrade
} from './game.js?v=squad-composition1';

const TEAM = 1;
const DEFAULT_ORDER = ['soldier', 'archer', 'cavalry'];
const TOWER_ORDER = ['cavalry', 'soldier', 'archer'];

function formationFor(game,type) {
  const fronts=new Map();
  for (const unit of game.units) {
    if (unit.team===TEAM || unit.militia || unit.z>=12) continue;
    const front=fronts.get(unit.squad)??{x:0,count:0,melee:unit.type!=='archer'};
    front.x+=unit.x;
    front.count++;
    fronts.set(unit.squad,front);
  }
  const visible=[...fronts.values()], centers=visible.map(front=>front.x/front.count);
  if (centers.length>1 && Math.max(...centers)-Math.min(...centers)>=6) return 'line';
  if (type==='soldier' && visible.some(front=>front.melee && front.count>=5)) return 'block';
  return 'free';
}

function deployWithFormation(game,type,x,z,options) {
  const formation=formationFor(game,type);
  return (formation!=='free' && deploy(game,TEAM,x,z,type,false,{...options,formation}))
    || deploy(game,TEAM,x,z,type,false,options);
}

function towerSituation(game, tower) {
  const nearby = [0, 0];
  const incoming = [0, 0];
  for (const unit of game.units) {
    if (Math.hypot(unit.x - tower.x, unit.z - tower.z) <= tower.radius + 3) nearby[unit.team]++;
    if (unit.destination === tower.id && unit.order === 'tower') incoming[unit.team]++;
  }
  const threatened = (tower.owner === TEAM || tower.capturing === TEAM)
    && nearby[0] > 0 && nearby[0] >= nearby[1];
  const open = tower.owner === null && nearby[0] === 0 && incoming[0] === 0;
  const contestable = tower.owner !== TEAM && nearby[0] + incoming[0] > 0;
  const guarded = tower.owner !== TEAM && nearby[TEAM] > 0;
  const score = threatened ? 5 : open ? 3 : contestable ? 2 : 0;
  return {tower, threatened, score: incoming[TEAM] || (guarded && !threatened) ? 0 : score};
}

function deployAtHome(game, type, destination, threat, rally = false) {
  const edge=laneEdge(game);
  const x = destination === 'castle' ? Math.min(edge,Math.max(-edge,threat?.x ?? 0)) : destination.x;
  const line=deploymentLine(game);
  const front = threat?.z ?? -line;
  const z = Math.max(castleZ(game,TEAM) + 3, Math.min(-line, front - (type === 'archer' ? 4 : 1)));
  const order = {rally};
  return deployWithFormation(game,type,x,z,order)
    || deployWithFormation(game,type,x,-line-6,order);
}

function commandSpecialists(game) {
  const allies = game.units.filter(unit => unit.team === TEAM && unit.squad !== undefined);
  const riders = game.units.filter(unit => unit.team !== TEAM && unit.type === 'cavalry');
  const issued = new Set();
  for (const unit of allies) {
    if (!unit.role || issued.has(unit.squad)) continue;
    issued.add(unit.squad);
    if (unit.role === 'pikeman') {
      const brace = riders.some(rider => Math.hypot(unit.x - rider.x, unit.z - rider.z) < (unit.planting ? 12 : 9));
      if (brace !== Boolean(unit.planting)) setPikes(game, TEAM, unit.squad, brace);
    }
    if (unit.role === 'shieldbearer' && !unit.escort) {
      const ally = allies.find(other => other.type === 'archer'
        && Math.hypot(unit.x - other.x, unit.z - other.z) < 14);
      if (ally) orderEscort(game, TEAM, unit.squad, ally.squad);
    }
    if (unit.role === 'engineer' && unit.engineerReady) {
      for (const [dx, dz] of [[0, 3], [-3, 3], [3, 3]]) {
        if (placeBarricade(game, TEAM, unit.squad, unit.x + dx, unit.z + dz, 'x')) break;
      }
    }
  }
}

export function createOpponent() {
  let nextOrder = 5;
  let nextTactics = 5;
  let lastStation = 'castle';
  let nextCenter = 0;
  let releaseAt = null;
  return function command(game) {
    if (game.winner !== null) return;
    if (game.time >= nextTactics) {
      nextTactics = game.time + .4;
      commandSpecialists(game);
    }
    if (releaseAt !== null && game.time + 1e-8 >= releaseAt) {
      if (march(game, TEAM, 'castle') || !game.units.some(unit => unit.team === TEAM && unit.order === 'rally')) {
        releaseAt = null;
      }
    }
    if (game.time < nextOrder) return;
    nextOrder = game.time + 3;
    for (const squad of game.squads) {
      if (squad.team!==TEAM || squad.engaged || squad.reforming || squad.z>-deploymentLine(game)) continue;
      const formation=formationFor(game,squad.type);
      if (formation!=='free' && formation!==squad.formation && reform(game,TEAM,squad.id,formation).ok) break;
    }
    const village = game.villages[TEAM];
    let threat;
    let exposedArcher;
    let enemyCavalry = false;
    let centralAllies = 0;
    let centralEnemies = 0;
    for (const unit of game.units) {
      if (unit.team === TEAM) {
        if (Math.abs(unit.x) < 14 && unit.z > -30) centralAllies++;
        continue;
      }
      if (Math.abs(unit.x) < 14 && unit.z < 15) centralEnemies++;
      if (unit.z < 0 && (!threat || unit.z < threat.z)) threat = unit;
      if (unit.type === 'archer' && unit.z < 3) exposedArcher ??= unit;
      if (unit.type === 'cavalry') enemyCavalry = true;
    }

    const situations = towersUnlocked(game)
      ? game.towers.map(tower => towerSituation(game, tower)).sort((a, b) => b.score - a.score)
      : [];
    const flank = situations.find(({score}) => score > 0);
    const castleUnderPressure = threat?.z < castleZ(game,TEAM) + 16 || centralEnemies > centralAllies + 12;
    const useFlank = flank && !castleUnderPressure && (flank.threatened || lastStation === 'castle');
    const rotation = [...DEFAULT_ORDER.slice(nextCenter), ...DEFAULT_ORDER.slice(0,nextCenter)];
    const centerOrder = exposedArcher ? TOWER_ORDER : rotation;
    const order = useFlank ? TOWER_ORDER : centerOrder;
    const locked = centerOrder.find(type => village[type].level === 0);

    if (locked) upgrade(game, TEAM, locked);
    else {
      const nextRole = order.find(type => village[type].level < 3);
      if (nextRole) upgrade(game, TEAM, nextRole);
      else for (const choice of order) if (upgrade(game, TEAM, choice)) break;
    }
    const roles = {
      soldier: enemyCavalry ? 'pikeman' : 'shieldbearer',
      archer: enemyCavalry ? 'skirmisher' : 'longbow',
      cavalry: useFlank || game.towers.some(tower => tower.owner === null) ? 'scout' : 'heavy'
    };
    for (const [type, role] of Object.entries(roles)) {
      const house = village[type];
      if (house.level >= 3 && !house.specialization) chooseSpecialization(game, TEAM, type, role);
    }

    // Save for the preferred squad so cheaper troops cannot consume its budget.
    const type = order.find(choice => village[choice].level>0);
    if (!type || !canRecruit(game,TEAM,type)) return;
    const soldier = village.soldier;
    const reserve = soldier.stock.length;
    const canSpareSoldiers = reserve>1 || game.recruitPoints[TEAM]>=(2-reserve)*troops.soldier.cost;
    if (castleUnderPressure && type === 'soldier' && canSpareSoldiers
      && !game.units.some(unit => unit.team === TEAM && unit.role === 'engineer' && unit.engineerReady)) {
      const x = threat?.x ?? 0;
      if (deploy(game, TEAM, x, -42, 'soldier', false, {engineer: true})) return;
    }
    if (useFlank && deployAtHome(game, type, flank.tower, null)) {
      lastStation = flank.tower.id;
      return;
    }

    if (!castleUnderPressure) {
      for (const {tower} of situations) {
        if (tower.owner !== TEAM || tower.contested || tower.readyAt > game.time) continue;
        if (deployWithFormation(game,type,tower.x,tower.z,{spawn:tower.id,destination:'castle'})) {
          lastStation = tower.id;
          return;
        }
      }
    }
    const rally = !castleUnderPressure && type === 'archer' && releaseAt === null
      && game.nextWaveAt - game.time < 4;
    if (deployAtHome(game, type, 'castle', (type === 'cavalry' && exposedArcher) || threat, rally)) {
      lastStation = 'castle';
      nextCenter = (DEFAULT_ORDER.indexOf(type)+1)%DEFAULT_ORDER.length;
      if (rally) releaseAt = game.nextWaveAt + 5;
    }
  };
}
