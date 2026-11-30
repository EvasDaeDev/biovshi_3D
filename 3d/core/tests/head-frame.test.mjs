import test from 'node:test';
import assert from 'node:assert/strict';
import {headFrame,headCameraPosition,headAimPoint,withHeadRotationLimits,HEAD_ROTATION_LIMITS} from '../dist/rig/head-frame.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
const head=(radius=.15)=>({id:'head',a:[0,1.5,0],b:[0,1.5,0],radius});
const neck=(axis=[0,1,0])=>({id:'neck',a:[0,1,0],b:axis.map((v,i)=>v+[0,1,0][i]),radius:.06});
test('head gaze independent of body heading',()=>{const h=headFrame([head(),neck()],Math.PI/2);h.forward.forEach((v,i)=>near(v,[1,0,0][i]));near(headCameraPosition(h)[1],1.5);});
test('orthonormal frame and central mount at any scale and tilt',()=>{
 for(const radius of [.08,.15,.22])for(const axis of [[0,1,0],[.4,.5,.3],[0,0,1],[1,0,0],[0,-1,0]]){
  const h=headFrame([head(radius),neck(axis)],0),p=headCameraPosition(h);
  near(Math.hypot(...h.forward),1);near(Math.hypot(...h.up),1);near(h.up.reduce((n,v,i)=>n+v*h.forward[i],0),0);
  assert.deepEqual(p,h.center);
  assert.deepEqual(headAimPoint(h,0),p);
 }
});
test('missing head returns null; missing neck has stable upright fallback',()=>{assert.equal(headFrame([neck()],0),null);assert.deepEqual(headFrame([head()],0).up,[0,1,0]);});

test('physical skull yaw, pitch and roll are bounded independently of the gaze ray',()=>{
 const parts=[head(),neck(),{id:'chest',a:[-.2,1.2,0],b:[.2,1.2,0],radius:.1},{id:'abdomen',a:[0,.8,0],b:[0,1.2,0],radius:.1}];
 for(const sign of [-1,1]){
  const yaw=sign*100*Math.PI/180,pitch=sign*65*Math.PI/180,roll=sign*50*Math.PI/180;
  const h=headFrame(parts,yaw,pitch),side=[Math.cos(yaw),0,Math.sin(yaw)];
  const crown=h.up.map((v,i)=>v*Math.cos(roll)+side[i]*Math.sin(roll));
  const result=withHeadRotationLimits({...h,visualUp:crown},parts,0);
  const y=sign*HEAD_ROTATION_LIMITS.yaw,p=sign*HEAD_ROTATION_LIMITS.pitch,r=sign*HEAD_ROTATION_LIMITS.roll;
  const expected=[Math.sin(y)*Math.cos(p),Math.sin(p),-Math.cos(y)*Math.cos(p)];
  result.visualForward.forEach((v,i)=>near(v,expected[i]));
  near(result.visualUp.reduce((sum,v,i)=>sum+v*[Math.cos(y),0,Math.sin(y)][i],0),Math.sin(r));
  assert.deepEqual(result.forward,h.forward);assert.deepEqual(result.up,h.up);assert.deepEqual(headAimPoint(result,2),headAimPoint(h,2));
 }
});
test('head limits are relative to the tilted torso, not world vertical',()=>{
 const parts=[head(),neck([0,0,1]),{id:'chest',a:[-.2,1,1],b:[.2,1,1],radius:.1},{id:'abdomen',a:[0,1,0],b:[0,1,1],radius:.1}];
 const h=headFrame(parts,0),result=withHeadRotationLimits({...h,visualForward:[0,1,0],visualUp:[0,0,1]},parts,0);
 result.visualForward.forEach((v,i)=>near(v,[0,1,0][i]));result.visualUp.forEach((v,i)=>near(v,[0,0,1][i]));
});
