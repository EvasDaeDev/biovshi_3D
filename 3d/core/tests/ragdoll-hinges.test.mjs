import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy,UnitRigState,FIXED_DT} from '../dist/index.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
import {createRagdoll,ragdollPose} from '../../lab-next/ragdoll.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
await RAPIER.init();
test('all six rigs capture one hinge per intact knee/elbow and respect manual FK including root rotation',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit);
  const angles=new Map([[unit.transforms.rootId,[.2,.7,-.15]]]);
  for(const limb of unit.limbs.limbs)angles.set(limb.chain[1],[.7,0,0]);
  state.setAngles(angles);const h=state.handoff();
  assert.equal(h.hinges.length,unit.limbs.limbs.length,id);
  for(const j of h.hinges){
   close(j.flexion,.7);close(j.min,-.7);close(j.max,unit.joints.get(j.id).max[0]-.7);close(Math.hypot(...j.axis),1);
  }
  const w=new UnitRagdollWorld(RAPIER,unit,h);
  try{
   assert.equal(w.snapshot().hinges,h.hinges.length);
   for(const j of w.rag.joints.filter(j=>j.hinge))assert.deepEqual(j.hinge,h.hinges.find(v=>v.id===j.childId));
   const initial=w.snapshot().parts;
   for(const p of initial){const before=h.pose.find(v=>v.id===p.id);for(const k of ['a','b'])assert.ok(Math.hypot(...p[k].map((v,i)=>v-before[k][i]))<1e-5);}
  }finally{w.dispose();}
 }
});
test('walking IK gives positive captured knee flexion; cut hinges cannot reappear',async()=>{
 const unit=await load('boss-long_legs'),s=new UnitRigState(unit);s.walk(18);
 let h=s.handoff();assert.equal(h.hinges.length,6);
 for(const limb of unit.limbs.limbs.filter(l=>l.role==='leg'))assert.ok(h.hinges.find(j=>j.id===limb.chain[1]).flexion>0);
 s.hit('L.leg.2.upper',5);h=s.handoff();assert.equal(h.hinges.length,5);assert.ok(!h.hinges.some(j=>j.id==='L.leg.2.lower'));
 const w=new UnitRagdollWorld(RAPIER,unit,h);
 try{assert.equal(w.snapshot().hinges,5);w.step(300);assert.equal(w.snapshot().hinges,0);assert.equal(w.snapshot().dynamicBodies,0);}
 finally{w.dispose();}
});
test('physical revolute joint resists extension and flexion beyond captured relative bounds',async()=>{
 const unit=await load('boss-brute'),s=new UnitRigState(unit);
 const id='L.arm.1.lower',parent=unit.transforms.get(id).parent;
 s.setAngles(new Map([[id,[.7,0,0]]]));
 const h=s.handoff(),hinge=h.hinges.find(j=>j.id===id),pose=h.pose.filter(p=>p.id===id||p.id===parent);
 const norm=p=>{const v=p.b.map((x,i)=>x-p.a[i]),n=Math.hypot(...v);return v.map(x=>x/n);};
 const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 for(const sign of [-1,1]){
  const w=new RAPIER.World({x:0,y:0,z:0});w.timestep=FIXED_DT;
  try{
   const rag=createRagdoll(RAPIER,w,pose,[0,0,0],0,[],unit.transforms,[hinge]);
   const a=rag.nodes.find(n=>n.parts[0].id===parent),b=rag.nodes.find(n=>n.parts[0].id===id);
   a.rb.setBodyType(RAPIER.RigidBodyType.Fixed,true);
   const [x,y,z]=hinge.axis.map(v=>v*sign*2);
   for(let i=0;i<120;i++){b.rb.setAngvel({x,y,z},true);w.step();}
   const out=ragdollPose(rag),u=norm(out.find(p=>p.id===parent)),v=norm(out.find(p=>p.id===id));
   const angle=Math.atan2(dot(cross(u,v),hinge.axis),dot(u,v));
   assert.ok(angle>=-.15&&angle<=2.5,`sign ${sign}: ${angle}`);
   close(angle,sign<0?0:unit.joints.get(id).max[0],.15);
  }finally{w.free();}
 }
});
