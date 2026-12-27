import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '../dist/game.js?v=horse-archer1';
import {executeOrder} from '../dist/duel-orders.js';
import {fixture} from './combat-reference.mjs';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const members = (game,squad) => squad.ids.map(id=>game.units.find(unit=>unit.id===id));
const position = ({x,z}) => ({x,z});
const tolerance=.061;

function field() {
  const context=fixture({engine,executeOrder},0,false);
  const {game,dt}=context;
  return {...context,tick(count=1,observe) {
    for (let i=0;i<count;i++) {
      engine.step(game,dt);
      observe?.();
    }
  }};
}

function single(context,side,x,z,options) {
  const squad=context.deploy(side,options);
  const [unit]=context.place(squad,x,z);
  unit.hit=60;
  return {squad,unit};
}

function assertNoOverlap(game) {
  for (const [i,unit] of game.units.entries()) for (const other of game.units.slice(0,i)) {
    const clearance=engine.troops[unit.type].radius+engine.troops[other.type].radius;
    assert.ok(distance(unit,other)>=clearance-.02,`Initial overlap: ${unit.id} and ${other.id}`);
  }
}

function shoot(context,archer,target,{miss=false,afterRelease,observe}={}) {
  const {game,order,tick}=context;
  const originalRandom=Math.random;
  let arrow;
  try {
    Math.random=()=>miss ? 0 : .99;
    order(archer.unit.team,{action:'attack',squads:[archer.squad.id],target:target.id});
    archer.unit.hit=0;
    for (let i=0;i<80 && !arrow;i++) {
      tick(1,observe);
      arrow=game.arrows.find(projectile=>projectile.source===archer.unit.id);
    }
    assert.ok(arrow,'The archer did not fire');
    assert.equal(arrow.target,target.id);
    assert.equal(arrow.missed,miss);
    archer.unit.hit=60;
    afterRelease?.(arrow);
    const before=game.units.map(unit=>[unit,unit.hp]);
    for (let i=0;i<80 && game.arrows.includes(arrow);i++) tick(1,observe);
    assert.ok(!game.arrows.includes(arrow),'The arrow did not land');
    const losses=before.filter(([unit,hp])=>unit.hp<hp);
    assert.equal(losses.length,miss ? 0 : 1,'One successful arrow must damage exactly one unit');
    if (miss) return {arrow,impactAt:game.time};
    const [[victim,hp]]=losses;
    const expected=Math.min(hp,arrow.damage*(1-engine.troopStats(victim.type,victim.level).resistance));
    assert.ok(Math.abs(hp-victim.hp-expected)<1e-8,'The projectile damage must be applied once');
    assert.equal(arrow.target,target.id,'The original aimed target must be preserved');
    return {arrow,victim,impactAt:game.time};
  } finally {
    Math.random=originalRandom;
  }
}

function encounter(guards,{linked=false,sameSquad=false}={}) {
  const context=field(), {game,deploy,place,order}=context;
  const archer=single(context,1,0,-9,{type:'archer'});
  const makeGuard=({x,z,heading=-Math.PI,role='shieldbearer'})=>{
    const guard=single(context,0,x,z,{role,level:3,formation:'free',x:10});
    guard.unit.heading=heading;
    return guard;
  };
  let target,shields;
  if (sameSquad) {
    const squad=deploy(0,{count:2,level:3,role:'shieldbearer',formation:'free'});
    const [unit,guard]=place(squad,0,0);
    Object.assign(unit,{x:0,z:0,role:undefined});
    Object.assign(guard,guards[0]);
    guard.hit=unit.hit=60;
    target={squad,unit};
    shields=[{squad,unit:guard}];
  } else {
    target=single(context,0,0,0,{type:'archer'});
    shields=guards.map(makeGuard);
    if (linked) order(0,{action:'link',squads:[target.squad.id,...shields.map(guard=>guard.squad.id)]});
  }
  assert.ok(game.units.every(unit=>unit.hp>0));
  assertNoOverlap(game);
  return {context,archer,target,shields};
}

for (const linked of [false,true]) {
  for (const [label,guards,expected] of [
    ['front',[{x:0,z:-3}],0],
    ['flank',[{x:0,z:-3,heading:Math.PI/2}],null],
    ['breach',[{x:1.2,z:-3}],null],
    ['double cover',[{x:0,z:-3},{x:0,z:-5}],1]
  ]) {
    test(`${label}, ${linked ? 'linked' : 'independent'} squads: actual arrow and hold position`,()=>{
      const {context,archer,target,shields}=encounter(guards,{linked});
      const initial=[target.unit,...shields.map(guard=>guard.unit)].map(unit=>[unit,position(unit)]);
      const {victim}=shoot(context,archer,target.unit);
      assert.equal(victim,expected===null ? target.unit : shields[expected].unit);
      context.tick(40);
      for (const [unit,start] of initial) assert.ok(distance(unit,start)<tolerance,'Hold must stay at the defended position');
    });
  }
}

