import {deploy, reform, upgrade, CASTLE_Z, DEPLOY_LINE} from './game.js?v=tactical1';

function visibleThreats(game) {
  const visible=new Map(game.units.filter(unit=>unit.team===0 && unit.z<12).map(unit=>[unit.id,unit]));
  const fronts=[];
  for (const squad of game.squads??[]) {
    if (squad.team!==0) continue;
    const members=squad.ids.map(id=>visible.get(id)).filter(Boolean);
    if (!members.length) continue;
    fronts.push({
      x:members.reduce((total,unit)=>total+unit.x,0)/members.length,
      melee:squad.type!=='archer',
      count:members.length
    });
  }
  return fronts;
}

function formationFor(type,fronts) {
  const centers=fronts.map(front=>front.x);
  if (centers.length>1 && Math.max(...centers)-Math.min(...centers)>=6) return 'line';
  if (type==='soldier' && fronts.some(front=>front.melee && front.count>=5)) return 'block';
  return 'free';
}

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
    const fronts=visibleThreats(game);
    for (const squad of game.squads??[]) {
      if (squad.team!==1 || squad.engaged || squad.reforming || squad.z>-DEPLOY_LINE) continue;
      const formation=formationFor(squad.type,fronts);
      if (formation!=='free' && formation!==squad.formation && reform(game,1,squad.id,formation).ok) break;
    }
    const type = order.find(type => village[type].stock.length);
    if (!type) return;
    if (type==='cavalry' && exposedArcher) threat=exposedArcher;
    const x = threat?.x ?? 0;
    const front = threat?.z ?? -DEPLOY_LINE;
    const z = Math.max(-CASTLE_Z + 3, Math.min(-DEPLOY_LINE,front - (type === 'archer' ? 4 : 1)));
    const formation=formationFor(type,fronts);
    if (!deploy(game,1,x,z,type,false,formation) && formation!=='free') deploy(game,1,x,z,type);
  };
}
