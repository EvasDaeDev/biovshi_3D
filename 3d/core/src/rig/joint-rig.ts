import type {AnatomyGraph,AnatomySegment} from './anatomy-graph.js';
import type {TransformGraph,TransformLink} from './transform-graph.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import {poseRotation} from './pose-joints.js';

/** Intrinsic XYZ parameters use the existing editor's R_x R_y R_z
 * convention. Limits constrain motion relative to bind, in radians.
 * Lock an axis by making min and max identical. Not Rapier constraints. */
export interface JointDefinition {
 readonly id:string;
 readonly bind:Vec3;
 readonly min:Vec3;
 readonly max:Vec3;
}
export interface JointFrame {
 readonly pivot:Vec3;
 readonly x:Vec3;
 readonly y:Vec3;
 readonly z:Vec3;
 readonly angles:Vec3;
}
export interface JointPose {
 readonly segments:readonly PhysicsSegmentPose[];
 readonly frames:ReadonlyMap<string,JointFrame>;
}
type Basis=Pick<JointFrame,'x'|'y'|'z'>;
const zero:Vec3=[0,0,0];
const identity:Basis={x:[1,0,0],y:[0,1,0],z:[0,0,1]};
const vec=(v:unknown):v is Vec3=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));
const copy=(v:Vec3):Vec3=>Object.freeze([...v]) as Vec3;
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:Vec3,s:number):Vec3=>[a[0]*s,a[1]*s,a[2]*s];
const apply=(b:Basis,v:Vec3):Vec3=>[
 b.x[0]*v[0]+b.y[0]*v[1]+b.z[0]*v[2],
 b.x[1]*v[0]+b.y[1]*v[1]+b.z[1]*v[2],
 b.x[2]*v[0]+b.y[2]*v[1]+b.z[2]*v[2]];
const rotate=(angles:Vec3):Basis=>{
 const fn=poseRotation(angles);
 return {x:fn(identity.x),y:fn(identity.y),z:fn(identity.z)};
};
const compose=(a:Basis,b:Basis):Basis=>({x:apply(a,b.x),y:apply(a,b.y),z:apply(a,b.z)});
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/** Direction-only target, in the parent's composed bind basis. Axial
 * twist is deliberately zero; a capsule axis cannot determine roll.
 * A hinge chooses the reachable angle with the closest periodic X angle. */
function directionAngles(d:Vec3,basis:Basis,def:JointDefinition):Vec3{
 const n=Math.hypot(...d),v:Vec3=[dot(d,basis.x)/n,dot(d,basis.y)/n,dot(d,basis.z)/n];
 const x=Math.hypot(v[1],v[2])>1e-10?Math.atan2(v[2],v[1]):0;
 let best=0,score=-Infinity;
 for(const a of [x,x+2*Math.PI,x-2*Math.PI]){
  const c=Math.max(def.min[0],Math.min(def.max[0],a)),s=Math.cos(c-x);
  if(s>score){best=c;score=s;}
 }
 return [best,0,Math.asin(Math.max(-1,Math.min(1,-v[0])))];
}
interface CompiledJoint {
 readonly def:JointDefinition;
 readonly bind:Basis;
 readonly link:TransformLink;
 readonly part:AnatomySegment;
}
/** Forward kinematics for a configured complete capsule rig. Child sockets
 * inherit the parent's full orientation, including roll on point segments.
 * The root position is the root pivot, not the capsule centre. */
