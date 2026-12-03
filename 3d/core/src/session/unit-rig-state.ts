import {physicalCapsule} from '../rig/shared-anatomy.js';
import {applyExtensionPose,blendExtensionPose,type ExtensionPoseProfile,type ExtensionPoseSlot} from '../rig/extension-pose.js';
import {boneFrame} from '../rig/bone-frame.js';
import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {DamageState,type DamageResult,type HealthSnapshot} from '../combat/damage.js';
import {OIL,OilState,type OilMark,type OilSnapshot} from '../combat/oil.js';
import {analyzeSupport,type SupportState} from '../rig/support.js';
import type {LimbAvailability} from '../rig/limb-roles.js';
import {groundedUnitPose,type CompiledUnitAnatomy} from './unit-anatomy.js';
import {UnitWalk,type UnitWalkSnapshot} from '../rig/unit-walk.js';
import {captureSegmentMotion} from '../animation/handoff-motion.js';
import {FIXED_DT} from '../fixed-clock.js';
import type {SegmentMotion} from '../types.js';
import {rotateAuthored} from '../rig/authored-upper-body.js';
import type {JointPose,JointFrame} from '../rig/joint-rig.js';
import {captureRagdollAngularLimits} from '../rig/ragdoll-angular-limits.js';
import {captureUnitIKFrames} from '../rig/unit-ik-frames.js';
import {unitVisualPose} from '../rig/unit-visual-frame.js';
import {captureRagdollHinges} from '../rig/ragdoll-hinges.js';

export interface UnitRigSnapshot {
 readonly tick:number;
 readonly segments:readonly PhysicsSegmentPose[];
 readonly health:HealthSnapshot;
 readonly oil:OilSnapshot;
 readonly limbs:readonly LimbAvailability[];
 readonly support:SupportState;
 readonly planted:readonly string[];
 readonly emitted:number;
 readonly walk:UnitWalkSnapshot|null;
}
export interface UnitRigHit {readonly damage:DamageResult;readonly detached:readonly PhysicsSegmentPose[];readonly detachedMotion:readonly SegmentMotion[]}
/** Diagnostic state with real damage and fixed-tick leakage. A fixed root
 * exposes support loss instead of hiding it by re-grounding after a cut.
 * This is not locomotion or a rigid body solver. */
