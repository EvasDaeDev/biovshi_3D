import type {AnatomyGraph} from './anatomy-graph.js';

/** Ordered functional chains, not a transform hierarchy or a gait solver.
 * A prefix may remain usable after the distal segments are lost. */
export type LimbRole='arm'|'leg';
export interface LimbDefinition {
 readonly id:string;
 readonly role:LimbRole;
 readonly anchor:string;
 readonly chain:readonly string[];
 readonly workingMin:number;
 readonly supportMin:number;
 readonly attackMin:number;
}
export interface LimbAvailability {
 readonly id:string;
 readonly role:LimbRole;
 readonly remaining:number;
 readonly working:boolean;
 readonly support:boolean;
 readonly attack:boolean;
 readonly source:string|null;
}
export class LimbRoles {
 readonly limbs:readonly LimbDefinition[];
 private readonly byId=new Map<string,LimbDefinition>();
 constructor(graph:AnatomyGraph,definitions:readonly LimbDefinition[]){
  const used=new Set<string>();
  for(const raw of definitions){
   if(typeof raw.id!=='string'||!raw.id||this.byId.has(raw.id)||!['arm','leg'].includes(raw.role)||!graph.get(raw.anchor)||
    !Array.isArray(raw.chain)||raw.chain.length===0)throw Error('Invalid limb definition');
   for(const n of [raw.workingMin,raw.supportMin,raw.attackMin]){
    if(!Number.isInteger(n)||n<1||n>raw.chain.length)throw Error('Invalid limb capability threshold: '+raw.id);
   }
   let parent=raw.anchor;
   for(const id of raw.chain){
    if(used.has(id)||graph.get(id)?.parent!==parent)throw Error('Invalid or overlapping limb chain: '+raw.id);
    used.add(id);parent=id;
   }
   this.byId.set(raw.id,Object.freeze({...raw,chain:Object.freeze([...raw.chain])}));
  }
  this.limbs=Object.freeze([...this.byId.values()]);
 }
 get(id:string):LimbDefinition|undefined{return this.byId.get(id);}
 /** Legacy oil rule intentionally does not require the anchor; callers
  * needing physical support use availability(), which does. */
 hasWorkingLimb(active:readonly string[]):boolean{
  return this.limbs.some(l=>l.chain.slice(0,l.workingMin).every(id=>active.includes(id)));
 }
 remaining(id:string,active:readonly string[]):number{
  const limb=this.byId.get(id);
  if(!limb||!active.includes(limb.anchor))return 0;
  let n=0;
  for(const part of limb.chain){if(!active.includes(part))break;n++;}
  return n;
 }
 availability(active:readonly string[]):readonly LimbAvailability[]{
  return this.limbs.map(l=>{
   const remaining=this.remaining(l.id,active);
   return {id:l.id,role:l.role,remaining,working:remaining>=l.workingMin,
    support:remaining>=l.supportMin,attack:remaining>=l.attackMin,
    source:l.chain[remaining-1]??null};
  });
 }
}
