import assert from 'node:assert/strict';
import test from 'node:test';
import {mountedStep,angleDifference,mountedHeadingTolerance} from '../dist/mounted-motion.js';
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
  test('local drive, braking without a bearing and truncated arc at '+dt+' s',()=>{
    const unit={x:2,z:5,heading:Math.PI};
    const drive={bearing:Math.PI+.3,budget:3*dt,localStep:3*dt,remaining:4,targetSpeed:1};
    const step=(intent,fits=()=>true)=>mountedStep(unit,2,intent,dt,fits);
    assert.deepEqual(step(drive),step({...drive,remaining:40}));
    const pivot=mountedStep(unit,0,{heading:Math.PI-.5,remaining:0,budget:0},dt,()=>true);
    close(angleDifference(pivot.heading,unit.heading),-3*dt);
    close(pivot.travelled,0);
    const coast=step({heading:0,remaining:0,budget:0});
    close(coast.heading,unit.heading);
    close(coast.speed,2-10*dt);
    close(coast.travelled,(2+coast.speed)*dt/2);
    const refused=step(drive,()=>false);
    close(refused.heading,unit.heading);
    close(refused.travelled,0);
    close(refused.speed,0);
    const brake=step({bearing:Math.PI,budget:0,remaining:.2});
    close(brake.speed,2-10*dt);
    close(brake.travelled,(2+brake.speed)*dt/2);
  });

  test('an oblique approach settles at a fixed point at '+dt+' s',()=>{
    const stop={x:0,z:0,reach:0};
    let rider={x:.01,z:.01,heading:0,speed:0};
    const withinRest=()=>Math.hypot(rider.x,rider.z)<=1e-8 && rider.speed<=1e-8;
    for (let time=0;time<4 && !withinRest();time+=dt) {
      const bearing=Math.atan2(-rider.x,-rider.z),remaining=Math.hypot(rider.x,rider.z);
      const next=mountedStep(rider,rider.speed,{bearing,remaining,stop,
        budget:3.8*dt,localStep:Math.min(3.8*dt,remaining)},dt,()=>true);
      assert.ok(next.speed<=rider.speed+7*dt+1e-8 && next.speed>=rider.speed-10*dt-1e-8);
      assert.ok(Math.abs(angleDifference(next.heading,rider.heading))<=3*dt+1e-8);
      rider=next;
    }
    assert.ok(withinRest());
  });

  test('a stationary rider takes the short turn across angle boundaries at '+dt+' s',()=>{
    const radians=degrees=>degrees*Math.PI/180;
    for (const [from,to,change] of [[350,10,20],[10,350,-20],[179,-179,2],[-179,179,-2]]) {
      let rider={x:2,z:5,heading:radians(from)};
      const intent={heading:radians(to),remaining:0,budget:0};
      let turned=0;
      for (let i=0;i<1/dt;i++) {
        const next=mountedStep(rider,0,intent,dt,()=>true);
        const turn=angleDifference(next.heading,rider.heading);
        assert.ok(turn*Math.sign(change)>=-1e-8 && Math.abs(turn)<=3*dt+1e-8);
        assert.deepEqual([next.x,next.z,next.speed,next.travelled],[2,5,0,0]);
        turned+=turn;
        rider=next;
      }
      assert.ok(Math.abs(turned-radians(change))<=mountedHeadingTolerance);
      assert.ok(Math.abs(angleDifference(intent.heading,rider.heading))<=mountedHeadingTolerance);
    }
    const rider={x:2,z:5,heading:radians(359.6)};
    for (const target of [0,.2,.6,359.4,359.8]) {
      const settled=mountedStep(rider,0,{heading:radians(target),remaining:0,budget:0},dt,()=>true);
      assert.equal(settled.heading,rider.heading);
      assert.equal(settled.pivot,0);
    }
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

for (const dt of [.025,.05,.1]) test('an interruption disarms a rider displaced during an active charge at '+dt+' s',t=>{
  const game=scene();
  game.passiveCombat=false;
  const rider=deploy(game,0,'cavalry',14,32,'free'),ally=deploy(game,0,'soldier',22,32);
  const enemy=deploy(game,1,'soldier',14,-30,'free');
  assert.ok(engine.chargeSquad(game,0,rider.squad,enemy.id).ok);
  const frames=observe(t,[rider]);
  for (let i=0;i<4/dt && !frames.at(-1)?.units[0].retained.rider?.armed;i++) engine.step(game,dt);
  assert.ok(frames.at(-1).units[0].retained.rider.armed);
  rider.stagger=1;
  Object.assign(ally,{x:rider.x+.4,z:rider.z});
  engine.step(game,dt);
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

test('a public U-turn retains its braking arc and reaches the rally area in the same tick',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,32,'free');
  assert.ok(engine.rallySquads(game,0,[rider.squad],14,8));
  for (let i=0;i<24;i++) engine.step(game,.05);
  const goal={x:14,z:rider.z+3.9};
  assert.ok(engine.rallySquads(game,0,[rider.squad],goal.x,goal.z));
  const frames=observe(t,[rider]);
  engine.step(game,4);
  const row=frames[0].units[0];
  const gap=p=>Math.hypot(goal.x-p.x,goal.z-p.z)-row.navigation.reach;
  const farthest=Math.max(...row.substeps.map(s=>gap(s.to)));
  const arc=row.substeps.reduce((sum,s)=>sum+s.length,0);
  const last=row.substeps.findLastIndex(s=>s.length>0),lastTravelTime=(1+last)*.05;
  const transmitted=i=>row.substeps[i+1]?.speed??row.retained.speed;
  const maxDrop=Math.max(...row.substeps.map((s,i)=>s.speed-transmitted(i)));
  t.diagnostic(JSON.stringify({initial:gap(row.start),farthest,final:gap(rider),arc,speed:row.retained.speed,lastTravelTime,
    lastIn:row.substeps[last].speed,lastOut:transmitted(last),maxDrop,order:rider.order}));
  close(row.intent.speed,3.8);
  close(gap(row.start),.5);
  assert.ok(farthest>gap(row.start));
  close(row.retained.travelled,arc);
  for (const [i,s] of row.substeps.entries()) {
    const turn=Math.abs(angleDifference(s.to.heading,s.from.heading));
    if (s.pivot) {
      assert.equal(s.speed,0);
      assert.equal(s.length,0);
      assert.ok(turn<=3*s.dt+1e-8);
    } else assert.ok(turn<=s.length/Math.max(.7,s.speed**2/6)+1e-8);
    assert.ok(transmitted(i)<=s.speed+7*s.dt+1e-8 && transmitted(i)>=s.speed-10*s.dt-1e-8);
  }
  assert.ok(arc>=farthest-gap(row.start)+farthest-1e-8 && lastTravelTime<4);
  close(gap(rider),0);
  assert.equal(rider.order,'waiting');
  assert.equal(row.retained.speed,0);
});

test('a fixed stop inside the braking distance leaves room for the first braking segment',()=>{
  for (const heading of [0,Math.PI]) {
    const pose={x:0,z:0,heading};
    const result=mountedStep(pose,3.8,{bearing:0,remaining:.01,stop:{x:0,z:.01,reach:0},budget:.19},.05,()=>true);
    close(result.travelled,(3.8+3.3)*.05/2);
    close(result.speed,3.3);
    assert.ok(heading===0 ? result.z>.01 : result.z<0);
  }
});

for (const formation of ['free','line']) {
  test('an early fixed arrival stays at rest on the following tick in '+formation,t=>{
    const game=scene(),rider=deploy(game,0,'cavalry',14,30,formation);
    const free=formation==='free',goalZ=free ? 25.3 : 30;
    assert.ok(engine.rallySquads(game,0,[rider.squad],14,goalZ));
    if (!free) rider.z+=.005;
    const frames=observe(t,[rider]);
    engine.step(game,free ? 1 : .1);
    const arrival=frames[0].units[0];
    engine.step(game,.05);
    const next=frames[1].units[0],drift=Math.hypot(rider.x-arrival.final.x,rider.z-arrival.final.z);
    const movingSteps=arrival.substeps.filter(s=>s.length>0).length;
    t.diagnostic(JSON.stringify({z:arrival.final.z,arc:arrival.retained.travelled,speed:arrival.retained.speed,drift,movingSteps}));
    assert.ok(movingSteps<(free ? 20 : 2));
    close(arrival.final.z,free ? 28.7 : goalZ);
    assert.equal(arrival.final.order,'waiting');
    close(arrival.retained.travelled,free ? 1.3 : .005);
    close(arrival.retained.speed,0);
    close(next.retained.travelled,0);
    close(next.retained.speed,0);
    close(drift,0);
  });
}

for (const [goalZ,dt] of [[29.995,.1],[28.7,1]]) {
  test('a Line rider and its anchor come to rest together at '+goalZ,t=>{
    const game=scene(),rider=deploy(game,0,'cavalry',14,30),squad=game.squads[0];
    assert.ok(engine.rallySquads(game,0,[squad.id],14,goalZ));
    const frames=observe(t,[rider]);
    engine.step(game,dt);
    const arrival=frames[0].units[0],anchorZ=squad.z;
    engine.step(game,.05);
    const next=frames[1].units[0],drift=Math.hypot(rider.x-arrival.final.x,rider.z-arrival.final.z);
    t.diagnostic(JSON.stringify({anchorZ,riderZ:arrival.final.z,terminal:arrival.intent.targetSpeed,
      speed:arrival.retained.speed,drift,nextArc:next.retained.travelled}));
    close(anchorZ,goalZ);
    close(arrival.final.z,goalZ);
    assert.equal(arrival.final.order,'waiting');
    assert.equal(arrival.intent.targetSpeed,0);
    assert.equal(arrival.retained.speed,0);
    assert.equal(drift,0);
    assert.equal(next.retained.travelled,0);
    assert.equal(next.retained.speed,0);
  });
}

for (const type of ['soldier','cavalry']) {
  test('an allied '+type+' retains a safe prefix in front of an engaged rider',t=>{
    const game=scene();
    game.passiveCombat=false;
    const rider=deploy(game,0,'cavalry',14,28),mover=deploy(game,0,type,14,35);
    const enemy=deploy(game,1,'soldier',14,-28);
    Object.assign(enemy,{x:15.23,z:28,hp:1000,hit:100});
    Object.assign(game.squads.at(-1),{x:enemy.x,z:enemy.z});
    assert.ok(engine.attackSquads(game,0,[rider.squad],enemy.id));
    assert.ok(engine.rallySquads(game,0,[mover.squad],14,15));
    engine.step(game,.05);
    assert.ok(game.squads.find(s=>s.id===rider.squad).engaged);
    const start=mover.z;
    engine.step(game,5);
    const gap=mover.z-rider.z,clearance=type==='soldier' ? 1.26 : 1.48;
    t.diagnostic(JSON.stringify({start,end:mover.z,riderZ:rider.z,gap,prefix:start-mover.z}));
    close(rider.z,28);
    assert.ok(mover.z<start && gap>=clearance-1e-8 && gap<clearance+.25);
  });
}

test('catching a moving rank within a tick preserves its pace on the next tick',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,40);
  assert.ok(engine.rallySquads(game,0,[rider.squad],14,10));
  for (let i=0;i<35;i++) engine.step(game,.05);
  const squad=game.squads[0];
  rider.z=squad.z-.25;
  const frames=observe(t,[rider]);
  engine.step(game,.5);
  const caught=frames[0].units[0];
  engine.step(game,.05);
  const next=frames[1].units[0];
  t.diagnostic(JSON.stringify({slot:caught.rankDrive.slot.z,z:caught.final.z,pace:caught.intent.targetSpeed,
    speed:caught.retained.speed,nextArc:next.retained.travelled}));
  assert.ok(caught.substeps.length<10 && caught.intent.targetSpeed>0);
  close(caught.final.z,caught.rankDrive.slot.z);
  close(caught.retained.speed,caught.intent.targetSpeed);
  close(next.intent.speed,caught.retained.speed);
  assert.ok(next.retained.travelled>0);
});

