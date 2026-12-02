import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import {boneFrame} from './bone-frame.js';
import {bindP4Limbs,type P4LimbLayout} from './p4-limb-layout.js';
interface ArmMount {readonly anchor:string;readonly parts:readonly PhysicsSegmentPose[]}
export interface AdditionalArmMounts {
 readonly layout:P4LimbLayout;
 readonly transforms:CompiledUnitAnatomy['transforms'];
 readonly mounts:readonly ArmMount[];
 readonly anchorBySegment:ReadonlyMap<string,string>;
 readonly anchors:ReadonlySet<string>;
}
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const mid=(a:Vec3,b:Vec3):Vec3=>[(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5];
/** Compile each independently authored arm into its own spine anchor
 * frame. No duplicate arm state, IK, damage rules or combat controller. */
export function compileAdditionalArmMounts(unit:CompiledUnitAnatomy):AdditionalArmMounts{
 const layout=bindP4Limbs(unit.limbs,true),rest=unit.joints.solve([0,0,0]);
 const byId=new Map(rest.segments.map(p=>[p.id,p]));
 const anchorBySegment=new Map<string,string>(),anchors=new Set<string>();
 const mounts=(layout.additionalArms??[]).map(({limb})=>{
  const anchor=byId.get(limb.anchor)!,frame=rest.frames.get(limb.anchor)!,center=mid(anchor.a,anchor.b);
  anchors.add(limb.anchor);
  const local=(point:Vec3):Vec3=>{const d=sub(point,center);return [dot(d,frame.x),dot(d,frame.y),dot(d,frame.z)];};
  const parts=limb.chain.map(id=>{const p=byId.get(id)!;anchorBySegment.set(id,limb.anchor);return {id,a:local(p.a),b:local(p.b),radius:p.radius};});
  return {anchor:limb.anchor,parts};
 });
 return {layout,transforms:unit.transforms,mounts,anchorBySegment,anchors};
}
/** Nominal P4 pose, before the normal strike/IK path. Use the actual
 * spine segment's position and axis, not a second full-body FK sample.
 * Rebuild a partial chain only from its contiguous live prefix. */
export function mountAdditionalArms(pose:readonly PhysicsSegmentPose[],mounts:AdditionalArmMounts,yaw:number,active?:readonly string[]):readonly PhysicsSegmentPose[]{
 if(!mounts.mounts.length)return pose;
 const byId=new Map(pose.map(p=>[p.id,p]));
 if(pose.some(p=>mounts.anchorBySegment.has(p.id)))throw Error('Additional arms already mounted');
 const extra:PhysicsSegmentPose[]=[];
 const back:Vec3=[-Math.sin(yaw),0,Math.cos(yaw)];
 for(const mount of mounts.mounts){
  const anchor=byId.get(mount.anchor);if(!anchor||active&&!active.includes(anchor.id))continue;
  const f=boneFrame(anchor.a,anchor.b,back);
  const point=([x,y,z]:Vec3):Vec3=>add(f.center,[f.x[0]*x+f.y[0]*y+f.z[0]*z,f.x[1]*x+f.y[1]*y+f.z[1]*z,f.x[2]*x+f.y[2]*y+f.z[2]*z]);
  for(const p of mount.parts){if(active&&!active.includes(p.id))break;extra.push({...p,a:point(p.a),b:point(p.b)});}
 }
 return [...pose,...extra];
}
