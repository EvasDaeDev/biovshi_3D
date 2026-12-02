import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {SpineExtension} from '../session/spine-extension.js';
type Transform=(point:Vec3)=>Vec3;
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const yaw=(v:Vec3,a:number):Vec3=>[v[0]*Math.cos(a)+v[2]*Math.sin(a),v[1],-v[0]*Math.sin(a)+v[2]*Math.cos(a)];
const pitch=(v:Vec3,a:number):Vec3=>[v[0],v[1]*Math.cos(a)-v[2]*Math.sin(a),v[1]*Math.sin(a)+v[2]*Math.cos(a)];
/** The lumbar transform already rotates the original abdomen at its lower
 * attachment. Each subsequent joint rotates its own segment and all upper
 * descendants around its inherited pivot. Thorax owns the last local pitch.
 * Accumulate the common transverse-axis rotation instead of recursively
 * reevaluating all ancestor transforms for every endpoint. */
export function articulateSpine(pose:readonly PhysicsSegmentPose[],spine:SpineExtension,abdomen:PhysicsSegmentPose,body:Transform,localYaw:number,flex:number,thoraxPitch:number,branchAnchors?:ReadonlySet<string>){
 const parts=new Map<string,PhysicsSegmentPose>(),byId=new Map(pose.map(p=>[p.id,p]));
 const branches=branchAnchors?.size?new Map<string,Transform>():undefined;
 let from=body(abdomen.b),to=from,angle=0;
 const map=(point:Vec3):Vec3=>angle===0?add(to,sub(point,from)):add(to,yaw(pitch(yaw(sub(point,from),localYaw),angle),-localYaw));
 const transform=(point:Vec3):Vec3=>map(body(point));
 const joint=(point:Vec3,delta:number)=>{
  const source=body(point),target=map(source);
  from=source;to=target;angle+=delta;
 };
 parts.set(abdomen.id,{...abdomen,a:body(abdomen.a),b:body(abdomen.b)});
 let tip=abdomen;
 for(const id of spine.segmentIds){
  const part=byId.get(id);if(!part)continue;
  const limit=spine.unit.joints.get(id)!;
  joint(part.a,limit.min[0]*flex);
  parts.set(id,{...part,a:to,b:transform(part.b)});
  // Capture this joint's cumulative transform before rotating its child.
  // Grafted limbs must follow their own parent, not the uppermost chest.
  if(branches&&branchAnchors?.has(id)){
   const origin=from,dest=to,rotation=angle;
   branches.set(id,(point:Vec3)=>{const d=sub(body(point),origin);return add(dest,rotation===0?d:yaw(pitch(yaw(d,localYaw),rotation),-localYaw));});
  }
  tip=part;
 }
 joint(tip.b,thoraxPitch);
 return {parts,upper:transform,branches};
}
