import {bindP4Limbs} from '../rig/p4-limb-layout.js';
import {compileUnitAnatomy,type CompiledUnitAnatomy,type UnitAnatomyDocument} from './unit-anatomy.js';
import {standardUnit} from './standard-unit.js';

// Resource compatibility, not a per-tick comparison. Object property order
// is not part of the JSON contract; order inside chains still matters.
function same(a:unknown,b:unknown):boolean{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 const left=a as Record<string,unknown>,right=b as Record<string,unknown>,keys=Object.keys(left);
 return keys.length===Object.keys(right).length&&keys.every(k=>Object.hasOwn(right,k)&&same(left[k],right[k]));
}
function sameById<T extends {readonly id:string}>(a:readonly T[],b:readonly T[]):boolean{
 return a.length===b.length&&a.every(v=>same(v,b.find(w=>w.id===v.id)));
}
/** U1a: admit only the nominal skeleton that PatientGait and P4 handoff
 * actually support. P4 authored pose dimensions/mounts remain authoritative
 * for geometry; this resource controls damage and damage sockets. Do not
 * silently accept an unsupported topology, joint or dimension override. */
export function actorAnatomyResolver(){
 const standard=standardUnit('basic'),cache=new Map<UnitAnatomyDocument,CompiledUnitAnatomy>();
 return (document:UnitAnatomyDocument|undefined,segments:readonly string[]):CompiledUnitAnatomy=>{
  if(document===undefined)return standard;
  let unit=cache.get(document);
  if(!unit){
   unit=compileUnitAnatomy(document);
   const a=unit.document,b=standard.document;
   if(a.eyes!==b.eyes||!sameById(a.segments,b.segments)||!sameById(a.transforms,b.transforms)||!sameById(a.joints,b.joints))throw Error('Unsupported P4 anatomy geometry or topology');
   bindP4Limbs(unit.limbs);
   // P4 impact, handoff and source selection still assume these failure
   // and sever semantics; HP, trauma budget, cooldown and oil sockets can vary.
   if(unit.damage.criticalDamage!==standard.damage.criticalDamage||a.segments.some(p=>
    unit!.damage.isVital(p.id)!==standard.damage.isVital(p.id)||unit!.damage.isFailure(p.id)!==standard.damage.isFailure(p.id)||!same(unit!.damage.get(p.id)!.sever,standard.damage.get(p.id)!.sever)))throw Error('Unsupported P4 damage topology');
   cache.set(document,unit);
  }
  if(segments.some(id=>!unit!.anatomy.get(id)))throw Error('Unknown active segment in actor anatomy');
  return unit;
 };
}
