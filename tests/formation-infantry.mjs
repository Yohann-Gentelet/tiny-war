import assert from 'node:assert/strict';
import {rankStep} from '../dist/formations.js';
import {characterize,dt,loadEngines,seed} from './combat-reference.mjs';

const count=16, duration=45, opening=5;
const round=n=>+n.toFixed(5);
const scenes=[
  {name:'plaine'},
  {name:'passage',width:2.32},
  {name:'passage large',width:4.64},
  {name:'perte centrale',width:2.32,lossAt:.75},
  {name:'aile',offset:3.48},
  {name:'aile en Engager',offset:3.48,posture:'engage'}
];

function encounter({game,deploy,place,order,engine},formation,{width,offset=0,posture='hold',lossAt}) {
  const spacing=rankStep(engine.soldier.radius);
  const defense=deploy(0,{count,formation}), attack=deploy(1,{count});
  // Align the physical fronts. The Block's anchor is one rank farther back.
  function ranks(squad,x,z) {
    const members=place(squad,x,z);
    // Match direct console deployment. Subtracting the home anchor and adding
    // the new one can break exact ties by a few ulps later in a symmetric fight.
    for (const [i,u] of members.entries()) {
      const depth=z+squad.slots[i][1];
      assert.ok(Math.abs(u.z-depth)<1e-8);
      u.z=depth;
    }
    return members;
  }
  const blue=ranks(defense,0,(formation==='line' ? .5 : 1.5)*spacing);
  const red=ranks(attack,offset,-5-spacing/2);
  const front=blue.filter(u=>Math.abs(u.z)<1e-6);
  const files=front.map(u=>u.x);
  const center=front.find(u=>Math.abs(u.x+spacing/2)<1e-6);
  const rear=new Set(blue.filter(u=>!front.includes(u)).map(u=>u.id));
  assert.equal(front.length,formation==='line' ? 8 : 4);
  assert.ok(game.units.every(u=>u.type==='soldier' && u.level===1 && !u.role));
  if (width) for (const sign of [-1,1]) {
    game.barricades.push({id:++game.serial,team:1,x:sign*(6+width/2),z:-2.7,halfWidth:6,halfDepth:1.5,hp:100});
  }
  order(0,{action:'posture',squads:[defense.id],posture});
  order(1,{action:'attack',squads:[attack.id],target:center.id});

  const redEdge=Math.max(...red.map(u=>Math.abs(u.x-offset)));
  const wings=new Set(blue.filter(u=>Math.abs(u.x-offset)>redEdge+1e-6).map(u=>u.id));
  const actors=blue.concat(red);
  const poses=()=>new Map(actors.map(({id,x,z,hit})=>[id,{x,z,hit}]));
  const shots=new Map(), slots=new Map(defense.ids.map((id,i)=>[id,defense.slots[i]]));
  const arrivals=[], breached=new Set(), through=new Set(), around=new Set();
  let before=poses(), ended=null, firstCrossing=null;

  function observePost() {
    // Positions are final, after contact and terrain corrections. A reserve can
    // fight short of its intended slot, or advance through several ranks.
    for (const [i,id] of defense.ids.entries()) {
      const slot=defense.slots[i];
      if (slots.get(id)===slot) continue;
      const u=blue.find(u=>u.id===id);
      const x=defense.x+slot[0], z=defense.z+slot[1];
      const error=Math.hypot(u.x-x,u.z-z);
      assert.ok(rear.has(id) && error<=.060001,'A replacement must reach its new slot');
      arrivals.push({id,time:round(game.time),x:round(x),z:round(z),error:round(error)});
      slots.set(id,slot);
    }
    // Count each vacated file and each intruder once. Passing the end of
    // the front or pushing a living guard backwards is a different event.
    for (const u of red) {
      const prior=before.get(u.id);
      if (u.hp<=0 || prior.z>=0 || u.z<0) continue;
      const x=prior.x-prior.z*(u.x-prior.x)/(u.z-prior.z);
      const file=files.find(f=>Math.abs(x-f)<=spacing/2);
      if (file===undefined) around.add(u.id);
      else if (!defense.slots.some(([dx,dz])=>Math.hypot(file-defense.x-dx,defense.z+dz)<1e-6)) {
        firstCrossing??=round(game.time);
        breached.add(file);
        through.add(u.id);
      }
    }
  }

  return {
    afterStep(tick) {
      if (lossAt && tick===Math.round(lossAt/dt)) center.hp=0;
      if (ended || !engine.setCombatObserver) return;
      // Capture the poses used to decide the blow, including simultaneous fatalities.
      for (const u of actors) if (u.hit>before.get(u.id).hit) shots.set(tick+'-'+u.id,before);
      if (posture==='hold' && defense.ids.length) observePost();
      if (!attack.ids.length || !defense.ids.length) ended=round(game.time);
      before=poses();
    },
    result(events) {
      const fighters=new Set(), early=new Set(), reserves=new Set(), wingFlank=new Set(), enemyFlank=new Set();
      assert.ok(events.length,'The squads must fight');
      let strikes=0, received=0, reduced=0, reduction=0, firstDeath=null;
      const contact=events[0].time;
      for (const event of events) {
        assert.equal(event.target.type,'soldier','The passage must stay intact');
        if (!event.target.team && event.hpAfter===0) firstDeath??=round(event.time);
        for (const hit of event.hits) {
          const {id,team}=hit.attacker;
          const key=Math.round(event.time/dt)+'-'+id, frame=shots.get(key);
          assert.ok(shots.delete(key),'Every melee hit must match a weapon firing');
          const from=frame.get(id), to=frame.get(event.target.id);
          if (team) {
            received++;
            // Lateral or rear impact relative to the original battle axis.
            if (to.z-from.z<Math.abs(to.x-from.x)) enemyFlank.add(id);
            if (hit.formationReduction>0) {
              assert.equal(round(hit.formationReduction/hit.baseDamage),.1);
              reduced++;
              reduction+=hit.formationReduction;
            }
          } else {
            strikes++;
            fighters.add(id);
            if (event.time<contact+opening-1e-8) early.add(id);
            if (rear.has(id)) reserves.add(id);
            // A blue wing must advance at least a rank beyond its own front
            // and strike from behind its victim. A red moving past it won't do.
            if (wings.has(id) && from.z < -spacing && from.z < to.z) wingFlank.add(id);
          }
        }
      }
      assert.equal(shots.size,0);
      const replacements=arrivals.filter(a=>a.z===0);
      return {
        contact:round(contact),firstDeath,ended,blue:defense.ids.length,red:attack.ids.length,
        early:early.size,fighters:fighters.size,strikes,received,wingFlank:wingFlank.size,enemyFlank:enemyFlank.size,
        reduced,reduction:round(reduction),reserveFighters:reserves.size,
        post:posture==='hold' ? {replacements:new Set(arrivals.map(a=>a.id)).size,
          front:replacements.length,intermediate:arrivals.length-replacements.length,
          arrivals,files:breached.size,intruders:through.size,bypasses:around.size,firstCrossing} : null
      };
    }
  };
}

