import {
  chooseSpecialization, deploy, groupSquads, mergeSquads, orderEscort, placeBarricade, previewDeploy,
  redirect, reform, rushTraining, setPikes, ungroupSquad, upgrade
} from './game.js?v=rally-route2';

export const RULES_VERSION = 6;

const fieldCommands={
  rush:(game,team,m)=>rushTraining(game,team,m.troop),
  specialize:(game,team,m)=>chooseSpecialization(game,team,m.troop,m.role),
  redirect:(game,team,m)=>redirect(game,team,m.unit,m.x,m.z,m.squad,m.wave,m.waypoints),
  escort:(game,team,m)=>orderEscort(game,team,m.squad,m.target),
  group:(game,team,m)=>groupSquads(game,team,m.squad,m.target),
  ungroup:(game,team,m)=>ungroupSquad(game,team,m.squad),
  pikes:(game,team,m)=>setPikes(game,team,m.squad,m.planted),
  barricade:(game,team,m)=>placeBarricade(game,team,m.squad,m.x,m.z,m.orientation)
};

export function executeOrder(game,team,order) {
  switch (order.action) {
    case 'deploy': {
      const {x,z,troop,hold,formation,spawn,engineer}=order;
      const options={spawn,engineer};
      if (deploy(game,team,x,z,troop,hold,{...options,formation})) return {ok:true};
      return previewDeploy(game,team,x,z,troop,formation,hold,options);
    }
    case 'upgrade': {
      const ok=upgrade(game,team,order.troop);
      return {ok,reason:ok ? '' : 'That upgrade is unavailable.'};
    }
    case 'merge':
      return mergeSquads(game,team,order.first,order.second);
    case 'reform':
      return reform(game,team,order.squad,order.formation);
    default: {
      if (typeof order.action!=='string' || !Object.hasOwn(fieldCommands,order.action)) return {ok:false,reason:'Unknown order.'};
      return {ok:fieldCommands[order.action](game,team,order)};
    }
  }
}

export function hostOrders(team,round) {
  const results=new Map();
  return (game,order)=>{
    if (order.round!==round || !Number.isSafeInteger(order.id) || order.id<1) return null;
    if (results.has(order.id)) return results.get(order.id);
    const {ok,reason,squadId}=executeOrder(game,team,order);
    const reply={type:'order-result',round,id:order.id,ok,reason,squadId};
    results.set(order.id,reply);
    return reply;
  };
}
