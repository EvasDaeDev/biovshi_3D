import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {JointFrame} from './joint-rig.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';

export interface RagdollHinge {
 readonly id:string;
 readonly axis:Vec3;
 readonly flexion:number;
 readonly min:number;
 readonly max:number;
}
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const normalize=(a:Vec3):Vec3|null=>{const n=Math.hypot(...a);return n>1e-8?[a[0]/n,a[1]/n,a[2]/n]:null;};
/** Compile only observable zero-bind, positive X hinges. In manual FK the
 * joint frame carries its actual axis; the diagnostic walking IK bends
 * toward a positive flexion, so the two capsule directions define the
 * axis. Straight bones use the supplied frame, never an arbitrary world
 * axis. Rapier bodies start at identity rotation; limits must therefore
 * be relative to the captured pose, not to the neutral bind. */
export function captureRagdollHinges(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],
 frames:ReadonlyMap<string,JointFrame>,walking=false):readonly RagdollHinge[]{
 const parts=new Map(pose.map(p=>[p.id,p])),result:RagdollHinge[]=[];
 for(const p of pose){
  const def=unit.joints.get(p.id),parentId=unit.transforms.get(p.id)?.parent;
  if(!def||!parentId||def.bind.some(v=>v!==0)||def.min.some(v=>v!==0)||def.max[0]<=0||def.max[0]>=Math.PI||def.max[1]!==0||def.max[2]!==0)continue;
  const parent=parts.get(parentId),frame=frames.get(p.id);
  if(!parent||!frame)continue;
  const u=normalize(sub(parent.b,parent.a)),v=normalize(sub(p.b,p.a));
  if(!u||!v)continue;
  const bend=cross(u,v),bendAxis=normalize(bend);
  const reference=frame.x,d=dot(reference,u);
  const referenceAxis=normalize([reference[0]-d*u[0],reference[1]-d*u[1],reference[2]-d*u[2]]);
  const axis=walking&&bendAxis?bendAxis:referenceAxis;
  if(!axis)continue;
  // Do not impose a hinge if the captured pose contradicts its plane or
  // limits. A spherical fallback preserves geometry without a sudden snap.
  if(Math.abs(dot(axis,v))>1e-5)continue;
  const angle=Math.atan2(dot(bend,axis),dot(u,v));
  if(angle < -1e-5||angle>def.max[0]+1e-5)continue;
  const flexion=Math.max(0,Math.min(def.max[0],angle));
  result.push({id:p.id,axis,flexion,min:-flexion,max:def.max[0]-flexion});
 }
 return result;
}