export async function infantryComparison() {
  const standard=await loadEngines(), control=await loadEngines({disableBlockProtection:true});
  const results=scenes.map(scene=>{
    const run=(engines,formation)=>characterize(engines,{
      steps:Math.round(duration/dt),setup:context=>encounter(context,formation,scene)
    },0,false);
    const line=run(standard,'line'), block=run(standard,'block'), unprotected=run(control,'block');
    assert.equal(line.reduced+unprotected.reduced,0);
    assert.ok(block.reduced>0);
    assert.equal(block.contact,unprotected.contact);
    return {...scene,line,block,unprotected};
  });
  return {seed,dt,duration,opening,count,results};
}

if (import.meta.main) {
  const report=await infantryComparison();
  if (process.argv.includes('--json')) console.log(JSON.stringify(report,null,2));
  else {
    console.log(`Graine ${seed}, pas ${dt} s, ${duration} s, ${count} fantassins par camp. Mesures bleues.`);
    console.log('Scène             Formation  Frappeurs 5s/total  Coups  Relèves front/int.  Brèches/intrus  Réduction brute  Vivants B/R');
    for (const {name,line,block,unprotected} of report.results) {
      for (const [label,r] of [['Ligne',line],['Bloc',block],['Bloc 0 %',unprotected]]) {
        const p=r.post;
        console.log(name.padEnd(17),label.padEnd(10),`${r.early}/${r.fighters}`.padEnd(18),String(r.strikes).padEnd(6),
          (p ? `${p.front}/${p.intermediate}` : '—').padEnd(19),(p ? `${p.files}/${p.intruders}` : '—').padEnd(15),
          String(r.reduction).padEnd(16),`${r.blue}/${r.red}`);
      }
    }
  }
}
