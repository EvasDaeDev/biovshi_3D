import {STANDARD_LIMB_ROLES} from './standard-limbs.js';
import type {LimbDefinition,LimbRole,LimbRoles} from './limb-roles.js';
export type P4Side='L'|'R';
export type P4LimbLayout=Readonly<Record<P4Side,Readonly<Record<LimbRole,LimbDefinition>>>>;
/** Bind the old two-sided pose controller to declared chains once at load.
 * IDs of the functional limbs are not part of the controller contract.
 * Different segments, thresholds or extra chains require U2/U3. */
export function bindP4Limbs(roles:LimbRoles):P4LimbLayout{
 if(roles.limbs.length!==4)throw Error('Unsupported P4 limb layout');
 const bind=(side:P4Side,role:LimbRole):LimbDefinition=>{
  const expected=STANDARD_LIMB_ROLES.get(side+'.'+role)!;
  const found=roles.limbs.find(l=>l.role===role&&l.anchor===expected.anchor&&l.chain.length===expected.chain.length&&l.chain.every((id,i)=>id===expected.chain[i])&&l.workingMin===expected.workingMin&&l.supportMin===expected.supportMin&&l.attackMin===expected.attackMin);
  if(!found)throw Error('Unsupported P4 limb layout');
  return found;
 };
 return Object.freeze({L:Object.freeze({arm:bind('L','arm'),leg:bind('L','leg')}),R:Object.freeze({arm:bind('R','arm'),leg:bind('R','leg')})});
}
export const STANDARD_P4_LIMBS=bindP4Limbs(STANDARD_LIMB_ROLES);
