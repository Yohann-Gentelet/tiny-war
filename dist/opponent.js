import {deploy, upgrade, CASTLE_Z, DEPLOY_LINE} from './game.js?v=upgrade-cost1';

export function createOpponent() {
  let nextOrder = 5;
  return function command(game) {
    if (game.winner !== null || game.time < nextOrder) return;
    nextOrder = game.time + 3;
    const village = game.villages[1];
    // Intercept the deepest incursion, with archers behind the front line.
    let threat;
    for (const unit of game.units) {
      if (unit.team === 0 && unit.z < 0 && (!threat || unit.z < threat.z)) threat = unit;
    }
    const exposedArcher = game.units.find(u => u.team===0 && u.type==='archer' && u.z<3);
    const order = exposedArcher ? ['cavalry','soldier','archer'] : ['soldier','archer','cavalry'];
    const locked = order.find(type => village[type].level===0);
    if (locked) upgrade(game,1,locked);
    else for (const choice of order) if (upgrade(game,1,choice)) break;
    const type = order.find(type => village[type].stock.length);
    if (!type) return;
    if (type==='cavalry' && exposedArcher) threat=exposedArcher;
    const x = threat?.x ?? 0;
    const front = threat?.z ?? -DEPLOY_LINE;
    const z = Math.max(-CASTLE_Z + 3, Math.min(-DEPLOY_LINE,front - (type === 'archer' ? 4 : 1)));
    deploy(game, 1, x, z, type);
  };
}
