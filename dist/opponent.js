import {
  CASTLE_Z, LANE_EDGE, castleZ, deploymentLine, laneEdge, canRecruit, chooseSpecialization, deploy, march, orderEscort, placeBarricade,
  reform, setPikes, towersUnlocked, troops, upgrade
} from './game.js?v=escort1';

const DEFAULT_ORDER = ['soldier', 'archer', 'cavalry'];
const TOWER_ORDER = ['cavalry', 'soldier', 'archer'];

// The thresholds below were tuned on the classic field. Generated maps are deeper and wider.
const fieldDepth = game => Math.abs(castleZ(game))/CASTLE_Z;
const fieldWidth = game => laneEdge(game)/LANE_EDGE;

function formationFor(game,team,forward,type) {
  const fronts=new Map();
  for (const unit of game.units) {
    if (unit.team===team || unit.militia || unit.z*forward>=12*fieldDepth(game)) continue;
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

function deployWithFormation(game,team,forward,type,x,z,options) {
  const formation=formationFor(game,team,forward,type);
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

function commandSpecialists(game, team, forward) {
  const allies = game.units.filter(unit => unit.team === team && unit.squad !== undefined);
  const riders = game.units.filter(unit => unit.team !== team && unit.type === 'cavalry');
  const issued = new Set();
  // One shield squad per archer squad. Escorting shields move as a rigid rank, and two ranks
  // closing on the same archers stop each other for good.
  const escorted = new Set(allies.filter(unit => unit.escort !== undefined).map(unit => unit.escort));
  for (const unit of allies) {
    if (!unit.role || issued.has(unit.squad)) continue;
    issued.add(unit.squad);
    if (unit.role === 'pikeman') {
      const brace = riders.some(rider => Math.hypot(unit.x - rider.x, unit.z - rider.z) < (unit.planting ? 12 : 9));
      if (brace !== Boolean(unit.planting)) setPikes(game, team, unit.squad, brace);
    }
    if (unit.role === 'shieldbearer' && !unit.escort) {
      const ally = allies.find(other => other.type === 'archer' && !escorted.has(other.squad)
        && Math.hypot(unit.x - other.x, unit.z - other.z) < 14);
      if (ally && orderEscort(game, team, unit.squad, ally.squad)) escorted.add(ally.squad);
    }
    if (unit.role === 'engineer' && unit.engineerReady) {
      for (const [dx, dz] of [[0, 3], [-3, 3], [3, 3]]) {
        if (placeBarricade(game, team, unit.squad, unit.x + dx, unit.z + dz*forward, 'x')) break;
      }
    }
  }
}

export function createOpponent(team = 1) {
  // Measure depth along each team's advance so home ground is always negative.
  const forward = team === 0 ? -1 : 1;
  let nextOrder = 5;
  let nextTactics = 5;
  let lastStation = 'castle';
  let nextCenter = 0;
  let releaseAt = null;
  return function command(game) {
    if (game.winner !== null) return;
    if (game.time >= nextTactics) {
      nextTactics = game.time + .4;
      commandSpecialists(game, team, forward);
    }
    if (releaseAt !== null && game.time + 1e-8 >= releaseAt) {
      if (march(game, team, 'castle') || !game.units.some(unit => unit.team === team && unit.order === 'rally')) {
        releaseAt = null;
      }
    }
    if (game.time < nextOrder) return;
    nextOrder = game.time + 3;
    for (const squad of game.squads) {
      if (squad.team!==team || squad.engaged || squad.reforming || squad.z*forward>-deploymentLine(game)) continue;
      const formation=formationFor(game,team,forward,squad.type);
      if (formation!=='free' && formation!==squad.formation && reform(game,team,squad.id,formation).ok) break;
    }
    const village = game.villages[team];
    let threat;
    let exposedArcher;
    let enemyCavalry = false;
    let centralAllies = 0;
    let centralEnemies = 0;
    const deep = fieldDepth(game), central = 14*fieldWidth(game);
    for (const unit of game.units) {
      const depth = unit.z * forward;
      if (unit.team === team) {
        if (Math.abs(unit.x) < central && depth > -30*deep) centralAllies++;
        continue;
      }
      if (Math.abs(unit.x) < central && depth < 15*deep) centralEnemies++;
      if (depth < 0 && (!threat || depth < threat.z * forward)) threat = unit;
      if (unit.type === 'archer' && depth < 3*deep) exposedArcher ??= unit;
      if (unit.type === 'cavalry') enemyCavalry = true;
    }

    const situations = towersUnlocked(game)
      ? game.towers.map(tower => towerSituation(game, team, tower)).sort((a, b) => b.score - a.score)
      : [];
    const flank = situations.find(({score}) => score > 0);
    const castleUnderPressure = (threat && threat.z * forward < castleZ(game,team) * forward + 16*deep)
      || centralEnemies > centralAllies + 12;
    const useFlank = flank && !castleUnderPressure && (flank.threatened || lastStation === 'castle');
    const rotation = [...DEFAULT_ORDER.slice(nextCenter), ...DEFAULT_ORDER.slice(0,nextCenter)];
    const centerOrder = exposedArcher ? TOWER_ORDER : rotation;
    const order = useFlank ? TOWER_ORDER : centerOrder;
    const locked = centerOrder.find(type => village[type].level === 0);

    if (locked) upgrade(game, team, locked);
    else {
      const nextRole = order.find(type => village[type].level < 3);
      if (nextRole) upgrade(game, team, nextRole);
      else for (const choice of order) if (upgrade(game, team, choice)) break;
    }
    const roles = {
      soldier: enemyCavalry ? 'pikeman' : 'shieldbearer',
      archer: enemyCavalry ? 'skirmisher' : 'longbow',
      cavalry: useFlank || game.towers.some(tower => tower.owner === null) ? 'scout' : 'heavy'
    };
    for (const [type, role] of Object.entries(roles)) {
      const house = village[type];
      if (house.level >= 3 && !house.specialization) chooseSpecialization(game, team, type, role);
    }

    // Save for the preferred squad so cheaper troops cannot consume its budget.
    const type = order.find(choice => village[choice].level>0);
    if (!type || !canRecruit(game,team,type)) return;
    const soldier = village.soldier;
    const reserve = soldier.stock.length;
    const canSpareSoldiers = reserve>1 || game.recruitPoints[team]>=(2-reserve)*troops.soldier.cost;
    if (castleUnderPressure && type === 'soldier' && canSpareSoldiers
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
      lastStation = flank.tower.id;
      return;
    }

    if (!castleUnderPressure) {
      for (const {tower} of situations) {
        if (tower.owner !== team || tower.contested || tower.readyAt > game.time) continue;
        if (deployWithFormation(game,team,forward,type,tower.x,tower.z,{spawn:tower.id,destination:'castle'})) {
          lastStation = tower.id;
          return;
        }
      }
    }
    const rally = !castleUnderPressure && type === 'archer' && releaseAt === null
      && game.nextWaveAt - game.time < 4;
    if (deployAtHome(game, team, forward, type, 'castle', (type === 'cavalry' && exposedArcher) || threat, rally)) {
      lastStation = 'castle';
      nextCenter = (DEFAULT_ORDER.indexOf(type)+1)%DEFAULT_ORDER.length;
      if (rally) releaseAt = game.nextWaveAt + 5;
    }
  };
}
