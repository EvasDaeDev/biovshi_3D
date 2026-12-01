import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,groundedUnitPose,UnitWalk,planUnitKick,unitKickBase,planUnitKickRecovery} from '../dist/index.js';
import {replantSupportChain,verticalSupportReach} from '../dist/rig/support-chain.js';
import {footSwingPoint} from '../dist/rig/foot-swing.js';
import {patientSwingProgress} from '../dist/rig/movement-timing.js';
import {solveTwoBone,solveLimitedTwoBone,flexionReach} from '../dist/rig/two-bone.js';
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('shared foot trajectory preserves both original P4 profiles and floor clearance',()=>{
 const a=[.1,.2,.3],b=[1.2,.3,-.4],ground=(x,z)=>.4*x-.2*z;
 for(const organic of [false,true])for(let i=0;i<=100;i++){
  const p=i/100,c=organic?patientSwingProgress(p):{travel:p*p*(3-2*p),lift:Math.sin(Math.PI*p)};
  const v=a.map((x,j)=>x+(b[j]-x)*c.travel);
  const result=[v[0],Math.max(ground(v[0],v[2])+.13,v[1]+c.lift*.2),v[2]];
  assert.deepEqual(footSwingPoint(a,b,p,.2,ground,.13,organic),result);
  assert.deepEqual(footSwingPoint(a,b,p,.2,undefined,.13,organic),[v[0],v[1]+c.lift*.2,v[2]]);
 }
});
test('support chain handles arbitrary IDs, ankle offsets, missing tips and flexion bounds',()=>{
 const upper={id:'a',a:[0,1,0],b:[0,.5,0],radius:.1},lower={id:'b',a:[0,.5,0],b:[0,0,0],radius:.1},foot={id:'c',a:[0,0,0],b:[0,0,0],radius:.1};
 const root=[0,1,0],target=[0,.2,0],pole=[0,0,-1],offset=[.03,.04,.055];
 for(const limits of [undefined,{min:0,max:2.4}]){
  const ik=limits?solveLimitedTwoBone(root,target,.5,.6,pole,limits):solveTwoBone(root,target,.5,.6,pole);
  const sample=replantSupportChain(upper,lower,foot,root,target,.5,.6,pole,offset,limits);
  assert.deepEqual(sample.upper,{...upper,a:root,b:ik.joint});
  assert.deepEqual(sample.lower,{...lower,a:ik.joint,b:ik.end});
  const f=ik.end.map((v,i)=>v-offset[i]);assert.deepEqual(sample.foot,{...foot,a:f,b:f});
  near(distance(sample.upper.a,sample.upper.b),.5);near(distance(sample.lower.a,sample.lower.b),.6);
  assert.equal(replantSupportChain(upper,lower,undefined,root,target,.5,.6,pole,offset,limits).foot,undefined);
 }
 near(verticalSupportReach(1,.36),.8);assert.equal(verticalSupportReach(1,2),0);
 near(flexionReach(.5,.6,0),1.1);
 const distant=replantSupportChain(upper,lower,foot,root,[0,-2,0],.5,.6,pole,undefined,{min:0,max:2.4});
 near(distance(root,distant.end),1.1);
});
test('all six articulated boss resources use the common support geometry without bone stretching',async()=>{
 let kicks=0;
 for(const name of ['boss-arms','boss-brute','boss-legs','boss-long','boss-long_arms','boss-long_legs']){
  const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/'+name+'/anatomy.json',import.meta.url),'utf8')));
  const pose=groundedUnitPose(unit).segments,active=pose.map(p=>p.id),walk=new UnitWalk(unit,pose,[0,-1],()=>0);
  for(let i=0;i<180;i++){
   const sample=walk.stepChecked(active,i<120?1:0,{sideways:0,turn:0,pace:1},()=>true);
   assert.ok(sample,name);
   for(const p of sample)near(distance(p.a,p.b),unit.anatomy.get(p.id).nominalLength);
   assert.ok(walk.snapshot().reachError<1e-6);
  }
  assert.equal(walk.snapshot().steps,3,name);assert.equal(walk.snapshot().swing,null);
  const legs=unit.limbs.limbs.filter(l=>l.role==='leg').map(l=>l.id);
  for(const limb of legs){
   const plan=planUnitKick(unit,pose,legs,limb,[0,0,-1]);if(!plan)continue;
   const shifted=unitKickBase(unit,pose,plan,1);assert.ok(shifted);
   for(const [, ,f] of plan.legs)assert.deepEqual(shifted.find(p=>p.id===f),pose.find(p=>p.id===f));
   const recovery=planUnitKickRecovery(unit,shifted,pose,[0,0,-1]);
   assert.ok(recovery);assert.deepEqual(recovery.at(-1),pose);
   kicks++;
  }
 }
 assert.equal(kicks,8);
});