for (const side of [-1,1]) {
  test(`equal projections choose the lowest unit ID (first guard at ${side*.7})`,()=>{
    const {context,archer,target,shields}=encounter([{x:side*.7,z:-3},{x:-side*.7,z:-3}]);
    context.game.units.reverse();
    assert.ok(shields[0].unit.id<shields[1].unit.id);
    assert.equal(shoot(context,archer,target.unit).victim,shields[0].unit);
  });
}

test('a shield intercepts a real arrow aimed at a soldier of its own squad',()=>{
  const {context,archer,target,shields}=encounter([{x:5,z:0,heading:Math.PI}],{sameSquad:true});
  assert.equal(shoot(context,archer,target.unit,{afterRelease(){
    Object.assign(shields[0].unit,{x:0,z:-3});
  }}).victim,shields[0].unit);
});

test('a missed arrow cannot hurt the aimed target or an intercepting shield',()=>{
  const {context,archer,target}=encounter([{x:0,z:-3},{x:0,z:-5}]);
  shoot(context,archer,target.unit,{miss:true});
});

for (const allied of [false,true]) {
  test(`an enemy shield cannot intercept for the target (${allied ? 'with' : 'without'} an allied shield)`,()=>{
    const {context,archer,target,shields}=encounter(allied ? [{x:0,z:-3}] : []);
    const enemy=single(context,1,0,-5,{role:'shieldbearer',level:3,formation:'free',x:10});
    enemy.unit.heading=Math.PI;
    assertNoOverlap(context.game);
    assert.equal(shoot(context,archer,target.unit).victim,allied ? shields[0].unit : target.unit);
  });
}

for (const [label,start,end,intercepts] of [
  ['steps into the corridor',{x:1.4,z:-3},{x:0,z:-3},true],
  ['leaves the corridor',{x:0,z:-3},{x:1.4,z:-3},false],
  ['turns to face the arrow',{x:0,z:-3,heading:0},{heading:Math.PI},true],
  ['turns away from the arrow',{x:0,z:-3,heading:Math.PI},{heading:0},false]
]) {
  test(`shield ${label} during the flight`,()=>{
    const {context,archer,target,shields:[guard]}=encounter([start]);
    const {victim}=shoot(context,archer,target.unit,{afterRelease(){
      // Controlled pose at the end of the flight, keeping the actual arrow and engine impact path.
      Object.assign(guard.unit,end);
      if (end.x!==undefined) Object.assign(guard.squad,{x:end.x,defendX:end.x});
    }});
    assert.equal(victim,intercepts ? guard.unit : target.unit);
  });
}

test('a moving shield enters the shot corridor on the impact step of a public rally',()=>{
  // The starting offset puts the crossing in the final 50 ms of this real shot.
  const {context,archer,target,shields:[guard]}=encounter([{x:1.25,z:-3}]);
  let release,previousX,impactX;
  const {victim}=shoot(context,archer,target.unit,{afterRelease(arrow){
    release=arrow;
    previousX=guard.unit.x;
    context.order(0,{action:'rally',squads:[guard.squad.id],x:-2.2,z:-10});
  },observe(){
    if (!release) return;
    if (context.game.arrows.includes(release)) previousX=guard.unit.x;
    else impactX=guard.unit.x;
  }});
  assert.ok(previousX>1.05 && impactX<=1.05,`Corridor crossing: ${previousX} -> ${impactX}`);
  assert.equal(victim,guard.unit);
});

