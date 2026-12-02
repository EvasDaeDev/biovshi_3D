import {compileUnitAnatomy,type CompiledUnitAnatomy,type UnitAnatomyDocument} from './unit-anatomy.js';
import {compileSpineExtension,type SpineExtensionSpec,type SpineSegmentSpec} from './spine-extension.js';
import {standardUnit} from './standard-unit.js';
import {UNIT_MODELS,type UnitType} from './unit-visual.js';
import type {Vec3} from '../types.js';
import type {AnatomySegment} from '../rig/anatomy-graph.js';
import type {TransformLink} from '../rig/transform-graph.js';
import type {JointDefinition} from '../rig/joint-rig.js';
import type {LimbDefinition,LimbRole} from '../rig/limb-roles.js';

type BossType=Extract<UnitType,`boss-${string}`>;
export interface ExtraLimbSpec {
 readonly id:string;
 readonly role:LimbRole;
 readonly side:'L'|'R';
 readonly anchor:string;
 readonly parentT:number;
 readonly offset:Vec3;
 readonly segments:readonly SpineSegmentSpec[];
}
export interface BossVariantSpec extends SpineExtensionSpec {
 readonly limbs?:readonly ExtraLimbSpec[];
}
export const bossBaseAnatomy=():UnitAnatomyDocument=>{
 const base=standardUnit('basic').document;
 return {...base,id:'boss-brute-base',model:'boss-brute.glb',damage:{...base.damage,defaultHP:4,hp:Object.fromEntries(base.segments.map(p=>[p.id,p.id==='head'?9:p.id==='chest'?6:4])),traumaThreshold:55}};
};
/** Compile topology only. No gait/strike admission and no authoring pose
 * assumptions in the common combat controller. The same document can be
 * inspected in the editor or supplied to the common physical handoff. */
export function compileBossVariant(type:BossType,spec?:BossVariantSpec):CompiledUnitAnatomy{
 if(!Object.hasOwn(UNIT_MODELS,type)||!type.startsWith('boss-'))throw Error('Unknown boss type');
 const base=bossBaseAnatomy();
 if(!spec){if(type!=='boss-brute')throw Error('Missing boss extension resource');return compileUnitAnatomy({...base,id:type,model:UNIT_MODELS[type],meshKeys:{}});}
 if(type==='boss-brute'||spec.model!==UNIT_MODELS[type]||spec.id!==type+'-p4')throw Error('Boss extension identity mismatch');
 const extra=spec.limbs??[];
 const extended=compileSpineExtension(base,spec),doc=extended.unit.document;
 const segments:AnatomySegment[]=[...doc.segments],transforms:TransformLink[]=[...doc.transforms],joints:JointDefinition[]=[...doc.joints],limbs:LimbDefinition[]=[...doc.limbs];
 const meshKeys=Object.fromEntries(extended.meshKeys),hp={...doc.damage.hp},leaks={...doc.leaks},severOverrides={...doc.damage.severOverrides};
 const ids=new Set(segments.map(p=>p.id)),limbIds=new Set(limbs.map(l=>l.id));
 if(!Array.isArray(extra)||extra.length>8)throw Error('Invalid additional limbs');
 for(const limb of extra as readonly ExtraLimbSpec[]){
  if(!limb||!['arm','leg'].includes(limb.role)||!['L','R'].includes(limb.side)||limb.id!==limb.side+'.'+limb.role+'.2'||limbIds.has(limb.id)||!extended.segmentIds.includes(limb.anchor)||!Array.isArray(limb.segments)||limb.segments.length!==3||!Array.isArray(limb.offset)||limb.offset.length!==3||!limb.offset.every(Number.isFinite)||!Number.isFinite(limb.parentT)||limb.parentT<0||limb.parentT>1)throw Error('Invalid additional limb');
  const source=limbs.find(l=>l.id===limb.side+'.'+limb.role)!;
  const chain:string[]=[];let parent=limb.anchor;
  for(const [i,p] of limb.segments.entries()){
   const suffix=source.chain[i]!.split('.').at(-1)!;
   if(!p||p.id!==limb.id+'.'+suffix||ids.has(p.id)||typeof p.meshKey!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(p.meshKey)||!Number.isFinite(p.length)||(i===2?p.length!==0:p.length<=0)||!Number.isFinite(p.radius)||p.radius<=0||!Number.isSafeInteger(p.hp)||p.hp<=0)throw Error('Invalid additional limb segment');
   ids.add(p.id);chain.push(p.id);
   segments.push({id:p.id,parent,nominalLength:p.length,radius:p.radius,protected:false});
   transforms.push({id:p.id,parent,parentT:i===0?limb.parentT:1,childT:0,...(i===0?{offset:limb.offset}:{})});
   joints.push({...p.joint,id:p.id});hp[p.id]=p.hp;meshKeys[p.id]=p.meshKey;
   leaks[p.id]={parent,t:i===0?limb.parentT:1};parent=p.id;
  }
  limbs.push({...source,id:limb.id,anchor:limb.anchor,chain});limbIds.add(limb.id);
  // If the existing lower-body cut removes the new limb's anchor, include
  // the entire attached branch. Preserve the existing first/stump ID.
  for(const [id,cut] of Object.entries(severOverrides))if(cut.includes(limb.anchor))severOverrides[id]=[...cut,...chain];
 }
 return compileUnitAnatomy({...doc,id:type,model:UNIT_MODELS[type],meshKeys,segments,transforms,joints,limbs,damage:{...doc.damage,hp,severOverrides},leaks});
}
