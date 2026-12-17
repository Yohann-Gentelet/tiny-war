import test from 'node:test';
import assert from 'node:assert/strict';
import {create,deploy,mergeSelectedSquads,previewFormationResize,rallySquads,reform,resizeSquad,
  snapshot,step,troops,turnSquad} from '../dist/game.js?v=horse-archer1';
import {hostOrders} from '../dist/duel-orders.js';
import {formationColumns,formationSlots,rankStep,supportsFormation} from '../dist/formations.js';

const {radius}=troops.cavalry, pitch=rankStep(radius);
const pattern=(n,team=0,width)=>formationSlots('skein',n,radius,team,width);
function field() {
  const game=create();
  game.units=[];
  game.nextWaveAt=Infinity;
  return game;
}
function riders(game,n=14,team=0,x=0,z=38) {
  const house=game.villages[team].cavalry;
  house.level=1;
  house.stock.push(n);
  assert.ok(deploy(game,team,x,team ? -z : z,'cavalry',true,'skein'));
  return game.squads.at(-1);
}
function tick(game,n=60) {
  for (let i=0;i<n;i++) step(game,.05);
}

test('Skein fits one to a hundred riders, mirrored, centered and clear at each width',()=>{
  for (const type of Object.keys(troops)) {
    assert.equal(supportsFormation(type,'skein'),type==='cavalry' || type==='horseArcher');
  }
  assert.deepEqual(pattern(2),[[0,-pitch/2],[0,pitch/2]]);
  assert.deepEqual(pattern(5).map(([x])=>x),[0,-.8,.8,-1.6,1.6]);
  for (let n=1;n<=100;n++) {
    const min=formationColumns('skein',n,0), max=formationColumns('skein',n,101);
    assert.equal(min,n<3 ? 1 : 3);
    assert.equal(max,n%2 ? n : n-1);
    for (let width=min;width<=max;width+=2) {
      const slots=pattern(n,0,width), mirrored=pattern(n,1,width);
      assert.equal(slots.length,n);
      assert.ok(Math.abs(slots.reduce((sum,[,z])=>sum+z,0))<1e-8);
      for (const [i,[x,z]] of slots.entries()) {
        assert.deepEqual(mirrored[i],[x,-z||0]);
        assert.ok(!i || z>slots[0][1]);
        assert.ok(slots.some(([a,b])=>a===-x && b===z));
        for (let j=0;j<i;j++) {
          const [a,b]=slots[j];
          assert.ok((x-a)**2+(z-b)**2>=pitch**2-1e-8);
        }
      }
    }
  }
});

test('staged changes match the preview, including a width leaving two spare riders',()=>{
  const game=create({phased:true}), squad=riders(game,9,1);
  const view=snapshot(game,1);
  const preview=previewFormationResize(view,1,squad.id,pitch,0);
  assert.ok(preview.changed && preview.ok);
  assert.equal(preview.columns,9);
  assert.ok(resizeSquad(game,1,squad.id,preview.columns).ok);
  assert.deepEqual(squad.ids.map(id=>{
    const {x,z}=game.units.find(unit=>unit.id===id);
    return {x,z};
  }),preview.positions);
  assert.ok(squad.cohesive && !squad.reforming);
  assert.ok(!snapshot(game,0).squads.some(other=>other.id===squad.id));
});

test('Skein marches, rests, pivots by 90 and 180 degrees and accepts another rally',()=>{
  const game=field(), squad=riders(game), ids=[...squad.ids];
  assert.ok(rallySquads(game,0,[squad.id],0,15));
  tick(game);
  assert.ok(squad.z<35 && squad.z>15);
  tick(game,360);
  assert.deepEqual(squad.ids,ids);
  assert.ok(game.units.every(u=>u.order==='waiting'));
  for (const heading of [Math.PI/2,-Math.PI/2]) {
    assert.ok(turnSquad(game,0,squad.id,heading).ok);
    tick(game,500);
    assert.ok(!squad.reforming && squad.cohesive);
    const rest=game.units.map(u=>[u.x,u.z,u.heading]);
    assert.ok(rest.every(([,,h])=>Math.cos(h-heading)>.999));
    tick(game,20);
    assert.deepEqual(game.units.map(u=>[u.x,u.z,u.heading]),rest);
  }
  assert.ok(rallySquads(game,0,[squad.id],-14,15));
  tick(game,400);
  assert.ok(Math.abs(squad.x+14)<.1 && squad.cohesive);
});

