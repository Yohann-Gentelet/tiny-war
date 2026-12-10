import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';

const comparison=process.argv.indexOf('--compare');
const sources=[process.argv[2]??'../dist/game.js'];
if (comparison!==-1) sources.push(process.argv[comparison+1]);
const engines=await Promise.all(sources.map(source=>import(source)));
const runs=Number(process.argv[3]??5);
const dt=.05, ticks=1000;
const routes=['free','line','column','narrow','successive','oblique','two-flanks','rigid','blocked-reopened','linked'];

function newMatch(create) {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  game.passiveCombat=true;
  return game;
}

function lot({deploy,squadSize},game,team,type,formation,x,z,level=1) {
  const house=game.villages[team][type];
  house.level=level;
  house.stock.push(squadSize(type,level));
  assert.ok(deploy(game,team,x,z*(team ? -1 : 1),type,true,formation),'Legal placement');
  return game.squads.at(-1);
}

function tick(step,game,count) { for (let i=0;i<count;i++) step(game,dt); }

function scene(engine,kind,team) {
  const {create,linkSquads,rallySquads,resizeSquad,step}=engine;
  const game=newMatch(create), side=team ? -1 : 1;
  const goals=new Map(), stopped=[];
  function march(group,x,z) { goals.set(group.id,{x,z:z*side}); }
  const centered=routes.indexOf(kind)<4 || kind==='linked';
  if (centered) for (let lane=0;lane<5;lane++) {
    const x=(lane-2)*25;
    const formation=['free','line'].includes(kind) ? kind : 'column';
    const group=lot(engine,game,team,'cavalry',formation,x,43,4);
    if (kind==='linked') {
      const flank=lot(engine,game,team,'soldier','block',x+8,43);
      assert.ok(linkSquads(game,team,[group.id,flank.id]));
      goals.set(flank.id,{x:x+12,z:10*side,linked:true});
    }
    march(group,x+4,10);
  } else {
    const rider=lot(engine,game,team,'cavalry','column',0,49,4);
    march(rider,kind==='oblique' ? 8 : 0,10);
    if (kind==='successive') {
      stopped.push(lot(engine,game,team,'soldier','line',0,36),lot(engine,game,team,'soldier','line',0,26));
    } else if (kind==='oblique') {
      march(lot(engine,game,team,'soldier','line',-11,23),19,42);
    } else if (kind==='two-flanks') {
      stopped.push(lot(engine,game,team,'soldier','free',0,36));
      march(lot(engine,game,team,'cavalry','column',0,22,4),0,49);
    } else if (kind==='rigid') {
      stopped.push(lot(engine,game,team,'soldier','block',0,34));
    } else {
      game.barricades.push({id:++game.serial,team,x:0,z:34*side,halfWidth:89,halfDepth:.4,hp:100});
    }
  }
  tick(step,game,42);
  if (kind==='narrow') {
    for (const group of game.squads) assert.ok(resizeSquad(game,team,group.id,1).ok);
    tick(step,game,400);
    assert.ok(game.squads.every(group=>!group.reforming));
  }
  for (const [id,{x,z,linked}] of goals) if (!linked) assert.ok(rallySquads(game,team,[id],x,z));
  return {game,goals,stopped};
}

function percentile(samples,q) {
  return samples.sort((a,b)=>a-b)[Math.ceil(samples.length*q)-1];
}

function rankError(group,units) {
  const c=Math.cos(group.angle??0), s=Math.sin(group.angle??0);
  return Math.max(0,...(group.slots??[]).map(([x,z],i)=>{
    const u=units.get(group.ids[i]);
    return Math.hypot(u.x-group.x-x*c-z*s,u.z-group.z-z*c+x*s);
  }));
}

