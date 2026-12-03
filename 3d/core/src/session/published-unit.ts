import type {SharedAnatomy,SegmentDimensions} from '../rig/shared-anatomy.js';
import {relocateLimbAnchor} from './limb-attachment.js';
import {compileUnitAnatomy,type CompiledUnitAnatomy} from './unit-anatomy.js';
import {compileBossVariant,type BossVariantSpec} from './boss-variant.js';
import {standardUnit} from './standard-unit.js';
import type {SpineExtension} from './spine-extension.js';
import {LAB_SEGMENTS} from '../rig/anatomy.js';
import {bindP4Limbs} from '../rig/p4-limb-layout.js';
import {compileAdditionalArmMounts} from '../rig/additional-arm-mounts.js';
import {compileMultiSupport} from '../rig/multi-support.js';
import {readPoseDocument,type PoseDocument} from '../rig/pose-editor.js';
import {PATIENT_SCALE} from '../rig/patient-scale.js';
import {compileExtensionPose} from '../rig/extension-pose.js';
import {compileUnitCombatProfile} from '../combat/unit-combat-profile.js';

export const PUBLISHED_TYPES=['basic','boss-brute','boss-long','boss-arms','boss-legs','boss-long_arms','boss-long_legs'] as const;
export type PublishedType=typeof PUBLISHED_TYPES[number];
const standardIds=new Set(LAB_SEGMENTS.map(p=>p.id));
function equal(a:unknown,b:unknown):boolean{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
 return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>Object.hasOwn(y,k)&&equal(x[k],y[k]));
}
const editableSocket=(id:string)=>id==='neck'||id==='head'||/^[LR]\\.upperArm$/.test(id);
function reject(id:string,field:string):never{throw Error('P4 publication: '+id+' / '+field+' — unsupported by native combat');}
export function publishedBaseline(type:PublishedType,spec?:BossVariantSpec):CompiledUnitAnatomy{
 return type==='basic'?standardUnit('basic'):compileBossVariant(type,spec);
}
/** Keep the admitted controller and damage graph. Reject unsupported edits. */
export function validatePublishedAnatomy(raw:unknown,stock:CompiledUnitAnatomy):CompiledUnitAnatomy{
 const unit=compileUnitAnatomy(raw),a=unit.document,b=stock.document;
 let expected=b;
 for(const limb of a.limbs){
  const old=stock.limbs.get(limb.id);
  if(old&&old.anchor!==limb.anchor){
   if(!/^[LR]\\.(arm|leg)\\.2$/.test(limb.id)||!limb.anchor.startsWith('abdomen.ext.')||!stock.anatomy.get(limb.anchor))reject(limb.id,'unsupported new anchor');
   expected=relocateLimbAnchor(expected,limb.id,limb.anchor);
  }
 }
 const topology=expected===b?stock:compileUnitAnatomy(expected);
 if(a.id!==b.id||a.model!==b.model||a.eyes!==b.eyes)reject(b.id,'identity');
 if(a.segments.length!==b.segments.length||a.segments.some(p=>!stock.anatomy.get(p.id)))reject(b.id,'segment IDs');
 if(!equal(a.limbs,topology.document.limbs))reject(b.id,'limb layout');
 for(const p of a.segments){
  const old=topology.anatomy.get(p.id)!,link=unit.transforms.get(p.id)!,before=topology.transforms.get(p.id)!;
  if(p.parent!==old.parent||p.protected!==old.protected||link.parent!==before.parent)reject(p.id,'topology');
  if((p.nominalLength===0)!==(old.nominalLength===0))reject(p.id,'point/axis topology');
  const extraLimb=/^[LR]\.(arm|leg)\.2\./.test(p.id),root=/^[LR]\.(arm|leg)\.2\.(upperArm|upperLeg)$/.test(p.id);
  const sameSocket=link.parentT===before.parentT&&link.childT===before.childT&&equal(link.offset??[0,0,0],before.offset??[0,0,0]);
  if(!root&&!editableSocket(p.id)&&!sameSocket|| (root||editableSocket(p.id))&&link.childT!==before.childT)reject(p.id,'attachment (native socket or child pivot not supported)');
  const joint=unit.joints.get(p.id)!,oldJoint=stock.joints.get(p.id)!;
  if(!extraLimb&&(p.id.startsWith('abdomen.ext.')?!equal(joint.bind,oldJoint.bind):!equal(joint,oldJoint)))reject(p.id,'bind/limits (native P4 joints)');
  const cut=unit.damage.get(p.id)!.sever,expectedCut=topology.damage.get(p.id)!.sever;
  if(cut[0]!==expectedCut[0]||cut.length!==expectedCut.length||cut.some(id=>!expectedCut.includes(id))||unit.damage.isVital(p.id)!==stock.damage.isVital(p.id)||unit.damage.isFailure(p.id)!==stock.damage.isFailure(p.id))reject(p.id,'damage topology');
 }
 if(unit.damage.criticalDamage!==stock.damage.criticalDamage)reject(b.id,'critical damage');
 const arms=a.limbs.filter(l=>l.role==='arm').length>2,legs=a.limbs.filter(l=>l.role==='leg').length>2;
 bindP4Limbs(unit.limbs,arms,legs);
 if(arms)compileAdditionalArmMounts(unit);if(legs)compileMultiSupport(unit);
 return unit;
}
/** Apply explicit differences from the nominal anatomy; preserve existing
 * authored T-pose dimensions when no corresponding anatomy edit was made. */
