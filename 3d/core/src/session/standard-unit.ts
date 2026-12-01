import type {AuthoredMotion} from '../rig/authored-motion.js';
import {standardAuthoredRest} from '../rig/standard-authored-rest.js';
import type {Vec3} from '../types.js';
import {LAB_SEGMENTS,STANDARD_ANATOMY} from '../rig/anatomy.js';
import {STANDARD_TRANSFORMS} from '../rig/standard-transforms.js';
import {STANDARD_LIMB_ROLES} from '../rig/standard-limbs.js';
import {DAMAGE,STANDARD_DAMAGE_RULES} from '../combat/damage.js';
import {STANDARD_OIL_RULES} from '../combat/oil.js';
import {compileUnitAnatomy,type CompiledUnitAnatomy} from './unit-anatomy.js';
import {UNIT_MODELS} from './unit-visual.js';
import type {TowerProfileId} from './tower.js';
const zero:Vec3=[0,0,0],half=Math.PI/2;
const cache=new Map<TowerProfileId,CompiledUnitAnatomy>();
const authoredCache=new WeakMap<AuthoredMotion,Map<TowerProfileId,CompiledUnitAnatomy>>();
/** Standard 17-segment patient on the generalized rig. Exact nominal
 * geometry, HP and sever/leak rules from P4. Neutral FK is a compatibility
 * pose, not the authored P4 pose library or gait/first-person controller. */
export function standardUnit(type:TowerProfileId,motion?:AuthoredMotion):CompiledUnitAnatomy{
 let units=cache;if(motion){units=authoredCache.get(motion)??new Map();authoredCache.set(motion,units);}
 const old=units.get(type);if(old)return old;
 const joints=LAB_SEGMENTS.map(p=>{
  const id=p.id,hinge=/\.(lowerArm|lowerLeg)$/.test(id);
  const bind:Vec3=id==='pelvis'||id==='chest'||/\.(upperArm|upperLeg)$/.test(id)?[0,0,-half]:id==='abdomen'||id==='neck'?[0,0,half]:zero;
  const min:Vec3=hinge?zero:[-.7,-.7,-.7],max:Vec3=hinge?[2.45,0,0]:[.7,.7,.7];
  return {id,bind,min,max};
 });
 const hp=Object.fromEntries(LAB_SEGMENTS.map(p=>[p.id,STANDARD_DAMAGE_RULES.get(p.id)!.maxHp]));
 const traumaWeights=Object.fromEntries(LAB_SEGMENTS.map(p=>[p.id,STANDARD_DAMAGE_RULES.get(p.id)!.traumaWeight]));
 const severOverrides=Object.fromEntries(LAB_SEGMENTS.map(p=>[p.id,STANDARD_DAMAGE_RULES.get(p.id)!.sever]));
 const leaks=Object.fromEntries(LAB_SEGMENTS.map(p=>[p.id,STANDARD_OIL_RULES.socket(p.id)??null]));
 const segments=STANDARD_ANATOMY.segments.map(p=>{const spec=motion?.anatomy?.get(p.id);return spec?{...p,nominalLength:spec.length,radius:spec.radius}:p;});
 const unit=compileUnitAnatomy({schemaVersion:1,id:type,model:UNIT_MODELS[type],segments,transforms:STANDARD_TRANSFORMS.links,joints,limbs:STANDARD_LIMB_ROLES.limbs,eyes:'head',damage:{defaultHP:DAMAGE.segmentHP,hp,traumaWeights,severOverrides,vitalSegments:['head'],failureSegments:['chest'],traumaThreshold:DAMAGE.traumaThreshold,lostCapacityFraction:DAMAGE.lostCapacityFraction,invulnerabilitySeconds:DAMAGE.invulnerabilitySeconds,criticalDamage:DAMAGE.criticalDamage},leaks});
 const result=motion?Object.freeze({...unit,authoredMotion:motion,authoredRest:standardAuthoredRest(unit,motion)}):unit;
 units.set(type,result);return result;
}
