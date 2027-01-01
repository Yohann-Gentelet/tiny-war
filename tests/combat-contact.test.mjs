import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=breakthrough1';
import {executeOrder} from '../dist/duel-orders.js';
import {rankStep} from '../dist/formations.js';
import {attackScenarios} from './combat-attack.mjs';
import {fixture,variants} from './combat-reference.mjs';

const runtime={engine,executeOrder};
const soldier=engine.troopStats('soldier',1);
const cavalry=engine.troopStats('cavalry',1);
const narrowGap=soldier.radius+cavalry.radius;
const wideGap=2*cavalry.radius+.22;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const actions=['attack','redirect'];
const types=['soldier','cavalry'];

function attack({order},action,attacker,target) {
  if (action==='attack') order(attacker.team,{action,squads:[attacker.squad],target:target.id});
  else order(attacker.team,{action,unit:attacker.id,squad:attacker.squad,x:target.x,z:target.z,
    waypoints:[],target:engine.rallySquadKey(target),reposition:false});
}

for (const scenario of attackScenarios()) for (const {team,reversed} of variants(scenario)) {
  test(`${scenario.name} meets the first intact rank before the archer (team ${team}, reversed=${reversed})`,()=>{
    const context=fixture(runtime,team,reversed);
    const {game,dt}=context;
    const {afterStep,rows}=scenario.setup(context);
    const attacker=game.units.find(unit=>unit.team!==team);
    const defenders=game.units.filter(unit=>unit.team===team && unit.type==='soldier');
    const archer=game.units.find(unit=>unit.type==='archer');
    const reach=Math.max(soldier.range,2*soldier.radius+.08);
    const initialArcherHp=archer.hp;
    let hitDefender=false;
    for (let tick=1;tick<=scenario.steps && attacker.hp>0;tick++) {
      const before=defenders.map(unit=>({unit,hp:unit.hp,distance:distance(attacker,unit)}));
      engine.step(game,dt);
      afterStep(tick);
      const hit=before.filter(({unit,hp})=>unit.hp<hp);
      if (hit.length && !hitDefender) {
        assert.ok(hit.every(contact=>contact.distance<=reach+1e-6),'First blow must be at melee contact');
        assert.equal(hit[0].unit,rows[0].members[4],'The frontmost defender on the path must take the blow');
        hitDefender=true;
      }
      if (defenders.every(unit=>unit.hp>0)) {
        assert.equal(archer.hp,initialArcherHp,'The archer behind two living ranks was hit');
      }
    }
    assert.ok(hitDefender,'The attacker reached the line without striking a defender');
    for (const row of rows) {
      assert.ok(!row.firstCrossing || row.firstCrossing.livingDefenders<9,
        `The attacker crossed the intact ${row.name} rank`);
    }
  });
}

for (const action of actions) {
  test(`${action} cannot force a held line apart by crowding its front`,()=>{
    for (const [team,reversed] of [[0,false],[1,true]]) for (const dt of [.05,.5]) {
      const context=fixture(runtime,team,reversed);
      const {game,deploy,place}=context;
      const direction=team ? -1 : 1;
      let defenders,attackers,target;
      const groups=[
        ()=>{defenders=place(deploy(team,{count:18}),0,direction*rankStep(soldier.radius)/2);},
        ()=>{[target]=place(deploy(team,{type:'archer',formation:'free'}),0,4*direction);},
        ()=>{attackers=place(deploy(1-team,{count:18}),.1,-8*direction);}
      ];
      for (const create of reversed ? groups.reverse() : groups) create();
      const original=defenders.map(({x,z})=>({x,z}));
      const flank=Math.max(...original.map(unit=>Math.abs(unit.x)));
      for (const unit of game.units) unit.hit=100; // No deaths or knockback can open a gap.
      attack(context,action,attackers[0],target);
      let reached=false,yielded=false;
      for (let tick=0;tick<10/dt;tick++) {
        const before=attackers.map(({x,z})=>({x,z}));
        engine.step(game,dt);
        // Two intact ranks can give ground without opening a file.
        assert.ok(defenders.every((unit,i)=>distance(unit,original[i])<soldier.radius),
          'A defender lost its place in an evenly matched front');
        if (defenders.some((u,i)=>(u.z-original[i].z)*direction>.1)) yielded=true;
        for (const [i,unit] of attackers.entries()) {
          const start=before[i];
          if (start.z*direction>=0 || unit.z*direction<0) continue;
          const crossingX=start.x-start.z*(unit.x-start.x)/(unit.z-start.z);
          assert.ok(Math.abs(crossingX)>flank,'An attacker crossed between two living defenders');
        }
        if (attackers.some(unit=>distance(unit,defenders[4])<=2*soldier.radius+.08)) reached=true;
      }
      assert.ok(reached,'No attacker reached the middle of the front');
      assert.ok(yielded,'The line never gave ground under sustained pressure');
    }
  });

  test(`${action} respects the living body covering a vacant slot`,()=>{
    const context=fixture(runtime,0,false);
    const {deploy,place,game,dt}=context;
    const line=deploy(0,{count:18});
    const members=place(line,0,rankStep(soldier.radius)/2);
    const casualty=members[4],cover=members[5];
    casualty.hp=0;
    engine.step(game,dt);
    assert.ok(!line.ids.includes(casualty.id));
    assert.ok(!line.slots.some(([x,z])=>Math.hypot(line.x+x,line.z+z)<1e-6));
    cover.x=0; // Physical displacement leaves the soldier assigned to the adjacent slot.
    const [target]=place(deploy(0,{type:'archer',formation:'free'}),0,4);
    const [attacker]=place(deploy(1,{formation:'free'}),0,-2*soldier.radius-.02);
    const hp=cover.hp;
    attack(context,action,attacker,target);
    engine.step(game,dt);
    assert.ok(cover.hp<hp,'A vacant slot was mistaken for a clear path');
  });
}

