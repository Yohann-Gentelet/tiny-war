import test from 'node:test';
import assert from 'node:assert/strict';
import {create,deploy,linkSquads,previewFormationResize,previewStagedMove,rallySquads,reform,resizeSquad,snapshot,step,troops,turnSquad} from '../dist/game.js?v=horse-archer1';
import {hostOrders} from '../dist/duel-orders.js';
import {formationColumns,formationSlots,formations,rankStep,supportsFormation} from '../dist/formations.js';

function field(phased=false) {
  const game=create({phased});
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}
function place(game,type,count,z,formation='circle',team=0,x=0) {
  game.villages[team][type].stock.push(count);
  assert.ok(deploy(game,team,x,team ? -z : z,type,true,formation));
  return game.squads.at(-1);
}
const members=(game,squad)=>squad.ids.map(id=>game.units.find(unit=>unit.id===id));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function tick(game,count) {
  for (let i=0;i<count;i++) step(game,.05);
}
function closed(game,squad) {
  assert.ok(squad.cohesive && !squad.reforming);
  const angle=squad.angle??0;
  members(game,squad).forEach((unit,i)=>{
    const [x,z]=squad.slots[i];
    assert.ok(distance(unit,{x:squad.x+x*Math.cos(angle)+z*Math.sin(angle),
      z:squad.z+z*Math.cos(angle)-x*Math.sin(angle)})<.061);
    assert.ok(Math.cos(unit.heading-Math.atan2(unit.x-squad.x,unit.z-squad.z))>.99999);
  });
}

test('Circle uses uniform concentric rings, a clear center and the normal rank spacing',()=>{
  assert.equal(formations.circle.speed,1);
  assert.equal(formations.circle.rigid,true);
  for (const type of Object.keys(troops)) assert.equal(supportsFormation(type,'circle'),['soldier','archer'].includes(type));
  for (const team of [0,1]) for (let n=1;n<=100;n++) {
    const radius=team ? troops.archer.radius : troops.soldier.radius, pitch=rankStep(radius);
    const min=formationColumns('circle',n,0), max=formationColumns('circle',n,999);
    for (let width=min;width<=max;width++) {
      const slots=formationSlots('circle',n,radius,team,width);
      assert.equal(slots.length,n);
      const rings=new Map();
      for (const [i,[x,z]] of slots.entries()) {
        const d=Math.round(2*Math.hypot(x,z)/pitch);
        assert.ok(n===1 ? d===0 : d>=3 && d<=width);
        if (!rings.has(d)) rings.set(d,[]);
        rings.get(d).push(Math.atan2(x,z));
        for (let j=0;j<i;j++) {
          const [a,b]=slots[j];
          assert.ok((x-a)**2+(z-b)**2>=pitch**2-1e-8);
        }
      }
      for (const angles of rings.values()) {
        angles.sort((a,b)=>a-b);
        for (let i=1;i<angles.length;i++) assert.ok(Math.abs(angles[i]-angles[i-1]-2*Math.PI/angles.length)<1e-8);
      }
    }
  }
});

test('guest diameter preview matches staged positions and rejects invalid orders',()=>{
  const game=field(true), squad=place(game,'archer',18,36,'free',1);
  const host=hostOrders(1,0);
  const order=(id,action,fields)=>host(game,{id,action,squad:squad.id,round:0,phaseEndsAt:60,...fields});
  assert.ok(order(1,'reform',{formation:'circle'}).ok);
  closed(game,squad);
  const preview=previewFormationResize(snapshot(game,1),1,squad.id,-20,0);
  assert.ok(preview.changed && preview.ok);
  assert.equal(preview.rows,2);
  assert.equal(preview.diameter,preview.columns*rankStep(troops.archer.radius));
  assert.equal(order(2,'resize',{columns:1}).ok,false);
  assert.ok(order(3,'resize',{columns:preview.columns}).ok);
  assert.deepEqual(members(game,squad).map(({x,z})=>({x,z})),preview.positions);
  closed(game,squad);
  assert.ok(!snapshot(game,0).squads.length);
});