test('a through pursuit retains speed at reach and follows a receding enemy',t=>{
  const game=scene();
  game.passiveCombat=false;
  const rider=deploy(game,0,'cavalry',14,30,'free'),enemy=deploy(game,1,'soldier',14,-28);
  const target=game.squads.at(-1);
  target.z=enemy.z=18;
  enemy.hit=100;
  assert.ok(engine.attackSquads(game,0,[rider.squad],enemy.id));
  for (let i=0;i<55;i++) engine.step(game,.05);
  const frames=observe(t,[rider]);
  engine.step(game,1);
  const caught=frames[0].units[0];
  enemy.z-=2;
  target.z=enemy.z;
  engine.step(game,.05);
  const next=frames[1].units[0];
  t.diagnostic(JSON.stringify({through:caught.intent.through,arc:caught.retained.travelled,speed:caught.retained.speed,
    nextArc:next.retained.travelled}));
  assert.ok(caught.intent.through && caught.substeps.length<20);
  close(caught.retained.travelled,caught.intent.remaining);
  close(caught.retained.speed,3.8);
  assert.ok(next.intent.through);
  close(next.intent.speed,caught.retained.speed);
  close(next.retained.travelled,.19);
});

test('a soft allied foot passage remains open on a long tick',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,28),foot=deploy(game,0,'soldier',14,35);
  assert.ok(engine.rallySquads(game,0,[foot.squad],14,15));
  engine.step(game,.05);
  engine.step(game,5);
  t.diagnostic(JSON.stringify({footZ:foot.z,riderZ:rider.z,gap:foot.z-rider.z}));
  assert.ok(foot.z<rider.z-1.26);
});

