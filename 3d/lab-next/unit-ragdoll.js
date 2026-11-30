import {createRagdoll,ragdollPose,ragdollMotion,removeRagdoll,nudgeCollapse} from './ragdoll.js';
import {physicalCapsule} from '../core/dist/rig/shared-anatomy.js';
import {FIXED_DT} from '../core/dist/fixed-clock.js';
import {remainsDeadline} from '../core/dist/collision/physics-lifetime.js';

const midpoint=p=>p.a.map((v,i)=>(v+p.b[i])*.5);
const drift=(a,b)=>Math.max(...a.flatMap((p,i)=>['a','b'].map(k=>Math.hypot(...p[k].map((v,j)=>v-b[i][k][j])))));
/** Independent diagnostic Rapier world. No write-back into the active P4
 * simulation. On settlement retain exact geometry and release dynamics. */
export class UnitRagdollWorld{
 constructor(R,unit,handoff){
  if(!handoff.pose.length)throw Error('Empty ragdoll handoff');
  this.unit=unit;this.age=0;this.quiet=0;this.attempts=0;this.reference=null;this.settled=null;this.settleReason=null;this.world=null;
  try{
   this.world=new R.World({x:0,y:-9.81,z:0});this.world.timestep=FIXED_DT;
   const floor=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0,-.2,0));
   this.world.createCollider(R.ColliderDesc.cuboid(100,.2,100).setFriction(.95),floor);
   this.rag=createRagdoll(R,this.world,handoff.pose,handoff.direction,0,handoff.motion,unit.transforms,handoff.hinges??[]);
  }catch(error){this.dispose();throw error;}
 }
 step(ticks){
  if(!Number.isSafeInteger(ticks)||ticks<0||ticks>3600)throw Error('Invalid ragdoll tick count');
  if(!this.world)throw Error('Ragdoll world disposed');
  for(let i=0;i<ticks&&!this.settled;i++){
   this.world.step();this.age++;
   const pose=ragdollPose(this.rag);
   if(remainsDeadline(this.age)){this.freeze(pose,'deadline');break;}
   const byId=new Map(pose.map(p=>[p.id,p]));
   const root=byId.get(this.unit.transforms.rootId),tip=byId.get(this.unit.document.eyes);
   const axis=root&&tip?midpoint(tip).map((v,i)=>v-midpoint(root)[i]):null;
   const caps=pose.map(physicalCapsule),bottom=Math.min(...caps.map(p=>Math.min(p.a[1],p.b[1])-p.radius));
   const top=Math.max(...caps.map(p=>Math.max(p.a[1],p.b[1])+p.radius));
   const near=bottom<.08,lying=axis&&Math.hypot(...axis)>.05?Math.abs(axis[1])<Math.hypot(...axis)*.5:top-bottom<.9;
   if(near&&!lying&&this.age>=120&&(this.age-120)%90===0){nudgeCollapse(this.rag,axis,this.attempts++);this.reference=null;this.quiet=0;continue;}
   if(near&&lying&&this.age>=180)for(const n of this.rag.nodes){n.rb.setLinearDamping(6);n.rb.setAngularDamping(8);}
   if(!near||!lying){this.reference=null;this.quiet=0;continue;}
   if(!this.reference||drift(pose,this.reference)>.03){this.reference=pose;this.quiet=0;}else this.quiet++;
   if(this.quiet>=60)this.freeze(pose,'quiet');
  }
 }
 freeze(pose,reason){this.settled=pose;this.settleReason=reason;removeRagdoll(this.world,this.rag);this.rag=null;}
 snapshot(){
  if(!this.world)throw Error('Ragdoll world disposed');
  return {parts:this.settled??ragdollPose(this.rag),settled:!!this.settled,settleReason:this.settleReason,age:this.age,dynamicBodies:this.rag?.nodes.length??0,joints:this.rag?.joints.length??0,hinges:this.rag?.joints.filter(j=>j.hinge).length??0,speed:this.rag?ragdollMotion(this.rag).speed:0};
 }
 dispose(){this.world?.free();this.world=null;this.rag=null;this.settled=null;}
}
