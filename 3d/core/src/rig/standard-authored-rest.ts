import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {AuthoredMotion} from './authored-motion.js';
import {fitSharedAnatomy} from './shared-anatomy.js';
import {LAB_SEGMENTS} from './anatomy.js';
import {solveLimitedTwoBone} from './two-bone.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mid=(p:PhysicsSegmentPose):Vec3=>[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2];
/** The existing P4 editor compiler supplies native-unit coordinates;
 * the shared T-pose fitter owns dimensions and mounts. The universal
 * gait requires connected two-bone legs and point tips. Ground the
 * authored foot XZ targets and solve just those chains, retaining
 * authored torso, neck and arm directions instead of a new FK stance. */
export function standardAuthoredRest(unit:CompiledUnitAnatomy,motion:AuthoredMotion):readonly PhysicsSegmentPose[]{
 const slot=motion.combatGuard?'combatGuard':'stance',reference=motion[slot];
 if(!reference||LAB_SEGMENTS.some(p=>!reference.has(p.id)))throw Error('Incomplete authored standing pose');
 const raw=LAB_SEGMENTS.map(def=>{const p=reference.get(def.id)!,spec=motion.anatomy?.get(def.id),segment=unit.anatomy.get(def.id)!;return {id:p.id,a:p.a,b:p.b,radius:segment.radius,...(spec?.collider?{collider:spec.collider}:{})};});
 const fitted=fitSharedAnatomy(raw,motion.anatomy),byId=new Map(fitted.map(p=>[p.id,p]));
 const root=mid(byId.get('pelvis')!),feet=unit.limbs.limbs.filter(l=>l.role==='leg').map(l=>byId.get(l.chain[2]!)!);
 const floor=Math.min(...feet.map(p=>p.a[1]-p.radius));
 const point=(v:Vec3):Vec3=>[v[0]-root[0],v[1]-floor,v[2]-root[2]];
 const out=new Map<string,PhysicsSegmentPose>(fitted.map(p=>[p.id,{...p,a:point(p.a),b:point(p.b)}]));
 for(const limb of unit.limbs.limbs){
  const [u,l,f]=limb.chain as readonly [string,string,string],upper=out.get(u)!,lower=out.get(l)!,tip=out.get(f)!;
  if(limb.role==='leg'){
   const target:Vec3=[tip.a[0],tip.radius,tip.a[2]],ik=solveLimitedTwoBone(upper.a,target,unit.anatomy.get(u)!.nominalLength,unit.anatomy.get(l)!.nominalLength,sub(upper.b,upper.a),{min:0,max:unit.joints.get(l)!.max[0]});
   if(Math.hypot(...sub(ik.end,target))>1e-6)throw Error('Unreachable authored foot: '+f);
   out.set(u,{...upper,b:ik.joint});out.set(l,{...lower,a:ik.joint,b:ik.end});out.set(f,{...tip,a:ik.end,b:ik.end});
  }else{
   // Preserve the two authored arm directions. Normalize only the
   // chain connection (point hands cannot carry a second IK offset).
   const move=sub(upper.b,lower.a),end:Vec3=[lower.b[0]+move[0],lower.b[1]+move[1],lower.b[2]+move[2]];
   out.set(l,{...lower,a:upper.b,b:end});out.set(f,{...tip,a:end,b:end});
  }
 }
 const head=out.get('head')!,orientation=motion.headOrientations?.[slot];
 if(orientation)out.set('head',{...head,orientation});
 const result=unit.transforms.order.map(id=>out.get(id)!);
 for(const p of result)if(Math.abs(Math.hypot(...sub(p.b,p.a))-unit.anatomy.get(p.id)!.nominalLength)>1e-6)throw Error('Invalid authored segment length: '+p.id);
 return result;
}
