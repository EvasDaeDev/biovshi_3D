import {STANDARD_ANATOMY} from './anatomy.js';
import {STANDARD_P4_LIMBS,type P4LimbLayout,type P4Side} from './p4-limb-layout.js';
import {P4PoseAdapter,bindArticulatedP4Pose} from './p4-pose-adapter.js';
import type {ArticulatedFootTarget} from './articulated-support.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {LimbDefinition,LimbRole} from './limb-roles.js';
const mid=(p:PhysicsSegmentPose):Vec3=>[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2];
const sides=['L','R'] as const,roles=['arm','leg'] as const;
/** A two-sided pose binding, not another simulation. The P4 controller
 * uses virtual slots; only the declared physical IDs own HP and contacts. */
export class ArticulatedP4Body{
 readonly layout:P4LimbLayout;
 readonly driverScale:number;
 private readonly adapter:P4PoseAdapter;
 private readonly slots=new Map<string,readonly string[]>();
 private readonly reverse=new Map<string,string>();
 constructor(readonly unit:CompiledUnitAnatomy){
  const fail=()=>{throw Error('Unsupported P4 anatomy geometry or topology');};
  if(unit.document.eyes!=='head'||unit.transforms.get('head')?.parent!=='neck'||unit.limbs.limbs.length!==4)fail();
  const bind=(side:P4Side,role:LimbRole):LimbDefinition=>{
   const sign=side==='L'?-1:1,expected=STANDARD_P4_LIMBS[side][role];
   const matches=unit.limbs.limbs.filter(l=>l.role===role&&Math.sign(unit.transforms.get(l.chain[0]!)?.offset?.[0]??0)===sign);
   const limb=matches[0];
   if(matches.length!==1||!limb||limb.chain.length!==3||limb.workingMin!==expected.workingMin||limb.attackMin!==expected.attackMin||limb.supportMin!==expected.supportMin)return fail();
   return limb;
  };
  const layout={L:{arm:bind('L','arm'),leg:bind('L','leg')},R:{arm:bind('R','arm'),leg:bind('R','leg')}};
  this.layout=layout;
  const root=unit.transforms.rootId,chest=unit.transforms.get('neck')?.parent;
  if(!chest||root===chest||sides.some(s=>layout[s].arm.anchor!==chest||layout[s].leg.anchor!==root))fail();
  const spine:string[]=[];let id=unit.transforms.get(chest!)?.parent??null;
  while(id&&id!==root){spine.push(id);id=unit.transforms.get(id)?.parent??null;}
  if(id!==root||!spine.length)fail();
  const put=(slot:string,ids:readonly string[])=>{this.slots.set(slot,ids);for(const id of ids)this.reverse.set(id,slot);};
  put('pelvis',[root]);put('abdomen',spine);put('chest',[chest!]);put('neck',['neck']);put('head',['head']);
  for(const s of sides)for(const role of roles)for(const [i,slot] of STANDARD_P4_LIMBS[s][role].chain.entries())put(slot,[layout[s][role].chain[i]!]);
  if(this.reverse.size!==unit.anatomy.segments.length||unit.anatomy.segments.some(p=>!this.reverse.has(p.id)))fail();
  const lengths=sides.map(s=>layout[s].leg.chain.slice(0,2).reduce((n,id)=>n+unit.anatomy.get(id)!.nominalLength,0));
  if(Math.abs(lengths[0]!-lengths[1]!)>1e-6)fail();
  this.driverScale=lengths[0]!/.99;
  if(this.driverScale<.6||this.driverScale>2)fail();
  this.adapter=new P4PoseAdapter(unit,bindArticulatedP4Pose(unit));
 }
 controls(ids:readonly string[]):string[]{const live=new Set(ids);return STANDARD_ANATOMY.segments.filter(p=>this.slots.get(p.id)!.every(id=>live.has(id))).map(p=>p.id);}
 physicalId(slot:string):string{return this.slots.get(slot)?.[0]??slot;}
 controlId(id:string):string{return this.reverse.get(id)??id;}
 /** Retarget the current P4 pose, with the original P4 foot targets as
  * the desired actual capsule centers. Fit height before grounding a
  * direction-only fallback. The latter is not yet a planted gait. */
 pose(source:readonly PhysicsSegmentPose[],full:readonly PhysicsSegmentPose[],active:readonly string[],yaw:number,ground:(x:number,z:number)=>number,upright:boolean):readonly PhysicsSegmentPose[]{
  const map=new Map(full.map(p=>[p.id,p]));for(const p of source)map.set(p.id,p);
  const complete=[...map.values()],live=new Set(active),root=mid(map.get('pelvis')!),targets:ArticulatedFootTarget[]=[];
  for(const side of sides){
   const limb=this.layout[side].leg,tip=limb.chain[2]!,f=map.get(side+'.foot')!,r=this.unit.anatomy.get(tip)!.radius;
   const h=Math.max(0,f.a[1]-f.radius-ground(f.a[0],f.a[2]));
   targets.push({limbId:limb.id,point:[f.a[0],ground(f.a[0],f.a[2])+r+h,f.a[2]],pole:[Math.sin(yaw),.02,-Math.cos(yaw)],planted:h<1e-6});
  }
  if(upright&&sides.every(s=>this.layout[s].leg.chain.every(id=>live.has(id)))){
   for(const drop of [0,.08,.16,.24,-.08,-.16,.32]){
    const fitted=this.adapter.sampleSupported(complete,yaw,[root[0],root[1]-drop,root[2]],yaw,targets,ground);
    if(fitted)return fitted.pose.segments.filter(p=>live.has(p.id));
   }
  }
  const parts=this.adapter.sample(complete,yaw,root).segments.filter(p=>live.has(p.id));
  if(!parts.length)return parts;
  const clearance=(p:PhysicsSegmentPose)=>Math.min(p.a[1]-ground(p.a[0],p.a[2]),p.b[1]-ground(p.b[0],p.b[2]))-p.radius;
  const sourceClearance=Math.max(0,Math.min(...source.map(clearance))),min=Math.min(...parts.map(clearance)),dy=sourceClearance-min;
  const move=(v:Vec3):Vec3=>[v[0],v[1]+dy,v[2]];
  return parts.map(p=>({...p,a:move(p.a),b:move(p.b)}));
 }
}