test('Circle keeps ranks and headings in motion, after turning, reforming and losing a member',()=>{
  const game=field(), squad=place(game,'soldier',36,39);
  const ids=[...squad.ids];
  closed(game,squad);
  assert.ok(rallySquads(game,0,[squad.id],8,20));
  tick(game,60);
  assert.ok(squad.z<38 && squad.z>20);
  closed(game,squad);
  tick(game,300);
  assert.deepEqual(squad.ids,ids);
  assert.ok(game.units.every(u=>u.order==='waiting'));
  assert.ok(turnSquad(game,0,squad.id,Math.PI/2).ok);
  tick(game,220);
  closed(game,squad);
  assert.ok(resizeSquad(game,0,squad.id,10).ok);
  tick(game,180);
  for (const formation of ['free','circle']) {
    assert.ok(reform(game,0,squad.id,formation).ok);
    tick(game,200);
  }
  closed(game,squad);
  game.units[0].hp=0;
  tick(game,200);
  assert.deepEqual(squad.slots,formationSlots('circle',35,troops.soldier.radius,0,10));
  closed(game,squad);
  assert.ok(rallySquads(game,0,[squad.id],8,35));
  tick(game,300);
  assert.ok(Math.abs(squad.z-35)<.1);
  closed(game,squad);
});

function circleOccupant(ring,rank) {
  const index=ring.slots.findIndex(([x,z])=>x===rank.slot[0] && z===rank.slot[1]);
  return ring.ids[index];
}

function circleRanks(game,ring) {
  const units=members(game,ring);
  return ring.slots.map((slot,i)=>({
    slot,unit:units[i],x:ring.x+slot[0],z:ring.z+slot[1]
  }));
}

function tickUnderFire(game,ring,unit) {
  game.arrows.push({target:unit.id,team:1-ring.team,end:game.time,damage:.01,toX:unit.x,toZ:unit.z});
  tick(game,1);
  assert.ok(ring.engaged);
}

function circleRanksStay(ring,ranks) {
  for (const rank of ranks) {
    assert.equal(circleOccupant(ring,rank),rank.unit.id);
    assert.ok(distance(rank.unit,rank)<=.061,'An unaffected ring place moved');
  }
}

function awaitCircleRelief(game,ring,breach,reserves,unaffected) {
  let openSteps=0;
  const anchor={x:ring.x,z:ring.z,angle:ring.angle};
  for (let i=0;i<100;i++) {
    const previous=reserves.map(({unit})=>({x:unit.x,z:unit.z}));
    tickUnderFire(game,ring,unaffected[0].unit);
    assert.ok(!ring.reforming,'The Circle must not rebuild while under fire');
    assert.deepEqual({x:ring.x,z:ring.z,angle:ring.angle},anchor);
    circleRanksStay(ring,unaffected);
    reserves.forEach(({unit},j)=>assert.ok(distance(unit,previous[j])<=troops.soldier.speed*.05+1e-6,
      'A reserve must walk to the breach'));
    assert.ok(reserves.filter(rank=>distance(rank.unit,rank)>.061).length<=1);
    const occupant=circleOccupant(ring,breach);
    if (occupant!==undefined) {
      const reserve=reserves.find(rank=>rank.unit.id===occupant);
      assert.ok(reserve,'A nearby inner reserve must replace the fallen guard');
      assert.ok(distance(reserve.unit,breach)<=.061);
      assert.equal(circleOccupant(ring,reserve),undefined);
      circleRanksStay(ring,reserves.filter(rank=>rank!==reserve));
      assert.ok(openSteps>1,'The outer place must stay vacant during the journey');
      return reserve;
    }
    openSteps++;
  }
  assert.fail('The available inner reserve did not reach the breach');
}

