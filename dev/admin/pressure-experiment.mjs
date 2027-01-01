import {withRetreat} from './retreat-experiment.mjs';

// The live rules are in dist. Only comparison engines can select older
// behaviour or request a detailed report from the same pressure model.
function replace(source,before,after) {
  if (source.split(before).length!==2) throw new Error('Missing or ambiguous pressure anchor: '+before);
  return source.replace(before,()=>after);
}

// Standalone 7A control, without any development callbacks.
export function withReference(source) {
  return replace(source,'state={front:newFront(),charges:newChargeState()};','state={};');
}

export function withPressure(source) {
  source=replace(source,'  const pressureOrders=collective && new Map();',`  const probe=combat.probe;
  const pressureOrders=(collective || probe) && new Map();`);
  source=replace(source,'  for (const u of s.units) command(u);',`  for (const u of s.units) command(u);
  if (probe) {
    const frame=measurePressure(s,dt,probe,pressureOrders,neighbors,passive,true);
    probe.observe?.(frame);
  }`);
  source=replace(source,'collective.frame=measurePressure(s,dt,collective,pressureOrders,neighbors,passive);',
    'collective.frame=measurePressure(s,dt,collective,pressureOrders,neighbors,passive,!!collective.observe);');
  return source+`
export function setPressureExperiment(game,enabled,observe) {
  if (enabled) combatStates.set(game,{probe:{previous:new Map(),observe}});
  else combatStates.delete(game);
}
`;
}

export function withCombatTrials(source) {
  return withPressure(withRetreat(source))+`
export function setCombatReference(game) {
  combatStates.set(game,{});
}
export function resetCombatTrial(game) {
  combatStates.delete(game);
}
export function setCollectiveRetreat(game,enabled,observe) {
  if (!enabled) return resetCombatTrial(game);
  const front=combatState(game).front??newFront();
  front.observe=observe;
  // Isolate the historical infantry-only series, including its pike control.
  combatStates.set(game,{front});
}
`;
}
