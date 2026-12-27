import assert from 'node:assert/strict';
import {shieldTarget} from '../dist/specializations.js';
import {characterize,dt,loadEngines,seed} from './combat-reference.mjs';

const turnAt=2.1, revealAt=16;
const round=n=>+n.toFixed(5);
const ticks=seconds=>Math.round(seconds/dt);
const protectionScenes=[
  {name:'Face',duration:10.5,volleys:7},
  {name:'Deux axes',duration:10.5,volleys:7,cross:true},
  {name:'Pivot',duration:10.5,volleys:7,cross:true,pivot:true},
  {name:'Feu prolongé',duration:15.4,volleys:11},
  {name:'Perte centrale',duration:15.4,volleys:11,lossAt:2.6}
];

function protection({game,deploy,place,order,engine},formation,{cross,pivot,lossAt,volleys,x=1.7,removeReserve}) {
  // Keep the anchors identical. The ally fits inside the ring and behind
  // both orientations of the wall. It can still be pushed during the turn.
  const defense=deploy(0,{count:18,formation,role:'shieldbearer',level:3});
  const guards=place(defense,x,-1.7);
  const [ally]=place(deploy(0),0,0);
  const near=deploy(1,{type:'archer',count:3}), far=deploy(1,{type:'archer',count:3,x:6});
  const front=place(near,0,-8.1), second=place(far,cross ? 9.2 : 0,cross ? 0 : -9.2);
  if (cross) {
    // Rotate the second line about the target, preserving all three distances.
    far.angle=-Math.PI/2;
    for (const u of second) Object.assign(u,{x:far.x,z:u.x-far.x,heading:far.angle});
  }
  const shooters=front.concat(second);
  assert.ok(game.squads.every(s=>s.posture==='hold'));
  assert.ok(guards.every(u=>u.type==='soldier' && u.level===3 && u.role==='shieldbearer'));
  assert.ok(shooters.every(u=>u.type==='archer' && u.level===1 && !u.role));
  // Allow the ordinary two seconds out of combat required to issue Turn.
  for (const u of shooters) u.hit=2.2;
  for (const squad of [near,far]) order(1,{action:'attack',squads:[squad.id],target:ally.id});

  // Select in the front half of the formation, nearest the line of fire.
  const central=guards.filter(u=>u.z<defense.z).sort((a,b)=>Math.abs(a.x)-Math.abs(b.x))[0];
  const vacancy=defense.slots[defense.ids.indexOf(central.id)];
  let turnSeconds=null,reliefSeconds=null,replacementId=null,flankCoveredSeconds=null;
  const sector=()=>({shots:0,misses:0,intercepted:0,through:0,firstInterception:null});
  const sectors={front:sector(),flank:sector()};
  return {
    afterStep(tick) {
      if (pivot && tick===ticks(turnAt)) order(0,{action:'turn',squad:defense.id,heading:Math.PI/2});
      if (lossAt && tick===ticks(lossAt)) {
        central.hp=0;
        if (removeReserve) guards.find(u=>u.z>defense.z && Math.abs(u.x-central.x)<1e-8).hp=0;
      }
      if (!engine.setCombatObserver) return;
      if (lossAt && tick>ticks(lossAt) && reliefSeconds===null) {
        const index=defense.slots.indexOf(vacancy);
        if (index!==-1 && defense.ids[index]!==central.id) {
          const replacement=guards.find(u=>u.id===defense.ids[index]);
          assert.ok(Math.hypot(replacement.x-central.x,replacement.z-central.z)<=.060001);
          replacementId=replacement.id;
          reliefSeconds=round(game.time-lossAt);
        }
      }
      if (tick<ticks(turnAt)) return;
      if (pivot && !defense.reforming) turnSeconds??=round(game.time-turnAt);
      // Separate physical coverage of the three corridors at the published
      // poses from the actual impacts below. This query releases no arrows.
      if (cross && second.every(u=>shieldTarget(u,ally,()=>guards)!==ally)) {
        flankCoveredSeconds??=round(game.time-turnAt);
      }
    },
    result(events) {
      let throughDuringTurn=0,throughDuringRelief=0,earlyInterceptions=0;
      for (const event of events) for (const shot of event.hits??[event]) {
        assert.equal(shot.kind,'projectile');
        assert.equal(shot.aimedTarget.id,ally.id);
        const sector=cross && shot.attacker.squad===far.id ? sectors.flank : sectors.front;
        sector.shots++;
        if (event.type==='miss') {sector.misses++;continue;}
        assert.equal(event.type,'impact');
        assert.equal(shot.intercepted,event.target.id!==ally.id);
        const relieving=reliefSeconds!==null && round(event.time)>=lossAt && round(event.time-lossAt)<reliefSeconds;
        if (shot.intercepted) {
          assert.equal(event.target.squad,defense.id);
          if (relieving && event.target.id===replacementId) earlyInterceptions++;
          sector.intercepted++;
          sector.firstInterception??=round(event.time);
        } else {
          sector.through++;
          if (pivot && round(event.time-turnAt)<turnSeconds) throughDuringTurn++;
          if (relieving) throughDuringRelief++;
        }
      }
      assert.equal(game.arrows.length,0);
      assert.equal(sectors.front.shots+sectors.flank.shots,shooters.length*volleys);
      assert.equal(ally.hp,engine.soldier.hp-engine.archer.attack*(sectors.front.through+sectors.flank.through));
      const flankHit=sectors.flank.firstInterception;
      return {...sectors,allyHp:ally.hp,allyDisplacement:round(Math.hypot(ally.x,ally.z)),guards:defense.ids.length,
        flankCoveredSeconds,flankInterceptSeconds:flankHit===null ? null : round(flankHit-turnAt),
        turnSeconds,throughDuringTurn,reliefSeconds,throughDuringRelief,earlyInterceptions};
    }
  };
}

