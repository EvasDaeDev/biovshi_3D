import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {analyzeSupport,type PointXZ} from './support.js';
import {replantSupportChain} from './support-chain.js';
export const KICK_PREP_TICKS=12;
export const KICK_RETURN_TICKS=12;
export interface UnitKickBalance {
 readonly limbId:string;readonly supports:readonly string[];readonly supportTips:readonly string[];
 readonly legs:readonly (readonly [string,string,string])[];
 readonly shift:PointXZ;readonly drop:number;readonly pole:Vec3;
}
const floor=()=>0;
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
/** Shift torso while every complete planted leg keeps its exact foot target.
 * Return null if any chain is missing or cannot reach. Never stretch bones. */
export function unitKickBase(unit:CompiledUnitAnatomy,base:readonly PhysicsSegmentPose[],plan:UnitKickBalance,weight:number):readonly PhysicsSegmentPose[]|null{
 if(weight<=0)return base;
 const byId=new Map(base.map(p=>[p.id,p])),move=(v:Vec3):Vec3=>[v[0]+plan.shift[0]*weight,v[1]-plan.drop*weight,v[2]+plan.shift[1]*weight];
 const out=new Map(base.map(p=>[p.id,{...p,a:move(p.a),b:move(p.b)}]));
 for(const [u,l,f] of plan.legs){
  const upper=out.get(u),lower=out.get(l),foot=byId.get(f);
  if(!upper||!lower||!foot)return null;
  const leg=replantSupportChain(upper,lower,undefined,upper.a,foot.a,unit.anatomy.get(u)!.nominalLength,unit.anatomy.get(l)!.nominalLength,plan.pole,undefined,{min:0,max:unit.joints.get(l)!.max[0]});
  if(distance(leg.end,foot.a)>1e-6)return null;
  out.set(u,leg.upper);out.set(l,leg.lower);out.set(f,foot);
 }
 return [...out.values()];
}
/** A bounded geometric transfer of weight onto the other planted feet.
 * Only contiguous two-bone legs are accepted. Unsupported or unreachable
 * poses are rejected, rather than letting an attack slide a support foot. */
export function planUnitKick(unit:CompiledUnitAnatomy,base:readonly PhysicsSegmentPose[],planted:readonly string[],limbId:string,pole:Vec3,ground:(x:number,z:number)=>number=floor):UnitKickBalance|null{
 const live=unit.limbs.availability(base.map(p=>p.id)).filter(l=>l.role==='leg'&&l.support);
 if(!live.some(l=>l.id===limbId)||live.some(l=>!planted.includes(l.id)))return null;
 const supports=live.filter(l=>l.id!==limbId);
 if(!supports.length)return null;
 const legs: (readonly [string,string,string])[]=[];
 for(const a of live){
  const l=unit.limbs.get(a.id)!;
  if(l.chain.length!==3)return null;
  const [u,m,f]=l.chain as readonly [string,string,string],j=unit.joints.get(m)!,ml=unit.transforms.get(m)!,fl=unit.transforms.get(f)!;
  if(j.bind.some(Boolean)||j.min.some(Boolean)||j.max[0]<=0||j.max[1]!==0||j.max[2]!==0||ml.parentT!==1||ml.childT!==0||fl.parentT!==1||fl.childT!==0||ml.offset?.some(Boolean)||fl.offset?.some(Boolean)||unit.anatomy.get(f)!.nominalLength!==0)return null;
  legs.push([u,m,f]);
 }
 const supportTips=supports.map(l=>l.source!),eligible=new Set(supportTips);
 const initial=analyzeSupport(base,ground,eligible);
 if(initial.margin===null)return null;
 // Move slightly inside the support patch, with a limited crouch to
 // preserve reach of all planted feet. Check intermediate poses as well.
 const correction=initial.correction,n=Math.hypot(...correction),scale=n>1e-8?Math.min(.26,n+.035)/n:0;
 const shift:PointXZ=[correction[0]*scale,correction[1]*scale];
 for(const drop of [.06,.10,.14]){
  const plan:UnitKickBalance={limbId,supports:supports.map(l=>l.id),supportTips,legs,shift,drop,pole};
  let result:readonly PhysicsSegmentPose[]|null=null,valid=true;
  for(let i=1;i<=KICK_PREP_TICKS;i++){result=unitKickBase(unit,base,plan,i/KICK_PREP_TICKS);if(!result){valid=false;break;}}
  if(!valid||!result)continue;
  const margin=analyzeSupport(result,ground,eligible).margin;
  if(margin!==null&&margin>=-.015)return plan;
 }
 return null;
}
export function unitKickSupported(pose:readonly PhysicsSegmentPose[],plan:UnitKickBalance,ground:(x:number,z:number)=>number=floor):boolean{
 const s=analyzeSupport(pose,ground,new Set(plan.supportTips));
 return plan.supportTips.every(id=>s.contacts.some(c=>c.segmentId===id))&&s.margin!==null&&s.margin>=-.08;
}
