import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

async function loadEngine(engine) {
  if (engine==='baseline') {
    const source=execFileSync('git',['show','e55c94b:dist/game.js']);
    engine='data:text/javascript;base64,'+source.toString('base64');
  }
  return import(engine);
}
const comparison=process.argv.indexOf('--compare');
const sources=[process.argv[2]??'../dist/game.js'];
if (comparison!==-1) sources.push(process.argv[comparison+1]);
const engines=await Promise.all(sources.map(loadEngine));
const formation = process.argv[3] ?? 'free';
const cascade=process.argv.includes('--cascade');
const laneWidth = Number(process.argv[4] ?? 11);
let seed = 42;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

function battle({create,deploy,troopStats,attackSquads,resizeSquad,step},count,mode) {
  const game = create();
  if (game.towers) {
    game.units=[];
    game.nextWaveAt=Infinity;
  }
  for (const team of [0, 1]) {
    const side = team ? -1 : 1;
    let types;
    if (mode==='mixed') {
      const support=count===600 ? 4 : 2, infantry=(count/2-15*support)/20;
      types=[...Array(infantry).fill('soldier'),...Array.from({length:support},()=>['archer','cavalry']).flat()];
    } else {
      types=mode==='holding' ? Array(count/20).fill('archer')
        : [...Array(Math.floor(count/40)).fill('soldier'),...Array(count%40/20).fill('archer')];
    }
    for (const [i, type] of types.entries()) {
      const house = game.villages[team][type];
      house.level = 1;
      house.stock.push(troopStats(type).size);
      const x = (i % 5 - 2) * laneWidth;
      const z = side * (24 + Math.floor(i / 5) * 5);
      const options=game.towers ? {formation,destination:'castle'} : formation;
      if (!deploy(game,team,x,z,type,mode==='holding' || mode==='ordered' || mode==='relief',options)) throw Error('Benchmark deployment failed');
    }
  }
  if (cascade) {
    game.time=4; // Clear the two-second reformation lock after deployment.
    for (const squad of game.squads) {
      const result=resizeSquad(game,squad.team,squad.id,6);
      if (!result.ok) throw Error(result.reason);
    }
    for (let i=0;i<200 && game.squads.some(s=>s.reforming);i++) step(game,.05);
    if (game.squads.some(s=>s.reforming)) throw Error('Incomplete formation');
  }
  if (mode==='ordered') {
    // Both armies pursue the last enemy squad in each lane. Keep every body
    // alive throughout the sample so faster kills cannot lower the workload.
    for (const unit of game.units) unit.hit=100;
    for (const squad of game.squads) {
      const rear=game.squads.findLast(other=>other.team!==squad.team && other.x===squad.x);
      if (!rear || !attackSquads(game,squad.team,[squad.id],rear.ids[0])) throw Error('Benchmark attack failed');
    }
  }
  return game;
}

function percentile(samples, ratio) {
  samples.sort((a, b) => a - b);
  return samples[Math.ceil(ratio * samples.length) - 1];
}

// Keep the initial victims by identity. The two engines may later disagree on
// who owns each slot, but the same guards must fall at the same instants.
function reliefLosses(game) {
  const units=new Map(game.units.map(unit=>[unit.id,unit]));
  return new Map([4,3,5,2].map((file,i)=>[60+30*i,game.squads.map(squad=>{
    if (squad.formation!=='line' || squad.ids.length!==18) throw Error('Relief requires Lines of 18 soldiers');
    return units.get(squad.ids[file]);
  })]));
}

// Measure the original middle places against bodies, even if a slot has
// already been removed from the squad. The test Lines start unrotated.
function middleRanks(game) {
  const places=game.squads.flatMap(squad=>squad.slots.filter(([,z])=>z===0)
    .map(([x])=>({squad,x:squad.x+x,z:squad.z})));
  if (places.length!==6*game.squads.length) throw Error('Expected six middle places per Line');
  return ()=>{
    const units=new Map(game.units.map(unit=>[unit.id,unit]));
    return places.filter(({squad,x,z})=>!squad.ids.some(id=>{
      const unit=units.get(id);
      return unit && Math.hypot(unit.x-x,unit.z-z)<=.060001;
    })).length;
  };
}

const cases=cascade || process.argv.includes('--relief') ? [[600,'relief']]
  : process.argv.includes('--ordered') ? [[600,'ordered']] : process.argv.includes('--extended')
  ? ['holding','marching','mixed'].flatMap(mode=>[100,300,600].map(count=>[count,mode]))
  : [[100,'holding'],[300,'holding'],[600,'holding'],[300,'mixed']];
for (const [count,mode] of cases) {
  if (mode==='mixed' && process.argv.includes('--without-cavalry')) continue;
  const measures=engines.map(()=>({times:[],sizes:[],runP95:[],lossSteps:[],vacancies:[],outcomes:createHash('sha256')}));
  for (let run = -1; run < 5; run++) {
    for (let i=0;i<engines.length;i++) {
      const index=run%2===0 ? i : engines.length-1-i;
      const engine=engines[index], {step,snapshot=game=>game}=engine;
      const {times,sizes,runP95,outcomes}=measures[index];
      seed=42+run;
      const game=battle(engine,count,mode), combat=mode==='mixed' || mode==='ordered';
      // The recipes predate changes to squad sizes. Record the actual initial load.
      measures[index].deployed=game.units.length;
      const losses=mode==='relief' ? reliefLosses(game) : null;
      const vacantMiddle=cascade && middleRanks(game);
      const end=combat ? 360 : mode==='marching' || losses ? 180 : 300;
      const sample=[];
      for (let tick=0;tick<end;tick++) {
        const victims=losses?.get(tick);
        if (victims) for (const unit of victims) unit.hp=0;
        const started=performance.now();
        step(game,.05);
        const duration=performance.now()-started;
        if (run<0 || tick<(combat ? 180 : 60)) continue;
        if (victims) measures[index].lossSteps.push(duration);
        times.push(duration);
        sample.push(duration);
        if (tick%2===0) sizes.push(Buffer.byteLength(JSON.stringify({type:'state',round:0,game:snapshot(game)})));
      }
      if (run>=0) {
        if (vacantMiddle) measures[index].vacancies.push(vacantMiddle());
        runP95.push(percentile(sample,.95).toFixed(3));
        outcomes.update(JSON.stringify(snapshot(game)));
      }
    }
  }
  for (const [i,{times,sizes,runP95,outcomes,deployed,lossSteps,vacancies}] of measures.entries()) {
    const label=engines.length===1 ? '' : (i===0 ? 'reference ' : 'candidate ');
    if (cascade) console.log(`${label}vacant middle places per run: ${vacancies.join('/')}`);
    if (lossSteps.length) console.log(`${label}simultaneous losses: p95 ${percentile(lossSteps,.95).toFixed(3)} ms (${lossSteps.length} steps)`);
    console.log(`${label}${count} ${cascade ? 'cascade' : mode}: median ${percentile(times,.5).toFixed(3)} ms, p95 ${percentile(times,.95).toFixed(3)} ms, p95 ${percentile(sizes,.95)} bytes, runs ${runP95.join('/')} ms, state ${outcomes.digest('hex').slice(0,12)}, deployed ${deployed}`);
  }
}
