import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {JointFrame} from './joint-rig.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
export interface AngularQuaternion {readonly x:number;readonly y:number;readonly z:number;readonly w:number}
export interface RagdollAngularLimit {readonly id:string;readonly parentBind:AngularQuaternion;readonly childFrame:AngularQuaternion;readonly min:Vec3;readonly max:Vec3}
const mul=(a:AngularQuaternion,b:AngularQuaternion):AngularQuaternion=>({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
const inv=(q:AngularQuaternion):AngularQuaternion=>({x:-q.x,y:-q.y,z:-q.z,w:q.w});
const normalize=(q:AngularQuaternion):AngularQuaternion=>{const n=Math.hypot(q.x,q.y,q.z,q.w)||1;return {x:q.x/n,y:q.y/n,z:q.z/n,w:q.w/n};};
const axis=(i:number,a:number):AngularQuaternion=>({x:i===0?Math.sin(a/2):0,y:i===1?Math.sin(a/2):0,z:i===2?Math.sin(a/2):0,w:Math.cos(a/2)});
export function angularXYZ(a:Vec3):AngularQuaternion{return mul(mul(axis(0,a[0]),axis(1,a[1])),axis(2,a[2]));}
function frameQuaternion(f:JointFrame):AngularQuaternion{
 const m00=f.x[0],m01=f.y[0],m02=f.z[0],m10=f.x[1],m11=f.y[1],m12=f.z[1],m20=f.x[2],m21=f.y[2],m22=f.z[2],tr=m00+m11+m22;
 if(tr>0){const s=Math.sqrt(tr+1)*2;return normalize({w:s/4,x:(m21-m12)/s,y:(m02-m20)/s,z:(m10-m01)/s});}
 if(m00>m11&&m00>m22){const s=Math.sqrt(1+m00-m11-m22)*2;return normalize({w:(m21-m12)/s,x:s/4,y:(m01+m10)/s,z:(m02+m20)/s});}
 if(m11>m22){const s=Math.sqrt(1+m11-m00-m22)*2;return normalize({w:(m02-m20)/s,x:(m01+m10)/s,y:s/4,z:(m12+m21)/s});}
 const s=Math.sqrt(1+m22-m00-m11)*2;return normalize({w:(m10-m01)/s,x:(m02+m20)/s,y:(m12+m21)/s,z:s/4});
}
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
function xyz(q:AngularQuaternion):Vec3{
 const {x,y,z,w}=normalize(q),m13=2*(x*z+w*y),m23=2*(y*z-w*x),m33=1-2*(x*x+y*y),m12=2*(x*y-w*z),m11=1-2*(y*y+z*z);
 return Math.abs(m13)<.999999?[Math.atan2(-m23,m33),Math.asin(clamp(m13,-1,1)),Math.atan2(-m12,m11)]:[Math.atan2(2*(y*z+w*x),1-2*(x*x+z*z)),Math.asin(clamp(m13,-1,1)),0];
}
function rotate(q:AngularQuaternion,v:Vec3):Vec3{const r=mul(mul(q,{x:v[0],y:v[1],z:v[2],w:0}),inv(q));return [r.x,r.y,r.z];}
const unchangedAxis=(p:PhysicsSegmentPose,f:JointFrame)=>{
 const d:Vec3=[p.b[0]-p.a[0],p.b[1]-p.a[1],p.b[2]-p.a[2]],n=Math.hypot(...d);
 return n<1e-8||Math.hypot(d[0]/n-f.y[0],d[1]/n-f.y[1],d[2]/n-f.y[2])<1e-5;
};
/** Preserve FK bind coordinates. Legacy walking samples without reconstructed
 * frames omit legs; reconstructed samples still require matching capsule axes. */
export function captureRagdollAngularLimits(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],frames:ReadonlyMap<string,JointFrame>,walking=false,reconstructed=false):readonly RagdollAngularLimit[]{
 const byId=new Map(pose.map(p=>[p.id,p])),result:RagdollAngularLimit[]=[];
 for(const p of pose){
  const def=unit.joints.get(p.id),parentId=unit.transforms.get(p.id)?.parent;
  if(!def||!parentId||def.max.filter((v,i)=>v>def.min[i]!).length<2)continue;
  const parent=byId.get(parentId),f=frames.get(p.id),pf=frames.get(parentId);
  if(!parent||!f||!pf||walking&&(!unchangedAxis(p,f)||!unchangedAxis(parent,pf)))continue;
  // Point feet have no observable roll after IK, including a straight leg.
  if(walking&&!reconstructed&&unit.limbs.limbs.some(l=>l.role==='leg'&&l.chain.includes(p.id)))continue;
  result.push({id:p.id,parentBind:mul(frameQuaternion(pf),angularXYZ(def.bind)),childFrame:frameQuaternion(f),min:def.min,max:def.max});
 }
 return result;
}
/** Shortest world-space rotation toward the admissible XYZ box. Zero inside
 * bounds; no motor toward neutral. Bodies start with identity orientation. */
export function angularLimitError(limit:RagdollAngularLimit,parent:AngularQuaternion,child:AngularQuaternion):Vec3{
 const base=normalize(mul(parent,limit.parentBind)),actual=normalize(mul(inv(base),mul(child,limit.childFrame)));
 const angles=xyz(actual),bounded:Vec3=[clamp(angles[0],limit.min[0],limit.max[0]),clamp(angles[1],limit.min[1],limit.max[1]),clamp(angles[2],limit.min[2],limit.max[2])];
 if(Math.hypot(angles[0]-bounded[0],angles[1]-bounded[1],angles[2]-bounded[2])<1e-6)return [0,0,0];
 let error=normalize(mul(angularXYZ(bounded),inv(actual)));
 if(error.w<0)error={x:-error.x,y:-error.y,z:-error.z,w:-error.w};
 const n=Math.hypot(error.x,error.y,error.z);
 return n<1e-8?[0,0,0]:rotate(base,[error.x*2*Math.atan2(n,error.w)/n,error.y*2*Math.atan2(n,error.w)/n,error.z*2*Math.atan2(n,error.w)/n]);
}
