import {
  attackSquads, chargeSquad, chooseSpecialization, deploy, groupSquads, isPreparation, linkSquads, mergeSelectedSquads, mergeSquads,
  moveStagedSquads, orderEscort, placeBarricade, previewDeploy, rallySquads, redirect, reform,
  recruitmentOpen, resizeSquad, setPikes, setPreparationReady, splitSquad, turnSquad, ungroupSquad, unlinkSquads, upgrade
} from './game.js?v=squad-split2';

export const RULES_VERSION = 61;

const preparationActions=new Set(['preparation-ready','deploy','upgrade','specialize','stage-move','reform','resize','turn','merge','split','group','ungroup','link','unlink']);

const fieldCommands={
  specialize:(game,team,m)=>chooseSpecialization(game,team,m.troop,m.role),
  // PeerJS binary messages decode an undefined target as null.
  redirect:(game,team,m)=>redirect(game,team,m.unit,m.x,m.z,m.squad,m.wave,m.waypoints,m.target??undefined,m.reposition??false),
  rally:(game,team,m)=>rallySquads(game,team,m.squads,m.x,m.z),
  escort:(game,team,m)=>orderEscort(game,team,m.squad,m.target),
  group:(game,team,m)=>groupSquads(game,team,m.squad,m.target),
  ungroup:(game,team,m)=>ungroupSquad(game,team,m.squad),
  link:(game,team,m)=>linkSquads(game,team,m.squads),
  unlink:(game,team,m)=>unlinkSquads(game,team,m.squads),
  pikes:(game,team,m)=>setPikes(game,team,m.squad,m.planted),
  barricade:(game,team,m)=>placeBarricade(game,team,m.squad,m.x,m.z,m.orientation)
};

export function executeOrder(game,team,order) {
  if (order.phaseEndsAt!=null && order.phaseEndsAt!==game.phaseEndsAt) {
    return {ok:false,reason:'The phase has ended.'};
  }
  if (isPreparation(game) && !preparationActions.has(order.action)) {
    return {ok:false,reason:'Squad commands are available during battle.'};
  }
  switch (order.action) {
    case 'preparation-ready': {
      const ok=order.phaseEndsAt===game.phaseEndsAt && setPreparationReady(game,team,order.ready);
      return {ok,reason:ok ? '' : 'Ready is available during the current preparation phase.'};
    }
    case 'stage-move':
      return moveStagedSquads(game,team,order.squads,order.dx,order.dz);
    case 'deploy': {
      if (!recruitmentOpen(game)) return {ok:false,reason:'Recruitment opens during preparation.'};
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
      return order.squads===undefined
        ? mergeSquads(game,team,order.first,order.second) : mergeSelectedSquads(game,team,order.squads);
    case 'split':
      return splitSquad(game,team,order.squad,order.counts);
    case 'reform':
      return reform(game,team,order.squad,order.formation);
    case 'turn':
      return turnSquad(game,team,order.squad,order.heading);
    case 'resize':
      return resizeSquad(game,team,order.squad,order.columns);
    case 'charge':
      return chargeSquad(game,team,order.squad,order.target);
    case 'attack':
      return game.passiveCombat ? {ok:false,reason:'Combat is disabled in passive mode.'}
        : {ok:attackSquads(game,team,order.squads,order.target)};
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
    // Engineer squads are not a player order. Ignore the flag from a modified client.
    const {ok,reason,squadId}=executeOrder(game,team,order.engineer===undefined ? order : {...order,engineer:undefined});
    const reply={type:'order-result',round,id:order.id,ok,reason,squadId};
    results.set(order.id,reply);
    return reply;
  };
}
