import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {JointPose,JointFrame} from './joint-rig.js';
import {STANDARD_ANATOMY} from './anatomy.js';
import {STANDARD_P4_LIMBS} from './p4-limb-layout.js';

export interface P4PoseBinding {readonly target:string;readonly source:string}
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const rotate=(v:Vec3,c:number,s:number):Vec3=>[c*v[0]-s*v[2],v[1],s*v[0]+c*v[2]];
const finite=(v:Vec3)=>v.length===3&&v.every(Number.isFinite);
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
  if(!finite(root)||![sourceYaw,targetYaw].every(Number.isFinite))throw Error('Invalid P4 pose frame');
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
  const local=this.unit.joints.solveDirected([0,0,0],directions),cy=Math.cos(targetYaw),sy=Math.sin(targetYaw);
  const vector=(v:Vec3)=>rotate(v,cy,sy),point=(v:Vec3):Vec3=>{const p=vector(v);return [p[0]+root[0],p[1]+root[1],p[2]+root[2]];};
  const frames=new Map<string,JointFrame>();
  for(const [id,f] of local.frames)frames.set(id,{...f,pivot:point(f.pivot),x:vector(f.x),y:vector(f.y),z:vector(f.z)});
  return {segments:local.segments.map(p=>({...p,a:point(p.a),b:point(p.b)})),frames};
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