test('a Circle on Hold fills a casualty from its inner ring, then an adjacent sector, without moving the other guards',()=>{
  const game=field(), ring=place(game,'soldier',36,32);
  const ranks=circleRanks(game,ring);
  const [breach,firstReserve,nextReserve]=[ranks[1],ranks[21],ranks[22]];
  assert.ok(distance(breach,ring)>distance(firstReserve,ring));
  assert.ok(distance(breach,firstReserve)<distance(breach,nextReserve));
  const unchanged=ranks.filter(rank=>![breach,firstReserve,nextReserve].includes(rank));
  breach.unit.hp=0;
  awaitCircleRelief(game,ring,breach,[firstReserve],[...unchanged,nextReserve]);
  firstReserve.unit.hp=0;
  awaitCircleRelief(game,ring,breach,[nextReserve],unchanged);
  assert.equal(circleOccupant(ring,firstReserve),undefined);

  // When the fighting ends, the smaller Circle still rebuilds its regular rings.
  tick(game,300);
  assert.deepEqual(ring.slots,formationSlots('circle',34,troops.soldier.radius,0));
  closed(game,ring);
});

function compactCircle() {
  const game=field(), ring=place(game,'soldier',44,32);
  tick(game,50);
  assert.ok(resizeSquad(game,0,ring.id,7).ok);
  tick(game,400);
  closed(game,ring);
  return {game,ring,ranks:circleRanks(game,ring)};
}

test('a compact Circle relieves its outer and middle rings in sequence, starting with the next inner ring',()=>{
  const {game,ring,ranks}=compactCircle();
  const breach=ranks[0], reserves=[ranks[21],ranks[34]], deeper=ranks[35];
  assert.ok(distance(deeper,ring)<distance(reserves[0],ring));
  assert.equal(deeper.x,breach.x);
  assert.equal(ring.posture,'hold');
  breach.unit.hp=0;
  const first=awaitCircleRelief(game,ring,breach,reserves,ranks.filter(rank=>rank!==breach && !reserves.includes(rank)));
  const outerGuard={...breach,unit:first.unit};
  const unchanged=[outerGuard,...ranks.filter(rank=>![breach,first,deeper].includes(rank))];
  awaitCircleRelief(game,ring,first,[deeper],unchanged);
  const middleGuard={...first,unit:deeper.unit};
  for (let i=0;i<40;i++) {
    tickUnderFire(game,ring,outerGuard.unit);
    assert.ok(!ring.reforming);
    circleRanksStay(ring,[...unchanged,middleGuard]);
    assert.equal(circleOccupant(ring,deeper),undefined);
  }
});

test('one-sided volleys on a three-ring Circle draw on all 23 reserves before the outer ring stays open',()=>{
  const {game,ring,ranks}=compactCircle();
  const breach=ranks[0], guards=ranks.slice(1,21), middle=ranks.slice(21,35);
  const occupant=()=>game.units.find(unit=>unit.id===circleOccupant(ring,breach));
  const byId=new Map(ranks.map(r=>[r.unit.id,r]));
  const used=new Set();
  for (let loss=1;loss<=24;loss++) {
    const victim=occupant();
    game.arrows.push({target:victim.id,team:1,end:game.time,damage:1000,toX:victim.x,toZ:victim.z});
    tickUnderFire(game,ring,guards[0].unit);
    assert.equal(occupant(),undefined);
    for (let i=0;i<200 && !occupant();i++) tickUnderFire(game,ring,guards[0].unit);
    if (loss===24) {
      assert.equal(occupant(),undefined);
      assert.equal(used.size,23);
      break;
    }
    const reserve=occupant();
    assert.ok(reserve,'Outer place still empty after loss '+loss);
    assert.ok(distance(reserve,breach)<=.061);
    assert.ok(distance(byId.get(reserve.id),ring)<distance(breach,ring));
    used.add(reserve.id);
    // Let the next ring replenish the one that supplied this replacement.
    for (let i=0;i<100;i++) tickUnderFire(game,ring,guards[0].unit);
    circleRanksStay(ring,guards);
    assert.equal(middle.filter(r=>circleOccupant(ring,r)!==undefined).length,Math.min(14,23-loss));
  }
  circleRanksStay(ring,guards);
});

