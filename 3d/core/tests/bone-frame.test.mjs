import test from 'node:test';
import assert from 'node:assert/strict';
import {boneFrame,anatomicalBoneFrame} from '../dist/rig/bone-frame.js';
import {LAB_SEGMENTS,severingChain,isProtectedSegment,expandLegacyTorso} from '../dist/rig/anatomy.js';
import {createLabConfig} from '../dist/lab-config.js';
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
test('bone frames remain orthonormal and right handed including degenerate axes',()=>{
 for(const b of [[0,1,0],[0,-1,0],[0,0,-1],[0,0,1],[1,0,0],[1,2,3],[0,0,0]]){
  const f=boneFrame([0,0,0],b);
  for(const axis of [f.x,f.y,f.z])near(dot(axis,axis),1);
  near(dot(f.x,f.y),0);near(dot(f.x,f.z),0);near(dot(f.y,f.z),0);
  near(dot(cross(f.x,f.y),f.z),1);near(f.length,Math.hypot(...b));
  if(f.length)near(dot(f.y,b),f.length);
 }
});
test('bone center and projected forward match lab convention',()=>{
 const f=boneFrame([1,2,3],[1,4,3]);assert.deepEqual(f.center,[1,3,3]);near(f.z[2],-1);
 assert.throws(()=>boneFrame([NaN,0,0],[0,1,0]));
});
test('anatomy preserves capsule IDs, order, dimensions and severing dependencies',()=>{
 assert.equal(LAB_SEGMENTS.length,17);assert.equal(new Set(LAB_SEGMENTS.map(s=>s.id)).size,17);
 assert.deepEqual(createLabConfig(1).fighters[0].segmentIds,LAB_SEGMENTS.map(s=>s.id));
 assert.deepEqual(severingChain('R.upperArm'),['R.upperArm','R.lowerArm','R.hand']);
 assert.deepEqual(severingChain('L.lowerLeg'),['L.lowerLeg','L.foot']);
 assert.deepEqual(severingChain('neck'),['neck','head']);assert.deepEqual(severingChain('torso'),[]);
 assert.equal(LAB_SEGMENTS.find(s=>s.id==='L.upperLeg').radius,.124);
});

test('three protected torso segments and anatomical parents',()=>{
 const ids=['pelvis','abdomen','chest'];assert.deepEqual(LAB_SEGMENTS.slice(0,3).map(s=>s.id),ids);
 for(const id of ids){assert.equal(isProtectedSegment(id),true);assert.deepEqual(severingChain(id),[]);}
 assert.deepEqual(expandLegacyTorso(['torso','head']),[...ids,'head']);
 assert.equal(LAB_SEGMENTS.find(s=>s.id==='L.upperLeg').parent,'pelvis');
 assert.equal(LAB_SEGMENTS.find(s=>s.id==='R.upperArm').parent,'chest');
});

test('limb roll remains continuous through both lateral directions',()=>{
 for(const side of ['L','R'])for(const kind of ['upperArm','lowerArm','upperLeg','lowerLeg']){
  const sign=side==='L'?-1:1,body=[{id:'chest',a:[-1,1,0],b:[1,1,0],radius:.1},{id:'pelvis',a:[-.5,0,0],b:[.5,0,0],radius:.1},{id:'abdomen',a:[0,0,0],b:[0,1,0],radius:.1}];
  let previous;
  for(let i=-20;i<=20;i++){const part={id:side+'.'+kind,a:[0,0,0],b:[sign,i*.001,0],radius:.1},f=anatomicalBoneFrame(part,body,0);
   near(dot(cross(f.x,f.y),f.z),1);if(previous)assert.ok(dot(f.z,previous.z)>.999);previous=f;}
 }
});

test('both forearms follow upper-arm roll continuously through upward recovery',()=>{
 const torso=[{id:'chest',a:[-1,1,0],b:[1,1,0],radius:.1},{id:'abdomen',a:[0,0,0],b:[0,1,0],radius:.1}];
 for(const side of ['L','R']){
  const sign=side==='L'?-1:1,upper={id:side+'.upperArm',a:[0,0,0],b:[sign,0,0],radius:.1};
  let previous;
  for(let i=-20;i<=20;i++){const part={id:side+'.lowerArm',a:upper.b,b:[sign,1,i*.001],radius:.1},f=anatomicalBoneFrame(part,[...torso,upper,part],0);
   near(dot(cross(f.x,f.y),f.z),1);if(previous)assert.ok(dot(f.z,previous.z)>.999);previous=f;}
 }
});
