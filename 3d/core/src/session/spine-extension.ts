import {mountAdditionalArms,type AdditionalArmMounts} from '../rig/additional-arm-mounts.js';
import {compileUnitAnatomy,type CompiledUnitAnatomy,type UnitAnatomyDocument} from './unit-anatomy.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {JointDefinition} from '../rig/joint-rig.js';

export interface SpineSegmentSpec {
 readonly id:string;
 readonly meshKey:string;
 readonly length:number;
 readonly radius:number;
 readonly hp:number;
 readonly joint:Omit<JointDefinition,'id'>;
}
export interface SpineExtensionSpec {
 readonly id:string;
 readonly model:string;
 /** Ordered from the existing abdomen toward the existing chest. */
 readonly segments:readonly SpineSegmentSpec[];
}
export interface SpineExtension {
 readonly unit:CompiledUnitAnatomy;
 readonly segmentIds:readonly string[];
 readonly upperIds:ReadonlySet<string>;
 readonly meshKeys:ReadonlyMap<string,string>;
}
/** Extend the accepted P4 skeleton; never replace the girdles or limb IDs.
 * This compiles a resource, not a second locomotion/strike controller.
 * LabSimulationCore validates admission through FighterDefinition.spineExtension. */
export function compileSpineExtension(base:UnitAnatomyDocument,spec:SpineExtensionSpec):SpineExtension{
 const original=compileUnitAnatomy(base);
 if(base.segments.length!==17||original.anatomy.rootId!=='pelvis'||original.anatomy.get('abdomen')?.parent!=='pelvis'||original.anatomy.get('chest')?.parent!=='abdomen'||original.transforms.get('chest')?.parent!=='abdomen')throw Error('Expected base P4 torso');
 if(!Array.isArray(spec.segments)||!spec.segments.length||spec.segments.length>8)throw Error('Invalid spine extension count');
 const ids=new Set(base.segments.map(p=>p.id)),extra:SpineSegmentSpec[]=[];
 for(const p of spec.segments as readonly SpineSegmentSpec[]){
  if(!p||!/^abdomen\.ext\.[A-Za-z0-9_-]+$/.test(p.id)||ids.has(p.id)||typeof p.meshKey!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(p.meshKey)||!Number.isFinite(p.length)||p.length<=0||!Number.isFinite(p.radius)||p.radius<=0||!Number.isSafeInteger(p.hp)||p.hp<=0)throw Error('Invalid spine extension segment');
  ids.add(p.id);extra.push(p);
 }
 const tail=extra[extra.length-1]!.id;
 const parent=(i:number)=>i===0?'abdomen':extra[i-1]!.id;
 const segments=base.segments.map(p=>p.id==='chest'?{...p,parent:tail}:p).concat(extra.map((p,i)=>({id:p.id,parent:parent(i),nominalLength:p.length,radius:p.radius,protected:true})));
 const transforms=base.transforms.map(p=>p.id==='chest'?{...p,parent:tail}:p).concat(extra.map((p,i)=>({id:p.id,parent:parent(i),parentT:1,childT:0})));
 const joints=base.joints.concat(extra.map(p=>({...p.joint,id:p.id})));
 const hp={...base.damage.hp},severOverrides={...base.damage.severOverrides},leaks={...base.leaks};
 const lower=original.damage.get('abdomen')!.sever;
 // Same lower-body separation policy as abdomen, with the connected
 // intervening segments included. Root first, at the new surviving stump.
 for(const [i,p] of extra.entries()){
  hp[p.id]=p.hp;
  severOverrides[p.id]=[...extra.slice(0,i).reverse().map(v=>v.id),'abdomen',...lower];
  leaks[parent(i)]={parent:p.id,t:0};
  leaks[p.id]={parent:i+1<extra.length?extra[i+1]!.id:'chest',t:0};
 }
 const chestSocket=original.oil.socket('chest');
 if(chestSocket?.parent==='abdomen')leaks.chest={...chestSocket,parent:tail};
 const unit=compileUnitAnatomy({...base,id:spec.id,model:spec.model,meshKeys:{...base.meshKeys,...Object.fromEntries(extra.map(p=>[p.id,p.meshKey]))},segments,transforms,joints,damage:{...base.damage,hp,severOverrides},leaks});
 return {unit,segmentIds:Object.freeze(extra.map(p=>p.id)),upperIds:new Set(original.anatomy.descendants('chest')),meshKeys:new Map(extra.map(p=>[p.id,p.meshKey]))};
}
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:Vec3,n:number):Vec3=>[a[0]*n,a[1]*n,a[2]*n];
/** Geometric compatibility sample on a COMPLETE existing world-space P4
 * pose. Follow the actual lumbar axis; preserve pelvis, feet, all source
 * lengths and authored upper-body offsets. No retargeting FK pass, no
 * new state or timings. Independent articulation, ground correction and
 * strike previews must be integrated before product admission. */
export function extendSpinePose(source:readonly PhysicsSegmentPose[],extension:SpineExtension,scale:number):readonly PhysicsSegmentPose[]{
 const extraIds=new Set(extension.segmentIds),byId=new Map(source.map(p=>[p.id,p]));
 if(!Number.isFinite(scale)||scale<=0||source.length!==byId.size||source.length!==extension.unit.anatomy.segments.length-extraIds.size||extension.unit.anatomy.segments.some(p=>!extraIds.has(p.id)&&!byId.has(p.id)))throw Error('Expected complete P4 source pose');
 const abdomen=byId.get('abdomen')!,axis=sub(abdomen.b,abdomen.a),length=Math.hypot(...axis);
 if(!Number.isFinite(length)||length<1e-8)throw Error('Invalid lumbar axis');
 const direction=mul(axis,1/length),parts:PhysicsSegmentPose[]=[];
 let start=abdomen.b;
 for(const id of extension.segmentIds){
  const spec=extension.unit.anatomy.get(id)!,end=add(start,mul(direction,spec.nominalLength*scale));
  parts.push({id,a:start,b:end,radius:spec.radius*scale});start=end;
 }
 const shift=sub(start,abdomen.b);
 return source.flatMap(p=>p.id==='abdomen'?[p,...parts]:[extension.upperIds.has(p.id)?{...p,a:add(p.a,shift),b:add(p.b,shift)}:p]);
}

/** Existing support solver sees the extra mass; retain base slots for fall interpolation. */
export function balanceSpinePose(source:readonly PhysicsSegmentPose[],extension:SpineExtension|undefined,solve:(parts:readonly PhysicsSegmentPose[])=>readonly PhysicsSegmentPose[],arms?:AdditionalArmMounts,yaw=0):readonly PhysicsSegmentPose[]{
 if(!extension)return solve(source);
 const expanded=extendSpinePose(source,extension,1);
 const result=solve(arms?mountAdditionalArms(expanded,arms,yaw):expanded);
 const abdomen=result.find(p=>p.id==='abdomen')!,tip=result.find(p=>p.id===extension.segmentIds[extension.segmentIds.length-1])!;
 const shift=sub(tip.b,abdomen.b);
 return result.filter(p=>!extension.meshKeys.has(p.id)&&!arms?.anchorBySegment.has(p.id)).map(p=>extension.upperIds.has(p.id)?{...p,a:sub(p.a,shift),b:sub(p.b,shift)}:p);
}
