import assert from 'node:assert/strict';
import {rankStep} from '../dist/formations.js';
import {characterize,dt,loadEngines,seed} from './combat-reference.mjs';

const count=9, distance=9, duration=9, opening=1.5;
const round=n=>+n.toFixed(5);
const scenes=[
  {name:'Brèche',breach:true,action:'charge'},
  {name:'Piques de face',pikes:true,action:'charge'},
  {name:'Piques de flanc',pikes:true,flank:true,action:'charge'},
  {name:'Passage',width:3.6,action:'rally'},
  {name:'Sans charge',breach:true,action:'attack'},
  {name:'Tir monté',breach:true,action:'attack',type:'horseArcher'}
];

// Read the host's retained speed and accumulated forward travel after corrections.
// Copy the individual right to impact before a pike or a blow can consume it.
const observeMovement=code=>code+`
export function momentum(squad,unit) {
  const rider=squadRuntime.get(squad)?.charge?.riders.get(unit.id);
  return {speed:mountedSpeed.get(unit)??0,distance:rider?.distance,armed:Boolean(rider?.armed && !rider.spent)};
}
`;

function encounter({game,deploy,order,place,engine},formation,{breach,pikes,flank,width,action,type='cavalry'}) {
  const pitch=rankStep(engine.soldier.radius), radius=engine.troops[type].radius;
  const squad=deploy(1,{type,count,formation});
  // Align the leading rank, leaving every formation the same run-up.
  const riders=place(squad,0,-distance-squad.slots[0][1]);
  assert.ok(riders.every(u=>u.type===type && u.level===1 && !u.role));
  assert.equal(squad.posture,'hold');
  assert.equal(squad.formation,formation);
  let target;
  if (width) {
    for (const sign of [-1,1]) {
      game.barricades.push({id:++game.serial,team:1,x:sign*(12+width/2),z:0,halfWidth:12,halfDepth:1.5,hp:100});
    }
  } else {
    const defense=deploy(0,pikes ? {count:5,role:'pikeman',level:3} : {count:5});
    const guards=place(defense,0,0);
    assert.ok(guards.every(u=>u.z===0));
    if (breach) {
      // Three casualties leave a real gap between two living guards.
      for (const u of guards) if (Math.abs(u.x)<1.5*pitch) u.hp=0;
      assert.equal(guards.filter(u=>u.hp>0).length,2);
      [target]=place(deploy(0,{type:'archer',formation:'free'}),0,5);
    } else {
      // Rotate the whole line through a quarter turn, keeping the near end
      // on the axis. Pikes must have completed their regular setup before launch.
      if (flank) {
        defense.angle=Math.PI/2;
        defense.z=defense.defendZ=2*pitch;
        for (const u of guards) Object.assign(u,{z:defense.z-u.x,x:0,heading:-Math.PI/2});
      }
      target=guards.find(u=>Math.hypot(u.x,u.z)<1e-8);
      order(0,{action:'pikes',squad:defense.id,planted:true});
      for (let i=0;i<2/dt;i++) engine.step(game,dt);
      const heading=flank ? -Math.PI/2 : Math.PI;
      assert.ok(guards.every(u=>u.planted && Math.cos(u.heading-heading)>1-1e-8));
      assert.ok(Math.hypot(target.x,target.z)<1e-8);
    }
  }
  const started=game.time;
  assert.equal(round(Math.max(...riders.map(u=>u.z))),-distance);
  const tip=formation==='skein' ? riders.find(u=>round(u.z)===-distance).id : undefined;
  if (action==='charge') order(1,{action,squad:squad.id,target:target.id});
  else if (action==='attack') order(1,{action,squads:[squad.id],target:target.id});
  else order(1,{action,squads:[squad.id],x:0,z:9});

  const frames=[], armed=new Set(), crossings=[], seen=new Set();
  const capture=()=>new Map(riders.map(u=>[u.id,{x:u.x,z:u.z,...engine.momentum(squad,u)}]));
  if (engine.momentum) frames.push(capture());
  // Count a rider once, at the original front (last pike for flank attacks)
  // or when the entire mount clears the fixed corridor. Keep bypasses separate.
  const boundary=width ? 1.5+radius : flank ? 4*pitch : 0;
  return {
    afterStep(tick) {
      if (!engine.momentum) return;
      const frame=capture();
      frames.push(frame);
      for (const u of riders) {
        const now=frame.get(u.id), previous=frames[tick-1].get(u.id);
        if (now.armed) armed.add(u.id);
        if (u.hp<=0 || seen.has(u.id) || previous.z>=boundary || now.z<boundary) continue;
        const x=previous.x+(boundary-previous.z)*(now.x-previous.x)/(now.z-previous.z);
        const inside=width ? Math.abs(x)+radius<=width/2+1e-8
          : breach ? Math.abs(x)+radius+engine.soldier.radius<=2*pitch+1e-8 : null;
        crossings.push({id:u.id,time:round(tick*dt),x:round(x),speed:round(now.speed),armed:now.armed,inside});
        seen.add(u.id);
      }
    },
    result(events) {
      const charges=[], first=new Map(), firstPike=new Map();
      let shots=0, melee=0, dealt=0, received=0;
      for (const event of events) {
        if (event.type!=='impact') continue;
        if (event.target.team) received+=event.appliedDamage;
        else dealt+=event.appliedDamage;
        const time=round(event.time-started), before=frames[Math.round(time/dt)-1];
        const motion=id=>{
          const {speed,distance,armed}=before.get(id);
          return {id,time,speed:round(speed),distance:distance===undefined ? null : round(distance),armed};
        };
        for (const {attacker,kind,modifiers} of event.hits) {
          const {id}=attacker;
          if (modifiers.some(m=>m.reason==='plantedPikes')) {
            const victim=event.target.id;
            if (!firstPike.has(victim)) firstPike.set(victim,motion(victim));
          }
          if (!attacker.team) continue;
          if (kind==='projectile') shots++;
          else if (modifiers.some(m=>m.reason==='charge')) {
            assert.ok(before.get(id).armed && !charges.some(c=>c.id===id));
            assert.equal(event.target.squad,target.squad);
            charges.push(motion(id));
          } else {
            melee++;
            if (!first.has(id)) first.set(id,{...motion(id),target:event.target.id});
          }
        }
      }
      const blows=[...first.values()];
      const passed=crossings.filter(c=>c.inside!==false).length;
      assert.ok(!charges.some(c=>firstPike.get(c.id)?.time<=c.time));
      if (action==='charge') {
        assert.ok(armed.size>0);
        for (const hit of charges) {
          assert.ok(hit.distance>=2 && hit.speed>=.65*engine.cavalry.speed-1e-8);
        }
        if (pikes) assert.ok(firstPike.size>0);
        if (breach || flank) assert.ok(charges.length>0);
        if (pikes && tip!==undefined) {
          const interrupted=firstPike.get(tip), impact=charges.find(c=>c.id===tip);
          assert.ok(interrupted);
          if (flank) assert.ok(impact && impact.time<interrupted.time);
          else assert.ok(interrupted.armed && !impact);
        }
      } else assert.equal(armed.size+charges.length,0);
      if (width) assert.equal(melee+received+dealt,0);
      if (breach && type==='cavalry') assert.ok(melee>0 && passed>0);
      if (type==='horseArcher') assert.ok(shots>0 && !melee && !passed);
      else assert.equal(shots,0);
      return {
        tip,armed:armed.size,charges,melee,shots,firstMelee:blows,firstPike:[...firstPike.values()],
        early:blows.filter(b=>b.time<blows[0].time+opening-1e-8).length,
        passed,crossings,stopped:firstPike.size,dealt:round(dealt),received:round(received)
      };
    }
  };
}

