// A pair keeps positions, seed and creation order fixed and changes only the cavalry order.
import assert from 'node:assert/strict';
const {create,deploy,squadSize,step,attackSquads,chargeSquad}=await import(process.argv[2]??'../dist/game.js');
const sides=[0,1], levels=[1,5,10], tick=.05;
let rng=0;
Math.random=()=>{
  rng=(Math.imul(rng,1664525)+1013904223)>>>0;
  return rng/2**32;
};

function fight(team,level,opposition,seed,charged,reverse) {
  rng=seed;
  const game=create(), side=team===0 ? 1 : -1;
  const militia=game.units.filter(u=>u.team===1-team);
  game.units=[];
  game.nextWaveAt=Infinity;
  function lot(owner,type,formation,x,z,role) {
    const house=game.villages[owner][type];
    house.level=level;
    house.specialization=role;
    house.stock.push(squadSize(type,level));
    assert.ok(deploy(game,owner,x,z,type,true,formation));
    const squad=game.squads.at(-1);
    return game.units.filter(u=>u.squad===squad.id);
  }
  const cavalry=()=>lot(team,'cavalry','line',14,34*side,opposition.startsWith('militia') ? 'heavy' : undefined);
  const infantry=()=>{
    if (opposition.startsWith('militia')) {
      const enemies=opposition==='militia-grouped' ? militia : militia.slice(0,1);
      enemies.forEach((unit,i)=>{
        const x=14+(i%3-1)*1.12, z=17*side+(Math.floor(i/3)-.5)*1.12;
        Object.assign(unit,{x,z,hold:true,order:'waiting',rallyX:14,rallyZ:17*side});
      });
      game.units.push(...enemies);
      return enemies;
    }
    const archers=opposition==='archers';
    const enemies=lot(1-team,archers?'archer':'soldier',archers?'line':'block',14,-31*side,opposition==='pikes'?'pikeman':undefined);
    for (const unit of enemies) {
      unit.z+=48*side;
      if (opposition==='pikes') Object.assign(unit,{planted:true,planting:true,setup:2});
    }
    const enemySquad=game.squads.find(group=>group.id===enemies[0].squad);
    enemySquad.z+=48*side;
    return enemies;
  };
  let riders,enemies;
  if (reverse) { enemies=infantry(); riders=cavalry(); }
  else { riders=cavalry(); enemies=infantry(); }
  if (charged) assert.ok(chargeSquad(game,team,riders[0].squad,enemies[0].id).ok);
  else assert.ok(attackSquads(game,team,[riders[0].squad],enemies[0].id));
  const initial=enemies.reduce((hp,u)=>hp+u.hp,0);
  let impact,firstLoss=0;
  for (let i=0;i<600;i++) {
    step(game,tick);
    if (impact!==undefined && game.time-impact>=3-1e-8) break;
    const loss=initial-enemies.reduce((hp,u)=>hp+u.hp,0);
    if (loss>0 && impact===undefined) { impact=game.time; firstLoss=loss; }
  }
  return {impact,firstLoss,credit:game.upgradeCharge[team]-600,
    enemyLost:enemies.filter(u=>u.hp===0).length,ridersLost:riders.filter(u=>u.hp===0).length};
}

const mean=(rows,key)=>rows.reduce((total,row)=>total+(row[key]??0),0)/rows.length;
for (const opposition of ['archers','block','pikes','militia-isolated','militia-grouped']) for (const level of levels) {
  if (level===1 && (opposition==='pikes' || opposition.startsWith('militia'))) continue;
  const standard=[],charge=[];
  for (const team of sides) for (let run=0;run<5;run++) {
    standard.push(fight(team,level,opposition,42+run,false,run%2===1));
    if (chargeSquad) charge.push(fight(team,level,opposition,42+run,true,run%2===1));
  }
  function report(rows) {
    if (!rows.length) return undefined;
    const hit=rows.filter(row=>row.impact!==undefined);
    return {hits:hit.length,impact:hit.length ? mean(hit,'impact') : null,firstLoss:mean(rows,'firstLoss'),
      credit:mean(rows,'credit'),enemyLost:mean(rows,'enemyLost'),ridersLost:mean(rows,'ridersLost')};
  }
  console.log(JSON.stringify({opposition,level,standard:report(standard),charge:report(charge)}));
}
