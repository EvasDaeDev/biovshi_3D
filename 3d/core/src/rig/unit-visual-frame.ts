import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {JointFrame} from './joint-rig.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {boneFrame} from './bone-frame.js';
import {rotateAuthored} from './authored-upper-body.js';
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:Vec3,n:number):Vec3=>[a[0]*n,a[1]*n,a[2]*n];
const norm=(a:Vec3):Vec3=>mul(a,1/Math.hypot(...a));
type Basis={x:Vec3;y:Vec3;z:Vec3};
const remap=(v:Vec3,from:Basis,to:Basis):Vec3=>add(add(mul(to.x,dot(v,from.x)),mul(to.y,dot(v,from.y))),mul(to.z,dot(v,from.z)));
function transport(v:Vec3,from:Vec3,to:Vec3,fallback:Vec3):Vec3{
 const c=Math.max(-1,Math.min(1,dot(from,to))),k=cross(from,to);
 if(c<-.999999)return sub(mul(fallback,2*dot(v,fallback)),v);
 const a=cross(k,v);return add(add(v,a),mul(cross(k,a),1/(1+c)));
}
/** The rigid model bind basis is the existing capsule convention. Manual
 * poses use the exact FK rotation relative to bind. Procedural poses
 * transport the previous visual frame (with body yaw) to the observed axis.
 * Point tips inherit the parent's rotation, not the world horizon. */
export function unitVisualPose(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],reference:readonly PhysicsSegmentPose[],neutralFrames:ReadonlyMap<string,JointFrame>,previous:readonly PhysicsSegmentPose[]=[],yaw=0,deltaYaw=0,manualFrames?:ReadonlyMap<string,JointFrame>):readonly PhysicsSegmentPose[]{
 const refs=new Map(reference.map(p=>[p.id,p])),old=new Map(previous.map(p=>[p.id,p])),out=new Map<string,PhysicsSegmentPose>();
 const bind=new Map(reference.map(p=>[p.id,boneFrame(p.a,p.b,[Math.sin(yaw),0,-Math.cos(yaw)])]));
 for(const p of pose){
  const n=refs.get(p.id),basis=bind.get(p.id),axis=sub(p.b,p.a);
  if(!n||!basis){out.set(p.id,p);continue;}
  let up=basis.y,forward=basis.z;
  const nf=neutralFrames.get(p.id),mf=manualFrames?.get(p.id);
  if(nf&&mf){up=remap(up,nf,mf);forward=remap(forward,nf,mf);}
  else if(Math.hypot(...axis)>1e-8){
   const prior=old.get(p.id)?.orientation;
   const before=prior?rotateAuthored(prior.up,deltaYaw):up,front=prior?rotateAuthored(prior.forward,deltaYaw):forward;
   up=norm(axis);forward=transport(front,before,up,norm(cross(before,front)));
  }else{
   const parentId=unit.transforms.get(p.id)?.parent,parent=parentId?out.get(parentId):undefined,ref=parentId?bind.get(parentId):undefined;
   if(parent?.orientation&&ref){const y=parent.orientation.up,z=parent.orientation.forward;const to={x:norm(cross(y,z)),y,z};up=remap(up,ref,to);forward=remap(forward,ref,to);}
   else {const prior=old.get(p.id)?.orientation;if(prior){up=rotateAuthored(prior.up,deltaYaw);forward=rotateAuthored(prior.forward,deltaYaw);}}
  }
  const f=boneFrame([0,0,0],up,forward);
  const collider=unit.anatomy.get(p.id)?.collider;
  out.set(p.id,{...p,...(collider?{collider}:{}),orientation:{up:f.y,forward:f.z}});
 }
 return [...out.values()];
}
