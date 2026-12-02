import {STANDARD_P4_LIMBS,type P4LimbLayout} from '../rig/p4-limb-layout.js';
import {physicalCapsule} from '../rig/shared-anatomy.js';
import { strikeSource,strikeLimb,usableStrike,type StrikeKind } from './strike.js';
import type { PhysicsSegmentPose,Vec3 } from '../types.js';
import { capsuleContact } from '../collision/capsule-contact.js';
const point=([x,y,z]:Vec3)=>({x,y,z});
const delta=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const lerp=(a:Vec3,b:Vec3,t:number)=>({x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t,z:a[2]+(b[2]-a[2])*t});
/** Bounded adaptive sampling of both moving capsule axes across a tick.
 * Sampling (not analytic continuous collision detection) uses relative
 * endpoint displacement and the smaller radius to avoid typical tunnelling. */
export function sweptContact(a0:PhysicsSegmentPose,a1:PhysicsSegmentPose,b0:PhysicsSegmentPose,b1:PhysicsSegmentPose):number|null{
 a0=physicalCapsule(a0);a1=physicalCapsule(a1);b0=physicalCapsule(b0);b1=physicalCapsule(b1);
 const motion=Math.max(delta(a0.a,a1.a),delta(a0.b,a1.b))+Math.max(delta(b0.a,b1.a),delta(b0.b,b1.b));
 const samples=Math.min(64,Math.max(1,Math.ceil(motion/Math.max(.005,Math.min(a1.radius,b1.radius)*.35))));
 for(let i=0;i<=samples;i++){
  const t=i/samples;
  if(capsuleContact({a:lerp(a0.a,a1.a,t),b:lerp(a0.b,a1.b,t),r:a1.radius},{a:lerp(b0.a,b1.a,t),b:lerp(b0.b,b1.b,t),r:b1.radius}))return t;
 }
 return null;
}
export interface StrikeContactDetail {readonly id:string;readonly source:string;readonly time:number;readonly point:Vec3}
export function firstStrikeContactDetail(previous:readonly PhysicsSegmentPose[],current:readonly PhysicsSegmentPose[],victimPrevious:readonly PhysicsSegmentPose[],victimCurrent:readonly PhysicsSegmentPose[],side:'L'|'R',kind:StrikeKind='arm',aim?:{readonly from:Vec3;readonly to:Vec3},layout:P4LimbLayout=STANDARD_P4_LIMBS,armId?:string):StrikeContactDetail|null{
 const ids=current.map(p=>p.id);
 if((armId!==undefined||kind==='leg'&&layout.additionalLegs?.length)&&!usableStrike(ids,kind,side,layout,armId))return null;
 const distal=strikeSource(kind,side,ids,layout,armId);
 return firstSourceContactDetail(previous,current,victimPrevious,victimCurrent,distal,kind!=='head'&&distal!==strikeLimb(kind,side,layout,armId).chain.at(-1),aim);
}
/** Explicit anatomical source shared by arbitrary chains and legacy adapter. */
export function firstSourceContactDetail(previous:readonly PhysicsSegmentPose[],current:readonly PhysicsSegmentPose[],victimPrevious:readonly PhysicsSegmentPose[],victimCurrent:readonly PhysicsSegmentPose[],source:string,stump:boolean,aim?:{readonly from:Vec3;readonly to:Vec3}):StrikeContactDetail|null{
 const currentPart=current.find(p=>p.id===source);
 if(!currentPart)return null;
 const previousPart=previous.find(p=>p.id===source);
 if(!previousPart)return null;
 // A stump can hit only with its rounded distal end.
 const tip0=physicalCapsule(previousPart),tip1=physicalCapsule(currentPart);
 const a0=stump?{...tip0,a:tip0.b,radius:tip0.radius*.72}:tip0;
 const a=stump?{...tip1,a:tip1.b,radius:tip1.radius*.72}:tip1;
 const aimCapsule=aim?{a:point(aim.from),b:point(aim.to),r:.025}:null;
 const vp=new Map(victimPrevious.map(p=>[p.id,p]));
 let best:StrikeContactDetail|null=null,time=Infinity;
 for(const part of victimCurrent){
  const prev=vp.get(part.id);if(!prev)continue;
  const b=physicalCapsule(part),b0=physicalCapsule(prev);
  const t=sweptContact(a0,a,b0,b);
  if(t!==null&&t<time){
   const start=lerp(b0.a,b.a,t),end=lerp(b0.b,b.b,t);
   // A manual kick can pass another body part during the wind-through.
   // Damage still requires the swept foot/stump to meet a capsule on the aim line.
   if(aimCapsule&&!capsuleContact(aimCapsule,{a:start,b:end,r:b.radius}))continue;
   time=t;
   const tip=lerp(a0.b,a.b,t);
   const dx=end.x-start.x,dy=end.y-start.y,dz=end.z-start.z,n=dx*dx+dy*dy+dz*dz;
   const q=n>1e-10?Math.max(0,Math.min(1,((tip.x-start.x)*dx+(tip.y-start.y)*dy+(tip.z-start.z)*dz)/n)):0;
   const x=start.x+dx*q,y=start.y+dy*q,z=start.z+dz*q;
   const vx=tip.x-x,vy=tip.y-y,vz=tip.z-z,length=Math.hypot(vx,vy,vz),r=length>1e-8?b.radius/length:0;
   best={id:b.id,source:a.id,time:t,point:[x+vx*r,y+vy*r,z+vz*r]};
  }
 }
 return best;
}

export function firstStrikeContact(previous:readonly PhysicsSegmentPose[],current:readonly PhysicsSegmentPose[],victimPrevious:readonly PhysicsSegmentPose[],victimCurrent:readonly PhysicsSegmentPose[],side:'L'|'R',kind:StrikeKind='arm',layout:P4LimbLayout=STANDARD_P4_LIMBS,armId?:string):string|null{
 return firstStrikeContactDetail(previous,current,victimPrevious,victimCurrent,side,kind,undefined,layout,armId)?.id??null;
}
