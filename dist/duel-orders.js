import {deploy, mergeSquads, previewDeploy, reform, upgrade} from './game.js?v=tactical1';

export const RULES_VERSION = 2;

export function executeOrder(game,team,order) {
  switch (order.action) {
    case 'deploy': {
      const {x,z,troop,hold,formation}=order;
      if (deploy(game,team,x,z,troop,hold,formation)) return {ok:true};
      return previewDeploy(game,team,x,z,troop,formation);
    }
    case 'upgrade': {
      const ok=upgrade(game,team,order.troop);
      return {ok,reason:ok ? '' : 'That upgrade is unavailable.'};
    }
    case 'merge':
      return mergeSquads(game,team,order.first,order.second);
    case 'reform':
      return reform(game,team,order.squad,order.formation);
    default:
      return {ok:false,reason:'Unknown order.'};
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