function measure(engine,kind,run,results) {
  const {step,snapshot,troops}=engine;
  const {times,bytes,runP95}=results;
  const repeatTimes=[];
  for (const team of [0,1]) {
    const {game,goals,stopped}=scene(engine,kind,team), start=game.time;
    const arrived=new Set(), touching=new Map();
    for (let i=0;i<ticks;i++) {
      if (kind==='blocked-reopened' && i===190) game.barricades=[];
      const t=performance.now();
      step(game,dt);
      if (run<0) continue;
      repeatTimes.push(performance.now()-t);
      if (i%2===0) bytes.push(Buffer.byteLength(JSON.stringify({type:'state',round:0,game:snapshot(game)})));
      for (const g of game.squads) {
        const goal=goals.get(g.id);
        if (!goal || arrived.has(g.id)) continue;
        const distance=Math.hypot(g.x-goal.x,g.z-goal.z);
        if (distance>(g.slots ? .2 : 3.5)) continue;
        if (!game.units.every(u=>u.squad!==g.id || u.order==='waiting')) continue;
        results.lastArrival=Math.max(results.lastArrival,game.time-start);
        arrived.add(g.id);
      }
      if (i%10===0) {
        const next=new Map();
        for (const [j,u] of game.units.entries()) for (let k=0;k<j;k++) {
          const v=game.units[k], clearance=troops[u.type].radius+troops[v.type].radius;
          if (Math.hypot(u.x-v.x,u.z-v.z)>=.88*clearance-.001) continue;
          const key=u.id+','+v.id, duration=(touching.get(key)??0)+(touching.has(key) ? .5 : 0);
          next.set(key,duration);
          results.contacts=Math.max(results.contacts,duration);
        }
        touching.clear();
        for (const [key,value] of next) touching.set(key,value);
      }
    }
    if (run<0) continue;
    results.unfinished+=goals.size-arrived.size;
    results.survivors=game.units.length;
    const units=new Map(game.units.map(unit=>[unit.id,unit]));
    for (const g of game.squads) if (arrived.has(g.id) || stopped.includes(g)) results.rank=Math.max(results.rank,rankError(g,units));
  }
  if (run>=0) {
    times.push(...repeatTimes);
    runP95.push(percentile(repeatTimes,.95));
  }
}

const labels=engines.length===1 ? [undefined] : ['reference','candidate'];
for (const kind of routes) {
  const measures=engines.map(()=>({times:[],bytes:[],runP95:[],lastArrival:0,unfinished:0,rank:0,contacts:0,survivors:0}));
  for (let run=-1;run<runs;run++) for (let i=0;i<engines.length;i++) {
    const index=run%2===0 ? i : engines.length-1-i;
    measure(engines[index],kind,run,measures[index]);
  }
  for (const [i,{times,bytes,runP95,...results}] of measures.entries()) {
    console.log(JSON.stringify({version:labels[i],kind,p50:percentile(times,.5),p95:percentile(times,.95),runP95,
      bytes:percentile(bytes,.95),...results}));
  }
}

function lifetime(engine) {
  const {create,mergeSelectedSquads,rallySquads,step}=engine;
  const game=newMatch(create);
  const first=lot(engine,game,0,'cavalry','column',-2,45,4), second=lot(engine,game,0,'cavalry','column',2,45,4);
  assert.ok(rallySquads(game,0,[first.id],-2,16));
  assert.ok(rallySquads(game,0,[second.id],2,16));
  tick(step,game,220);
  assert.ok(mergeSelectedSquads(game,0,[first.id,second.id]).ok);
  for (let i=0;i<800 && (game.squads.length!==1 || game.squads[0].reforming);i++) step(game,dt);
  assert.equal(game.squads.length,1,'The merge completed');
  assert.equal(game.squads[0].ids.length,16);
  assert.ok(!game.squads[0].reforming,'The merged ranks settled');
  assert.ok(rallySquads(game,0,[game.squads[0].id],4,0));
  tick(step,game,220);
  for (const unit of game.units) unit.hp=0;
  tick(step,game,2);
  assert.equal(game.units.length,0);
  assert.equal(game.squads.length,0);
  const rematch=create();
  assert.equal(rematch.time,0);
  assert.deepEqual(rematch.squads,[]);
}

if (global.gc) for (const [i,engine] of engines.entries()) {
  const postGC=[];
  for (let cycle=-3;cycle<16;cycle++) {
    lifetime(engine);
    global.gc();
    if (cycle>=0) postGC.push(process.memoryUsage().heapUsed);
  }
  console.log(JSON.stringify({version:labels[i],postGC,completedMerges:postGC.length}));
}
