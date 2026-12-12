import assert from 'node:assert/strict';
import test from 'node:test';
import {ARCHER_ELEVATION, archer, archerReach, castleZ, concealed, create, elevationRangeBonus, groundHeight, lineOfSight, snapshot, step} from '../dist/game.js';
import {elevationPace, movementBounds, movementMargin, onBattlefield} from '../dist/terrain.js';

const MAP_SEED=7;
const directions=Array.from({length:16},(_,index)=>index*Math.PI/8);

function quiet(options) {
  const game=create(options);
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}

function addUnit(game,{type,team,x,z,hold=true}) {
  const unit={id:++game.serial,type,level:1,team,x,z,hp:type==='archer' ? archer.hp : 60,hit:0,
    heading:team ? 0 : Math.PI,hold,destination:'castle'};
  game.units.push(unit);
  return unit;
}

// Finds a passable shooter and target pair on the generated relief, away from both castles, where
// `accept(distance,bonus)` holds for the elevation bonus of the shooter over the target.
function findPair(game,accept) {
  const {halfWidth,halfDepth}=movementBounds(game.map);
  const castles=[castleZ(game,0),castleZ(game,1)];
  const open=point=>onBattlefield(game.map,point.x,point.z,movementMargin(game.map,4))
    && castles.every(z=>Math.hypot(point.x,point.z-z)>30) && elevationPace(game.map,point,point,1)>0;
  for (let x=-halfWidth;x<halfWidth;x+=4) for (let z=-halfDepth;z<halfDepth;z+=4) {
    const from={x,z};
    if (!open(from)) continue;
    for (const angle of directions) for (let distance=4;distance<=24;distance+=.5) {
      const to={x:x+Math.sin(angle)*distance,z:z+Math.cos(angle)*distance};
      // Fog of war lets troops target only enemies their team sees, so both ends need a clear view.
      const inView=lineOfSight(game.map,from,to) && lineOfSight(game.map,to,from)
        && !concealed(game,from) && !concealed(game,to);
      if (open(to) && inView && accept(distance,elevationRangeBonus(game,from,to))) return {from,to,distance};
    }
  }
  assert.fail('no matching terrain pair');
}

function firesOnFirstTick(game,from,to,hold) {
  const shooter=addUnit(game,{type:'archer',team:0,...from,hold});
  addUnit(game,{type:'soldier',team:1,...to});
  step(game,.05);
  return {fired:game.arrows.some(arrow=>arrow.team===0),shooter};
}

test('the classic field has no elevation bonus and keeps the flat archer ranges', () => {
  const game=quiet();
  assert.equal(game.map,undefined);
  assert.equal(groundHeight(game,{x:10,z:30}),0);
  assert.equal(elevationRangeBonus(game,{x:0,z:30},{x:0,z:-30}),0);
  assert.equal(archerReach(game,{x:0,z:30},{x:0,z:15}),archer.range);
  assert.equal(archerReach(game,{x:0,z:30,hold:true},{x:0,z:15}),archer.holdRange);
  // A holding archer still cannot reach past its flat hold range.
  assert.equal(firesOnFirstTick(game,{x:0,z:30},{x:0,z:30-archer.holdRange-.5},true).fired,false);
  const near=quiet();
  assert.equal(firesOnFirstTick(near,{x:0,z:30},{x:0,z:30-archer.holdRange+.5},true).fired,true);
});

test('the bonus follows the height difference, bounded on both sides', () => {
  const game=quiet({mapSeed:MAP_SEED});
  const {tilesPerHeight,maxDrop,maxClimb}=ARCHER_ELEVATION;
  const {from,to}=findPair(game,(distance,bonus)=>bonus>=tilesPerHeight*maxDrop-1e-9);
  const drop=groundHeight(game,from)-groundHeight(game,to);
  assert.ok(drop>=maxDrop);
  assert.equal(elevationRangeBonus(game,from,to),tilesPerHeight*maxDrop);
  assert.equal(elevationRangeBonus(game,to,from),-tilesPerHeight*maxClimb);
  // A single terrace step of about five height units is worth about three tiles.
  const terrace=findPair(game,(distance,bonus)=>bonus>2.5 && bonus<3.5);
  const step=groundHeight(game,terrace.from)-groundHeight(game,terrace.to);
  assert.ok(step>4 && step<6,`terrace height ${step}`);
});

