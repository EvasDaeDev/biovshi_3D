import type {AnatomyGraph} from '../rig/anatomy-graph.js';
import {FIXED_DT} from '../fixed-clock.js';

/** Serializable policy; all IDs refer to the supplied severing graph.
 * Explicit sever overrides accommodate protected central segments whose
 * failure can separate only part of the rig (legacy pelvis/abdomen).
 * No pose, AI or renderer dependency. */
export interface DamagePolicy {
 readonly defaultHP:number;
 readonly hp?:Readonly<Record<string,number>>;
 readonly traumaWeights?:Readonly<Record<string,number>>;
 readonly severOverrides?:Readonly<Record<string,readonly string[]>>;
 readonly vitalSegments?:readonly string[];
 readonly failureSegments?:readonly string[];
 readonly traumaThreshold:number;
 readonly lostCapacityFraction:number;
 readonly invulnerabilitySeconds:number;
 readonly criticalDamage:number;
}
export interface SegmentDamageRule {
 readonly maxHp:number;
 readonly traumaWeight:number;
 readonly sever:readonly string[];
}
export class DamageRules {
 readonly segmentCount:number;
 readonly traumaThreshold:number;
 readonly lostCapacityFraction:number;
 readonly cooldownTicks:number;
 readonly criticalDamage:number;
 private readonly byId=new Map<string,SegmentDamageRule>();
 private readonly vital:Set<string>;
 private readonly failure:Set<string>;
 constructor(graph:AnatomyGraph,policy:DamagePolicy){
  const positiveInt=(n:number)=>Number.isSafeInteger(n)&&n>0;
  if(!positiveInt(policy.defaultHP)||!positiveInt(policy.criticalDamage)||
   !Number.isFinite(policy.traumaThreshold)||policy.traumaThreshold<=0||
   !Number.isFinite(policy.lostCapacityFraction)||policy.lostCapacityFraction<0||policy.lostCapacityFraction>1||
   !Number.isFinite(policy.invulnerabilitySeconds)||policy.invulnerabilitySeconds<0||
   !Number.isSafeInteger(Math.ceil(policy.invulnerabilitySeconds/FIXED_DT)))throw Error('Invalid damage policy');
  const validateId=(id:string)=>{if(!graph.get(id))throw Error('Unknown damage segment: '+id);};
  const validateIds=(ids:readonly string[])=>{
   if(!Array.isArray(ids)||new Set(ids).size!==ids.length)throw Error('Invalid damage segment list');
   for(const id of ids)validateId(id);
   return [...ids];
  };
  for(const [id,value] of Object.entries(policy.hp??{})){
   validateId(id);if(!positiveInt(value))throw Error('Invalid segment HP: '+id);
  }
  for(const [id,value] of Object.entries(policy.traumaWeights??{})){
   validateId(id);if(!Number.isFinite(value)||value<0)throw Error('Invalid trauma weight: '+id);
  }
  for(const [id,ids] of Object.entries(policy.severOverrides??{})){validateId(id);validateIds(ids);}
  this.vital=new Set(validateIds(policy.vitalSegments??[]));
  this.failure=new Set(validateIds(policy.failureSegments??[]));
  this.segmentCount=graph.segments.length;
  this.traumaThreshold=policy.traumaThreshold;
  this.lostCapacityFraction=policy.lostCapacityFraction;
  this.cooldownTicks=Math.ceil(policy.invulnerabilitySeconds/FIXED_DT);
  this.criticalDamage=policy.criticalDamage;
  for(const part of graph.segments){
   const id=part.id;
   const override=policy.severOverrides&&Object.hasOwn(policy.severOverrides,id)?policy.severOverrides[id]:undefined;
   const hp=policy.hp&&Object.hasOwn(policy.hp,id)?policy.hp[id]:undefined;
   const weight=policy.traumaWeights&&Object.hasOwn(policy.traumaWeights,id)?policy.traumaWeights[id]:undefined;
   this.byId.set(id,Object.freeze({maxHp:hp??policy.defaultHP,traumaWeight:weight??1,
    sever:Object.freeze([...(override??graph.severingChain(id))])}));
  }
 }
 get(id:string):SegmentDamageRule|undefined{return this.byId.get(id);}
 isVital(id:string):boolean{return this.vital.has(id);}
 isFailure(id:string):boolean{return this.failure.has(id);}
}
