import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {STAMINA,StaminaState} from './stamina.js';
/** Normalize the loss budget to the original limb count. Intact units
 * start at 100 regardless of naming or number of appendages. */
export function unitStaminaCapacity(unit:CompiledUnitAnatomy,ids:readonly string[]):number{
 let full=0,loss=0;
 for(const limb of unit.limbs.limbs){
  const max=limb.role==='arm'?15:25,remaining=unit.limbs.remaining(limb.id,ids);
  full+=max;loss+=max*(1-remaining/limb.chain.length);
 }
 return STAMINA.base-(full?80*loss/full:0);
}
export function createUnitStamina(unit:CompiledUnitAnatomy,ids:readonly string[]):StaminaState{
 return new StaminaState(ids,active=>unitStaminaCapacity(unit,active));
}