export class UnitRigState {
 private readonly health:DamageState;
 private readonly hasIndependentColliders:boolean;
 private readonly oil:OilState;
 private readonly origin:Vec3;
 private active:string[];
 private parts:readonly PhysicsSegmentPose[];
 private tick=0;
 private rng:number;
 private emitted=0;
 private marks:Omit<OilMark,'fighterId'>[]=[];
 private motion:readonly SegmentMotion[]=[];
 private walker:UnitWalk|null=null;
 private combatPose=false;
 private visualYaw:number;
 private readonly neutral:readonly PhysicsSegmentPose[];
 private readonly neutralFrames:ReadonlyMap<string,JointFrame>;
 private frames:ReadonlyMap<string,JointFrame>;
 constructor(readonly unit:CompiledUnitAnatomy,seed=1,offset:readonly [number,number]=[0,0],private readonly yaw=0,private readonly ground:(x:number,z:number)=>number=()=>0){
  if(!Number.isFinite(yaw))throw Error('Invalid diagnostic yaw');
  if(offset.length!==2||!offset.every(Number.isFinite))throw Error('Invalid diagnostic offset');
  if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid diagnostic seed');
  this.rng=seed;
  this.hasIndependentColliders=unit.anatomy.segments.some(p=>p.collider!==undefined);
  this.active=unit.anatomy.segments.map(p=>p.id);
  this.health=new DamageState(this.active,unit.damage);
  this.oil=new OilState(unit.oil);
  const grounded=groundedUnitPose(unit),pivot=grounded.frames.get(unit.transforms.rootId)!.pivot;
  this.origin=[pivot[0]+offset[0],pivot[1],pivot[2]+offset[1]];
  const neutral=this.orient(offset[0]||offset[1]?unit.joints.solve(this.origin):grounded);
  const authored=unit.authoredRest?.map(p=>{const point=(v:Vec3):Vec3=>{const r=rotateAuthored(v,yaw);return [r[0]+offset[0],r[1],r[2]+offset[1]];};return {...p,a:point(p.a),b:point(p.b)};});
  this.neutral=authored??neutral.segments;
  this.neutralFrames=authored?new Map(authored.map(p=>{const f=boneFrame(p.a,p.b,[Math.sin(yaw),0,-Math.cos(yaw)]),link=unit.transforms.get(p.id)!,pivot:Vec3=[p.a[0]+(p.b[0]-p.a[0])*link.childT,p.a[1]+(p.b[1]-p.a[1])*link.childT,p.a[2]+(p.b[2]-p.a[2])*link.childT];return [p.id,{...f,pivot,angles:[0,0,0] as Vec3}];})):neutral.frames;this.frames=this.neutralFrames;
  this.visualYaw=yaw;
  this.parts=this.authoredHead(unitVisualPose(unit,this.neutral,this.neutral,this.neutralFrames,[],yaw,0,authored?undefined:neutral.frames),yaw);
 }
 private authoredHead(parts:readonly PhysicsSegmentPose[],yaw:number):readonly PhysicsSegmentPose[]{
  const orientation=this.unit.authoredRest?.find(p=>p.id==='head')?.orientation;if(!orientation)return parts;
  return parts.map(p=>p.id==='head'?{...p,orientation:{up:rotateAuthored(orientation.up,yaw),forward:rotateAuthored(orientation.forward,yaw)}}:p);
 }
 private orient(pose:JointPose):JointPose{
  if(!this.yaw)return pose;
  const rotate=(v:Vec3)=>rotateAuthored(v,this.yaw),point=(v:Vec3):Vec3=>{const r=rotate([v[0]-this.origin[0],v[1]-this.origin[1],v[2]-this.origin[2]]);return [r[0]+this.origin[0],r[1]+this.origin[1],r[2]+this.origin[2]];};
  return {segments:pose.segments.map(p=>({...p,a:point(p.a),b:point(p.b)})),frames:new Map([...pose.frames].map(([id,f])=>[id,{...f,pivot:point(f.pivot),x:rotate(f.x),y:rotate(f.y),z:rotate(f.z)}]))};
 }
 private random=()=>{this.rng=(Math.imul(this.rng,1664525)+1013904223)>>>0;return this.rng/4294967296;};
 setAngles(angles:ReadonlyMap<string,Vec3>):void{
  this.walker=null;this.combatPose=false;this.motion=[];
  const live=new Set(this.active),pose=this.orient(this.unit.joints.solve(this.origin,angles));
  this.visualYaw=this.yaw;
  this.parts=unitVisualPose(this.unit,pose.segments.filter(p=>live.has(p.id)),this.neutral,this.neutralFrames,[],this.yaw,0,pose.frames);
  this.frames=pose.frames;
 }
 /** Static authoring preview of the same additional-joint transform layer.
  * The fixed-root diagnostic exposes support loss, rather than hiding it. */
 setExtensionPose(profile:ExtensionPoseProfile,slot:ExtensionPoseSlot):void{
  if(profile.unit!==this.unit)throw Error('Wrong extension pose preview anatomy');
  this.walker=null;this.combatPose=true;this.motion=[];this.visualYaw=this.yaw;
  const posed=applyExtensionPose(this.neutral,profile,blendExtensionPose(profile,[[slot,1]]),this.yaw).filter(p=>this.active.includes(p.id));
  this.parts=unitVisualPose(this.unit,posed,this.neutral,this.neutralFrames,[],this.yaw).map((p,i)=>posed[i]?.orientation?{...p,orientation:posed[i]!.orientation!}:p);
  this.frames=captureUnitIKFrames(this.unit,this.parts,this.neutralFrames);
 }
 hit(id:string,amount:number):UnitRigHit|null{
  const damage=this.health.apply(id,amount,this.tick);
  if(!damage)return null;
  const removed=new Set(damage.detached),detached=this.parts.filter(p=>removed.has(p.id));
  this.active=this.active.filter(id=>!removed.has(id));
  this.parts=this.parts.filter(p=>!removed.has(p.id));
  const detachedMotion=this.motion.filter(p=>removed.has(p.id));
  this.motion=this.motion.filter(p=>!removed.has(p.id));
  for(const id of removed)this.oil.cut(id,damage.detached,this.active,this.tick,this.random);
  if(damage.cause)this.oil.clear();
  return {damage,detached,detachedMotion};
 }
 advance(ticks:number):void{
  if(!Number.isSafeInteger(ticks)||ticks<0||ticks>3600)throw Error('Invalid diagnostic tick count');
  if(ticks>0)this.motion=[];
  for(let i=0;i<ticks;i++){
   this.tick++;
   if(this.health.endurance===0)continue;
   if(this.oil.advance(this.tick,this.active,()=>this.parts,this.random,(_id,origin)=>{
    const point:Vec3=[origin[0],this.ground(origin[0],origin[2]),origin[2]];
    this.marks.push({id:this.emitted++,tick:this.tick,point});
    if(this.marks.length>OIL.limit)this.marks.shift();
   },this.health.chestDestroyed)){
    this.health.finish(this.health.chestDestroyed?'torso-failure':'oil-loss');this.oil.clear();
   }
  }
 }
 /** Install one fresh, length-preserving combat pose before advancing the
  * damage/leakage clock. Detached segments must never reappear. */
 stepCombatPose(parts:readonly PhysicsSegmentPose[],yaw=this.yaw):void{
  if(this.health.endurance===0)return;
  if(parts.length!==this.parts.length||parts.some((p,i)=>{const old=this.parts[i]!;return p.id!==old.id||p.radius!==old.radius||![...p.a,...p.b].every(Number.isFinite)||Math.abs(Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1],p.b[2]-p.a[2])-this.unit.anatomy.get(p.id)!.nominalLength)>1e-6;}))throw Error('Invalid combat pose');
  const previous=this.parts;this.walker=null;this.combatPose=true;this.frames=this.neutralFrames;this.parts=this.authoredHead(unitVisualPose(this.unit,parts,this.neutral,this.neutralFrames,previous,this.yaw,yaw-this.visualYaw),yaw);this.visualYaw=yaw;
  this.advance(1);this.motion=captureSegmentMotion(previous,this.parts,FIXED_DT);
 }
 /** Manual diagnostic motion, one fixed tick at a time. No autonomous
  * movement is implied by advancing the leakage clock. */
 walk(ticks:number):void{
  if(!Number.isSafeInteger(ticks)||ticks<1||ticks>3600)throw Error('Invalid walking tick count');
  if(this.health.endurance===0)return;
  this.combatPose=false;this.walker??=new UnitWalk(this.unit,this.neutral,[Math.sin(this.yaw),-Math.cos(this.yaw)]);
  this.frames=this.neutralFrames;
  for(let i=0;i<ticks;i++){
   if(this.health.endurance===0)break;
   const previous=this.parts;
   this.parts=this.authoredHead(unitVisualPose(this.unit,this.walker.step(this.active),this.neutral,this.neutralFrames,previous,this.yaw),this.yaw);
   this.advance(1);
   this.motion=captureSegmentMotion(previous,this.parts,FIXED_DT);
  }
 }
 /** Transfer only surviving geometry and its last observable motion.
  * A manual pose or a stationary clock advance has no inherited velocity. */
 handoff(){
  const support=analyzeSupport(this.hasIndependentColliders?this.parts.map(p=>this.unit.anatomy.get(p.id)?.collider?physicalCapsule(p):p):this.parts,this.ground),[x,z]=support.correction,n=Math.hypot(x,z);
  const direction:Vec3=n>1e-8?[-x/n,0,-z/n]:[0,0,-1];
  const frames=this.walker?captureUnitIKFrames(this.unit,this.parts,this.neutralFrames):this.frames;
  const procedural=this.walker!==null||this.combatPose||!!this.unit.authoredRest;
  const angularLimits=this.unit.authoredRest?[]:captureRagdollAngularLimits(this.unit,this.parts,frames,procedural,true).filter(l=>!this.combatPose||!this.unit.limbs.limbs.some(chain=>chain.chain.includes(l.id)));
  return {pose:this.parts.map(p=>({...p,a:[...p.a] as Vec3,b:[...p.b] as Vec3})),motion:this.motion.map(p=>({...p,linear:[...p.linear] as Vec3,angular:[...p.angular] as Vec3})),direction,hinges:captureRagdollHinges(this.unit,this.parts,frames,procedural),angularLimits};
 }
 /** Copy only for archive/presentation consumers, not every combat snapshot. */
 floorOilMarks():readonly Omit<OilMark,'fighterId'>[]{return this.marks.map(m=>({...m,point:[...m.point] as Vec3}));}
 snapshot():UnitRigSnapshot{
  const limbs=this.unit.limbs.availability(this.active),support=analyzeSupport(this.hasIndependentColliders?this.parts.map(p=>this.unit.anatomy.get(p.id)?.collider?physicalCapsule(p):p):this.parts,this.ground);
  const contacts=new Set(support.contacts.map(c=>c.segmentId));
  const planted=limbs.filter(l=>l.support&&l.source!==null&&contacts.has(l.source)).map(l=>l.id);
  return {tick:this.tick,segments:this.parts,health:this.health.snapshot(),oil:this.oil.snapshot(),limbs,support,planted,emitted:this.emitted,walk:this.walker?.snapshot()??null};
 }
}
