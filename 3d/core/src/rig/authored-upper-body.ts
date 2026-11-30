import type {Vec3,PhysicsSegmentPose} from '../types.js';
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale=(a:Vec3,k:number):Vec3=>[a[0]*k,a[1]*k,a[2]*k];
const mix=(a:Vec3,b:Vec3,w:number):Vec3=>add(scale(a,1-w),scale(b,w));
const unit=(a:Vec3,fallback:Vec3):Vec3=>{const n=Math.hypot(...a);return n>1e-8?scale(a,1/n):fallback;};
const mid=(p:PhysicsSegmentPose):Vec3=>scale(add(p.a,p.b),.5);
export const rotateAuthored=(v:Vec3,yaw:number):Vec3=>[Math.cos(yaw)*v[0]-Math.sin(yaw)*v[2],v[1],Math.sin(yaw)*v[0]+Math.cos(yaw)*v[2]];
/** Preserve authored neck direction and skull offset independently instead
 * of forcing both onto the procedural neck axis. Keep the nominal neck
 * length; shared T-pose mounting offsets are applied by the caller later. */
export function applyAuthoredNeck(pose:readonly PhysicsSegmentPose[],reference:ReadonlyMap<string,PhysicsSegmentPose>|undefined,yaw:number,weight:number):readonly PhysicsSegmentPose[]{
 if(!reference||weight<=1e-6)return pose;
 const n=pose.find(p=>p.id==='neck'),h=pose.find(p=>p.id==='head'),c=pose.find(p=>p.id==='chest');
 const rn=reference.get('neck'),rh=reference.get('head'),rc=reference.get('chest');
 if(!n||!h||!c||!rn||!rh||!rc)return pose;
 const old=sub(n.b,n.a),wanted=rotateAuthored(sub(rn.b,rn.a),yaw),direction=unit(mix(unit(old,[0,1,0]),unit(wanted,[0,1,0]),weight),unit(old,[0,1,0]));
 const origin=mix(n.a,add(mid(c),rotateAuthored(sub(rn.a,mid(rc)),yaw)),weight);
 const end=add(origin,scale(direction,Math.hypot(...old)));
 const head=add(end,mix(sub(h.a,n.b),rotateAuthored(sub(rh.a,rn.b),yaw),weight));
 return pose.map(p=>p===n?{...p,a:origin,b:end}:p===h?{...p,a:head,b:head}:p);
}