for (const width of [1,5]) test('successive volleys leave room for both rings to move across '+width+' outer gaps',()=>{
  const {game,ring,ranks}=compactCircle();
  const sector=ranks.slice(0,width), guards=ranks.slice(width,21);
  for (let wave=0;wave<4;wave++) {
    for (const rank of sector) {
      const target=circleOccupant(ring,rank);
      game.arrows.push({target,team:1,end:game.time,damage:1000,toX:rank.x,toZ:rank.z});
    }
    // Fire again as soon as the front is occupied, while reserves from
    // the innermost ring may still be advancing into the middle ring.
    for (let i=0;i<200;i++) {
      tickUnderFire(game,ring,guards[0].unit);
      if (sector.every(rank=>circleOccupant(ring,rank)!==undefined)) break;
    }
    circleRanksStay(ring,guards);
    for (const rank of sector) {
      const guard=game.units.find(unit=>unit.id===circleOccupant(ring,rank));
      assert.ok(guard && distance(guard,rank)<=.061,'A transfer blocked the next wave of relief');
    }
  }
});

for (const team of [0,1]) test('the last opposite reserve follows its ring around the protected center, team '+team,()=>{
  const game=field(), ring=place(game,'soldier',36,32,'circle',team);
  const ranks=circleRanks(game,ring), breach=ranks[0], reserve=ranks[28];
  const [archer]=members(game,place(game,'archer',1,32,'free',team));
  const radius=distance(reserve,ring);
  assert.ok((breach.z-ring.z)*(reserve.z-ring.z)<0);
  for (const r of ranks.slice(21)) if (r!==reserve) r.unit.hp=0;
  breach.unit.hp=0;
  let travel=0;
  for (let i=0;i<200 && circleOccupant(ring,breach)!==reserve.unit.id;i++) {
    const before={x:reserve.unit.x,z:reserve.unit.z};
    tickUnderFire(game,ring,ranks[5].unit);
    const delta=distance(before,reserve.unit);
    assert.ok(delta<=troops.soldier.speed*.05+1e-6);
    travel+=delta;
    assert.ok(distance(reserve.unit,ring)>=radius-.061,'The replacement cut across the center');
    assert.ok(distance(archer,ring)<.001);
    if (distance(reserve.unit,breach)>.061) assert.equal(circleOccupant(ring,breach),undefined);
  }
  assert.equal(circleOccupant(ring,breach),reserve.unit.id);
  assert.ok(travel>2*radius);
  circleRanksStay(ring,ranks.slice(1,21));
});

test('a tightly staggered Circle makes room within rank tolerance without pushing the front',()=>{
  const game=field(), ring=place(game,'soldier',30,32);
  tick(game,50);
  assert.ok(resizeSquad(game,0,ring.id,6).ok);
  tick(game,400);
  closed(game,ring);
  const ranks=circleRanks(game,ring), breach=ranks[0], guards=ranks.slice(1,18);
  const diameter=2*troops.soldier.radius;
  assert.ok(distance(ranks[1],ranks.at(-1))<2*diameter);
  breach.unit.hp=0;
  let shifted=false;
  for (let i=0;i<60;i++) {
    tickUnderFire(game,ring,guards[3].unit);
    for (const guard of guards) assert.ok(distance(guard.unit,guard)<.001);
    const reserves=ranks.slice(18);
    assert.ok(reserves.filter(r=>distance(r.unit,r)>.060001).length<=1);
    if (reserves.some(r=>distance(r.unit,r)>.01 && distance(r.unit,r)<=.060001)) shifted=true;
    for (const [j,u] of game.units.entries()) for (let k=0;k<j;k++) {
      assert.ok(distance(u,game.units[k])>=diameter-1e-6);
    }
  }
  assert.ok(shifted);
  assert.ok(circleOccupant(ring,breach)!==undefined);
  assert.ok(ranks.slice(18).every(r=>distance(r.unit,r)<.01 || distance(r.unit,breach)<=.061));
});

