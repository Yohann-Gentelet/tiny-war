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
const laneWidth = Number(process.argv[4] ?? 11);
let seed = 42;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

function battle({create,deploy,troopStats},count,mode) {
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
      if (!deploy(game,team,x,z,type,mode==='holding',options)) throw Error('Benchmark deployment failed');
    }
  }
  return game;
}

function percentile(samples, ratio) {
  samples.sort((a, b) => a - b);
  return samples[Math.ceil(ratio * samples.length) - 1];
}

const cases=process.argv.includes('--extended')
  ? ['holding','marching','mixed'].flatMap(mode=>[100,300,600].map(count=>[count,mode]))
  : [[100,'holding'],[300,'holding'],[600,'holding'],[300,'mixed']];
for (const [count,mode] of cases) {
  if (mode==='mixed' && process.argv.includes('--without-cavalry')) continue;
  const measures=engines.map(()=>({times:[],sizes:[],runP95:[],outcomes:createHash('sha256')}));
  for (let run = -1; run < 5; run++) {
    for (let i=0;i<engines.length;i++) {
      const index=run%2===0 ? i : engines.length-1-i;
      const engine=engines[index], {step,snapshot=game=>game}=engine;
      const {times,sizes,runP95,outcomes}=measures[index];
      seed=42+run;
      const game=battle(engine,count,mode), mixed=mode==='mixed';
      const end=mixed ? 360 : mode==='marching' ? 180 : 300;
      const sample=[];
      for (let tick=0;tick<end;tick++) {
        const started=performance.now();
        step(game,.05);
        const duration=performance.now()-started;
        if (run<0 || tick<(mixed ? 180 : 60)) continue;
        times.push(duration);
        sample.push(duration);
        if (tick%2===0) sizes.push(Buffer.byteLength(JSON.stringify({type:'state',round:0,game:snapshot(game)})));
      }
      if (run>=0) {
        runP95.push(percentile(sample,.95).toFixed(3));
        outcomes.update(JSON.stringify(snapshot(game)));
      }
    }
  }
  for (const [i,{times,sizes,runP95,outcomes}] of measures.entries()) {
    const label=engines.length===1 ? '' : (i===0 ? 'reference ' : 'candidate ');
    console.log(`${label}${count} ${mode}: median ${percentile(times,.5).toFixed(3)} ms, p95 ${percentile(times,.95).toFixed(3)} ms, p95 ${percentile(sizes,.95)} bytes, runs ${runP95.join('/')} ms, state ${outcomes.digest('hex').slice(0,12)}`);
  }
}
