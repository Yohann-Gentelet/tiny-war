import {chooseSpecialization, MAX_LEVEL, squadSize, towerContested, troops, unlinkSquads} from '../../dist/game.js';
import {executeOrder} from '../../dist/duel-orders.js';

const invalidHouse='Choisis un camp et un type de troupe valides.';
const result=(ok,message)=>({ok,message});

function houseFor(game,team,type) {
  if ((team!==0 && team!==1) || typeof type!=='string' || !Object.hasOwn(troops,type)) return null;
  return game.villages[team][type];
}

export function setLevel(game,team,type,level) {
  const house=houseFor(game,team,type);
  if (!house) return result(false,invalidHouse);
  if (!Number.isInteger(level) || level<0 || level>MAX_LEVEL) {
    return result(false,`Le niveau doit être compris entre 0 et ${MAX_LEVEL}.`);
  }
  house.level=level;
  if (level<3) delete house.specialization;
  return result(true,level ? `Niveau ${level} appliqué.` : 'Maison verrouillée.');
}

export function setSpecialization(game,team,type,role) {
  const house=houseFor(game,team,type);
  if (!house) return result(false,invalidHouse);
  const before=house.specialization;
  delete house.specialization;
  if (role!=='' && !chooseSpecialization(game,team,type,role)) {
    if (before!==undefined) house.specialization=before;
    return result(false,'Choisis une spécialisation de cette maison à partir du niveau 3, pendant un match actif.');
  }
  return result(true,role ? 'Spécialisation appliquée.' : 'Spécialisation retirée.');
}

export function addReserves(game,team,type,count) {
  const house=houseFor(game,team,type);
  if (!house) return result(false,invalidHouse);
  if (!house.level) return result(false,'Déverrouille d’abord cette maison.');
  if (!Number.isSafeInteger(count) || count<1 || count>50) return result(false,'Choisis entre 1 et 50 lots.');
  for (let i=0;i<count;i++) house.stock.push({count:squadSize(type,house.level)});
  return result(true,count===1 ? '1 lot ajouté à la réserve.' : `${count} lots ajoutés à la réserve.`);
}

export function deploySquad(game,team,{troop,spawn,...options},generate) {
  const house=houseFor(game,team,troop);
  if (!house) return result(false,invalidHouse);
  if (!house.level) return result(false,'Déverrouille d’abord cette maison.');
  const tower=game.towers.find(tower=>tower.id===spawn);
  if (spawn!=='home' && !tower) return result(false,'Choisis un point de déploiement valide.');
  const point=tower ? {x:tower.x,z:tower.z} : {x:options.x,z:options.z};
  const temporary=generate ? {count:squadSize(troop,house.level)} : null;
  if (temporary) house.stock.unshift(temporary);
  try {
    const outcome=executeOrder(game,team,{...options,...point,action:'deploy',troop,spawn});
    return result(outcome.ok,outcome.ok ? 'Escouade déployée.' : 'Déploiement refusé. Vérifie les points, le terrain et la disponibilité de la tour.');
  } finally {
    // On success the engine has already spent this lot. A rejected deployment must leave the queue intact.
    if (temporary && house.stock[0]===temporary) house.stock.shift();
  }
}

function resetCapture(game,tower) {
  tower.capturing=null;
  tower.progress=0;
  tower.contested=towerContested(game,tower);
}

export function resetTowers(game,target,property) {
  const towers=target==='all' ? game.towers : game.towers.filter(tower=>tower.id===target);
  if (!towers.length || !['cooldown','owner'].includes(property)) return result(false,'Choisis une tour valide.');
  for (const tower of towers) {
    if (property==='cooldown') tower.readyAt=game.time;
    else {
      tower.owner=null;
      resetCapture(game,tower);
    }
  }
  return result(true,property==='cooldown' ? 'Recharge réinitialisée.' : 'Tours sélectionnées rendues neutres.');
}

export function setTowerLocked(game,target,locked) {
  const tower=game.towers.find(tower=>tower.id===target);
  if (!tower || typeof locked!=='boolean') return result(false,'Choisis une tour valide.');
  tower.devLocked=locked;
  if (locked) tower.contested=false;
  return result(true,`Tour ${target==='west' ? 'ouest' : 'est'} ${locked ? 'verrouillée' : 'déverrouillée'}.`);
}

export function clearBoard(game) {
  game.units=[];
  game.squads=[];
  game.arrows=[];
  game.stones=[];
  game.barricades=[];
  game.mergeable=[];
  for (const tower of game.towers) resetCapture(game,tower);
  return result(true,'Plateau nettoyé.');
}

export function deleteSquad(game,team,id) {
  const squad=game.squads.find(group=>group.id===id && group.team===team);
  if (!squad || game.winner!==null) return false;
  unlinkSquads(game,team,[id]);
  game.units=game.units.filter(unit=>unit.squad!==id);
  game.squads=game.squads.filter(group=>group!==squad);
  if (game.rallyRoutes) delete game.rallyRoutes[id];
  if (game.pendingMerges) game.pendingMerges=game.pendingMerges.filter(order=>!order.ids.includes(id));
  for (const tower of game.towers) {
    tower.contested=towerContested(game,tower);
    if (tower.capturing===team && !game.units.some(unit=>unit.team===team && !unit.militia
      && unit.hp>0 && Math.hypot(unit.x-tower.x,unit.z-tower.z)<=tower.radius)) {
      tower.capturing=null;
      tower.progress=0;
    }
  }
  return true;
}

export function manualOrder(session,order) {
  if (!session?.solo || !session.manual) return result(false,'Active le contrôle manuel dans une partie solo.');
  const outcome=executeOrder(session.game,1,order);
  return result(outcome.ok,outcome.ok ? 'Ordre rouge appliqué.' : 'Ordre refusé par le moteur.');
}

export function clearLocalStorage(storage=globalThis.window?.localStorage,location=globalThis.window?.location) {
  try {
    storage.clear();
    location?.reload?.();
    return true;
  } catch {
    return false;
  }
}
