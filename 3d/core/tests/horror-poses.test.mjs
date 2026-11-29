import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readPoseDocument,POSE_SLOTS,referencePose} from '../dist/rig/pose-editor.js';
import {HORROR_POSES} from '../dist/animation/horror-poses.js';
import {compileAuthoredMotion} from '../dist/rig/authored-motion.js';
import {PatientGait} from '../dist/rig/gait.js';
import {LAB_SEGMENTS} from '../dist/rig/anatomy.js';
const doc=readPoseDocument(JSON.parse(await readFile(new URL('../../lab-next/patient-poses.json',import.meta.url),'utf8')));
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('new editable silhouettes match the authored rotation presets; legacy partial documents still load',()=>{
 assert.deepEqual(Object.keys(doc.slots).sort(),Object.keys(POSE_SLOTS).sort());
 for(const [slot,rotations] of Object.entries(HORROR_POSES)){
  for(const p of referencePose(slot))assert.deepEqual(p.rotation,rotations[p.id]??[0,0,0]);
  assert.equal(referencePose(slot).length,17);
 }
 assert.ok(readPoseDocument({schemaVersion:1,stature:1.65,slots:{stance:doc.slots.stance}}).slots.stance);
});
test('blended horror silhouettes differ without changing nominal bone lengths or adding anatomy',()=>{
 const gait=new PatientGait([0,0,0],0,true,compileAuthoredMotion(doc)),p0=gait.pose(0,[0,0,0],0,0);
 for(const slot of ['stalk','aggressive','freeze']){
  gait.advanceExpression(.5,false,slot);
  const p=gait.pose(0,[0,0,0],0,0);
  assert.equal(p.length,p0.length);
  assert.ok(p.some((v,i)=>dist(v.b,p0[i].b)>.025),slot);
  for(const part of p)assert.ok(Math.abs(dist(part.a,part.b)-LAB_SEGMENTS.find(s=>s.id===part.id).nominalLength)<1e-7,part.id);
 }
});

test('authored combat guard is compiled and changes live arms while keeping connected nominal anatomy',()=>{
 const motion=compileAuthoredMotion(doc),target=motion.combatGuard;
 assert.equal(target.size,17);
 const legacy={...motion,combatGuard:undefined};
 const sample=m=>{
  const g=new PatientGait([0,0,0],0,true,m);
  for(let i=0;i<240;i++){g.advance([0,0,0],0,0,1/60);g.advanceExpression(1/60,false,'aggressive',true,0);}
  return g.pose(0,[0,0,0],0,4);
 };
 const p=sample(motion),old=sample(legacy);
 const vector=v=>v.b.map((x,i)=>x-v.a[i]);
 const unit=v=>v.map(x=>x/Math.hypot(...v));
 for(const side of ['L','R'])for(const kind of ['upperArm','lowerArm']){
  const id=side+'.'+kind,part=p.find(x=>x.id===id);
  assert.ok(dist(unit(vector(part)),unit(vector(target.get(id))))<.02,id);
  assert.ok(dist(unit(vector(part)),unit(vector(old.find(x=>x.id===id))))>.1,id);
 }
 for(const part of p)assert.ok(Math.abs(dist(part.a,part.b)-LAB_SEGMENTS.find(s=>s.id===part.id).nominalLength)<1e-7,part.id);
});