test('a turning mounted Line brakes for the actual pace of its outside rank',t=>{
  const game=scene();
  game.villages[0].cavalry.stock.push(5);
  assert.ok(engine.deploy(game,0,14,32,'cavalry',true,'line'));
  const squad=game.squads[0],riders=[...game.units];
  for (let i=0;i<42;i++) engine.step(game,.05);
  const frames=observe(t,riders);
  engine.step(game,.05);
  assert.ok(engine.turnSquad(game,0,squad.id,Math.PI/2).ok);
  engine.step(game,.05);
  const [before,turning]=frames;
  assert.equal(squad.x,14);
  assert.equal(squad.z,32);
  const byId=new Map(before.units.map(row=>[row.id,row.plan.slot]));
  const outside=turning.units.filter(row=>row.intent?.kind==='drive');
  assert.ok(outside.length>=2);
  for (const row of outside) {
    const [x,z]=byId.get(row.id);
    const pace=Math.hypot(row.rankDrive.slot.x-x,row.rankDrive.slot.z-z)/.05;
    assert.ok(pace>0);
    close(row.intent.targetSpeed,pace);
  }
});

test('a settled mounted Line lets a delayed rank rejoin and responds to a push and new order',t=>{
  const game=scene();
  game.villages[0].cavalry.stock.push(5);
  assert.ok(engine.deploy(game,0,14,39,'cavalry',true,'line'));
  const squad=game.squads[0],riders=[...game.units],late=riders[0];
  const frames=observe(t,riders);
  assert.ok(engine.rallySquads(game,0,[squad.id],14,24));
  late.stagger=6;
  for (let i=0;i<110;i++) engine.step(game,.05);
  assert.ok(Math.abs(late.z-24)>3);
  assert.ok(riders.slice(1).some(u=>u.order==='waiting'));
  for (let i=0;i<390;i++) engine.step(game,.05);
  assert.ok(riders.every(u=>u.order==='waiting'));
  const atRest=()=>{
    for (const {units} of frames.slice(-120)) for (const row of units) {
      close(row.final.x,row.start.x);
      close(row.final.z,row.start.z);
      close(angleDifference(row.final.heading,row.start.heading),0);
      close(row.retained.speed,0);
      close(row.retained.travelled,0);
    }
  };
  atRest();
  const foot=deploy(game,0,'soldier',22,28);
  Object.assign(foot,{x:late.x,z:late.z+.4});
  engine.step(game,.05);
  const pushed=frames.at(-1).units[0];
  assert.ok(Math.hypot(pushed.contact.x,pushed.contact.z)>.1);
  close(pushed.retained.travelled,0);
  assert.ok(engine.rallySquads(game,0,[foot.squad],22,20));
  for (let i=0;i<500;i++) engine.step(game,.05);
  atRest();
  assert.ok(engine.rallySquads(game,0,[squad.id],14,10));
  const resume=frames.length;
  for (let i=0;i<120;i++) engine.step(game,.05);
  const progress=new Set(frames.slice(resume).flatMap(({units})=>
    units.filter(row=>row.retained.travelled>0).map(row=>row.id)));
  assert.ok(riders.every(rider=>progress.has(rider.id) && rider.z<20));
});