export class JointRig {
 private readonly joints=new Map<string,CompiledJoint>();
 private readonly ordered:readonly CompiledJoint[];
 constructor(anatomy:AnatomyGraph,graph:TransformGraph,definitions:readonly JointDefinition[]){
  if(!Array.isArray(definitions)||definitions.length!==anatomy.segments.length||graph.links.length!==anatomy.segments.length)
   throw Error('Incomplete joint rig');
  // Array.isArray narrows readonly arrays to any[]; restore the declared
  // element type while retaining the runtime check above.
  for(const raw of definitions as readonly JointDefinition[]){
   const part=raw&&anatomy.get(raw.id),link=raw&&graph.get(raw.id);
   if(!part||!link||this.joints.has(raw.id))throw Error('Unknown or duplicate joint ID');
   if(!vec(raw.bind)||!vec(raw.min)||!vec(raw.max)||raw.bind.some(v=>Math.abs(v)>Math.PI*2)||
    raw.min.some((v,i)=>v < -Math.PI||v>raw.max[i]!||v>0)||
    raw.max.some(v=>v>Math.PI||v<0))throw Error('Invalid joint angle limits: '+raw.id);
   const def=Object.freeze({id:raw.id,bind:copy(raw.bind),min:copy(raw.min),max:copy(raw.max)});
   this.joints.set(raw.id,{def,bind:rotate(def.bind),link,part});
  }
  this.ordered=Object.freeze(graph.order.map(id=>{
   const joint=this.joints.get(id);if(!joint)throw Error('Unknown transform joint: '+id);return joint;
  }));
 }
 get(id:string):JointDefinition|undefined{return this.joints.get(id)?.def;}
 clamp(id:string,angles:Vec3):Vec3{
  const def=this.get(id);
  if(!def||!vec(angles))throw Error('Invalid joint request: '+id);
  return [Math.max(def.min[0],Math.min(def.max[0],angles[0])),
   Math.max(def.min[1],Math.min(def.max[1],angles[1])),
   Math.max(def.min[2],Math.min(def.max[2],angles[2]))];
 }
 solve(root:Vec3,angles:ReadonlyMap<string,Vec3>=new Map()):JointPose{
  if(!vec(root))throw Error('Invalid joint rig root');
  for(const [id,value] of angles)if(!this.joints.has(id)||!vec(value))throw Error('Invalid joint request: '+id);
  return this.evaluate(root,angles);
 }
 /** Reuse the FK graph and clamp every joint. Desired axes are in rig
  * coordinates, not local joint angles; impossible axes are approximated.
  * Unspecified joints retain bind. No IK, foot contact or motion state. */
 solveDirected(root:Vec3,directions:ReadonlyMap<string,Vec3>):JointPose{
  if(!vec(root))throw Error('Invalid joint rig root');
  for(const [id,value] of directions)if(!this.joints.has(id)||!vec(value)||!Number.isFinite(Math.hypot(...value))||Math.hypot(...value)<1e-8)throw Error('Invalid joint direction: '+id);
  return this.evaluate(root,undefined,directions);
 }
 private evaluate(root:Vec3,angles?:ReadonlyMap<string,Vec3>,directions?:ReadonlyMap<string,Vec3>):JointPose{
  const frames=new Map<string,JointFrame>(),parts=new Map<string,PhysicsSegmentPose>();
  for(const {def,bind,link,part} of this.ordered){
   const parent=link.parent===null?undefined:frames.get(link.parent)!;
   const desired=directions?.get(def.id);
   const local=this.clamp(def.id,desired?directionAngles(desired,compose(parent??identity,bind),def):angles?.get(def.id)??zero);
   const basis=compose(parent??identity,compose(bind,rotate(local)));
   let pivot:Vec3=[...root];
   if(parent){
    const p=parts.get(link.parent!)!,axisOffset=partOffset(p,link.parentT);
    pivot=add(axisOffset,apply(parent,link.offset??zero));
   }
   const a=add(pivot,mul(basis.y,-part.nominalLength*link.childT));
   const b=add(pivot,mul(basis.y,part.nominalLength*(1-link.childT)));
   parts.set(def.id,{id:def.id,a,b,radius:part.radius,...(part.collider?{collider:part.collider}:{})});
   frames.set(def.id,{pivot,...basis,angles:local});
  }
  return {segments:[...parts.values()],frames};
 }
}
function partOffset(p:PhysicsSegmentPose,t:number):Vec3{
 if(t===0)return p.a;if(t===1)return p.b;
 return [p.a[0]+(p.b[0]-p.a[0])*t,p.a[1]+(p.b[1]-p.a[1])*t,p.a[2]+(p.b[2]-p.a[2])*t];
}