test('a distant reserve recalled mid-arc returns around the center without filling the outer gap',()=>{
  const game=field(), ring=place(game,'soldier',36,32);
  const ranks=circleRanks(game,ring), breach=ranks[0], reserve=ranks[28];
  for (const r of ranks.slice(21)) if (r!==reserve) r.unit.hp=0;
  breach.unit.hp=0;
  for (let i=0;i<50;i++) tickUnderFire(game,ring,ranks[5].unit);
  assert.ok(distance(reserve,reserve.unit)>2);
  const orders=hostOrders(0,1);
  assert.ok(orders(game,{id:1,round:1,action:'posture',squads:[ring.id],posture:'engage'}).ok);
  for (let i=0;i<100;i++) {
    tickUnderFire(game,ring,ranks[5].unit);
    assert.ok(distance(reserve.unit,ring)>=distance(reserve,ring)-.061);
    assert.equal(circleOccupant(ring,breach),undefined);
  }
  circleRanksStay(ring,[...ranks.slice(1,21),reserve]);
});

test('a depleted Circle keeps distinct sectors when switching back to Hold under fire',()=>{
  const game=field(), ring=place(game,'soldier',36,32);
  const ranks=circleRanks(game,ring), orders=hostOrders(0,1);
  const choose=(id,posture)=>assert.ok(orders(game,{id,round:1,action:'posture',squads:[ring.id],posture}).ok);
  choose(1,'engage');
  ranks[0].unit.hp=0;
  tickUnderFire(game,ring,ranks[5].unit);
  choose(2,'hold');
  // With 20 survivors on a 21-place ring, rounding by survivor count would
  // give places 10 and 11 the same index, leaving one without a reserve.
  ranks[10].unit.hp=0;
  awaitCircleRelief(game,ring,ranks[10],[ranks[28]],ranks.filter((_,i)=>![0,10,28].includes(i)));
});

test('a blocked outer Circle place stays vacant until an inner guard can physically arrive',()=>{
  const game=field(), ring=place(game,'soldier',36,32);
  const ranks=circleRanks(game,ring), breach=ranks[1], reserve=ranks[21];
  const unchanged=ranks.filter(rank=>rank!==breach && rank!==reserve);
  breach.unit.hp=0;
  tickUnderFire(game,ring,unchanged[0].unit);
  game.barricades.push({id:++game.serial,team:0,x:breach.x,z:breach.z,halfWidth:.15,halfDepth:.15,hp:100});
  for (let i=0;i<80;i++) {
    tickUnderFire(game,ring,unchanged[0].unit);
    assert.equal(circleOccupant(ring,breach),undefined);
    assert.ok(distance(reserve.unit,breach)>.061);
    circleRanksStay(ring,unchanged);
  }
  game.barricades=[];
  awaitCircleRelief(game,ring,breach,[reserve],unchanged);
});

