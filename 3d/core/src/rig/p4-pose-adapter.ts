import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {JointPose,JointFrame} from './joint-rig.js';
import {STANDARD_ANATOMY} from './anatomy.js';
import {STANDARD_P4_LIMBS} from './p4-limb-layout.js';
import {fitArticulatedSupports,type ArticulatedFootTarget,type ArticulatedSupportSample} from './articulated-support.js';
import {analyzeSupport} from './support.js';

export interface P4PoseBinding {readonly target:string;readonly source:string}
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const rotate=(v:Vec3,c:number,s:number):Vec3=>[c*v[0]-s*v[2],v[1],s*v[0]+c*v[2]];
const finite=(v:Vec3)=>v.length===3&&v.every(Number.isFinite);
function worldFrame(root:Vec3,yaw:number){
 if(!finite(root)||!Number.isFinite(yaw))throw Error('Invalid P4 pose frame');
 const c=Math.cos(yaw),s=Math.sin(yaw),vector=(v:Vec3)=>rotate(v,c,s),point=(v:Vec3):Vec3=>{const p=vector(v);return [p[0]+root[0],p[1]+root[1],p[2]+root[2]];};
 return {vector,point,localVector:(v:Vec3)=>rotate(v,c,-s),localPoint:(v:Vec3)=>rotate(sub(v,root),c,-s)};
}
function worldPose(local:JointPose,frame:ReturnType<typeof worldFrame>):JointPose{
 const {point,vector}=frame,frames=new Map<string,JointFrame>();
 for(const [id,f] of local.frames)frames.set(id,{...f,pivot:point(f.pivot),x:vector(f.x),y:vector(f.y),z:vector(f.z)});
 return {segments:local.segments.map(p=>({...p,a:point(p.a),b:point(p.b)})),frames};
}
/** Compile the target skeleton's direction bindings once. Only full P4
 * pose samples are valid, before live/detached filtering. The adapter does
 * not own a clock, locomotion commands, HP, or foot selection. Target
 * lengths, sockets and clamped joint angles remain those of the resource.
 * A direction is not a planted foot target: the common support solver
 * must run separately before a retargeted pose is admitted to live combat. */
export class P4PoseAdapter {
 private readonly bindings:readonly P4PoseBinding[];
 constructor(private readonly unit:CompiledUnitAnatomy,bindings:readonly P4PoseBinding[]){
  const seen=new Set<string>();
  this.bindings=Object.freeze(bindings.map(b=>{
   const target=unit.anatomy.get(b.target),source=STANDARD_ANATOMY.get(b.source);
   if(!target||target.nominalLength<=0||!source||source.nominalLength<=0||seen.has(b.target))throw Error('Invalid P4 pose binding: '+b.target);
   seen.add(b.target);return Object.freeze({...b});
  }));
  if(unit.anatomy.segments.some(p=>p.nominalLength>0&&!seen.has(p.id)))throw Error('Incomplete P4 pose binding');
 }
 sample(pose:readonly PhysicsSegmentPose[],sourceYaw:number,root:Vec3,targetYaw=sourceYaw):JointPose{
  return worldPose(this.localPose(pose,sourceYaw),worldFrame(root,targetYaw));
 }
 /** Independent world-space foot targets are owned by the locomotion
  * controller. This solves geometry only and fails transactionally. */
 sampleSupported(pose:readonly PhysicsSegmentPose[],sourceYaw:number,root:Vec3,targetYaw:number,targets:readonly ArticulatedFootTarget[],ground:(x:number,z:number)=>number):ArticulatedSupportSample|null{
  const frame=worldFrame(root,targetYaw),localGround=(x:number,z:number)=>{const p=frame.point([x,0,z]);return ground(p[0],p[2])-root[1];};
  const fitted=fitArticulatedSupports(this.unit,this.localPose(pose,sourceYaw),targets.map(t=>({...t,point:frame.localPoint(t.point),pole:frame.localVector(t.pole)})),localGround);
  if(!fitted)return null;
  const result=worldPose(fitted,frame),eligible=new Set(targets.filter(t=>t.planted).map(t=>this.unit.limbs.get(t.limbId)!.chain[2]!));
  // Contact patches are a world-axis approximation. Recompute them after
  // yaw rather than rotating a local hull with a different discretization.
  const support=analyzeSupport(result.segments,ground,eligible);
  if([...eligible].some(id=>!support.contacts.some(c=>c.segmentId===id)))return null;
  return {pose:result,support};
 }
 private localPose(pose:readonly PhysicsSegmentPose[],sourceYaw:number):JointPose{
  if(!Number.isFinite(sourceYaw))throw Error('Invalid P4 pose frame');
  const source=new Map(pose.map(p=>[p.id,p]));
  if(source.size!==pose.length)throw Error('Duplicate P4 pose segment');
  for(const def of STANDARD_ANATOMY.segments){const p=source.get(def.id);if(!p||!finite(p.a)||!finite(p.b))throw Error('Missing or invalid P4 pose segment: '+def.id);}
  const c=Math.cos(sourceYaw),s=-Math.sin(sourceYaw),directions=new Map<string,Vec3>();
  for(const b of this.bindings){
   const p=source.get(b.source);
   if(!p||!finite(p.a)||!finite(p.b))throw Error('Missing or invalid P4 pose segment: '+b.source);
   const axis=sub(p.b,p.a);
   if(Math.hypot(...axis)<1e-8)throw Error('Degenerate P4 pose segment: '+b.source);
   directions.set(b.target,rotate(axis,c,s));
  }
  return this.unit.joints.solveDirected([0,0,0],directions);
 }
}
/** Resource-derived binding for the shipped articulated boss skeletons:
 * a central root-to-eye chain, point tips and two-bone lateral limbs.
 * Side comes from the signed socket offset, not a string prefix. More
 * general creatures can supply explicit bindings instead. Multiple limbs
 * may share a directional sample, but NOT a live support/attack channel. */
export function bindArticulatedP4Pose(unit:CompiledUnitAnatomy):readonly P4PoseBinding[]{
 const bindings:P4PoseBinding[]=[];
 const eye=unit.document.eyes,neck=unit.transforms.get(eye)?.parent;
 if(!neck||unit.anatomy.get(eye)?.nominalLength!==0)throw Error('Unsupported P4 central chain');
 let current:string|null=neck;
 while(current!==null){
  const part=unit.anatomy.get(current),link=unit.transforms.get(current);
  if(!part||!link||part.nominalLength<=0)throw Error('Unsupported P4 central chain');
  bindings.push({target:current,source:current===neck?'neck':'abdomen'});
  current=link.parent;
 }
 for(const limb of unit.limbs.limbs){
  const [upper,lower,tip]=limb.chain;
  const offset=upper?unit.transforms.get(upper)?.offset:undefined;
  if(limb.chain.length!==3||!upper||!lower||!tip||unit.anatomy.get(tip)?.nominalLength!==0||!offset||Math.abs(offset[0])<1e-8)throw Error('Unsupported P4 directional limb: '+limb.id);
  const source=STANDARD_P4_LIMBS[offset[0]<0?'L':'R'][limb.role].chain;
  bindings.push({target:upper,source:source[0]!},{target:lower,source:source[1]!});
 }
 // Completeness and overlap are also checked by the adapter constructor.
 return bindings;
}
