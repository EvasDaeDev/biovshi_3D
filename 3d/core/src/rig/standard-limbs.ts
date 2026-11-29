import {STANDARD_ANATOMY} from './anatomy.js';
import {LimbRoles,type LimbDefinition} from './limb-roles.js';
const definitions: LimbDefinition[]=[];
for(const side of ['L','R']){
 definitions.push({id:side+'.leg',role:'leg',anchor:'pelvis',chain:[side+'.upperLeg',side+'.lowerLeg',side+'.foot'],workingMin:2,supportMin:3,attackMin:1},
  {id:side+'.arm',role:'arm',anchor:'chest',chain:[side+'.upperArm',side+'.lowerArm',side+'.hand'],workingMin:2,supportMin:2,attackMin:1});
}
export const STANDARD_LIMB_ROLES=new LimbRoles(STANDARD_ANATOMY,definitions);