// Bodies independently deployed and holding their positions. The projectile and
// melee cooldowns isolate the path and the attacker's choice of target.
function encounter(team,reversed,type,action,positions,startDepth=-4) {
  const context=fixture(runtime,team,reversed);
  const {deploy,place}=context;
  const direction=team ? -1 : 1;
  const depth=unit=>unit.z*direction;
  const defenders=[];
  let attacker, target;
  const groups=[
    ...positions.map(([x,z],i)=>()=>{
      const [unit]=place(deploy(team,{formation:'line'}),x,z*direction);
      unit.hit=100;
      defenders[i]=unit;
    }),
    ()=>{[attacker]=place(deploy(1-team,{type,formation:'free'}),0,startDepth*direction);},
    ()=>{[target]=place(deploy(team,{type:'archer',formation:'free'}),0,4*direction);target.hit=100;}
  ];
  for (const create of reversed ? groups.reverse() : groups) create();
  attack(context,action,attacker,target);
  return {...context,attacker,target,defenders,depth};
}

function advanceUntil(context,steps,done,afterStep=()=>{}) {
  const {game,dt,attacker}=context;
  for (let tick=0;tick<steps && attacker.hp>0;tick++) {
    engine.step(game,dt);
    afterStep();
    if (done()) return true;
  }
  return false;
}

