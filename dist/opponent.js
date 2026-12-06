import {deploy, upgrade, CASTLE_Z} from './game.js?v=castlebow1';

export function createOpponent() {
  let nextOrder = 2;
  return function command(game) {
    if (game.winner !== null || game.time < nextOrder) return;
    nextOrder = game.time + 1.5;
    const village = game.villages[1];
    // Intercept the deepest incursion, with archers behind the front line.
    let threat;
    for (const unit of game.units) {
      if (unit.team === 0 && unit.z < 0 && (!threat || unit.z < threat.z)) threat = unit;
    }
    const exposedArcher = game.units.find(u => u.team===0 && u.type==='archer' && u.z<3);
    const order = exposedArcher ? ['cavalry','soldier','archer'] : ['soldier','archer','cavalry'];
    const type = order.find(type => village[type].stock.length);
    if (!type) return;
    if (type==='cavalry' && exposedArcher) threat=exposedArcher;
    const x = threat?.x ?? 0;
    const front = threat?.z ?? -1.5;
    const z = Math.max(-CASTLE_Z + 3, Math.min(-.5,front - (type === 'archer' ? 4 : 1)));
    if (deploy(game, 1, x, z, type)) upgrade(game, 1, type);
  };
}