test('a holding archer on high ground reaches a lower target beyond its flat hold range', () => {
  const game=quiet({mapSeed:MAP_SEED});
  const {from,to,distance}=findPair(game,(distance,bonus)=>distance>archer.holdRange+.5 && distance<archer.holdRange+bonus-.5);
  assert.ok(archerReach(game,{...from,hold:true},to)>distance);
  assert.equal(firesOnFirstTick(game,from,to,true).fired,true);
  // The same archer at the foot of the slope cannot answer from that distance.
  const below=quiet({mapSeed:MAP_SEED});
  assert.ok(archerReach(below,{...to,hold:true},from)<distance);
  const {fired}=firesOnFirstTick(below,to,from,true);
  assert.equal(fired,false);
});

test('a holding archer shooting uphill falls short of its flat hold range', () => {
  const game=quiet({mapSeed:MAP_SEED});
  const {from,to,distance}=findPair(game,(distance,bonus)=>bonus<-1 && distance<archer.holdRange-.5 && distance>archer.holdRange+bonus+.5);
  assert.ok(archerReach(game,{...from,hold:true},to)<distance);
  assert.equal(firesOnFirstTick(game,from,to,true).fired,false);
});

test('an advancing archer stops and shoots downhill from further than its flat range', () => {
  const game=quiet({mapSeed:MAP_SEED});
  const {from,to,distance}=findPair(game,(distance,bonus)=>distance>archer.range+.5 && distance<archer.range+bonus-.5);
  const gain=archerReach(game,from,to)-archer.range;
  assert.ok(gain>.5 && Math.abs(gain-(archerReach(game,{...from,hold:true},to)-archer.holdRange))<1e-9);
  const {fired,shooter}=firesOnFirstTick(game,from,to,false);
  assert.equal(fired,true);
  assert.ok(Math.hypot(shooter.x-from.x,shooter.z-from.z)<1e-9,'the archer holds its ground while shooting');
  // An advancing archer below the same slope must walk closer first.
  const below=quiet({mapSeed:MAP_SEED});
  const climb=firesOnFirstTick(below,to,from,false);
  assert.equal(climb.fired,false);
});

test('elevation shifts the accuracy falloff by the same bonus', () => {
  const random=Math.random;
  Math.random=()=>0;
  try {
    // On the flat field a shot beyond five tiles can miss.
    const flat=quiet();
    firesOnFirstTick(flat,{x:0,z:30},{x:0,z:23},true);
    assert.equal(flat.arrows[0].missed,true);
    const game=quiet({mapSeed:MAP_SEED});
    const {from,to}=findPair(game,(distance,bonus)=>distance>6 && distance<5+bonus-.25);
    firesOnFirstTick(game,from,to,true);
    assert.equal(game.arrows[0].missed,false);
  } finally {
    Math.random=random;
  }
});

test('snapshots carry no elevation state and guests compute the same reach', () => {
  // The same exchange on the classic field publishes the same fields, apart from the map itself.
  const flat=quiet();
  firesOnFirstTick(flat,{x:0,z:30},{x:0,z:22},true);
  const flatView=JSON.parse(JSON.stringify(snapshot(flat)));
  const game=quiet({mapSeed:MAP_SEED});
  const {from,to}=findPair(game,(distance,bonus)=>bonus>2 && distance<archer.holdRange);
  firesOnFirstTick(game,from,to,true);
  const view=JSON.parse(JSON.stringify(snapshot(game)));
  assert.deepEqual(Object.keys(view).filter(key=>key!=='map').sort(),Object.keys(flatView).sort());
  // Fog of war adds its own attack-reveal timer on generated maps; nothing else may differ.
  const fields=unit=>Object.keys(unit).filter(key=>key!=='revealedUntil').sort();
  assert.deepEqual(fields(view.units[0]),fields(flatView.units[0]));
  assert.deepEqual(Object.keys(view.arrows[0]).sort(),Object.keys(flatView.arrows[0]).sort());
  assert.equal(archerReach(view,view.units[0],to),archerReach(game,game.units[0],to));
  assert.ok(archerReach(view,view.units[0],to)>archer.holdRange+2);
});