function checkShieldCoverage(game,ring) {
  const units=members(game,ring), rings=new Map();
  let remaining=units.filter(u=>u.role==='shieldbearer').length;
  for (const [i,[x,z]] of ring.slots.entries()) {
    const radius=Math.round(Math.hypot(x,z)*100);
    if (!rings.has(radius)) rings.set(radius,[]);
    rings.get(radius).push({angle:Math.atan2(x,z),unit:units[i]});
  }
  for (const radius of [...rings.keys()].sort((a,b)=>b-a)) {
    const slots=rings.get(radius).sort((a,b)=>a.angle-b.angle);
    const indices=slots.flatMap(({unit},i)=>unit.role==='shieldbearer' ? [i] : []);
    assert.equal(indices.length,Math.min(remaining,slots.length));
    remaining-=indices.length;
    if (!indices.length) continue;
    const gaps=indices.map((index,i)=>(indices[i+1]??indices[0]+slots.length)-index);
    assert.ok(Math.max(...gaps)-Math.min(...gaps)<=1,`Uneven shield spacing: ${gaps}`);
  }
  assert.equal(remaining,0);
}

test('a guest merges mixed infantry and resizes Circle across three rings during preparation',()=>{
  const game=field(true), team=1, host=hostOrders(team,0);
  const infantry=place(game,'soldier',6,36,'circle',team,-15);
  game.villages[team].soldier.specialization='shieldbearer';
  const shields=place(game,'soldier',54,36,'circle',team,12);
  const order=(id,action,fields)=>host(game,{id,action,round:0,phaseEndsAt:60,...fields});
  const merge=order(1,'merge',{squads:[infantry.id,shields.id]});
  assert.ok(merge.ok,merge.reason);
  const ring=game.squads.find(s=>s.id===merge.squadId);
  const preview=previewFormationResize(snapshot(game,team),team,ring.id,-100,0);
  assert.ok(preview.ok && preview.rows===3);
  assert.ok(order(2,'resize',{squad:ring.id,columns:preview.columns}).ok);
  assert.deepEqual(members(game,ring).map(({x,z})=>({x,z})),preview.positions);
  closed(game,ring);
  checkShieldCoverage(game,ring);
});

for (const shields of [7,24]) {
  test(`Circle spreads ${shields} shields from the outside inward through changes of rank`,()=>{
    const game=field(), ring=place(game,'soldier',36,36,'free');
    for (const unit of members(game,ring).slice(0,shields)) unit.role='shieldbearer';
    tick(game,60);
    assert.ok(reform(game,0,ring.id,'circle').ok);
    tick(game,400);
    closed(game,ring);
    checkShieldCoverage(game,ring);
    assert.ok(resizeSquad(game,0,ring.id,7).ok);
    tick(game,400);
    closed(game,ring);
    checkShieldCoverage(game,ring);
    assert.ok(turnSquad(game,0,ring.id,Math.PI/2).ok);
    tick(game,350);
    closed(game,ring);
    checkShieldCoverage(game,ring);
    assert.ok(rallySquads(game,0,[ring.id],8,15));
    for (let i=0;i<400;i++) {
      step(game,.05);
      if (i%10===0) checkShieldCoverage(game,ring);
    }
    assert.ok(distance(ring,{x:8,z:15})<.12);
    closed(game,ring);
    members(game,ring).find(u=>u.role==='shieldbearer').hp=0;
    tick(game,400);
    closed(game,ring);
    checkShieldCoverage(game,ring);
  });
}

test('a blocked diameter leaves the original circle intact',()=>{
  const game=field(), ring=place(game,'soldier',18,32);
  tick(game,50);
  const preview=previewFormationResize(game,0,ring.id,4,0);
  assert.ok(preview.changed && preview.ok);
  game.barricades.push({id:++game.serial,team:0,...preview.positions[0],halfWidth:.3,halfDepth:.3,hp:100});
  assert.equal(previewFormationResize(game,0,ring.id,4,0).ok,false);
  assert.equal(resizeSquad(game,0,ring.id,preview.columns).ok,false);
  closed(game,ring);
  game.barricades=[];
  assert.ok(resizeSquad(game,0,ring.id,preview.columns).ok);
  tick(game,120);
  closed(game,ring);
});

