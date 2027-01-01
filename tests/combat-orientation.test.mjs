import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=breakthrough1';
import {executeOrder} from '../dist/duel-orders.js';
import {angleDifference} from '../dist/mounted-motion.js';
import {createStateSender,createStateReceiver} from '../dist/state-sync.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {fixture,variants} from './combat-reference.mjs';
import {pikeScenario} from './combat-defense.mjs';

const runtime={engine,executeOrder};
const radians=degrees=>degrees*Math.PI/180;
const error=(a,b)=>Math.abs(angleDifference(a,b));
const close=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} vs ${expected}`);
const heading=(state,id)=>state.units.find(unit=>unit.id===id).heading;

// Keep the initial seven-tile approach from the reference scene. Only the
// direction, the presence of a charge and the public time step vary.
function reaction(angle,action,dt,team,reversed) {
  const context=fixture(runtime,team,reversed), {game}=context;
  const {pike,rider,riderSquad,afterStep,result}=pikeScenario(angle,action).setup(context);
  let armed=false;
  for (let tick=0;tick<Math.ceil(5/dt);tick++) {
    const before=pike.heading, mountBefore=rider.heading;
    engine.step(game,dt);
    afterStep();
    armed ||= riderSquad.chargePhase==='charging';
    assert.ok(error(pike.heading,before)<=radians(90)*dt+1e-8);
    assert.ok(error(rider.heading,mountBefore)<=3*dt+1e-8);
    if (rider.hp<engine.cavalry.hp) break;
    assert.equal(rider.stagger??0,0,'A pivot alone interrupted cavalry');
  }
  assert.equal(armed,action==='charge');
  const {firstBlow,firstReceived,maximumDisplacement,pikeStillPlanted}=result();
  assert.ok(firstBlow && pikeStillPlanted);
  close(firstBlow.loss,9.2);
  close(firstBlow.stagger,1.2);
  assert.ok(firstBlow.targetErrorBefore<=radians(45)+1e-5);
  assert.equal(maximumDisplacement,0);
  return {hit:firstBlow.delay,received:firstReceived?.delay,loss:firstReceived?.loss};
}

for (const dt of [.025,.05,.1]) for (const action of ['attack','charge']) {
  test(`${action} against a planted pike from front, flank and rear at ${dt}s`,()=>{
    const frontal=reaction(0,action,dt,0,false).hit;
    for (const angle of [0,45,-45,90,-90,180]) {
      let reference;
      for (const {team,reversed} of variants({})) {
        const result=reaction(angle,action,dt,team,reversed);
        reference??=result;
        assert.deepEqual(result,reference,'Team or processing order changed the outcome');
        const front=Math.abs(angle)<=45;
        if (front) assert.equal(result.received,undefined);
        else {
          assert.ok(result.received<result.hit,'The rider should strike during the turn');
          close(result.loss,(action==='charge' ? 8 : 4)*(1-engine.troopStats('soldier',3).resistance));
        }
      }
      close(reference.hit-frontal,Math.max(0,Math.abs(angle)-45)/90);
    }
  });
}

test('a frontal rider remains covered when a closer enemy approaches from behind',()=>{
  const {game,deploy,place,order}=fixture(runtime,0,false);
  const [pike]=place(deploy(0,{role:'pikeman',level:3}),0,0);
  order(0,{action:'pikes',squad:pike.squad,planted:true});
  engine.step(game,1.25);
  const [decoy]=place(deploy(1),0,1.1);
  const [rider]=place(deploy(1,{type:'cavalry'}),0,-2.5);
  const hp=decoy.hp;
  engine.step(game,.05);
  assert.equal(decoy.hp,hp);
  assert.equal(rider.stagger,1.2);
  close(error(pike.heading,Math.PI),0);
});

test('a withdrawn lure leaves the pike turning back to the bearing at installation',()=>{
  const {game,deploy,place,order}=fixture(runtime,0,false);
  const [pike]=place(deploy(0,{role:'pikeman',level:3}),0,0);
  pike.heading=Math.PI/2; // The squad still faces -Z.
  order(0,{action:'pikes',squad:pike.squad,planted:true});
  engine.step(game,1.25);
  const squad=deploy(1), [lure]=place(squad,-2,0);
  for (let i=0;i<8;i++) engine.step(game,.05);
  close(error(pike.heading,Math.PI/2),radians(36));
  assert.equal(pike.hit,0);
  place(squad,-8,0);
  order(0,{action:'pikes',squad:pike.squad,planted:true});
  for (let i=7;i>=0;i--) {
    engine.step(game,.05);
    close(error(pike.heading,Math.PI/2),radians(4.5*i));
    assert.ok(pike.planted);
    assert.equal(lure.hp,engine.soldier.hp);
  }
  order(0,{action:'rally',squads:[pike.squad],x:0,z:5});
  for (let i=0;i<90;i++) engine.step(game,.05);
  assert.ok(!pike.planted && Math.abs(pike.z-5)<.1);
});

test('a pike facing just outside its covered arc cannot use the same tick to turn and hit',()=>{
  const {game,deploy,place,order}=fixture(runtime,1,false);
  const [pike]=place(deploy(1,{role:'pikeman',level:3}),0,0);
  order(1,{action:'pikes',squad:pike.squad,planted:true});
  engine.step(game,1.25);
  const angle=radians(46);
  const [rider]=place(deploy(0,{type:'cavalry'}),2*Math.sin(angle),2*Math.cos(angle));
  engine.step(game,.05);
  close(pike.heading,radians(4.5));
  assert.equal(rider.hp,engine.cavalry.hp);
  assert.equal(pike.hit,0);
  engine.step(game,.05);
  close(rider.stagger,1.2);
});

for (const dt of [.025,.05,.1]) for (const type of ['soldier','cavalry']) {
  test(`${type} turns from its actual pose before striking, then resumes orders at ${dt}s`,()=>{
    const {game,deploy,place,order}=fixture(runtime,0,false);
    const squad=deploy(0,{type}), [fighter]=place(squad,0,0);
    const [target]=place(deploy(1),0,type==='soldier' ? -1.08 : -1.3);
    // The rank faces the target while the individual is facing away.
    fighter.heading=0;
    target.hit=100;
    target.hp=1;
    order(0,{action:'attack',squads:[squad.id],target:target.id});
    const turnRate=type==='soldier' ? radians(240) : 3;
    let turns=0;
    while (target.hp>0 && turns<2/dt) {
      const before=fighter.heading;
      engine.step(game,dt);
      assert.ok(error(fighter.heading,before)<=turnRate*dt+1e-8);
      if (target.hp>0) {
        turns++;
        assert.equal(fighter.hit,0);
        assert.ok(!game.combatSounds);
      } else {
        assert.ok(error(Math.PI,before)<=radians(60)+1e-7);
        assert.ok(fighter.hit>0);
      }
    }
    assert.equal(target.hp,0);
    assert.equal(turns,Math.ceil(radians(120)/(turnRate*dt)-1e-8));
    for (const x of [6,-4]) {
      order(0,{action:'rally',squads:[squad.id],x,z:0});
      for (let tick=0;tick<15/dt && Math.hypot(fighter.x-x,fighter.z)>.1;tick++) engine.step(game,dt);
      assert.ok(Math.hypot(fighter.x-x,fighter.z)<=.1);
    }
  });
}

test('a Circle covers opposite approaches simultaneously with the physical outward headings',()=>{
  const {game,deploy,place,order}=fixture(runtime,0,false);
  const circle=deploy(0,{formation:'circle',count:8,role:'pikeman',level:3});
  const defenders=place(circle,0,0);
  order(0,{action:'pikes',squad:circle.id,planted:true});
  engine.step(game,1.25);
  const riders=[-1,1].map(sign=>{
    const edge=defenders.find(unit=>Math.abs(unit.x)<1e-6 && sign*unit.z>0);
    const [rider]=place(deploy(1,{type:'cavalry'}),0,edge.z+sign*2.5);
    return rider;
  });
  engine.step(game,.05);
  for (const rider of riders) assert.equal(rider.stagger,1.2);
  assert.equal(defenders.filter(unit=>unit.hit>0).length,2);
});

test('the guest sees the same bounded turn as the host across the angle wrap',()=>{
  const context=fixture(runtime,0,false), {game}=context;
  const {pike,afterStep}=pikeScenario(-90).setup(context);
  const sender=createStateSender(), receiver=createStateReceiver(), playback=createGuestPlayback();
  let previous, wrapped=false, intermediate=false;
  for (let tick=1;tick<=80;tick++) {
    engine.step(game,.05);
    afterStep();
    if (tick%2) continue;
    const message=sender.update(1,engine.snapshot(game,1));
    const guest=receiver.update(JSON.parse(JSON.stringify(message)));
    const host=heading(engine.teamView(game,0),pike.id);
    close(heading(guest,pike.id),host);
    playback.push(guest);
    const shown=heading(playback.sample(tick*50),pike.id);
    if (previous!==undefined) {
      assert.ok(error(shown,previous)<=radians(10));
      wrapped ||= Math.abs(shown-previous)>Math.PI;
    }
    const change=error(shown,Math.PI);
    intermediate ||= change>radians(20) && change<radians(40);
    previous=shown;
  }
  assert.ok(wrapped && intermediate);
  assert.ok(error(previous,-Math.PI/2)<radians(15));
});
