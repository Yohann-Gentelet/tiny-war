import assert from 'node:assert/strict';
import {rankStep} from '../dist/formations.js';

const round=value=>Number(value.toFixed(2));
const near=(a,b)=>Math.abs(a-b)<1e-6;

function attackScenario(action,distance) {
  return {
    name:`archer-${distance}-${action}`, steps:360,
    setup({engine,game,team,reversed,deploy,place,order,dt}) {
      const direction=team ? -1 : 1;
      const soldier=engine.troopStats('soldier',1);
      const spacing=rankStep(soldier.radius);
      let defenders, attacker, archer;
      // The distance to the archer is measured from the front rank, at depth zero.
      // The 0.1-tile offset breaks the exact center-on-center symmetry of the
      // contact solver while still aiming at the middle of the defensive line.
      const groups=[
        ()=>{defenders=place(deploy(team,{count:18,formation:'line'}),0,direction*spacing/2);},
        ()=>{[archer]=place(deploy(team,{type:'archer',formation:'free'}),0,direction*distance);},
        ()=>{[attacker]=place(deploy(1-team,{formation:'free'}),.1,-4*direction);}
      ];
      for (const create of reversed ? groups.reverse() : groups) create();
      archer.hit=100; // Isolate melee targeting and contact from ranged fire.
      const depth=unit=>unit.z*direction;
      const rows=[0,spacing].map((initialDepth,index)=>{
        const members=defenders.filter(unit=>near(depth(unit),initialDepth)).sort((a,b)=>a.x-b.x);
        assert.equal(members.length,9);
        assert.ok(members.every(unit=>unit.hold));
        assert.ok(members.every((unit,i)=>near(unit.x,(i-4)*spacing)));
        return {name:index===0 ? 'front' : 'rear',initialDepth,members,firstBehindInitialDepthAt:null,firstCrossing:null};
      });
      assert.equal(game.units.length,20);
      assert.ok(near(depth(attacker),-4) && near(depth(archer),distance));
      assert.ok(archer.hold && attacker.hold);
      if (action==='attack') order(attacker.team,{action,squads:[attacker.squad],target:archer.id});
      else order(attacker.team,{action,unit:attacker.id,squad:attacker.squad,wave:attacker.wave,
        x:archer.x,z:archer.z,waypoints:[],target:engine.rallySquadKey(archer),reposition:false});

      const actors=new Map([[attacker.id,'attacker'],[archer.id,'archer']]);
      for (const row of rows) for (const [i,unit] of row.members.entries()) {
        actors.set(unit.id,`${row.name}-${i+1}`);
      }
      const initialHp=new Map(game.units.map(unit=>[unit.id,unit.hp]));
      const loss=unit=>initialHp.get(unit.id)-Math.max(0,unit.hp);
      const reach=Math.max(soldier.range,2*soldier.radius+.08);
      let previous={x:attacker.x,depth:depth(attacker)}, maxDepth=previous.depth;
      let maxAbsX=Math.abs(attacker.x), still=0, longestStill=0, firstDefenderContactAt=null, diedAt=null;

      // Interpolate the actual rank between its living neighbors at the
      // attacker's current x. Crossing this segment while advancing is evidence
      // of passage between defenders, even when the rank has been pushed back.
      function observeRow(row,time,currentDepth,previousDepth) {
        if (row.firstBehindInitialDepthAt===null && currentDepth>row.initialDepth) {
          row.firstBehindInitialDepthAt=time;
        }
        const living=row.members.filter(unit=>unit.hp>0).sort((a,b)=>a.x-b.x);
        const i=living.findIndex(unit=>unit.x>attacker.x);
        if (i<1) {
          row.previousSide=undefined;
          return;
        }
        const left=living[i-1], right=living[i];
        const rankDepth=depth(left)+(depth(right)-depth(left))*(attacker.x-left.x)/(right.x-left.x);
        const side=currentDepth-rankDepth;
        if (!row.firstCrossing && row.previousSide<=0 && side>0 && currentDepth>previousDepth) {
          row.firstCrossing={at:time,depth:round(currentDepth),between:[actors.get(left.id),actors.get(right.id)],
            livingDefenders:living.length,gap:round(Math.hypot(right.x-left.x,right.z-left.z)-2*soldier.radius)};
        }
        row.previousSide=side;
      }
      // Begin the crossing observation on the deployed side of each rank.
      for (const row of rows) observeRow(row,0,previous.depth,previous.depth);

      return {
        rows,
        afterStep(tick) {
          if (diedAt!==null) return;
          const time=round(tick*dt);
          const currentDepth=depth(attacker);
          maxDepth=Math.max(maxDepth,currentDepth);
          maxAbsX=Math.max(maxAbsX,Math.abs(attacker.x));
          if (attacker.hp<=0) {
            diedAt=time;
            return;
          }
          if (firstDefenderContactAt===null && defenders.some(unit=>unit.hp>0
            && Math.hypot(unit.x-attacker.x,unit.z-attacker.z)<=reach+1e-6)) firstDefenderContactAt=time;
          still=Math.hypot(attacker.x-previous.x,currentDepth-previous.depth)<.001 ? still+1 : 0;
          longestStill=Math.max(longestStill,still);
          for (const row of rows) observeRow(row,time,currentDepth,previous.depth);
          previous={x:attacker.x,depth:currentDepth};
        },
        result(events) {
          const dealt=events.filter(event=>event.type==='impact' &&
            event.hits.some(hit=>hit.attacker.id===attacker.id));
          const received=events.filter(event=>event.type==='impact' && event.target.id===attacker.id);
          const defenderIds=new Set(defenders.map(unit=>unit.id));
          const defenderHits=dealt.filter(event=>defenderIds.has(event.target.id));
          const archerHits=dealt.filter(event=>event.target.id===archer.id);
          const distinct=ids=>[...new Set(ids)].map(id=>actors.get(id)).sort();
          const firstHit=hits=>hits.length ? round(hits[0].time) : null;
          return {
            archerDepthFromFront:distance, archerDepthFromRear:round(distance-spacing),
            firstDefenderContactAt, firstDefenderHitAt:firstHit(defenderHits), firstArcherHitAt:firstHit(archerHits),
            defendersHit:distinct(defenderHits.map(event=>event.target.id)),
            defendersHittingAttacker:distinct(received.flatMap(event=>event.hits.map(hit=>hit.attacker.id))
              .filter(id=>defenderIds.has(id))),
            hpLost:{attacker:round(loss(attacker)),defenders:round(defenders.reduce((sum,unit)=>sum+loss(unit),0)),
              archer:round(loss(archer))},
            diedAt, longestStillSeconds:round(longestStill*dt),
            maxDepth:round(maxDepth), maxAbsX:round(maxAbsX), finalDepth:round(depth(attacker)),
            rows:rows.map(({name,firstBehindInitialDepthAt,firstCrossing})=>({name,firstBehindInitialDepthAt,firstCrossing}))
          };
        }
      };
    }
  };
}

export function attackScenarios() {
  return ['attack','redirect'].flatMap(action=>[4,6].map(distance=>attackScenario(action,distance)));
}
