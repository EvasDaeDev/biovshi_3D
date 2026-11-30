import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {LimbRole} from '../rig/limb-roles.js';
import {physicalCapsule} from '../rig/shared-anatomy.js';
import {STAMINA} from './stamina.js';
import {firstSourceContactDetail,type StrikeContactDetail} from './swept-contact.js';
export interface UnitAttackOption {
 readonly limbId:string;readonly role:LimbRole;readonly source:string;readonly chain:readonly string[];
 readonly origin:Vec3;readonly reach:number;readonly stump:boolean;readonly staminaCost:number;
 readonly remainingSupports:number;readonly score:number;readonly gap:number;
}
export interface UnitAttackQuery {
 readonly target:Vec3;readonly targetRadius:number;readonly planted:readonly string[];
 readonly staminaFraction:number;readonly reserved?:readonly string[];
 readonly minimumSupports?:number;
}
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
/** Radial upper bound, not an IK solution or hit promise. Planted and
 * reserved contain limb IDs. Reserved limbs cannot attack or support. */
export function unitAttackOptions(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],query:UnitAttackQuery):readonly UnitAttackOption[]{
 if(![...query.target,query.targetRadius,query.staminaFraction].every(Number.isFinite)||query.targetRadius<0||query.staminaFraction<0||query.staminaFraction>1)throw Error('Invalid attack query');
 const minimum=query.minimumSupports??1;
 if(!Number.isSafeInteger(minimum)||minimum<0)throw Error('Invalid support minimum');
 const parts=new Map(pose.map(p=>[p.id,p])),available=unit.limbs.availability([...parts.keys()]),reserved=new Set(query.reserved??[]),planted=new Set(query.planted);
 const supports=available.filter(l=>l.role==='leg'&&l.support&&planted.has(l.id)&&!reserved.has(l.id));
 const out:UnitAttackOption[]=[];
 for(const a of available){
  if(!a.attack||!a.source||reserved.has(a.id))continue;
  const def=unit.limbs.get(a.id)!,chain=def.chain.slice(0,a.remaining),first=parts.get(chain[0]!)!,source=physicalCapsule(parts.get(a.source)!);
  const remainingSupports=supports.length-(supports.some(l=>l.id===a.id)?1:0);
  if(a.role==='leg'&&remainingSupports<minimum)continue;
  const link=unit.transforms.get(first.id)!;
  const origin:Vec3=[first.a[0]+(first.b[0]-first.a[0])*link.childT,first.a[1]+(first.b[1]-first.a[1])*link.childT,first.a[2]+(first.b[2]-first.a[2])*link.childT];
  const stump=a.remaining<def.chain.length;
  const reach=chain.reduce((sum,id)=>sum+unit.anatomy.get(id)!.nominalLength,0)+source.radius*(stump?.72:1);
  const gap=Math.max(0,distance(origin,query.target)-query.targetRadius-reach);
  const staminaCost=STAMINA[a.role],score=-gap*8+(stump?-.25:0)-staminaCost*(1-query.staminaFraction)*.08;
  out.push({limbId:a.id,role:a.role,source:a.source,chain,origin,reach,stump,staminaCost,remainingSupports,score,gap});
 }
 return out.sort((a,b)=>b.score-a.score||(a.limbId<b.limbId?-1:a.limbId>b.limbId?1:0));
}
/** Cutting the committed chain cancels contact, not a new stump attack. */
export function unitAttackContact(unit:CompiledUnitAnatomy,option:UnitAttackOption,previous:readonly PhysicsSegmentPose[],current:readonly PhysicsSegmentPose[],victimPrevious:readonly PhysicsSegmentPose[],victimCurrent:readonly PhysicsSegmentPose[]):StrikeContactDetail|null{
 const live=unit.limbs.availability(current.map(p=>p.id)).find(l=>l.id===option.limbId);
 if(!live?.attack||live.source!==option.source||live.remaining!==option.chain.length)return null;
 return firstSourceContactDetail(previous,current,victimPrevious,victimCurrent,option.source,option.stump);
}