test('a moving shield can intercept after crossing a spatial grid cell boundary in the impact step',()=>{
  const context=field(), {game,order}=context;
  const target=single(context,0,0,4.15,{type:'archer'});
  const guard=single(context,0,0,-4.02,{x:10,role:'shieldbearer',level:3,formation:'circle'});
  const dt=.15, damage=3;
  // Isolate an impact arriving in the step where the shield enters the search region.
  const arrow={id:++game.serial,team:1,target:target.unit.id,x:0,z:-7,
    toX:0,toZ:4.15,damage,end:game.time+dt};
  game.arrows.push(arrow);
  order(0,{action:'rally',squads:[guard.squad.id],x:0,z:10});
  const [targetHp,guardHp]=[target.unit.hp,guard.unit.hp];
  assert.ok(guard.unit.z<-4 && distance(guard.unit,target.unit)>8);
  engine.step(game,dt);
  assert.ok(guard.unit.z>-4 && distance(guard.unit,target.unit)<=8);
  assert.equal(target.unit.hp,targetHp);
  assert.ok(Math.abs(guard.unit.hp-(guardHp-damage*(1-engine.troopStats('soldier',3).resistance)))<1e-8);
  assert.ok(!game.arrows.includes(arrow));
});

for (const missing of ['heading','x','z']) {
  test(`incomplete impact data cannot provide shield cover (${missing})`,()=>{
    const {context,archer,target,shields:[guard]}=encounter([{x:0,z:-3}]);
    assert.equal(shoot(context,archer,target.unit,{afterRelease(arrow){
      if (missing==='heading') delete guard.unit.heading;
      else delete arrow[missing];
    }}).victim,target.unit);
  });
}

function mixedRanks(team,formation,blocked,linked) {
  const context=field(), {game,deploy,order,tick}=context;
  const circle=formation==='circle';
  const squad=deploy(team,{count:circle ? 36 : 7,formation,z:circle ? 32 : 33,
    level:3,role:circle ? undefined : 'shieldbearer'});
  tick(50);
  if (!circle && squad.slots.filter(([,z])=>z*(team ? -1 : 1)<0).length!==4) {
    order(team,{action:'resize',squad:squad.id,columns:4});
  }
  tick(220);
  const units=members(game,squad);
  const ranks=squad.slots.map((slot,i)=>({slot,unit:units[i],x:squad.x+slot[0],z:squad.z+slot[1]}));
  assert.ok(ranks.every(rank=>distance(rank,rank.unit)<tolerance));
  const [breach,ordinary,shield]=circle ? [ranks[0],ranks[21],ranks[35]] : [ranks[1],ranks[4],ranks[5]];
  // Keep the deployed rank geometry while controlling which members carry shields.
  for (const rank of ranks) rank.unit.role=rank===breach || rank===shield ? 'shieldbearer' : undefined;
  // Both reserves are in the next rank at the same angular/file offset.
  assert.ok(Math.abs(distance(ordinary,breach)-distance(shield,breach))<1e-8);
  if (blocked) shield.unit.stagger=10;
  const front=team ? 1 : -1;
  const slope=circle ? .35 : -.75;
  const rear=circle ? 5.22 : 2.4;
  const target=single(context,team,breach.x+slope*rear,breach.z-front*rear,{type:'archer',x:18});
  const advance=circle ? 3.5 : 4;
  const archer=single(context,1-team,breach.x-slope*advance,breach.z+front*advance,{type:'archer'});
  if (linked) order(team,{action:'link',squads:[squad.id,target.squad.id]});
  assertNoOverlap(game);
  const occupant=()=>squad.ids[squad.slots.findIndex(slot=>slot[0]===breach.slot[0] && slot[1]===breach.slot[1])];
  return {context,squad,ranks,breach,ordinary,shield,target,archer,occupant};
}