export function withPublishedDimensions(poses:PoseDocument,unit:CompiledUnitAnatomy,stock:CompiledUnitAnatomy):PoseDocument{
 const t=poses.slots.tPose;if(!t)throw Error('P4 publication requires tPose');
 const parts=t.map(p=>{
  const a=unit.anatomy.get(p.id)!,b=stock.anatomy.get(p.id)!;
  const length=a.nominalLength!==b.nominalLength?a.nominalLength*PATIENT_SCALE:p.length;
  const radius=a.radius!==b.radius?a.radius*PATIENT_SCALE:p.radius;
  const collider=a.collider?{length:a.collider.length*PATIENT_SCALE,radius:a.collider.radius*PATIENT_SCALE}:p.collider;
  return {...p,length,radius,...(collider?{collider}:{})};
 });
 return readPoseDocument({...poses,slots:{...poses.slots,tPose:parts}});
}
export function publishedSpine(spine:SpineExtension,unit:CompiledUnitAnatomy):SpineExtension{
 const doc=spine.unit.document;
 const segments=doc.segments.map(p=>({...p,nominalLength:unit.anatomy.get(p.id)!.nominalLength,radius:unit.anatomy.get(p.id)!.radius}));
 const joints=doc.joints.map(j=>unit.joints.get(j.id)!);
 return {...spine,unit:compileUnitAnatomy({...doc,segments,joints})};
}
export function compilePublishedUnit(type:PublishedType,value:unknown,spec?:BossVariantSpec){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid published unit');
 const raw=value as Record<string,unknown>;
 if(raw.schemaVersion!==1||raw.unitType!==type)throw Error('Published unit identity mismatch: '+type);
 const stock=publishedBaseline(type,spec),unit=validatePublishedAnatomy(raw.anatomy,stock);
 const behavior=compileUnitCombatProfile(raw.behavior),poses=readPoseDocument(raw.poses);
 if(Object.values(poses.slots).some(parts=>parts.some(p=>!p.enabled)))reject(type,'disabled base pose segment');
 if(!poses.slots.tPose||!poses.slots.stalk)reject(type,'missing tPose or stalk');
 withPublishedDimensions(poses,unit,stock);
 const extensionPoses=raw.extensionPoses==null?undefined:compileExtensionPose(raw.extensionPoses,type,unit).document;
 if(extensionPoses&&Object.keys(extensionPoses.slots).length&&!unit.anatomy.segments.some(p=>!standardIds.has(p.id)))reject(type,'extension poses');
 return {stock,unit,behavior,poses,extensionPoses};
}
export type PublishedUnit=ReturnType<typeof compilePublishedUnit>;

/** Native P4's author offsets stay intact. Apply additional shoulder,
 * neck and head attachment edits as a relative delta on the current
 * parent bone, not as a second global pose or a fixed world translation.
 * Changes to the child's own pivot or lower-body IK remain gated. */
export function withPublishedSockets(anatomy:SharedAnatomy|undefined,unit:CompiledUnitAnatomy,stock:CompiledUnitAnatomy):SharedAnatomy|undefined{
 let next:Map<string,SegmentDimensions>|undefined;
 for(const id of unit.transforms.order){
  if(!editableSocket(id))continue;
  const from=stock.transforms.get(id)!,to=unit.transforms.get(id)!;
  if(from.parentT===to.parentT&&equal(from.offset??[0,0,0],to.offset??[0,0,0]))continue;
  next??=new Map(anatomy);
  const old=next.get(id),part=unit.anatomy.get(id)!;
  next.set(id,{...(old??{length:part.nominalLength,radius:part.radius}),socket:{from,to}});
 }
 return next??anatomy;
}
