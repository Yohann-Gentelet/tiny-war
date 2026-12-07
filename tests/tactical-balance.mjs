import {create, deploy, step, troopStats} from '../dist/game.js';

function trialGame() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function deployLot(game,team,type,level,formation,z,hold=false,count=troopStats(type,level).size) {
  const house=game.villages[team][type];
  house.level=level;
  house.stock.push(count);
  if (!deploy(game,team,0,(team ? -1 : 1)*z,type,hold,formation)) throw Error('Trial deployment failed');
  return game.units.slice(-count);
}

function archerTrial({team,level,hold,split,formation,enemyFirst,seed}) {
  const game=trialGame(), side=team ? -1 : 1;
  const stats=troopStats('archer',level), range=hold ? stats.holdRange : stats.range;
  const targets=split ? [range+2.5,-range-2.5] : [range-2.5];
  const deployTargets=()=>targets.map((x,i)=>{
    const [target]=deployLot(game,1-team,'archer',level,'free',25+i*2,true,1);
    Object.assign(target,{x,z:side*25,hp:100,hit:100});
    return target;
  });
  let enemies=enemyFirst ? deployTargets() : [];
  const archers=deployLot(game,team,'archer',level,formation,25,hold);
  if (!enemyFirst) enemies=deployTargets();
  Math.random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  };
  step(game,.05);
  const shots=game.arrows.filter(arrow=>arrow.team===team).length;
  for (const archer of archers) archer.hit=100;
  for (let i=0;i<32;i++) step(game,.05);
  const damage=enemies.reduce((total,target)=>total+100-target.hp,0);
  return {shots,damage};
}

function infantryTrial({team,level,formation,enemyFirst,duel}) {
  const game=trialGame();
  const deployEnemy=()=>deployLot(game,1-team,'soldier',level,'free',20);
  if (duel && enemyFirst) deployEnemy();
  deployLot(game,team,'soldier',level,formation,20);
  if (duel && !enemyFirst) deployEnemy();
  const startingHp=troopStats('soldier',level).hp*troopStats('soldier',level).size;
  let arrival, firstLoss, halfLoss;
  for (let i=0;i<1400;i++) {
    step(game,.05);
    if (game.hp[1-team]<1000 && arrival===undefined) arrival=game.time;
    if (!duel || halfLoss!==undefined) continue;
    const hp=game.units.filter(unit=>unit.team===team).reduce((total,unit)=>total+unit.hp,0);
    if (hp<startingHp && firstLoss===undefined) firstLoss=game.time;
    if (hp<=startingHp/2) halfLoss=game.time;
  }
  return duel ? [halfLoss-firstLoss,game.hp[team]] : [arrival];
}

function pairedInterval(values) {
  const average=values.reduce((sum,value)=>sum+value,0)/values.length;
  const variance=values.reduce((sum,value)=>sum+(value-average)**2,0)/(values.length-1);
  const margin=1.96*Math.sqrt(variance/values.length);
  return [average,average-margin,average+margin].map(n=>n.toFixed(2));
}

for (const level of [1,5,10]) {
  for (const hold of [true,false]) for (const split of [true,false]) {
    const differences=[];
    let freeShots=0, lineShots=0;
    for (let i=0;i<100;i++) {
      const options={level,hold,split,team:i%2,enemyFirst:i%4>=2,seed:42+i};
      const free=archerTrial({...options,formation:'free'});
      const line=archerTrial({...options,formation:'line'});
      differences.push(line.damage-free.damage);
      freeShots+=free.shots/100;
      lineShots+=line.shots/100;
    }
    const [mean,low,high]=pairedInterval(differences);
    console.log(`Lv ${level}, ${hold ? 'holding' : 'advancing'}, ${split ? 'two flanks' : 'one flank'}: ${freeShots.toFixed(0)} → ${lineShots.toFixed(0)} shots; damage Δ ${mean} [${low}, ${high}]`);
  }
  for (const duel of [false,true]) {
    const differences=[];
    for (const team of [0,1]) for (const enemyFirst of [true,false]) {
      const options={team,level,duel,enemyFirst};
      const free=infantryTrial({...options,formation:'free'});
      const block=infantryTrial({...options,formation:'block'});
      differences.push(block.map((value,i)=>value-free[i]));
    }
    const range=i=>{
      const values=differences.map(pair=>pair[i]);
      return `${Math.min(...values).toFixed(2)} to ${Math.max(...values).toFixed(2)}`;
    };
    console.log(duel
      ? `Lv ${level}, Block vs Free: time from first hit to half HP Δ ${range(0)} s; castle HP at 70 s Δ ${range(1)}`
      : `Lv ${level}, Block vs Free: time to first castle damage Δ ${range(0)} s`);
  }
}
