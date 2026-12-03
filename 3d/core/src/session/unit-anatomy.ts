import {AnatomyGraph,type AnatomySegment} from '../rig/anatomy-graph.js';
import {TransformGraph,type TransformLink} from '../rig/transform-graph.js';
import {JointRig,type JointDefinition} from '../rig/joint-rig.js';
import {LimbRoles,type LimbDefinition} from '../rig/limb-roles.js';
import {DamageRules,type DamagePolicy} from '../combat/damage-rules.js';
import {OilRules,type LeakOverrides} from '../combat/oil-rules.js';
import type {AuthoredMotion} from '../rig/authored-motion.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';

export interface UnitAnatomyDocument {
 readonly schemaVersion:1;
 readonly id:string;
 readonly model:string;
 /** Visual template keys are independent of physical segment IDs. */
 readonly meshKeys?:Readonly<Record<string,string>>;
 /** Optional GLB preview dimensions, independent of physical capsule dimensions. */
 readonly visualDimensions?:Readonly<Record<string,{readonly radius:number;readonly length:number}>>;
 readonly segments:readonly AnatomySegment[];
 readonly transforms:readonly TransformLink[];
 readonly joints:readonly JointDefinition[];
 readonly limbs:readonly LimbDefinition[];
 readonly damage:DamagePolicy;
 readonly leaks:LeakOverrides;
 readonly eyes:string;
}
export interface CompiledUnitAnatomy {
 readonly document:UnitAnatomyDocument;
 readonly anatomy:AnatomyGraph;
 readonly transforms:TransformGraph;
 readonly joints:JointRig;
 readonly limbs:LimbRoles;
 readonly damage:DamageRules;
 readonly oil:OilRules;
 readonly authoredMotion?:AuthoredMotion;
 readonly authoredRest?:readonly PhysicsSegmentPose[];
}
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(v);
function freezeJson(v:unknown,depth=0):unknown{
 if(depth>16)throw Error('Anatomy document nesting limit');
 if(v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return v;
 if(Array.isArray(v)){
  if(v.length>256)throw Error('Anatomy document array limit');
  return Object.freeze(v.map(item=>freezeJson(item,depth+1)));
 }
 if(!record(v)||Object.keys(v).length>256)throw Error('Invalid anatomy JSON');
 return Object.freeze(Object.fromEntries(Object.entries(v).map(([key,value])=>[key,freezeJson(value,depth+1)])));
}
/** Compile once on resource load, never per actor/tick. The document is
 * immutable JSON and can be exported by a future editor. */
export function compileUnitAnatomy(value:unknown):CompiledUnitAnatomy{
 const raw=freezeJson(value);
 if(!record(raw)||raw.schemaVersion!==1||!id(raw.id)||typeof raw.model!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}\.glb$/.test(raw.model)||!id(raw.eyes)||
  !Array.isArray(raw.segments)||raw.segments.length<1||raw.segments.length>64||
  !Array.isArray(raw.transforms)||!Array.isArray(raw.joints)||!Array.isArray(raw.limbs)||!record(raw.damage)||!record(raw.leaks))throw Error('Invalid unit anatomy document v1');
 for(const field of ['hp','traumaWeights','severOverrides'] as const)if(raw.damage[field]!==undefined&&!record(raw.damage[field]))throw Error('Invalid damage mapping: '+field);
 for(const field of ['vitalSegments','failureSegments'] as const)if(raw.damage[field]!==undefined&&!Array.isArray(raw.damage[field]))throw Error('Invalid damage list: '+field);
 const doc=raw as unknown as UnitAnatomyDocument;
 for(const part of doc.segments)if(!part||!id(part.id)||part.radius>1||part.nominalLength>3)throw Error('Invalid unit segment dimensions');
 const anatomy=new AnatomyGraph(doc.segments),transforms=new TransformGraph(anatomy,doc.transforms);
 if(raw.meshKeys!==undefined&&(!record(raw.meshKeys)||Object.entries(raw.meshKeys).some(([partId,key])=>!anatomy.get(partId)||!id(key))))throw Error('Invalid mesh key mapping');
 if(raw.visualDimensions!==undefined&&(!record(raw.visualDimensions)||Object.entries(raw.visualDimensions).some(([partId,v])=>!anatomy.get(partId)||!record(v)||typeof v.radius!=='number'||v.radius<=0||v.radius>1||typeof v.length!=='number'||v.length<0||v.length>3)))throw Error('Invalid visual dimensions');
 if(!anatomy.get(doc.eyes))throw Error('Unknown eye segment');
 const joints=new JointRig(anatomy,transforms,doc.joints),limbs=new LimbRoles(anatomy,doc.limbs);
 const damage=new DamageRules(anatomy,doc.damage),oil=new OilRules(anatomy,limbs,doc.leaks);
 for(const limb of limbs.limbs){let parent=limb.anchor;for(const segment of limb.chain){if(transforms.get(segment)?.parent!==parent)throw Error('Limb transform chain mismatch: '+limb.id);parent=segment;}}
 return Object.freeze({document:doc,anatomy,transforms,joints,limbs,damage,oil});
}
/** Diagnostic neutral pose rests its lowest capsule on the floor. */
export function groundedUnitPose(unit:CompiledUnitAnatomy,angles:ReadonlyMap<string,Vec3>=new Map()){
 const initial=unit.joints.solve([0,0,0],angles);
 const low=Math.min(...initial.segments.map(p=>Math.min(p.a[1],p.b[1])-p.radius));
 return unit.joints.solve([0,-low,0],angles);
}
