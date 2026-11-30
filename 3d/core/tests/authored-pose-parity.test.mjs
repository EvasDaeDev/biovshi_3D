import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readPoseDocument} from '../dist/rig/pose-editor.js';
import {compileAuthoredMotion,compileSlot,compileSharedAnatomy} from '../dist/rig/authored-motion.js';
import {fitSharedAnatomy,useSharedAnatomy} from '../dist/rig/shared-anatomy.js';
import {PatientGait} from '../dist/rig/gait.js';
import {headFrame,headAimPoint,withAuthoredHeadOrientation} from '../dist/rig/head-frame.js';
import {applyAuthoredNeck} from '../dist/rig/authored-upper-body.js';
const doc=readPoseDocument(JSON.parse(await readFile(new URL('../../lab-next/patient-poses.json',import.meta.url),'utf8')));
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),dir=p=>p.b.map((v,i)=>v-p.a[i]),unit=v=>v.map(x=>x/Math.hypot(...v));
test('published idle and mean guard keep the authored arm directions in a settled gait',()=>{
 const motion=compileAuthoredMotion(doc);
 for(const slot of ['stance','combatGuard']){
  const g=new PatientGait([0,0,0],0,true,motion);
  for(let i=0;i<240;i++){g.advance([0,0,0],0,0,1/60);g.advanceExpression(1/60,false,slot==='stance'?'stance':'aggressive',slot!=='stance',0);}
  const pose=g.pose(0,[0,0,0],0,0),ref=motion[slot];
  for(const side of ['L','R'])for(const kind of ['upperArm','lowerArm']){
   const id=side+'.'+kind;assert.ok(dist(unit(dir(pose.find(p=>p.id===id))),unit(dir(ref.get(id))))<.02,id+' '+slot);
  }
  assert.ok(dist(unit(dir(pose.find(p=>p.id==='neck'))),unit(dir(ref.get('neck'))))<.02,slot);
 }
});
test('editor and runtime share mount translations and authored head orientation without altering aim ray',()=>{
 const ref=doc.slots.tPose,parts=useSharedAnatomy(doc.slots.combatGuard,ref),compiled=compileSlot(parts),motion=compileAuthoredMotion(doc);
 assert.deepEqual(compiled.pose,motion.combatGuard);
 const fit=fitSharedAnatomy([...compiled.pose.values()],compileSharedAnatomy(ref));
 assert.deepEqual(fit,fitSharedAnatomy([...motion.combatGuard.values()],motion.anatomy));
 const frame=headFrame(fit,0,.2),next=withAuthoredHeadOrientation(frame,{...compiled.headOrientation,weight:1});
 assert.deepEqual(headAimPoint(next,1),headAimPoint(frame,1));
 assert.ok(dist(next.visualForward,compiled.headOrientation.forward)<1e-8);
});
test('neck restoration keeps length and independent skull offset, including head edits',()=>{
 const pose=[{id:'chest',a:[-1,1,0],b:[1,1,0],radius:.1},{id:'neck',a:[0,1,0],b:[0,1.2,0],radius:.1},{id:'head',a:[0,1.3,0],b:[0,1.3,0],radius:.1}];
 const ref=new Map(pose.map(p=>[p.id,p]));
 ref.set('head',{...pose[2],a:[.05,1.3,-.03],b:[.05,1.3,-.03]});
 const result=applyAuthoredNeck(pose,ref,0,1);
 assert.ok(dist(result[2].a,ref.get('head').a)<1e-8);
 assert.ok(Math.abs(Math.hypot(...dir(result[1]))-.2)<1e-8);
});
