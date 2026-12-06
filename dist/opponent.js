import {deploy, upgrade, CASTLE_Z} from './game.js?v=reserves1';

export function createOpponent() {
  let nextOrder = 2;
  return function command(game) {
    if (game.winner !== null || game.time < nextOrder) return;
    nextOrder = game.time + 1.5;
    const village = game.villages[1];
    const type = village.soldier.stock.length ? 'soldier' : 'archer';
    if (!village[type].stock.length) return;

    // Intercept the deepest incursion, with archers behind the front line.
    let threat;
    for (const unit of game.units) {
      if (unit.team === 0 && unit.z < 0 && (!threat || unit.z < threat.z)) threat = unit;
    }
    const x = threat?.x ?? 0;
    const front = threat?.z ?? -1.5;
    const z = Math.max(-CASTLE_Z + 3, front - (type === 'archer' ? 4 : 1));
    if (deploy(game, 1, x, z, type)) upgrade(game, 1, type);
  };
}