function march({game,deploy,place,order,engine},formation,obstacle) {
  const squad=deploy(0,{type:'archer',count:12,formation});
  const archers=place(squad,0,9);
  const enemy=deploy(1,{z:33});
  assert.equal(squad.posture,'hold');
  assert.ok(archers.every(u=>u.type==='archer' && u.level===1 && !u.role));
  const wall={team:0,x:0,z:0,halfWidth:1.75,halfDepth:.6,hp:100};
  if (obstacle) game.barricades.push({...wall,id:++game.serial});
  order(0,{action:'rally',squads:[squad.id],x:0,z:-9});

  const prior=new Map(), crossed=new Map(), arrivals=new Map();
  let lastMotion=0,waiting=null,target;
  return {
    afterStep(tick) {
      if (tick===ticks(revealAt)) [target]=place(enemy,0,-22);
      if (!engine.setCombatObserver || tick>ticks(revealAt)) return;
      if (archers.every(u=>u.order==='waiting')) waiting??=round(game.time);
      for (const u of archers) {
        const p=prior.get(u.id);
        if (p && Math.hypot(u.x-p.x,u.z-p.z)>1e-8) lastMotion=round(game.time);
        if (p && p.z>0 && u.z<=0 && !crossed.has(u)) {
          const x=p.x-p.z*(u.x-p.x)/(u.z-p.z);
          if (obstacle) assert.ok(Math.abs(x)>=wall.halfWidth+engine.archer.radius-1e-6);
          crossed.set(u,x);
        }
        // A common arrival plane four tiles short of the goal avoids using
        // the different order completion rules of ranks and crowds.
        if (u.z<=-5 && !arrivals.has(u)) arrivals.set(u,round(game.time));
        prior.set(u.id,{x:u.x,z:u.z});
      }
    },
    result(events) {
      assert.equal(crossed.size,archers.length);
      assert.equal(arrivals.size,archers.length);
      assert.ok(waiting && lastMotion<=revealAt-.5);
      const left=[...crossed.values()].filter(x=>x<0).length;
      const times=[...arrivals.values()], first=times[0],last=times.at(-1);
      // Include missed arrows in the angular spread of the actual first volley.
      const angles=[];
      for (const event of events) for (const shot of event.hits??[event]) {
        assert.equal(shot.kind,'projectile');
        assert.equal(shot.aimedTarget.id,target.id);
        assert.equal(round(shot.firedAt),revealAt+dt);
        const u=prior.get(shot.attacker.id);
        angles.push(Math.atan2(u.x-target.x,u.z-target.z)*180/Math.PI);
      }
      const poses=[...prior.values()];
      const inReach=(u,point)=>Math.hypot(u.x-point.x,u.z-point.z)<=engine.archerReach(game,u,point,true);
      assert.equal(angles.length,poses.filter(u=>inReach(u,target)).length);
      assert.ok(angles.length>0);
      // Sample held range along the same transverse line as the target.
      const support=Array.from({length:25},(_,i)=>poses.filter(u=>inReach(u,{x:i-12,z:target.z})).length);
      const xs=poses.map(u=>u.x).sort((a,b)=>a-b);
      return {left,right:crossed.size-left,first,last,spread:round(last-first),waiting,lastMotion,
        width:round(xs.at(-1)-xs[0]),largestGap:round(Math.max(...xs.slice(1).map((x,i)=>x-xs[i]))),
        support,covered:support.filter(Boolean).length,fullSupport:support.filter(n=>n===archers.length).length,shooters:angles.length,
        angle:round(Math.max(...angles)-Math.min(...angles))};
    }
  };
}

