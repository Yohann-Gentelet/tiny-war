// Patch the served development copy at the points where combat values are decided.
export function instrumentCombat(source,replace) {
  const patches=[
    ['function strike(target,enemy,amount,qualified,melee=false,source) {\n    if (melee && protectedUnits.has(target)) amount*=.90;',
      `function strike(target,enemy,amount,qualified,melee=false,source,detail) {
    const raw=amount;
    if (melee && protectedUnits.has(target)) amount*=.90;`],
    ['    impact.total+=amount;', `    if (combatObserver && detail) (impact.hits??=[]).push({...detail,formationReduction:raw-amount,amount});
    impact.total+=amount;`],
    ['          strike(target.id??null,1-u.team,stats.attack+bonus,!u.militia,true);',
      `          strike(target.id??null,1-u.team,stats.attack+bonus,!u.militia,true,undefined,
            combatObserver && attackDetail(u,base.attack,stats.attack,bonus,'melee'));`],
    ['(id,enemy,amount)=>strike(id,enemy,amount,!u.militia,true)',
      "(id,enemy,amount)=>strike(id,enemy,amount,!u.militia,true,undefined,combatObserver && extraHit(u,'plantedPikes',amount))"],
    ['strike(foe.id,foe.team,4,true,true);',
      "strike(foe.id,foe.team,4,true,true,undefined,combatObserver && extraHit(u,'charge',4));"],
    ['(id,enemy,amount)=>strike(id,enemy,amount,true,true)',
      "(id,enemy,amount)=>strike(id,enemy,amount,true,true,undefined,combatObserver && extraHit(u,'heavyCharge',amount))"],
    ['{height=1,missed=false,qualified=true,source}={})', '{height=1,missed=false,qualified=true,source,aimedTarget,missChance}={})'],
    ['source:source?.id,sourceSquad:source?.squad});', `source:source?.id,sourceSquad:source?.squad});
  if (combatObserver) projectileDetails.set(s.arrows.at(-1),{
    ...attackDetail(source,source ? troopStats(source.type,source.level).attack : damage,damage,0,'projectile',team),
    aimedTarget:combatant(aimedTarget,1-team), missChance, firedAt:s.time
  });`],
    ['missed:missChance>0 && Math.random()<missChance,qualified:!u.militia,source:u',
      'missed:missChance>0 && Math.random()<missChance,qualified:!u.militia,source:u,aimedTarget:target,missChance:clamp(missChance,0,1)'],
    ['castleBow.damage,{height:3.3*scale}', 'castleBow.damage,{height:3.3*scale,aimedTarget:target,missChance:0}'],
    ['    if (!arrow.missed) {\n      const unit=unitsById.get(arrow.target);', `    const detail=combatObserver && projectileDetails.get(arrow);
    if (detail && (arrow.missed || (arrow.target!==null && !unitsById.has(arrow.target)
      && !s.barricades.some(wall=>wall.id===arrow.target)))) {
      combatObserver(s,{type:arrow.missed ? 'miss' : 'targetLost',time:s.time,...detail});
    }
    if (!arrow.missed) {
      const unit=unitsById.get(arrow.target);`],
    ['strike(target,1-arrow.team,arrow.damage,arrow.qualified!==false,false,source);',
      `strike(target,1-arrow.team,arrow.damage,arrow.qualified!==false,false,source,detail && {
        ...detail, intercepted:target!==arrow.target
      });`],
    ['    u.hp-=loss;', '    if (combatObserver) reportImpact(s,combatant(u),impact,u.hp,u.hp-loss,resistance);\n    u.hp-=loss;'],
    ['  for (const wall of s.barricades) wall.hp-=damage.get(wall.id)?.total??0;',
      `  for (const wall of s.barricades) {
    const impact=damage.get(wall.id);
    const total=impact?.total??0;
    if (combatObserver && impact) reportImpact(s,{type:'barricade',id:wall.id,team:wall.team},
      impact,wall.hp,Math.max(0,wall.hp-total),0);
    wall.hp-=total;
  }`],
    ['  s.hp=s.hp.map((hp,team)=>Math.max(0,Math.round((hp-bases[team].total)*100)/100));',
      `  s.hp=s.hp.map((hp,team)=>{
    const left=Math.max(0,Math.round((hp-bases[team].total)*100)/100);
    if (combatObserver) reportImpact(s,{type:'castle',team},bases[team],hp,left,0);
    return left;
  });`]
  ];
  for (const [before,after] of patches) source=replace(source,before,after);
  return source+helpers;
}

const helpers=`
let combatObserver;
const projectileDetails=new WeakMap();
export function setCombatObserver(observer) {
  combatObserver=observer;
}

function combatant(unit,team=unit?.team) {
  if (!unit || unit.castle!==undefined) return {type:'castle',team};
  return {type:unit.type??(unit.level===undefined ? 'barricade' : 'soldier'),
    id:unit.id,team:unit.team??team,squad:unit.squad,level:unit.level,role:unit.role,militia:unit.militia};
}

function attackDetail(unit,baseDamage,attack,bonus,kind,team) {
  const modifiers=[];
  const initialAttack=unit ? troops[unit.type??'soldier'].attack : baseDamage;
  if (baseDamage!==initialAttack) modifiers.push({reason:'level',amount:baseDamage-initialAttack});
  if (attack!==baseDamage) modifiers.push({reason:unit.role??'specialization',amount:attack-baseDamage});
  if (bonus) modifiers.push({reason:'cavalryAgainstArchers',amount:bonus});
  return {attacker:combatant(unit,team),kind,baseDamage:initialAttack,modifiers};
}

function extraHit(unit,reason,amount) {
  return {attacker:combatant(unit),kind:'melee',baseDamage:0,modifiers:[{reason,amount}]};
}

function reportImpact(game,target,impact,hpBefore,hpAfter,resistance) {
  if (!combatObserver || !impact.hits?.length) return;
  combatObserver(game,{type:'impact',time:game.time,target,hpBefore,hpAfter,resistance,
    appliedDamage:hpBefore-hpAfter,rawDamage:impact.total,hits:impact.hits});
}
`;