export async function cavalryComparison() {
  const engines=await loadEngines({observeMovement});
  const results=scenes.map(scene=>{
    const run=formation=>characterize(engines,{
      steps:Math.round(duration/dt),setup:context=>encounter(context,formation,scene)
    },1,false);
    const line=run('line'), column=run('column'), skein=run('skein');
    if (scene.width) {
      assert.equal(column.passed,count);
      assert.ok(line.passed<column.passed && skein.passed<column.passed);
    }
    return {...scene,line,column,skein};
  });
  return {seed,dt,count,distance,duration,opening,results};
}

if (import.meta.main) {
  const report=await cavalryComparison();
  if (process.argv.includes('--json')) console.log(JSON.stringify(report,null,2));
  else {
    console.log(`Graine ${seed}, pas ${dt} s, ${duration} s, ${count} montures. Mesures rouges.`);
    console.log('Scène             Formation  Armés  Bonus  1er bonus (s, t/s)  Frappeurs 1,5s/total  Piqués  Passés  Tirs au but  Dégâts infligés/subis');
    for (const {name,line,column,skein} of report.results) {
      for (const [label,r] of [['Ligne',line],['Colonne',column],['Coin',skein]]) {
        const [hit]=r.charges;
        console.log(name.padEnd(17),label.padEnd(10),String(r.armed).padEnd(6),String(r.charges.length).padEnd(6),
          (hit ? `${hit.time.toFixed(2)}, ${hit.speed.toFixed(2)}` : '—').padEnd(19),
          `${r.early}/${r.firstMelee.length}`.padEnd(21),String(r.stopped).padEnd(7),String(r.passed).padEnd(7),
          String(r.shots).padEnd(12),`${r.dealt}/${r.received}`);
      }
    }
  }
}
