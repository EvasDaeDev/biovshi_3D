import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {capsuleContact} from '../collision/capsule-contact.js';
import {physicalCapsule} from '../rig/shared-anatomy.js';
import {closestAim} from './punch-choice.js';
export interface UnitAim {readonly yaw:number;readonly pitch:number;readonly role:'arm'|'leg'}
export interface UnitAimTarget {readonly id:number;readonly parts:readonly PhysicsSegmentPose[]}
export interface UnitAimHit {readonly targetId:number;readonly segmentId:string;readonly aim:Vec3;readonly radius:number;readonly distance:number}
export const UNIT_VIEW_REACH=3;
const point=(v:Vec3)=>({x:v[0],y:v[1],z:v[2]});
export function unitViewDirection(yaw:number,pitch:number):Vec3{
 if(!Number.isFinite(yaw)||!Number.isFinite(pitch))throw Error('Invalid view angles');
 const p=Math.max(-1.35,Math.min(1.35,pitch));
 return [Math.sin(yaw)*Math.cos(p),Math.sin(p),-Math.cos(yaw)*Math.cos(p)];
}
/** Closest capsule intersecting a narrow view ray. Binary search the first
 * intersecting prefix, using the existing capsule solver. Selection alone
 * never deals damage; actual thrust still has to contact the target. */
export function unitAimHit(origin:Vec3,direction:Vec3,targets:readonly UnitAimTarget[],visible:(a:Vec3,b:Vec3)=>boolean=()=>true):UnitAimHit|null{
 const n=Math.hypot(...direction);
 if(![...origin,...direction].every(Number.isFinite)||Math.abs(n-1)>1e-6)throw Error('Invalid view ray');
 const end=(t:number):Vec3=>[origin[0]+direction[0]*t,origin[1]+direction[1]*t,origin[2]+direction[2]*t];
 let best:UnitAimHit|null=null;
 for(const target of targets)for(const raw of target.parts){
  const p=physicalCapsule(raw),shape={a:point(p.a),b:point(p.b),r:p.radius};
  const meets=(t:number)=>capsuleContact({a:point(origin),b:point(end(t)),r:.025},shape)!==null;
  let lo:number=0,hi:number=best?.distance??UNIT_VIEW_REACH;
  if(!meets(hi))continue;
  for(let i=0;i<16;i++){const m:number=(lo+hi)*.5;if(meets(m))hi=m;else lo=m;}
  const entry=end(hi),aim=closestAim(entry,p);
  if(!visible(origin,entry)||!visible(origin,aim))continue;
  if(!best||hi<best.distance-1e-5)best={targetId:target.id,segmentId:p.id,aim,radius:p.radius,distance:hi};
 }
 return best;
}
