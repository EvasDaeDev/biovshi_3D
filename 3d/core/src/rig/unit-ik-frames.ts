import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {JointFrame} from './joint-rig.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {poseRotation} from './pose-joints.js';
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(a:Vec3):Vec3|null=>{const n=Math.hypot(...a);return n>1e-8?[a[0]/n,a[1]/n,a[2]/n]:null;};
const projected=(a:Vec3,y:Vec3):Vec3|null=>{const d=dot(a,y);return norm([a[0]-d*y[0],a[1]-d*y[1],a[2]-d*y[2]]);};
const pivot=(p:PhysicsSegmentPose,t:number):Vec3=>[p.a[0]+(p.b[0]-p.a[0])*t,p.a[1]+(p.b[1]-p.a[1])*t,p.a[2]+(p.b[2]-p.a[2])*t];
const apply=(f:JointFrame,v:Vec3):Vec3=>[f.x[0]*v[0]+f.y[0]*v[1]+f.z[0]*v[2],f.x[1]*v[0]+f.y[1]*v[1]+f.z[1]*v[2],f.x[2]*v[0]+f.y[2]*v[1]+f.z[2]*v[2]];
/** Reconstruct a right-handed orientation at handoff, not in every IK
 * candidate. Knee plane determines positive X; straight legs use bind X.
 * A point foot has no observable rotation: inherit lower-leg bind instead.
 * Unsupported or ambiguous chains are omitted rather than guessed. */
export function captureUnitIKFrames(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],neutral:ReadonlyMap<string,JointFrame>):ReadonlyMap<string,JointFrame>{
 const parts=new Map(pose.map(p=>[p.id,p])),frames=new Map<string,JointFrame>();
 for(const p of pose){
  const f=neutral.get(p.id),link=unit.transforms.get(p.id);
  if(f&&link)frames.set(p.id,{...f,pivot:pivot(p,link.childT)});
 }
 for(const limb of unit.limbs.limbs){
  if(limb.role!=='leg')continue;
  for(const id of limb.chain)frames.delete(id);
  if(limb.chain.length!==3)continue;
  const [u,l,f]=limb.chain as readonly [string,string,string],upper=parts.get(u),lower=parts.get(l),foot=parts.get(f);
  const ref=neutral.get(u),ul=unit.transforms.get(u),ll=unit.transforms.get(l),fl=unit.transforms.get(f),ld=unit.joints.get(l),fd=unit.joints.get(f);
  if(!upper||!ref||!ul)continue;
  // A severed leg is no longer driven by IK and retains neutral orientation.
  if(!lower||!foot){
   for(const id of limb.chain){const p=parts.get(id),n=neutral.get(id),link=unit.transforms.get(id);if(p&&n&&link){const y=norm(sub(p.b,p.a));if(y&&dot(y,n.y)<1-1e-7)continue;frames.set(id,{...n,pivot:pivot(p,link.childT)});}}
   continue;
  }
  if(!ll||!fl||!ld||!fd||ll.parent!==u||fl.parent!==l||ld.bind.some(Boolean)||ld.min.some(Boolean)||ld.max[1]!==0||ld.max[2]!==0||Math.hypot(...sub(foot.b,foot.a))>1e-8)continue;
  const uy=norm(sub(upper.b,upper.a)),ly=norm(sub(lower.b,lower.a));
  if(!uy||!ly)continue;
  const x=norm(cross(uy,ly))??projected(ref.x,uy);
  if(!x)continue;
  const ux=projected(x,uy),lx=projected(x,ly);
  if(!ux||!lx)continue;
  const uz=norm(cross(ux,uy)),lz=norm(cross(lx,ly));
  if(!uz||!lz)continue;
  const upperFrame:JointFrame={pivot:pivot(upper,ul.childT),x:ux,y:uy,z:uz,angles:[0,0,0]};
  const lowerFrame:JointFrame={pivot:pivot(lower,ll.childT),x:lx,y:ly,z:lz,angles:[Math.atan2(dot(cross(uy,ly),x),dot(uy,ly)),0,0]};
  const r=poseRotation(fd.bind);
  frames.set(u,upperFrame);frames.set(l,lowerFrame);
  frames.set(f,{pivot:pivot(foot,fl.childT),x:apply(lowerFrame,r([1,0,0])),y:apply(lowerFrame,r([0,1,0])),z:apply(lowerFrame,r([0,0,1])),angles:[0,0,0]});
 }
 return frames;
}
