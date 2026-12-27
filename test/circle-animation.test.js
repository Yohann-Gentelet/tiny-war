import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceTroop} from '../dist/art.js';

function animation(unit,pose={}) {
  return (time,options={})=>{
    const {circle=true,reducedMotion=false}=options;
    advanceTroop(pose,unit,time,time,reducedMotion,false,circle);
    Object.assign(pose,{x:unit.x,z:unit.z,heading:pose.visualHeading??unit.heading});
    return pose.heading;
  };
}

test('Circle turns into the stride and eases back to its outward heading when stopped',()=>{
  const unit={id:1,type:'soldier',x:0,z:0,heading:0,hit:0};
  const frame=animation(unit);
  assert.equal(frame(0),0);
  const quarterTurn=Math.PI/2;
  unit.x+=.09;
  const firstStep=frame(.05);
  assert.ok(firstStep>0 && firstStep<quarterTurn);
  for (let i=2;i<=10;i++) {
    unit.x+=.09;
    frame(i*.05);
  }
  const firstIdle=frame(.55);
  assert.ok(firstIdle>0 && firstIdle<firstStep);
  for (let i=12;i<24;i++) frame(i*.05);
  assert.equal(frame(1.2),unit.heading);
});

test('Circle shieldbearers follow their published heading while moving sideways or turning',()=>{
  const unit={id:3,type:'soldier',role:'shieldbearer',x:0,z:0,heading:0,hit:0};
  const frame=animation(unit);
  frame(0);
  unit.x+=.07;
  assert.equal(frame(.05),0);
  unit.x+=.07;
  unit.heading=-.6;
  assert.equal(frame(.10),unit.heading);
  unit.x+=.07;
  unit.heading=.3;
  assert.equal(frame(.15,{reducedMotion:true}),unit.heading);
  unit.x+=.07;
  unit.heading=.8;
  assert.equal(frame(.20,{circle:false}),unit.heading);
});

test('Circle takes the shorter turn across pi and preserves published poses outside the override',()=>{
  const unit={id:2,type:'soldier',x:0,z:0,heading:3.1,hit:0};
  const frame=animation(unit);
  frame(0);
  unit.x=-.01;
  unit.z=-.09;
  assert.ok(frame(.05)>Math.PI);
  unit.staged=true;
  assert.equal(frame(.1),unit.heading);
  unit.staged=false;
  unit.x+=.09;
  assert.equal(frame(.15,{circle:false}),unit.heading);
  unit.x+=.09;
  assert.equal(frame(.2,{reducedMotion:true}),Math.PI/2);
});
