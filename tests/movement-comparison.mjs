// Compare a phase-1 checkout (or archive) with this checkout, using each
// version's own trace adapter. No probe or private state crosses the boundary.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {angleDifference} from '../dist/mounted-motion.js';

if (!process.argv[2]) throw new Error('Usage: node tests/movement-comparison.mjs <phase-1-root>');
const before=resolve(process.argv[2]), after=fileURLToPath(new URL('../',import.meta.url));

function trace(root,scene) {
  const script=join(root,'tests','movement-characterization.mjs');
  const lines=execFileSync(process.execPath,[script,'--trace='+scene],{encoding:'utf8',maxBuffer:64*1024*1024});
  return lines.trim().split(/\r?\n/).map(line=>JSON.parse(line));
}

function driveAngle(row) {
  if (row.intent?.kind!=='drive') return;
  const bearing=row.intent.bearing??Math.atan2(row.intent.x-row.start.x,row.intent.z-row.start.z);
  return angleDifference(bearing,row.start.heading);
}

for (const scene of ['reform','crossing','rest-free','rest-line','rest-column','route','reopened','push','pursuit']) {
  const a=trace(before,scene), b=trace(after,scene);
  assert.equal(a.length,b.length);
  const max={pose:0,heading:0,slot:0,guide:0,signedTurn:0,endPose:0};
  const crossings=[{inversions:0},{inversions:0}];
  const previous=[new Map(),new Map()];
  const endRankErrors=[0,0];
  let samples=0,orderDifferences=0;
  for (const [i,frame] of a.entries()) {
    assert.equal(frame.time,b[i].time);
    const candidates=new Map(b[i].units.map(row=>[row.id,row]));
    assert.equal(frame.units.length,candidates.size);
    for (const row of frame.units) {
      const other=candidates.get(row.id);
      assert.ok(other);
      assert.equal(Boolean(row.final),Boolean(other.final));
      if (!row.final) continue;
      samples++;
      const distance=Math.hypot(row.final.x-other.final.x,row.final.z-other.final.z);
      max.pose=Math.max(max.pose,distance);
      if (i===a.length-1) max.endPose=Math.max(max.endPose,distance);
      max.heading=Math.max(max.heading,Math.abs(angleDifference(row.final.heading,other.final.heading)));
      if (row.final.order!==other.final.order) orderDifferences++;
      const slot=r=>r.rankDrive?.slot??(r.plan?.slot && {x:r.plan.slot[0],z:r.plan.slot[1]});
      const s=slot(row), t=slot(other);
      if (s && t) max.slot=Math.max(max.slot,Math.hypot(s.x-t.x,s.z-t.z));
      const v=row.navigation?.after, w=other.navigation?.after;
      max.guide=Math.max(max.guide,Math.hypot((v?.x??0)-(w?.x??0),(v?.z??0)-(w?.z??0)));
      const first=driveAngle(row), second=driveAngle(other);
      if (first!==undefined && second!==undefined) max.signedTurn=Math.max(max.signedTurn,Math.abs(angleDifference(first,second)));
      for (const [j,r] of [row,other].entries()) {
        const rank=r.plan?.slot;
        if (rank && i===a.length-1) endRankErrors[j]=Math.max(endRankErrors[j],Math.hypot(r.final.x-rank[0],r.final.z-rank[1]));
        if (scene!=='crossing') continue;
        const prev=previous[j].get(r.id), turn=driveAngle(r);
        const active=r.plan?.crossings?.length && turn!==undefined;
        if (active && prev?.active) {
          const change=Math.abs(angleDifference(turn,prev.turn));
          if (prev.turn*turn<0 && change>.2 && change<Math.PI) crossings[j].inversions++;
          if (r.id===21 && Math.abs(frame.time-11.6)<1e-8) {
            const v=r.navigation.after;
            crossings[j].at11_60={guideChange:Math.hypot(v.x-prev.guide.x,v.z-prev.guide.z),turn,
              poseChange:Math.hypot(r.final.x-prev.pose.x,r.final.z-prev.pose.z),slotChange:Math.hypot(rank[0]-prev.rank[0],rank[1]-prev.rank[1])};
          }
        }
        previous[j].set(r.id,{active,turn,pose:r.final,guide:r.navigation?.after,rank});
      }
    }
  }
  console.log(JSON.stringify({scene,samples,max,orderDifferences,endRankErrors,...(scene==='crossing' && {crossings})}));
}

function chargeTrial(engine,formation,behind,charge) {
  const game=engine.create();
  game.units=[];
  game.nextWaveAt=Infinity;
  game.villages[0].cavalry.stock.push(behind ? 8 : 1);
  game.villages[1].soldier.stock.push(1);
  assert.ok(engine.deploy(game,0,14,behind ? 31 : 30,'cavalry',true,formation));
  assert.ok(engine.deploy(game,1,14,-30,'soldier',true,'free'));
  const [group,enemy]=game.squads, target=game.units.find(u=>u.team===1);
  target.z=enemy.z=behind ? 47 : 18;
  target.hp=target.hit=100;
  if (charge) assert.ok(engine.chargeSquad(game,0,group.id,target.id).ok);
  else assert.ok(engine.attackSquads(game,0,[group.id],target.id));
  const poses=[];
  for (let tick=1;tick<=160;tick++) {
    engine.step(game,.05);
    const riders=game.units.filter(u=>u.team===0);
    poses.push(riders.map(({x,z,heading})=>[x,z,heading]));
    if (behind && tick===60) {
      const gaps=riders.map(u=>Math.abs(angleDifference(u.heading,(group.angle??0)+Math.PI)));
      assert.ok(gaps.every(Number.isFinite));
      return {min:Math.min(...gaps),max:Math.max(...gaps),phase:group.chargePhase,hp:target.hp};
    }
    if (!behind && target.hp<100) return {tick,hp:target.hp,poses};
  }
  throw new Error('Premier impact absent');
}

for (const [label,root] of [['baseline',before],['candidate',after]]) {
  const engine=await import(pathToFileURL(join(root,'dist','game.js')).href);
  const attack=chargeTrial(engine,'free',false,false), charge=chargeTrial(engine,'free',false,true);
  assert.deepEqual(charge.poses,attack.poses);
  console.log(JSON.stringify({label,impactTick:charge.tick,attackHP:attack.hp,chargeHP:charge.hp,
    line:chargeTrial(engine,'line',true,true),column:chargeTrial(engine,'column',true,true)}));
}
