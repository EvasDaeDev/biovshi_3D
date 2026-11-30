import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {solveLimitedTwoBone} from './two-bone.js';
import {recoverUnitArm} from './unit-arm-recovery.js';
export const UNIT_KICK_RECOVERY_TICKS=12;
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const d=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
/** A cancelled kick is a whole-body pose. Return its torso translation
 * while solving surviving complete legs against interpolated foot targets.
 * Previously planted feet have identical endpoints and remain fixed.
 * Partial limbs use length-preserving directional interpolation. */
export function planUnitKickRecovery(unit:CompiledUnitAnatomy,from:readonly PhysicsSegmentPose[],base:readonly PhysicsSegmentPose[],pole:Vec3):readonly (readonly PhysicsSegmentPose[])[]|null{
 const old=new Map(from.map(p=>[p.id,p])),ref=new Map(base.map(p=>[p.id,p])),root=ref.get(unit.transforms.rootId),start=old.get(unit.transforms.rootId);
 if(!root||!start||base.some(p=>!old.has(p.id)))return null;
 const shift:Vec3=[start.a[0]-root.a[0],start.a[1]-root.a[1],start.a[2]-root.a[2]];
 const result:(readonly PhysicsSegmentPose[])[]=[from];
 for(let i=1;i<UNIT_KICK_RECOVERY_TICKS;i++){
  const t=i/UNIT_KICK_RECOVERY_TICKS,s=t*t*(3-2*t);
  const move=(v:Vec3):Vec3=>[v[0]+shift[0]*(1-s),v[1]+shift[1]*(1-s),v[2]+shift[2]*(1-s)];
  let pose:readonly PhysicsSegmentPose[]=base.map(p=>({...p,a:move(p.a),b:move(p.b)}));
  for(const limb of unit.limbs.limbs){
   const chain=limb.chain.filter(id=>ref.has(id)&&old.has(id));
   if(!chain.length)continue;
   if(limb.role!=='leg'||chain.length!==3){pose=recoverUnitArm(pose,from,chain,t);continue;}
   const [u,l,f]=chain,upper=pose.find(p=>p.id===u)!,lower=pose.find(p=>p.id===l)!,foot=pose.find(p=>p.id===f)!,target=mix(old.get(f!)!.a,ref.get(f!)!.a,s);
   const ik=solveLimitedTwoBone(upper.a,target,unit.anatomy.get(u!)!.nominalLength,unit.anatomy.get(l!)!.nominalLength,pole,{min:0,max:unit.joints.get(l!)!.max[0]});
   if(d(ik.end,target)>1e-6)return null;
   pose=pose.map(p=>p.id===u?{...upper,b:ik.joint}:p.id===l?{...lower,a:ik.joint,b:ik.end}:p.id===f?{...foot,a:ik.end,b:ik.end}:p);
  }
  result.push(pose);
 }
 result.push(base);return result;
}