test('a guest moves the staged Circle and its occupants as one footprint',()=>{
  const game=field(true), team=1;
  const center=place(game,'archer',4,36,'free',team);
  const ring=place(game,'soldier',18,36,'circle',team);
  const outside=place(game,'archer',2,36,'free',team,-15);
  const host=hostOrders(team,0);
  const order={id:1,round:0,phaseEndsAt:60,action:'stage-move',squads:[ring.id],dx:8,dz:0};
  const preview=previewStagedMove(snapshot(game,team),team,order.squads,8,0);
  assert.equal(preview.length,22);
  assert.ok(host(game,order).ok);
  assert.equal(center.x,8);
  assert.equal(outside.x,-15);
  assert.deepEqual([ring,center].flatMap(squad=>members(game,squad).map(({x,z,type})=>({x,z,type}))),preview);
  assert.equal(host(game,{...order,id:2,dz:100}).ok,false);
  assert.equal(center.z,ring.z);
});

for (const [formation,count,mode] of [['free',10,'alone'],['loose',10,'alone'],['line',4,'alone'],
  ['free',10,'linked'],['free',10,'selected']]) {
  test(`Circle carries ${formation} archers through turns and stops (${mode})`,()=>{
    const game=field(), ring=place(game,'soldier',18,32), allies=place(game,'archer',count,47,formation);
    assert.ok(rallySquads(game,0,[allies.id],0,32));
    tick(game,500);
    const protectedUnits=members(game,allies);
    const offsets=protectedUnits.map(u=>({x:u.x-ring.x,z:u.z-ring.z}));
    if (mode==='linked') assert.ok(linkSquads(game,0,[ring.id,allies.id]));
    const selection=mode==='selected' ? [ring.id,allies.id] : [ring.id];
    for (const [x,z] of [[10,17],[-12,20]]) {
      assert.ok(rallySquads(game,0,selection,x,z));
      for (let i=0;i<350;i++) {
        const previous={x:ring.x,z:ring.z};
        step(game,.05);
        assert.ok(distance(ring,previous)<=troops.archer.speed*.05+1e-7);
        protectedUnits.forEach((unit,j)=>{
          assert.ok(distance({x:unit.x-ring.x,z:unit.z-ring.z},offsets[j])<.01);
        });
        if (i%10===0) closed(game,ring);
      }
      assert.ok(distance(ring,{x,z})<.12);
      assert.ok(protectedUnits.every(u=>u.order==='waiting'));
    }
    if (mode==='alone') {
      assert.equal(allies.moveGroup,undefined);
      assert.ok(rallySquads(game,0,[allies.id],-12,36));
      tick(game,500);
      assert.ok(protectedUnits.every(u=>distance(u,ring)>8));
      closed(game,ring);
    }
  });
}

test('a moving Circle keeps two offset squads together through an allied detour and a new order',()=>{
  const game=field();
  const left=place(game,'archer',2,38,'free',0,-1.3);
  const ring=place(game,'soldier',18,38);
  const right=place(game,'soldier',2,38,'line',0,1.3);
  const outside=place(game,'soldier',8,23,'block');
  const occupants=[...members(game,left),...members(game,right)];
  const offsets=occupants.map(u=>({x:u.x-ring.x,z:u.z-ring.z}));
  let lateral=0;
  for (const [x,z] of [[0,7],[12,7]]) {
    assert.ok(rallySquads(game,0,[ring.id],x,z));
    for (let i=0;i<800;i++) {
      step(game,.05);
      if (!x) lateral=Math.max(lateral,Math.abs(ring.x));
      occupants.forEach((unit,j)=>assert.ok(distance({x:unit.x-ring.x,z:unit.z-ring.z},offsets[j])<.01));
    }
    assert.ok(distance(ring,{x,z})<.12);
    closed(game,ring);
  }
  assert.ok(lateral>2);
  assert.ok(occupants.every(u=>u.hold));
  assert.ok(distance(outside,{x:0,z:23})<.01);
});