export async function protectionComparison() {
  const engines=await loadEngines();
  const run=(duration,setup)=>characterize(engines,{steps:ticks(duration),setup},0,false);
  const shields=protectionScenes.map(scene=>{
    const compare=formation=>run(scene.duration,context=>protection(context,formation,scene));
    const wall=compare('shield-wall'),circle=compare('circle');
    if (scene.cross) {
      assert.ok(circle.flank.intercepted>0 && !circle.flank.through);
      if (scene.pivot) {
        assert.ok(wall.throughDuringTurn>0 && wall.flankInterceptSeconds>0);
        assert.ok(wall.turnSeconds>circle.turnSeconds);
      } else assert.ok(!wall.flank.intercepted && wall.flank.through>0);
    } else {
      assert.equal(wall.front.through,0);
      if (scene.lossAt) assert.ok(wall.reliefSeconds>0 && circle.front.through>0);
    }
    return {...scene,wall,circle};
  });
  // Align one file on the target and remove the front guard just before
  // the second volley lands. Repeat without his immediate replacement.
  const relief={duration:5.7,volleys:3,x:1.16,lossAt:4};
  const replace=removeReserve=>run(relief.duration,context=>
    protection(context,'shield-wall',{...relief,removeReserve}));
  const direct=replace(false),diagonal=replace(true);
  assert.ok(direct.earlyInterceptions>0 && !direct.throughDuringRelief);
  assert.ok(diagonal.reliefSeconds>direct.reliefSeconds && diagonal.throughDuringRelief>0);
  const archers=[false,true].map(obstacle=>{
    const compare=formation=>run(revealAt+1.2,context=>march(context,formation,obstacle));
    const line=compare('line'),free=compare('free'),loose=compare('loose');
    if (obstacle) {
      assert.ok(free.left && free.right && free.shooters<line.shooters);
      assert.ok(loose.angle>line.angle && loose.largestGap>line.largestGap);
    }
    return {obstacle,line,free,loose};
  });
  return {seed,dt,turnAt,revealAt,shields,relief:{...relief,direct,diagonal},archers};
}

if (import.meta.main) {
  const report=await protectionComparison();
  if (process.argv.includes('--json')) console.log(JSON.stringify(report,null,2));
  else {
    console.log(`Graine ${seed}, pas ${dt} s. 18 porteurs et 1 soldat contre 6 archers. Délais en secondes.`);
    console.log('Scène           Défense  Interceptions/réussites face et flanc  Flanc couvert/1er arrêt  Pivot  Relève  PV allié');
    const ratio=s=>s.shots ? `${s.intercepted}/${s.shots-s.misses}` : '—';
    for (const {name,wall,circle} of report.shields) for (const [label,r] of [['Mur',wall],['Cercle',circle]]) {
      console.log(name.padEnd(15),label.padEnd(8),ratio(r.front).padEnd(19),ratio(r.flank).padEnd(18),
        `${r.flankCoveredSeconds??'—'}/${r.flankInterceptSeconds??'—'}`.padEnd(24),
        String(r.turnSeconds??'—').padEnd(6),String(r.reliefSeconds??'—').padEnd(7),r.allyHp);
    }
    const {direct,diagonal}=report.relief;
    console.log(`Mur, relève directe puis oblique en ${direct.reliefSeconds} et ${diagonal.reliefSeconds} s, `+
      `${direct.throughDuringRelief} puis ${diagonal.throughDuringRelief} tirs passés pendant la relève.`);
    console.log('12 archers             G/D  Arrivées   Attente  Dernier pas  Points ≥1/12  Tireurs  Angle');
    for (const {obstacle,line,free,loose} of report.archers) {
      for (const [label,r] of [['Ligne',line],['Libre',free],['Dispersé',loose]]) {
        console.log((obstacle ? 'Obstacle' : 'Plaine').padEnd(12),label.padEnd(9),(obstacle ? `${r.left}/${r.right}` : '—').padEnd(4),
          `${r.first}–${r.last}`.padEnd(10),String(r.waiting).padEnd(8),String(r.lastMotion).padEnd(12),
          `${r.covered}/${r.fullSupport}`.padEnd(13),String(r.shooters).padEnd(8),r.angle.toFixed(2)+'°');
      }
    }
  }
}
