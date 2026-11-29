import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyGraph} from '../dist/rig/anatomy-graph.js';
import {TransformGraph} from '../dist/rig/transform-graph.js';
import {JointRig} from '../dist/rig/joint-rig.js';
import {solveLimitedTwoBone,solveTwoBone} from '../dist/rig/two-bone.js';
const part=(id,parent,length=1)=>({id,parent,radius:.1,nominalLength:length,protected:false});
const link=(id,parent,parentT=1,childT=0,offset)=>({id,parent,parentT,childT,...(offset?{offset}:{})});
const joint=(id,bind=[0,0,0],min=[-Math.PI,-Math.PI,-Math.PI],max=[Math.PI,Math.PI,Math.PI])=>({id,bind,min,max});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const point=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const graph=new AnatomyGraph([part('core',null,2),part('pivot','core',0),part('arm3','pivot'),part('fore3','arm3'),part('arm4','core')]);
const transforms=new TransformGraph(graph,[link('fore3','arm3'),link('arm4','core',.75,0,[1,0,0]),link('arm3','pivot',0,0,[0,0,1]),link('pivot','core',.5),link('core',null,0,.5)]);
const defs=[joint('core'),joint('pivot'),joint('arm3',[0,0,-Math.PI/2]),joint('fore3',[0,0,0],[0,0,0],[Math.PI/2,0,0]),joint('arm4')];
test('joint rig clamps local axes and preserves exact segment lengths and sockets',()=>{
 const rig=new JointRig(graph,transforms,defs);
 const result=rig.solve([0,2,0],new Map([['fore3',[Math.PI,1,-1]]]));
 const byId=new Map(result.segments.map(p=>[p.id,p]));
 point(byId.get('core').a,[0,1,0]);point(byId.get('core').b,[0,3,0]);
 point(byId.get('pivot').a,[0,2,0]);
 point(byId.get('arm3').a,[0,2,1]);point(byId.get('arm3').b,[1,2,1]);
 point(byId.get('fore3').a,[1,2,1]);point(byId.get('fore3').b,[1,2,2]);
 point(byId.get('arm4').a,[1,2.5,0]);
 assert.deepEqual(result.frames.get('fore3').angles,[Math.PI/2,0,0]);
 for(const p of result.segments)near(length(p.a,p.b),graph.get(p.id).nominalLength);
});
test('full orientation is inherited through zero-length joints, including local roll',()=>{
 const rig=new JointRig(graph,transforms,defs);
 const result=rig.solve([0,2,0],new Map([['pivot',[0,Math.PI/2,0]]]));
 const byId=new Map(result.segments.map(p=>[p.id,p]));
 point(byId.get('pivot').a,[0,2,0]);point(byId.get('arm3').a,[1,2,0]);point(byId.get('arm3').b,[1,2,-1]);
 point(byId.get('arm4').a,[1,2.5,0]);
 const rotated=rig.solve([0,2,0],new Map([['core',[0,0,Math.PI/2]]]));
 const p=rotated.segments.find(p=>p.id==='arm4');
 point(p.a,[-.5,3,0]);
});
test('joint definitions are validated and isolated from source mutations',()=>{
 const source=defs.map(d=>({...d,bind:[...d.bind],min:[...d.min],max:[...d.max]}));
 const rig=new JointRig(graph,transforms,source);
 source[3].max[0]=0;
 assert.deepEqual(rig.clamp('fore3',[3,1,1]),[Math.PI/2,0,0]);
 assert.ok(Object.isFrozen(rig.get('fore3').max));
 assert.throws(()=>new JointRig(graph,transforms,defs.slice(1)),/Incomplete/);
 assert.throws(()=>new JointRig(graph,transforms,[...defs.slice(0,4),defs[0]]),/duplicate/);
 assert.throws(()=>new JointRig(graph,transforms,defs.map(d=>d.id==='fore3'?{...d,max:[-1,0,0]}:d)),/limits/);
 assert.throws(()=>rig.solve([0,0,0],new Map([['missing',[0,0,0]]])),/request/);
 assert.throws(()=>rig.solve([0,NaN,0]),/root/);
});
test('limited IK clamps flexion at both boundaries without stretching',()=>{
 const root=[0,0,0],pole=[0,0,1],min=.2,max=Math.PI/2,upper=.7,lower=.4;
 const bend=p=>{
  const a=p.joint,b=p.end.map((v,i)=>v-a[i]);
  return Math.acos(Math.max(-1,Math.min(1,a.reduce((s,v,i)=>s+v*b[i],0)/(upper*lower))));
 };
 for(const [target,expected] of [[[0,5,0],min],[[0,.01,0],max],[[0,0,0],max]]){
  const p=solveLimitedTwoBone(root,target,upper,lower,pole,{min,max});
  near(length(root,p.joint),upper);near(length(p.joint,p.end),lower);near(bend(p),expected);
 }
 const target=[0,.9,0];
 const p=solveLimitedTwoBone(root,target,upper,lower,pole,{min,max});
 assert.deepEqual(p,solveTwoBone(root,target,upper,lower,pole));
 assert.throws(()=>solveLimitedTwoBone(root,target,upper,lower,pole,{min:2,max:1}),/limits/);
 const folded=solveLimitedTwoBone(root,root,.5,.5,pole,{min:0,max:Math.PI});
 near(length(root,folded.joint),.5);near(length(folded.joint,folded.end),.5);near(length(root,folded.end),0);
});
