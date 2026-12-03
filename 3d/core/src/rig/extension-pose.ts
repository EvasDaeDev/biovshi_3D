import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {LAB_SEGMENTS} from './anatomy.js';
import {boneFrame} from './bone-frame.js';
import {poseRotation} from './pose-joints.js';
export const EXTENSION_POSE_SLOTS=['stance','combatGuard','aggressive','stalk','freeze','balance','kick','punch','headbutt','hurt','jump'] as const;
export type ExtensionPoseSlot=typeof EXTENSION_POSE_SLOTS[number];
export interface ExtensionPoseDocument {
 readonly schemaVersion:1;
 readonly unitType:string;
 /** Angles are local additive corrections to the sampled P4 pose, in radians. */
 readonly slots:Readonly<Partial<Record<ExtensionPoseSlot,Readonly<Record<string,Vec3>>>>>;
}
export interface ExtensionPoseProfile {
 readonly document:ExtensionPoseDocument;
 readonly unit:CompiledUnitAnatomy;
 readonly descendants:ReadonlyMap<string,ReadonlySet<string>>;
}
const standard=new Set<string>(LAB_SEGMENTS.map(p=>p.id));
export const extensionJointIds=(unit:CompiledUnitAnatomy)=>unit.transforms.order.filter(id=>!standard.has(id));
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const zero:Vec3=[0,0,0];
/** Validate the exact resource identity, supported slot and real joint
 * limit before admitting local drafts to the common P4 pose pipeline. */
export function compileExtensionPose(value:unknown,unitType:string,unit:CompiledUnitAnatomy):ExtensionPoseProfile{
 if(!record(value)||value.schemaVersion!==1||value.unitType!==unitType||!record(value.slots))throw Error('Invalid extension pose resource');
 const ids=extensionJointIds(unit),allowed=new Set(ids),slots:Partial<Record<ExtensionPoseSlot,Readonly<Record<string,Vec3>>>>={};
 for(const [name,raw] of Object.entries(value.slots)){
  if(!(EXTENSION_POSE_SLOTS as readonly string[]).includes(name)||!record(raw))throw Error('Invalid extension pose slot');
  const pairs:[string,Vec3][]=[];
  for(const [id,v] of Object.entries(raw)){
   if(!allowed.has(id)||!Array.isArray(v)||v.length!==3||!v.every(n=>typeof n==='number'&&Number.isFinite(n)))throw Error('Invalid extension pose joint '+id);
   const angle:[number,number,number]=[v[0],v[1],v[2]],limit=unit.joints.get(id)!;
   if(angle.some((n,i)=>n<limit.min[i]!-1e-8||n>limit.max[i]!+1e-8))throw Error('Extension pose exceeds joint limits: '+id);
   pairs.push([id,unit.joints.clamp(id,angle)]);
  }
  slots[name as ExtensionPoseSlot]=Object.freeze(Object.fromEntries(pairs));
 }
 const descendants=new Map<string,ReadonlySet<string>>();
 for(const id of ids){
  const chain=new Set<string>([id]);
  for(const child of unit.transforms.order){const parent=unit.transforms.get(child)!.parent;if(parent&&chain.has(parent))chain.add(child);}
  descendants.set(id,chain);
 }
 return {unit,document:Object.freeze({schemaVersion:1,unitType,slots:Object.freeze(slots)}),descendants};
}
export function blendExtensionPose(profile:ExtensionPoseProfile,weights:readonly (readonly [ExtensionPoseSlot,number])[]):ReadonlyMap<string,Vec3>{
 const result=new Map<string,Vec3>();
 for(const [slot,weight] of weights){
  if(!weight)continue;
  for(const [id,a] of Object.entries(profile.document.slots[slot]??{})){
   const old=result.get(id)??zero;
   result.set(id,[old[0]+a[0]*weight,old[1]+a[1]*weight,old[2]+a[2]*weight]);
  }
 }
 return result;
}
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/** Rotate the actual segment and transform descendants around the inherited
 * pivot. The geometry/IK owns lengths and contacts, not this authoring layer.
 * Work only on surviving IDs; no reconstruction of severed segments. */
export function applyExtensionPose(pose:readonly PhysicsSegmentPose[],profile:ExtensionPoseProfile,angles:ReadonlyMap<string,Vec3>,yaw:number):readonly PhysicsSegmentPose[]{
 if(![...angles.values()].some(v=>v.some(Boolean)))return pose;
 const parts=new Map(pose.map(p=>[p.id,p]));
 for(const [id,descendants] of profile.descendants){
  const raw=angles.get(id),part=parts.get(id);if(!raw||!part||!raw.some(Boolean))continue;
  const local=profile.unit.joints.clamp(id,raw),link=profile.unit.transforms.get(id)!;
  const frame=boneFrame(part.a,part.b,[-Math.sin(yaw),0,Math.cos(yaw)]),pivot:Vec3=[part.a[0]+(part.b[0]-part.a[0])*link.childT,part.a[1]+(part.b[1]-part.a[1])*link.childT,part.a[2]+(part.b[2]-part.a[2])*link.childT];
  const rotation=poseRotation(local);
  const rotate=(v:Vec3):Vec3=>{
   const [x,y,z]=rotation([dot(v,frame.x),dot(v,frame.y),dot(v,frame.z)]);
   return [frame.x[0]*x+frame.y[0]*y+frame.z[0]*z,frame.x[1]*x+frame.y[1]*y+frame.z[1]*z,frame.x[2]*x+frame.y[2]*y+frame.z[2]*z];
  };
  const point=(v:Vec3)=>add(pivot,rotate(sub(v,pivot)));
  for(const child of descendants){
   const p=parts.get(child);if(!p)continue;
   const orientation=p.orientation??(child===id&&frame.length<1e-8?{up:frame.y,forward:frame.z}:undefined);
   parts.set(child,{...p,a:point(p.a),b:point(p.b),...(orientation?{orientation:{up:rotate(orientation.up),forward:rotate(orientation.forward)}}:{})});
  }
 }
 return pose.map(p=>parts.get(p.id)!);
}
/** Extra leg stance edits influence future step goals, never force a
 * currently planted foot to move. The same normal IK still solves knees. */
export function extensionFootOffsets(before:readonly PhysicsSegmentPose[],after:readonly PhysicsSegmentPose[],profile:ExtensionPoseProfile):ReadonlyMap<string,Vec3>{
 const result=new Map<string,Vec3>();
 if(before===after)return result;
 for(const limb of profile.unit.limbs.limbs){
  if(limb.role!=='leg'||standard.has(limb.chain[0]!))continue;
  const id=limb.chain.at(-1),a=before.find(p=>p.id===id),b=after.find(p=>p.id===id);if(!a||!b)continue;
  const x=b.a[0]-a.a[0],z=b.a[2]-a.a[2],n=Math.hypot(x,z),scale=n>.15?.15/n:1;
  if(n>1e-8)result.set(limb.id,[x*scale,0,z*scale]);
 }
 return result;
}
