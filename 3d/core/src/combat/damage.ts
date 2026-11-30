import {STANDARD_ANATOMY} from '../rig/anatomy.js';
import {DamageRules} from './damage-rules.js';
/** Native 3D rules, sourced from src/config.js and src/robot/{robot,anatomy}.js.
 * Endurance is the remaining v1 trauma budget, reduced by lost anatomy. */
export const DAMAGE=Object.freeze({segmentHP:3,headHP:7,pelvisHP:4,invulnerabilitySeconds:.28,traumaThreshold:35,criticalDamage:3,headMultiplier:1.5,lostCapacityFraction:.4});
export type IncapacitationCause='head-loss'|'torso-failure'|'trauma'|'oil-loss'|'manual';
export interface SegmentHealth {readonly id:string;readonly hp:number;readonly maxHp:number;readonly attached:boolean}
export interface HealthSnapshot {readonly segments:readonly SegmentHealth[];readonly trauma:number;readonly traumaThreshold:number;readonly endurance:number;readonly maxEndurance:number;readonly baseEndurance:number;readonly lostSegments:number;readonly cause:IncapacitationCause|null}
export interface DamageResult {readonly amount:number;readonly remainingHP:number;readonly critical:boolean;readonly detached:readonly string[];readonly cause:IncapacitationCause|null}
interface Part {hp:number;maxHp:number;attached:boolean;lastHit:number}
const lowerBody=['pelvis',...STANDARD_ANATOMY.severingChain('L.upperLeg'),...STANDARD_ANATOMY.severingChain('R.upperLeg')];
/** Exact P4 compatibility policy. No unit-specific IDs in the hit algorithm. */
export const STANDARD_DAMAGE_RULES=new DamageRules(STANDARD_ANATOMY,{
 defaultHP:DAMAGE.segmentHP,hp:{head:DAMAGE.headHP,pelvis:DAMAGE.pelvisHP},
 traumaWeights:{head:DAMAGE.headMultiplier},
 severOverrides:{pelvis:lowerBody,abdomen:lowerBody},
 vitalSegments:['head'],failureSegments:['chest'],
 traumaThreshold:DAMAGE.traumaThreshold,lostCapacityFraction:DAMAGE.lostCapacityFraction,
 invulnerabilitySeconds:DAMAGE.invulnerabilitySeconds,criticalDamage:DAMAGE.criticalDamage
});
export class DamageState {
 private parts=new Map<string,Part>();
 private trauma=0;private lost:number;private cause:IncapacitationCause|null=null;
 constructor(ids:readonly string[],private readonly rules:DamageRules=STANDARD_DAMAGE_RULES){
  for(const id of ids){
   const rule=rules.get(id);
   if(rule)this.parts.set(id,{hp:rule.maxHp,maxHp:rule.maxHp,attached:true,lastHit:-Infinity});
  }
  this.lost=rules.segmentCount-this.parts.size;
 }
 /** Compatibility accessor consumed by the existing oil/failure system. */
 get chestDestroyed():boolean{
  for(const [id,part] of this.parts)if(part.hp===0&&this.rules.isFailure(id))return true;
  return false;
 }
 get maxEndurance():number{return this.rules.traumaThreshold*(1-this.rules.lostCapacityFraction*this.lost/this.rules.segmentCount);}
 get endurance():number{return this.cause?0:Math.max(0,this.maxEndurance-this.trauma);}
 apply(id:string,amount:number,tick:number):DamageResult|null{
  if(!Number.isSafeInteger(amount)||amount<=0||!Number.isInteger(tick)||tick<0)throw new RangeError('Invalid damage');
  const p=this.parts.get(id);
  if(this.cause||!p?.attached||p.hp<=0||tick-p.lastHit<this.rules.cooldownTicks)return null;
  const actual=Math.min(amount,p.hp);p.hp-=actual;p.lastHit=tick;
  const rule=this.rules.get(id)!;
  this.trauma+=actual*rule.traumaWeight;
  let detached:string[]=[],cause:IncapacitationCause|null=null;
  if(p.hp===0){
   detached=rule.sever.filter(key=>this.parts.get(key)?.attached);
   this.detach(detached);
   // Preserve the public cause code until generalized locomotion and HUD
   // support a richer vocabulary. Vital segments need not be named head.
   if(detached.some(key=>this.rules.isVital(key)))cause='head-loss';
  }
  if(!cause&&this.trauma>=this.maxEndurance)cause='trauma';
  if(cause)this.finish(cause);
  return {amount:actual,remainingHP:p.hp,critical:amount===this.rules.criticalDamage,detached,cause};
 }
 canDamage(id:string,tick:number):boolean{const p=this.parts.get(id);return !this.cause&&!!p?.attached&&p.hp>0&&tick-p.lastHit>=this.rules.cooldownTicks;}
 /** Synchronizes lab-only fracture; no trauma from artificial stress contacts. */
 detach(ids:readonly string[]):void{for(const id of ids){const p=this.parts.get(id);if(p?.attached){p.hp=0;p.attached=false;this.lost++;}}}
 finish(cause:IncapacitationCause):void{this.cause??=cause;}
 snapshot():HealthSnapshot{return {segments:[...this.parts].map(([id,p])=>({id,hp:p.hp,maxHp:p.maxHp,attached:p.attached})),trauma:this.trauma,traumaThreshold:this.maxEndurance,endurance:this.endurance,maxEndurance:this.maxEndurance,baseEndurance:this.rules.traumaThreshold,lostSegments:this.lost,cause:this.cause};}
}
