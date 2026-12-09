import assert from 'node:assert/strict';
import test from 'node:test';
import {mountedStep,angleDifference} from '../dist/mounted-motion.js';
import {createObserver,loadProbeEngine} from './movement-characterization-probe.mjs';

const engine=await loadProbeEngine();
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} vs ${expected}`);

function scene() {
  const game=engine.create();
  game.units=[];
  game.nextWaveAt=Infinity;
  game.passiveCombat=true;
  return game;
}

function deploy(game,team,type,x,z,formation='line') {
  game.villages[team][type].stock.push(1);
  assert.ok(engine.deploy(game,team,x,z,type,true,formation));
  return game.units.at(-1);
}

function observe(t,units) {
  const frames=[];
  engine.setProbe(createObserver(units.map(u=>u.id),frame=>frames.push(frame)));
  t.after(()=>engine.setProbe(undefined));
  return frames;
}

for (const dt of [.025,.05,.1]) {
  test('local drive, heading-only and truncated arc at '+dt+' s',()=>{
    const unit={x:2,z:5,heading:Math.PI};
    const drive={bearing:Math.PI+.3,budget:3*dt,localStep:3*dt,remaining:4,targetSpeed:1};
    const step=(intent,fits=()=>true)=>mountedStep(unit,2,intent,dt,fits);
    assert.deepEqual(step(drive),step({...drive,remaining:40}));
    const turn=step({heading:0,remaining:0,budget:0});
    close(turn.travelled,0);
    close(turn.speed,0);
    assert.ok(Math.abs(angleDifference(turn.heading,unit.heading))>0);
    const refused=step(drive,()=>false);
    close(refused.heading,unit.heading);
    close(refused.travelled,0);
    close(refused.speed,0);
    const brake=step({bearing:Math.PI,budget:0,remaining:.2});
    close(brake.speed,2-10*dt);
    close(brake.travelled,(2+brake.speed)*dt/2);
  });

  test('a pushed, stunned rider receives zero propulsion at '+dt+' s',t=>{
    const game=scene(),rider=deploy(game,0,'cavalry',14,32),ally=deploy(game,0,'soldier',20,32);
    const frames=observe(t,[rider]);
    assert.ok(engine.rallySquads(game,0,[rider.squad],14,10));
    for (let i=0;i<20;i++) engine.step(game,dt);
    assert.ok(frames.at(-1).units[0].retained.speed>0);
    rider.stagger=1;
    Object.assign(ally,{x:rider.x+.4,z:rider.z});
    engine.step(game,dt);
    const row=frames.at(-1).units[0];
    assert.equal(row.refusal,'role-stops');
    assert.ok(Math.hypot(row.contact.x,row.contact.z)>.1);
    close(row.retained.speed,0);
    close(row.retained.travelled,0);
    close(row.final.heading,row.start.heading);
  });
}

test('opposing moving ranks retain only the collision-free prefix of a long public tick',t=>{
  const game=scene(),blue=deploy(game,0,'cavalry',14,30),red=deploy(game,1,'cavalry',14,-30);
  assert.ok(engine.rallySquads(game,0,[blue.squad],14,-30));
  assert.ok(engine.rallySquads(game,1,[red.squad],14,30));
  for (let i=0;i<151;i++) engine.step(game,.05);
  close(blue.z-red.z,4.685);
  const frames=observe(t,[blue,red]);
  engine.step(game,1);
  assert.ok(blue.z-red.z>=1.48-1e-8);
  for (const row of frames[0].units) {
    assert.ok(row.arcRefusal.sweep);
    assert.ok(row.arcRefusal.acceptedTravel>0 && row.arcRefusal.acceptedTravel<row.proposal.travelled);
    close(row.retained.travelled,row.arcRefusal.acceptedTravel);
    close(row.retained.speed,0);
    close(row.contact.z,0);
  }
  assert.ok(engine.rallySquads(game,0,[blue.squad],24,blue.z+10));
  for (let i=0;i<100;i++) engine.step(game,.05);
  assert.ok(blue.x>17 && red.z>3);
});

test('a nearby escort caps a moving rider and a new target supplies a fresh bearing',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,32,'free');
  game.villages[0].soldier.level=3;
  assert.ok(engine.chooseSpecialization(game,0,'soldier','shieldbearer'));
  const shield=deploy(game,0,'soldier',18,32);
  assert.ok(engine.orderEscort(game,0,shield.squad,rider.squad));
  const frames=observe(t,[rider]);
  assert.ok(engine.rallySquads(game,0,[rider.squad],14,10));
  for (let i=0;i<18;i++) engine.step(game,.05);
  for (const {units:[row]} of frames) assert.ok(row.intent.budget<=1.4*.05+1e-8);
  shield.x=-24;
  assert.ok(engine.rallySquads(game,0,[rider.squad],34,rider.z));
  engine.step(game,.05);
  const changed=frames.at(-1).units[0];
  assert.ok(Math.sin(changed.intent.bearing)>.9);
  assert.ok(changed.intent.budget>1.4*.05);
});

test('parallel hard neighbors keep their admitted motion on a large tick',t=>{
  const game=scene(),rear=deploy(game,0,'cavalry',14,32),front=deploy(game,1,'cavalry',14,-28);
  const red=game.squads.find(s=>s.id===front.squad);
  red.z=front.z=29.5;
  front.heading=Math.PI;
  for (const rider of [rear,front]) assert.ok(engine.rallySquads(game,rider.team,[rider.squad],14,10));
  const frames=observe(t,[rear,front]);
  for (let i=0;i<16;i++) engine.step(game,.05);
  const gap=rear.z-front.z;
  engine.step(game,.8);
  const rows=frames.at(-1).units;
  assert.ok(rows.every(row=>!row.arcRefusal && row.retained.travelled>2));
  close(rear.z-front.z,gap);
});

test('an interruption disarms a rider displaced during an active charge',t=>{
  const game=scene();
  game.passiveCombat=false;
  const rider=deploy(game,0,'cavalry',14,32,'free'),ally=deploy(game,0,'soldier',22,32);
  const enemy=deploy(game,1,'soldier',14,-30,'free');
  assert.ok(engine.chargeSquad(game,0,rider.squad,enemy.id).ok);
  const frames=observe(t,[rider]);
  for (let i=0;i<80 && !frames.at(-1)?.units[0].retained.rider?.armed;i++) engine.step(game,.05);
  assert.ok(frames.at(-1).units[0].retained.rider.armed);
  rider.stagger=1;
  Object.assign(ally,{x:rider.x+.4,z:rider.z});
  engine.step(game,.05);
  const row=frames.at(-1).units[0];
  assert.ok(Math.hypot(row.contact.x,row.contact.z)>.1);
  assert.equal(row.retained.rider.armed,false);
  close(row.retained.rider.distance,row.plan.rider.distance);
  close(row.retained.travelled,0);
});

for (const [direction,dx,dz] of [['front',0,-1],['side',1,0],['rear',0,1]]) {
  test('contact from the '+direction+' preserves the propulsion bounds',t=>{
    const game=scene(),rider=deploy(game,0,'cavalry',14,32),other=deploy(game,1,'soldier',14,-28);
    const frames=observe(t,[rider]);
    assert.ok(engine.rallySquads(game,0,[rider.squad],14,10));
    for (let i=0;i<20;i++) engine.step(game,.05);
    Object.assign(other,{x:rider.x+dx*.6,z:rider.z+dz*.6});
    engine.step(game,.05);
    const row=frames.at(-1).units[0];
    assert.ok(row.neighbors.includes(other.id));
    close(row.final.heading,row.proposal.heading);
    if (direction==='front') close(row.retained.travelled,0);
    if (direction==='rear') close(row.retained.travelled,row.proposal.travelled);
  });
}

test('a moving rider brakes on loss of its drive',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,32,'free');
  const frames=observe(t,[rider]);
  assert.ok(engine.rallySquads(game,0,[rider.squad],14,10));
  for (let i=0;i<20;i++) engine.step(game,.05);
  const speed=frames.at(-1).units[0].retained.speed;
  assert.ok(speed>1);
  rider.hold=true;
  engine.step(game,.05);
  const row=frames.at(-1).units[0];
  assert.equal(row.intent.kind,'brake');
  close(row.intent.bearing,row.start.heading);
  close(row.retained.speed,speed-.5);
  assert.ok(row.retained.travelled>0);
});
