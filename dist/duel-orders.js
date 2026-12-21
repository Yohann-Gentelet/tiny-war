import {
  attackSquads, chargeSquad, chooseSpecialization, deploy, deploymentPreview, groupSquads, isPosture, isPreparation, linkSquads,
  mergeSelectedSquads, mergeSquads, moveStagedSquads, orderEscort, placeBarricade, rallySquads, redirect, reform,
  recruitmentOpen, resizeSquad, setPikes, setPosture, setPreparationReady, splitSquad, turnSquad, ungroupSquad, unlinkSquads, upgrade
} from './game.js?v=horse-archer1';

export const RULES_VERSION = 64;
export const DEPLOYMENT_FAILURE = 'The formation is blocked or the squad is unavailable.';

// A player places a squad. Only a separate field order can send it marching.
// Keep the AI's deployment options out of both the preview and incoming orders.
function playerDeploymentArgs(game,team,{x,z,troop,formation,spawn,engineer}) {
  return [game,team,x,z,troop,true,{formation,spawn,engineer}];
}

export function previewPlayerDeployment(game,team,order) {
  return deploymentPreview(...playerDeploymentArgs(game,team,order));
}

const preparationActions=new Set(['preparation-ready','deploy','upgrade','specialize','stage-move','reform','resize','turn','merge','split','group','ungroup','link','unlink','posture']);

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
      const ok=deploy(...playerDeploymentArgs(game,team,order));
      return ok ? {ok} : {ok,reason:DEPLOYMENT_FAILURE};
    }
    case 'upgrade': {
      const ok=upgrade(game,team,order.troop);
      return {ok,reason:ok ? '' : 'That upgrade is unavailable.'};
    }
    case 'merge':
      return order.squads===undefined
        ? mergeSquads(game,team,order.first,order.second,order.posture) : mergeSelectedSquads(game,team,order.squads,order.posture);
    case 'posture': {
      const ok=isPosture(order.posture) && setPosture(game,team,order.squads,order.posture);
      return ok ? {ok} : {ok,reason:'Choose a valid posture for your own squads.'};
    }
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