for (const team of [0,1]) for (const linked of [false,true]) for (const [formation,blocked] of [['shield-wall',false],['shield-wall',true],['circle',false]]) {
  test(`${formation} chooses ${blocked ? 'the available soldier' : 'the shield at equal distance'} (team ${team}, ${linked ? 'linked' : 'independent'})`,t=>{
    const {context,squad,breach,ordinary,shield,target,archer,occupant}=mixedRanks(team,formation,blocked,linked);
    const {game,tick}=context;
    const candidate=blocked ? ordinary : shield;
    const defended=position(squad);
    assert.equal(shoot(context,archer,target.unit).victim,breach.unit);
    let lostAt,arrivedAt,protectedAt;
    const observe=()=>{
      if (lostAt!==undefined && arrivedAt===undefined && occupant()===candidate.unit.id) {
        arrivedAt=game.time;
        assert.ok(distance(candidate.unit,breach)<tolerance,'A new occupant must reach the rank physically');
      }
    };
    const first=shoot(context,archer,target.unit,{afterRelease(arrow){
      while (game.time+context.dt+1e-8<arrow.end) tick();
      lostAt=game.time;
      breach.unit.hp=0;
    },observe});
    assert.equal(first.victim,target.unit,'A fresh breach must expose the archer to the arrow');
    assert.equal(occupant(),undefined);
    const impacts=[];
    for (let i=0;i<5 && (!arrivedAt || (!blocked && !protectedAt));i++) {
      const {victim,impactAt}=shoot(context,archer,target.unit,{observe});
      impacts.push([+(impactAt-lostAt).toFixed(2),victim===shield.unit ? 'shield' : 'target']);
      if (victim===shield.unit && protectedAt===undefined) protectedAt=impactAt;
      assert.ok(victim===target.unit || (!blocked && victim===shield.unit));
    }
    assert.ok(arrivedAt!==undefined,`Reserve failed to reach the vacancy, impacts=${JSON.stringify(impacts)}`);
    assert.equal(occupant(),candidate.unit.id);
    if (blocked) {
      assert.equal(shoot(context,archer,target.unit).victim,target.unit,'A soldier in a shield rank cannot intercept');
      assert.equal(protectedAt,undefined);
    } else {
      assert.ok(protectedAt!==undefined,'Real projectile coverage must return');
      assert.ok(protectedAt<arrivedAt,'The actual shield can intercept before its rank is assigned');
    }
    t.diagnostic(`Arrival +${(arrivedAt-lostAt).toFixed(2)} s; first intercepted impact ${protectedAt===undefined?'none':`+${(protectedAt-lostAt).toFixed(2)} s`}; impacts ${JSON.stringify(impacts)}`);
    assert.equal(squad.posture,'hold');
    assert.ok(distance(squad,defended)<tolerance,'The local relief must not move the defended position');
  });
}

for (const formation of ['shield-wall','circle']) test(`${formation} loses its protection with the last shield`,()=>{
  const context=field(), {game,deploy,place,tick}=context;
  const squad=deploy(0,{count:formation==='circle' ? 7 : 3,formation,role:'shieldbearer',level:3});
  const units=place(squad,0,0);
  const shield=units.reduce((front,unit)=>unit.z<front.z ? unit : front);
  for (const unit of units) if (unit!==shield) unit.role=undefined;
  const target=single(context,0,shield.x,shield.z+3,{type:'archer',x:18});
  const archer=single(context,1,shield.x,shield.z-6,{type:'archer'});
  assertNoOverlap(game);
  assert.equal(shoot(context,archer,target.unit).victim,shield);
  shield.hp=0;
  tick();
  assert.equal(squad.formation,formation==='shield-wall' ? 'free' : 'circle');
  assert.ok(!game.units.includes(shield));
  assert.equal(shoot(context,archer,target.unit).victim,target.unit);
  assert.equal(squad.formation,formation==='shield-wall' ? 'free' : 'circle');
});

for (const team of [0,1]) for (const formation of ['free','shield-wall','circle']) {
  test(`${formation} shields march by a field order, cover at the new post and march again (team ${team})`,()=>{
    const context=field(), {game,deploy,order,tick}=context;
    const front=team ? 1 : -1;
    const squad=deploy(team,{count:formation==='free' ? 1 : 7,formation,z:33,role:'shieldbearer',level:3});
    const stationed=()=>{
      assert.ok(members(game,squad).every(unit=>unit.order==='waiting'));
      assert.equal(squad.posture,'hold');
      assert.ok(!squad.reforming);
      assert.ok(distance(squad,{x:squad.defendX,z:squad.defendZ})<.12);
    };
    const arrivalTolerance=formation==='free' ? 3.5 : .12;
    order(team,{action:'rally',squads:[squad.id],x:0,z:-front*20});
    tick(40);
    assert.ok(Math.abs(squad.z)>20 && Math.abs(squad.z)<33);
    tick(320);
    stationed();
    assert.ok(distance(squad,{x:0,z:-front*20})<arrivalTolerance);
    const shield=members(game,squad).sort((a,b)=>(b.z-a.z)*front)[0];
    const target=single(context,team,shield.x,shield.z-front*3,{type:'archer',x:18});
    const archer=single(context,1-team,shield.x,shield.z+front*5,{type:'archer'});
    assertNoOverlap(game);
    const hit=shoot(context,archer,target.unit);
    assert.equal(hit.victim.squad,squad.id);
    assert.equal(hit.victim.role,'shieldbearer');
    assert.equal(squad.posture,'hold');
    archer.unit.hp=0;
    tick(1);
    order(team,{action:'rally',squads:[squad.id],x:10,z:-front*19});
    tick(400);
    stationed();
    assert.ok(distance(squad,{x:10,z:-front*19})<arrivalTolerance);
  });
}