test('guest resize preview, validation, remembered width and transitions',()=>{
  const game=field(), squad=riders(game,14,1);
  tick(game);
  const view=snapshot(game,1), id=squad.id;
  const preview=previewFormationResize(view,1,id,-pitch,0);
  assert.deepEqual(preview,previewFormationResize(view,1,id,0,-pitch));
  assert.ok(preview.ok && preview.changed);
  assert.equal(preview.columns,7);
  assert.equal(preview.rows,6);
  const {x,z}=preview.positions[0];
  game.barricades.push({id:++game.serial,team:1,x,z,halfWidth:.3,halfDepth:.3,hp:100});
  assert.equal(previewFormationResize(game,1,id,-pitch,0).ok,false);
  assert.equal(resizeSquad(game,1,id,7).ok,false);
  game.barricades=[];
  assert.equal(resizeSquad(game,1,id,6).ok,false);
  const receive=hostOrders(1,1), order={action:'resize',squad:id,columns:7,round:1,id:1};
  const reply=receive(game,order);
  assert.ok(reply.ok);
  assert.equal(receive(game,order),reply);
  tick(game,300);
  assert.deepEqual(squad.slots,pattern(14,1,7));
  for (const formation of ['free','skein','line','skein','column','skein']) {
    assert.ok(reform(game,1,id,formation).ok,formation);
    tick(game,400);
    assert.equal(squad.reforming,false,formation);
    if (formation==='skein') assert.deepEqual(squad.slots,pattern(14,1,7));
  }
});

test('Skein crosses a friendly squad and turns its point around on a return rally',()=>{
  const game=field(), squad=riders(game,8,0,0,47);
  game.villages[0].soldier.stock.push(20);
  assert.ok(deploy(game,0,0,32,'soldier',true,'free'));
  for (const z of [12,47]) {
    assert.ok(rallySquads(game,0,[squad.id],0,z));
    tick(game,750);
    assert.ok(Math.abs(squad.z-z)<.12 && squad.cohesive);
    const tip=game.units.find(u=>u.id===squad.ids[0]);
    assert.ok(z===12 ? tip.z<squad.z : tip.z>squad.z);
    assert.ok(game.units.filter(u=>u.squad===squad.id).every(u=>u.order==='waiting'));
  }
});

test('casualties leave gaps until calm, then restore a single chevron without losing the rally',()=>{
  const game=field(), squad=riders(game);
  assert.ok(rallySquads(game,0,[squad.id],0,4));
  const lost=[squad.ids[0],squad.ids[3]];
  for (const u of game.units) if (lost.includes(u.id)) u.hp=0;
  tick(game,10);
  assert.equal(squad.ids.length,12);
  assert.notDeepEqual(squad.slots,pattern(12));
  tick(game,60);
  assert.deepEqual(squad.slots,pattern(12));
  const slots=squad.slots;
  tick(game,450);
  assert.equal(squad.slots,slots);
  assert.ok(squad.cohesive && Math.abs(squad.z-4)<.1);
});

test('merged Skeins rebuild their pattern from the combined strength',()=>{
  const game=field(), a=riders(game,5,0,-3), b=riders(game,5,0,3);
  tick(game);
  assert.ok(mergeSelectedSquads(game,0,[a.id,b.id]).ok);
  tick(game,250);
  assert.deepEqual(game.squads[0].slots,pattern(10));
  assert.ok(game.squads[0].cohesive);
});
