import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {Vec3} from '../types.js';
import type {JointFrame,JointPose} from './joint-rig.js';
import {poseRotation} from './pose-joints.js';
import {replantSupportChain} from './support-chain.js';
import {captureUnitIKFrames} from './unit-ik-frames.js';
import type {SupportState} from './support.js';

export interface ArticulatedFootTarget {readonly limbId:string;readonly point:Vec3;readonly pole:Vec3;readonly planted:boolean}
export interface ArticulatedSupportSample {readonly pose:JointPose;readonly support:SupportState}
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const distance=(a:Vec3,b:Vec3)=>Math.hypot(...sub(a,b));
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const finite=(v:Vec3)=>v.length===3&&v.every(Number.isFinite);
const apply=(f:JointFrame,v:Vec3):Vec3=>[f.x[0]*v[0]+f.y[0]*v[1]+f.z[0]*v[2],f.x[1]*v[0]+f.y[1]*v[1]+f.z[1]*v[2],f.x[2]*v[0]+f.y[2]*v[1]+f.z[2]*v[2]];
const eps=1e-6;
/** Relative R_x R_y R_z angles in the actual parent bind basis. The
 * reconstructed knee plane fixes roll, unlike direction-only retargeting. */
function relativeAngles(parent:JointFrame,child:JointFrame,bind:Vec3):Vec3{
 const rotate=poseRotation(bind),x=apply(parent,rotate([1,0,0])),y=apply(parent,rotate([0,1,0])),z=apply(parent,rotate([0,0,1]));
 const m13=dot(x,child.z),b=Math.asin(Math.max(-1,Math.min(1,m13)));
 return Math.abs(m13)<.999999?[Math.atan2(-dot(y,child.z),dot(z,child.z)),b,Math.atan2(-dot(x,child.y),dot(x,child.x))]:[Math.atan2(dot(z,child.y),dot(y,child.y)),b,0];
}
/** Stateless, transactional support fit for an intact articulated rig.
 * `base` is a local FK pose (no external world yaw); target centers and
 * ground use the same coordinates. Every declared leg needs its own
 * target. A failed reach, angular constraint or contact returns null;
 * neither the source pose nor caller-owned anchors are mutated.
 * Support margin is evaluated in world axes by the caller. */
export function fitArticulatedSupports(unit:CompiledUnitAnatomy,base:JointPose,targets:readonly ArticulatedFootTarget[],ground:(x:number,z:number)=>number):JointPose|null{
 const legs=unit.limbs.limbs.filter(l=>l.role==='leg'),requests=new Map(targets.map(t=>[t.limbId,t]));
 if(!legs.length||requests.size!==targets.length||targets.length!==legs.length||legs.some(l=>!requests.has(l.id)))throw Error('Incomplete or duplicate articulated foot targets');
 const parts=new Map(base.segments.map(p=>[p.id,p])),root=base.frames.get(unit.transforms.rootId)?.pivot;
 if(!root||parts.size!==unit.anatomy.segments.length||base.frames.size!==parts.size||unit.anatomy.segments.some(p=>!parts.has(p.id)||!base.frames.has(p.id)))throw Error('Incomplete articulated FK pose');
 const candidate=new Map(parts);
 for(const limb of legs){
  const t=requests.get(limb.id)!;
  if(!finite(t.point)||!finite(t.pole)||Math.hypot(...t.pole)<eps||typeof t.planted!=='boolean')throw Error('Invalid articulated foot target: '+limb.id);
  const [u,l,f]=limb.chain;
  if(limb.chain.length!==3||!u||!l||!f)return null;
  const upper=parts.get(u),lower=parts.get(l),foot=parts.get(f),ul=unit.transforms.get(u),ll=unit.transforms.get(l),fl=unit.transforms.get(f),ld=unit.joints.get(l);
  if(!upper||!lower||!foot||!ul||!ll||!fl||!ld||ul.childT!==0||ll.parentT!==1||ll.childT!==0||fl.parentT!==1||fl.childT!==0||ll.offset?.some(Boolean)||fl.offset?.some(Boolean)||ld.bind.some(Boolean)||ld.min.some(Boolean)||ld.max[0]<=0||ld.max[1]!==0||ld.max[2]!==0||unit.anatomy.get(f)?.nominalLength!==0)return null;
  const floor=ground(t.point[0],t.point[2]),clearance=t.point[1]-foot.radius-floor;
  if(!Number.isFinite(floor)||clearance< -eps||t.planted&&Math.abs(clearance)>eps)return null;
  const leg=replantSupportChain(upper,lower,foot,upper.a,t.point,unit.anatomy.get(u)!.nominalLength,unit.anatomy.get(l)!.nominalLength,t.pole,undefined,{min:0,max:ld.max[0]});
  if(distance(leg.end,t.point)>eps)return null;
  candidate.set(u,leg.upper);candidate.set(l,leg.lower);candidate.set(f,leg.foot!);
 }
 const pose=[...candidate.values()],frames=captureUnitIKFrames(unit,pose,base.frames),angles=new Map<string,Vec3>();
 for(const [id,f] of base.frames)angles.set(id,f.angles);
 for(const limb of legs){
  const [u,l,f]=limb.chain as readonly [string,string,string],upper=frames.get(u),lower=frames.get(l),parent=base.frames.get(limb.anchor),def=unit.joints.get(u);
  if(!upper||!lower||!parent||!def)return null;
  const a=relativeAngles(parent,upper,def.bind),bounded=unit.joints.clamp(u,a);
  if(distance(a,bounded)>eps)return null;
  angles.set(u,bounded);angles.set(l,lower.angles);angles.set(f,[0,0,0]);
 }
 // Re-run the authoritative FK rather than returning a geometry-only pose
 // with stale frames. This also catches unsupported hinge/attachment cases.
 const fitted=unit.joints.solve(root,angles);
 for(const p of fitted.segments){const expected=candidate.get(p.id)!;if(distance(p.a,expected.a)>eps||distance(p.b,expected.b)>eps)return null;}
 return fitted;
}