for (const action of actions) for (const type of types) {
  const stats=engine.troopStats(type,1);
  const clearance=stats.radius+soldier.radius;
  const reach=Math.max(stats.range,clearance+.08);

  test(`${action} ${type} reaches and strikes a blocker across tick lengths`,()=>{
    for (const dt of [.025,.05,.1,.5,1.5]) {
      const context=encounter(0,false,type,action,[[0,0]],-4.45);
      const {attacker,defenders:[blocker],target}=context;
      const hp=blocker.hp, targetHp=target.hp;
      context.dt=dt;
      assert.ok(advanceUntil(context,Math.ceil(7/dt),()=>blocker.hp<hp,()=>{
        assert.ok(attacker.z<blocker.z && distance(attacker,blocker)<=4.45+1e-6);
      }),`No contact at dt=${dt}`);
      assert.equal(target.hp,targetHp);
      assert.ok(distance(attacker,blocker)<=reach+1e-6);
    }
  });

  test(`${action} ${type} passes a nearby lateral foe when the route is clear`,()=>{
    for (const team of [0,1]) for (const reversed of [false,true]) {
      const start=-4, offset=clearance+.02;
      const context=encounter(team,reversed,type,action,[[offset,start+.15]],start);
      const {attacker,target,defenders:[lure]}=context;
      const lureHp=lure.hp, targetHp=target.hp;
      assert.ok(offset>clearance && distance(attacker,lure)<reach);
      assert.ok(advanceUntil(context,180,()=>target.hp<targetHp),'No blow against the ordered target');
      assert.equal(lure.hp,lureHp,'A clear course was interrupted by a lateral foe in melee reach');
    }
  });

  test(`${action} ${type} meets an on-course defender even with a closer lateral foe in reach`,()=>{
    const start=-reach+.001;
    // The second position would just graze the attacker's shoulder.
    for (const offset of [clearance+.02,clearance-.005]) for (const team of [0,1]) for (const reversed of [false,true]) {
      const context=encounter(team,reversed,type,action,[[0,0],[offset,start+.15]],start);
      const {attacker,defenders:[blocker,lure],target}=context;
      assert.ok(distance(attacker,lure)>clearance && distance(attacker,lure)<distance(attacker,blocker));
      assert.ok(distance(attacker,blocker)<=reach);
      const blockerHp=blocker.hp, lureHp=lure.hp, targetHp=target.hp;
      assert.ok(advanceUntil(context,40,()=>blocker.hp<blockerHp),'No blow against the blocking body');
      assert.equal(lure.hp,lureHp,'The closer lateral foe diverted the explicit attack');
      assert.equal(target.hp,targetHp);
    }
  });

  test(`${action} ${type} aligns with a body-width gap and stops just below it`,()=>{
    for (const dt of [.025,.05,.1,.25,.5]) for (const margin of [-.03,0,.01]) {
      const span=clearance+margin/2;
      const context=encounter(0,false,type,action,[[-span,0],[span,0]]);
      const {attacker,defenders,target}=context;
      context.dt=dt;
      attacker.x=.3; // Approach off-axis, including a rider with momentum.
      const initial=defenders.map(unit=>unit.hp);
      if (margin<0) {
        attacker.hit=100;
        const crossed=advanceUntil(context,Math.ceil(8/dt),()=>attacker.z>=0);
        assert.ok(!crossed,`Inertia forced a crossing at dt=${dt}`);
        assert.ok(defenders.some(unit=>distance(attacker,unit)<=reach+1e-6));
      } else {
        const hp=target.hp;
        assert.ok(advanceUntil(context,Math.ceil(12/dt),()=>target.hp<hp),`No passage at dt=${dt}, margin=${margin}`);
        assert.deepEqual(defenders.map(unit=>unit.hp),initial);
      }
    }
  });

  for (const gap of [narrowGap,wideGap]) {
    const fits=gap>2*stats.radius;
    test(`${action} ${type} ${fits ? 'passes' : 'fights to open'} a ${gap.toFixed(2)}-tile gap`,()=>{
      for (const team of [0,1]) for (const reversed of [false,true]) {
        const halfSpan=soldier.radius+gap/2;
        const context=encounter(team,reversed,type,action,[[-halfSpan,0],[halfSpan,0]]);
        const {attacker,target,defenders,depth}=context;
        const targetHp=target.hp;
        const initialHp=defenders.map(unit=>unit.hp);
        let crossed=false;
        assert.ok(advanceUntil(context,520,()=>target.hp<targetHp,()=>{
          if (crossed || depth(attacker)<0) return;
          crossed=true;
          if (fits) {
            assert.ok(attacker.x>defenders[0].x && attacker.x<defenders[1].x,'Attacker bypassed the gap');
            assert.ok(defenders.every(unit=>distance(attacker,unit)>=clearance-.02),'Bodies overlap at the passage');
          } else {
            assert.ok(defenders.some(unit=>unit.hp<=0),'Attacker passed a gap narrower than its body');
          }
        }), 'The archer was never reached');
        assert.ok(crossed);
        if (fits) {
          assert.deepEqual(defenders.map(unit=>unit.hp),initialHp,'A clear body-width passage caused a needless melee');
        } else {
          assert.ok(defenders.some(unit=>unit.hp>0),'The attacker did not resume pursuit when the gap became wide enough');
        }
      }
    });
  }

  test(`${action} ${type} can reach a target through a wide gap and take a new attack order`,()=>{
    const halfSpan=soldier.radius+wideGap/2;
    const context=encounter(0,false,type,action,[[-halfSpan,0],[halfSpan,0]]);
    const {attacker,target,deploy,place}=context;
    assert.ok(advanceUntil(context,320,()=>target.hp<=0),'Failed to finish the first explicit attack');
    const [nextTarget]=place(deploy(0,{type:'archer',formation:'free'}),0,8);
    nextTarget.hit=100;
    const hp=nextTarget.hp;
    attack(context,action,attacker,nextTarget);
    assert.ok(advanceUntil(context,180,()=>nextTarget.hp<hp),'Failed to close on a new explicit target');
  });
}