test('an independent exit order during the march releases the occupants and the Circle resumes',()=>{
  const game=field(), ring=place(game,'soldier',18,32), allies=place(game,'archer',4,47,'line');
  assert.ok(rallySquads(game,0,[allies.id],0,32));
  tick(game,500);
  assert.ok(rallySquads(game,0,[ring.id],0,7));
  tick(game,50);
  assert.ok(ring.z<30 && distance(ring,allies)<.1);
  assert.ok(rallySquads(game,0,[allies.id],0,47));
  tick(game,700);
  assert.ok(distance(ring,{x:0,z:7})<.12);
  assert.ok(distance(allies,{x:0,z:47})<.12);
  assert.ok(game.units.every(u=>u.order==='waiting'));
  closed(game,ring);
});

test('a mounted occupant catches up after pivoting without leaving the Circle',()=>{
  const game=field(), ring=place(game,'soldier',18,32), riders=place(game,'cavalry',1,32,'free');
  const [unit]=members(game,riders);
  for (const x of [12,-12]) {
    assert.ok(rallySquads(game,0,[ring.id],x,32));
    for (let i=0;i<400;i++) {
      step(game,.05);
      assert.ok(distance(unit,ring)<1.5);
    }
    assert.ok(distance(ring,{x,z:32})<.12 && distance(unit,ring)<.06);
    closed(game,ring);
  }
});

test('incoming hits interrupt an opening and the original ranks close under fire',()=>{
  const game=field(), ring=place(game,'soldier',18,32), allies=place(game,'archer',10,47,'free');
  const originalIds=[...ring.ids], originalSlots=ring.slots.map(slot=>[...slot]);
  assert.ok(rallySquads(game,0,[allies.id],0,32));
  tick(game,110);
  assert.ok(members(game,ring).some(u=>distance(u,ring)>4));
  const target=members(game,ring)[0];
  for (let i=0;i<45;i++) {
    game.arrows.push({target:target.id,team:1,end:game.time,damage:.1,toX:target.x,toZ:target.z});
    tick(game,1);
    assert.ok(ring.engaged);
    assert.deepEqual(ring.ids,originalIds);
    assert.deepEqual(ring.slots,originalSlots);
  }
  assert.ok(members(game,ring).every(u=>Math.abs(distance(u,ring)-3*rankStep(troops.soldier.radius))<.06));
});

test('the arc closes if the allied order changes or the protected space fills up',()=>{
  for (const cancel of [true,false]) {
    const game=field(), ring=place(game,'soldier',18,32), allies=place(game,'archer',20,47,'free');
    assert.ok(rallySquads(game,0,[allies.id],0,32));
    tick(game,120);
    assert.ok(members(game,ring).some(u=>distance(u,ring)>4));
    if (cancel) assert.ok(rallySquads(game,0,[allies.id],0,47));
    tick(game,480);
    closed(game,ring);
  }
});

for (const [count,formation,size] of [[18,'free',10],[36,'free',10],[18,'loose',10],[18,'line',4]]) {
  test(`${count} guards open locally for ${formation} archers and close after entry and exit`,()=>{
    const game=field(), ring=place(game,'soldier',count,32), allies=place(game,'archer',size,47,formation);
    const guards=members(game,ring), archers=members(game,allies);
    const initial=guards.map(({x,z})=>({x,z}));
    const inner=Math.min(...guards.map(u=>distance(u,ring)));
    for (const z of [32,47]) {
      assert.ok(rallySquads(game,0,[allies.id],0,z));
      let moved=0;
      for (let i=0;i<500;i++) {
        step(game,.05);
        moved=Math.max(moved,guards.filter((u,j)=>distance(u,initial[j])>.25).length);
      }
      assert.ok(moved>0 && moved<=count/2);
      closed(game,ring);
      assert.ok(archers.every(u=>u.order==='waiting' && (z===32 ? distance(u,ring)<inner : distance(u,ring)>8)));
    }
  });
}
