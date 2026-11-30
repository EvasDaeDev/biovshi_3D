import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import {groundedUnitPose} from './unit-anatomy.js';
import {UnitWalk} from '../rig/unit-walk.js';
import {supportsUnitStrikeChain} from '../combat/unit-strike.js';
export interface UnitCapabilities {
 readonly walking:boolean;
 readonly walkIssue:string|null;
 readonly attackChains:readonly string[];
 readonly unsupportedChains:readonly string[];
}
/** Structural readiness for current controllers, not a promise of dynamic
 * balance or reach. Run only on resource load or editor apply. */
export function unitCapabilities(unit:CompiledUnitAnatomy):UnitCapabilities{
 let walkIssue:string|null=null;
 try{
  new UnitWalk(unit,groundedUnitPose(unit).segments);
  if(unit.limbs.limbs.filter(l=>l.role==='leg').length<2)walkIssue='At least two support legs are required';
 }catch(e){walkIssue=e instanceof Error?e.message:String(e);}
 const attackChains:string[]=[],unsupportedChains:string[]=[];
 for(const limb of unit.limbs.limbs){
  if(supportsUnitStrikeChain(unit,limb))attackChains.push(limb.id);else unsupportedChains.push(limb.id);
 }
 return {walking:walkIssue===null,walkIssue,attackChains,unsupportedChains};
}
