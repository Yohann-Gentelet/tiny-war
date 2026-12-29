import assert from 'node:assert/strict';
import test from 'node:test';
import {cameraPose,limitCameraPan,panCamera,rotateCamera,villageCameraDefault,zoomCamera} from '../dist/map-camera.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} ≠ ${expected}`);

test('the village starts at the calibrated pose independently of the battle camera',()=>{
  const {yaw,elevation,zoom,centerX,centerY}=villageCameraDefault;
  near(yaw*180/Math.PI,1.59);
  near(elevation*180/Math.PI,32);
  assert.deepEqual([zoom,centerX,centerY],[1,.02391,-.15920]);
  const battle=cameraPose(Math.PI/3);
  assert.deepEqual([battle.yaw,battle.centerX,battle.centerY],[0,0,0]);
});

test('zoom keeps the cursor over the same point in the village',()=>{
  const pose=cameraPose(Math.PI/3);
  const anchor={x:.4,y:-.3};
  zoomCamera(pose,2,anchor);
  limitCameraPan(pose);
  near(pose.centerX+anchor.x/pose.zoom,anchor.x);
  near(pose.centerY+anchor.y/pose.zoom,anchor.y);
});

test('free pan works at overview and zoom out restores normal pan bounds',()=>{
  const pose=cameraPose(Math.PI/3);
  panCamera(pose,.25,-.2,true);
  limitCameraPan(pose);
  near(pose.centerX,-.50);
  near(pose.centerY,-.40);
  zoomCamera(pose,2);
  panCamera(pose,.1,.1,false);
  near(pose.centerX,-.60);
  near(pose.centerY,-.30);
  zoomCamera(pose,1);
  limitCameraPan(pose);
  near(pose.centerX,0);
  near(pose.centerY,0);
});

test('a narrow village overview can pan to distant streets without extending the other axis',()=>{
  const pose=cameraPose(Math.PI/3);
  panCamera(pose,-1,1,false);
  limitCameraPan(pose,2.4,.8);
  near(pose.centerX,2);
  near(pose.centerY,.8);
  limitCameraPan(pose);
  near(pose.centerX,0);
  near(pose.centerY,0);
});

test('orbiting preserves the framed focus through a full turn and tilt',()=>{
  const height=Math.PI/3, pose=cameraPose(height);
  zoomCamera(pose,2);
  panCamera(pose,-.13,.14,true);
  const start={...pose}, aspect=1.6, frameX=.15, frameY=-.21;
  const turn=Math.PI/2, tilt=Math.PI/4;
  rotateCamera(pose,turn,tilt,aspect,frameX,frameY);
  near(pose.centerX,(start.centerY+frameY)/Math.sin(height)/aspect-frameX);
  near(pose.centerY,-(start.centerX+frameX)*aspect*Math.sin(tilt)-frameY);
  near(pose.yaw,turn);
  near(pose.elevation,tilt);
  rotateCamera(pose,-turn,height,aspect,frameX,frameY);
  near(pose.centerX,start.centerX);
  near(pose.centerY,start.centerY);
});
