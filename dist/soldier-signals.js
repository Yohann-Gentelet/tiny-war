import {movementSquads,rallyGoal} from './game.js?v=battering-ram1';

export function isSoldier(unit) {
  return unit.type==='soldier' && !unit.militia && unit.squad!==undefined;
}

// Resolve the selection before it changes, but only sound the call on success.
// Linked squads move together except for repositioning and direct castle orders.
export function soldierSignal(view,team,command,isMoving=()=>false) {
  const {action,squad,squads,x,z,target,waypoints=[],reposition}=command;
  if (action!=='redirect' && action!=='rally' && action!=='attack') return;
  const goal=action==='attack' ? {destination:'squad'} : rallyGoal(view,team,x,z,target);
  if (!goal) return;
  const ids=new Set(action==='redirect' ? [squad] : squads);
  if (!reposition && (goal.destination!=='castle' || waypoints.some(point=>point.target))) {
    for (const id of [...ids]) {
      for (const linked of movementSquads(view,team,id)) ids.add(linked);
    }
  }
  const attack=waypoints.length ? waypoints[0].target : goal.destination==='squad' || goal.destination==='castle';
  if (!attack) for (const id of ids) if (isMoving(id)) ids.delete(id);
  if (!view.units.some(u=>u.team===team && u.hp>0 && isSoldier(u) && ids.has(u.squad))) return;
  return attack ? 'attackHorn' : 'marchHorn';
}
