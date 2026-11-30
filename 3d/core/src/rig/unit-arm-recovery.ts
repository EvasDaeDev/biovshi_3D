import type {Vec3,PhysicsSegmentPose} from '../types.js';
export const UNIT_ARM_RECOVERY_TICKS=12;
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:Vec3,k:number):Vec3=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=(a:Vec3):Vec3=>{const n=Math.hypot(...a);return n>1e-10?mul(a,1/n):[0,-1,0];};
function direction(a:Vec3,b:Vec3,t:number):Vec3{
 const u=norm(a),v=norm(b),c=Math.max(-1,Math.min(1,dot(u,v)));
 if(t<=0)return u;if(t>=1)return v;
 if(c>.999999)return norm(add(mul(u,1-t),mul(v,t)));
 let axis=sub(v,mul(u,c));
 if(Math.hypot(...axis)<1e-8){const ref:Vec3=Math.abs(u[0])<.9?[1,0,0]:[0,0,1];axis=sub(ref,mul(u,dot(ref,u)));}
 const angle=Math.acos(c)*t;
 return add(mul(u,Math.cos(angle)),mul(norm(axis),Math.sin(angle)));
}
/** Recover a surviving contiguous prefix of an arm. Rotations interpolate
 * on the sphere, not by blending endpoints (which would shorten bones).
 * The proximal joint follows the current base; no detached ID is created. */
export function recoverUnitArm(base:readonly PhysicsSegmentPose[],from:readonly PhysicsSegmentPose[],chain:readonly string[],fraction:number):readonly PhysicsSegmentPose[]{
 if(fraction>=1)return base;
 const f=Math.max(0,fraction),t=f*f*(3-2*f),out=new Map(base.map(p=>[p.id,p])),old=new Map(from.map(p=>[p.id,p]));
 let anchor:Vec3|undefined;
 for(const id of chain){
  const p=out.get(id),start=old.get(id);if(!p||!start)break;
  const length=Math.hypot(...sub(p.b,p.a)),a=anchor??p.a;
  const b=length>1e-9?add(a,mul(direction(sub(start.b,start.a),sub(p.b,p.a),t),length)):a;
  out.set(id,{...p,a,b});anchor=b;
 }
 return [...out.values()];
}