test('a mounted Line settles after a barricade reopens its route',t=>{
  const game=scene(),rider=deploy(game,0,'cavalry',14,43);
  const frames=observe(t,[rider]);
  game.barricades.push({id:++game.serial,team:0,x:0,z:34,halfWidth:89,halfDepth:.4,hp:100});
  assert.ok(engine.rallySquads(game,0,[rider.squad],14,24));
  for (let i=0;i<200;i++) engine.step(game,.05);
  assert.ok(rider.z>=35.14-1e-8);
  game.barricades.length=0;
  for (let i=0;i<640;i++) engine.step(game,.05);
  assert.equal(rider.order,'waiting');
  assert.ok(Math.hypot(rider.x-14,rider.z-24)<=.006+1e-8);
  const lastMotion=frames.findLast(frame=>Math.hypot(frame.units[0].final.x-frame.units[0].start.x,
    frame.units[0].final.z-frame.units[0].start.z)>1e-8);
  t.diagnostic(`Last translation at ${lastMotion?.time.toFixed(2)} s`);
  for (const {units:[row]} of frames.slice(-120)) {
    assert.deepEqual(row.final,row.start);
    assert.equal(row.retained.speed,0);
    assert.equal(row.retained.travelled,0);
  }
});

test('a fresh rally releases a mounted crossing on its next tick',t=>{
  const game=scene();
  game.villages[0].cavalry.stock.push(8);
  assert.ok(engine.deploy(game,0,0,49,'cavalry',true,'column'));
  game.villages[0].soldier.stock.push(20);
  assert.ok(engine.deploy(game,0,0,36,'soldier',true,'free'));
  const [column,foot]=game.squads;
  const frames=observe(t,game.units.filter(u=>u.squad===column.id));
  assert.ok(engine.rallySquads(game,0,[column.id],0,10));
  for (let i=0;i<160 && !frames.at(-1)?.units[0].plan.crossings?.includes(foot.id);i++) engine.step(game,.05);
  assert.ok(frames.at(-1).units[0].plan.crossings?.includes(foot.id));
  assert.ok(engine.rallySquads(game,0,[column.id],18,40));
  engine.step(game,.05);
  const redirected=frames.at(-1).units;
  assert.ok(redirected.every(row=>!row.plan.crossings?.includes(foot.id) && row.plan.goal.x===18));
});
