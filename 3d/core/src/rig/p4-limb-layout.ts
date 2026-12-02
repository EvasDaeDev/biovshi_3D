import {STANDARD_LIMB_ROLES} from './standard-limbs.js';
import type {LimbDefinition,LimbRole,LimbRoles} from './limb-roles.js';
export type P4Side='L'|'R';
export interface P4AdditionalArm {readonly side:P4Side;readonly limb:LimbDefinition}
export type P4LimbLayout=Readonly<Record<P4Side,Readonly<Record<LimbRole,LimbDefinition>>>> & {readonly additionalArms?:readonly P4AdditionalArm[]};
/** The legacy primary chain remains the default; explicit IDs select only
 * a real additional chain on that side. No silent fallback after a cut. */
export function armChoices(layout:P4LimbLayout,side:P4Side):readonly LimbDefinition[]{
 return [layout[side].arm,...(layout.additionalArms??[]).filter(a=>a.side===side).map(a=>a.limb)];
}
export function armById(layout:P4LimbLayout,side:P4Side,id:string|undefined):LimbDefinition|undefined{
 return id===undefined?layout[side].arm:layout.additionalArms?.find(a=>a.side===side&&a.limb.id===id)?.limb;
}
/** Bind the old two-sided pose controller to declared chains once at load.
 * IDs of the functional limbs are not part of the controller contract.
 * Additional arm sources are opt-in for the shared preview/strike contract;
 * this does not admit a new gait or actor anatomy into LabSimulationCore. */
export function bindP4Limbs(roles:LimbRoles,allowAdditionalArms=false):P4LimbLayout{
 if(roles.limbs.length!==4&&!allowAdditionalArms)throw Error('Unsupported P4 limb layout');
 const bind=(side:P4Side,role:LimbRole):LimbDefinition=>{
  const expected=STANDARD_LIMB_ROLES.get(side+'.'+role)!;
  const found=roles.limbs.find(l=>l.role===role&&l.anchor===expected.anchor&&l.chain.length===expected.chain.length&&l.chain.every((id,i)=>id===expected.chain[i])&&l.workingMin===expected.workingMin&&l.supportMin===expected.supportMin&&l.attackMin===expected.attackMin);
  if(!found)throw Error('Unsupported P4 limb layout');
  return found;
 };
 const L=Object.freeze({arm:bind('L','arm'),leg:bind('L','leg')}),R=Object.freeze({arm:bind('R','arm'),leg:bind('R','leg')});
 const primary=new Set([L.arm.id,L.leg.id,R.arm.id,R.leg.id]);
 const additionalArms:P4AdditionalArm[]=[];
 for(const limb of roles.limbs){
  if(primary.has(limb.id))continue;
  const match=/^([LR])\.arm\.[2-9][0-9]*$/.exec(limb.id),side=match?.[1] as P4Side|undefined;
  if(!allowAdditionalArms||!side||limb.role!=='arm'||!limb.anchor.startsWith('abdomen.ext.')||limb.chain.length!==3||limb.chain.some((id,i)=>id!==limb.id+'.'+['upperArm','lowerArm','hand'][i])||limb.attackMin!==1||limb.workingMin!==2||limb.supportMin!==2)throw Error('Unsupported P4 limb layout');
  additionalArms.push(Object.freeze({side,limb}));
 }
 return Object.freeze({L,R,...(additionalArms.length?{additionalArms:Object.freeze(additionalArms)}:{})});
}
export const STANDARD_P4_LIMBS=bindP4Limbs(STANDARD_LIMB_ROLES);
