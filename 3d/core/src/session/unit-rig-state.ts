import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {DamageState,type DamageResult,type HealthSnapshot} from '../combat/damage.js';
import {OilState,type OilSnapshot} from '../combat/oil.js';
import {analyzeSupport,type SupportState} from '../rig/support.js';
import type {LimbAvailability} from '../rig/limb-roles.js';
import {groundedUnitPose,type CompiledUnitAnatomy} from './unit-anatomy.js';
import {UnitWalk,type UnitWalkSnapshot} from '../rig/unit-walk.js';
import {captureSegmentMotion} from '../animation/handoff-motion.js';
import {FIXED_DT} from '../fixed-clock.js';
import type {SegmentMotion} from '../types.js';
import type {JointFrame} from '../rig/joint-rig.js';
import {captureRagdollAngularLimits} from '../rig/ragdoll-angular-limits.js';
import {captureUnitIKFrames} from '../rig/unit-ik-frames.js';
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
 private readonly oil:OilState;
 private readonly origin:Vec3;
 private active:string[];
 private parts:readonly PhysicsSegmentPose[];
 private tick=0;
 private rng:number;
 private emitted=0;
 private motion:readonly SegmentMotion[]=[];
 private walker:UnitWalk|null=null;
 private readonly neutral:readonly PhysicsSegmentPose[];
 private readonly neutralFrames:ReadonlyMap<string,JointFrame>;
 private frames:ReadonlyMap<string,JointFrame>;
 constructor(readonly unit:CompiledUnitAnatomy,seed=1){
  if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid diagnostic seed');
  this.rng=seed;
  this.active=unit.anatomy.segments.map(p=>p.id);
  this.health=new DamageState(this.active,unit.damage);
  this.oil=new OilState(unit.oil);
  const neutral=groundedUnitPose(unit);
  this.origin=neutral.frames.get(unit.transforms.rootId)!.pivot;
  this.neutral=neutral.segments;
  this.neutralFrames=neutral.frames;this.frames=neutral.frames;
  this.parts=neutral.segments;
 }
 private random=()=>{this.rng=(Math.imul(this.rng,1664525)+1013904223)>>>0;return this.rng/4294967296;};
 setAngles(angles:ReadonlyMap<string,Vec3>):void{
  this.walker=null;this.motion=[];
  const live=new Set(this.active),pose=this.unit.joints.solve(this.origin,angles);
  this.parts=pose.segments.filter(p=>live.has(p.id));
  this.frames=pose.frames;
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
   if(this.oil.advance(this.tick,this.active,()=>this.parts,this.random,()=>{this.emitted++;},this.health.chestDestroyed)){
    this.health.finish(this.health.chestDestroyed?'torso-failure':'oil-loss');this.oil.clear();
   }
  }
 }
 /** Manual diagnostic motion, one fixed tick at a time. No autonomous
  * movement is implied by advancing the leakage clock. */
 walk(ticks:number):void{
  if(!Number.isSafeInteger(ticks)||ticks<1||ticks>3600)throw Error('Invalid walking tick count');
  if(this.health.endurance===0)return;
  this.walker??=new UnitWalk(this.unit,this.neutral);
  this.frames=this.neutralFrames;
  for(let i=0;i<ticks;i++){
   if(this.health.endurance===0)break;
   const previous=this.parts;
   this.parts=this.walker.step(this.active);
   this.advance(1);
   this.motion=captureSegmentMotion(previous,this.parts,FIXED_DT);
  }
 }
 /** Transfer only surviving geometry and its last observable motion.
  * A manual pose or a stationary clock advance has no inherited velocity. */
 handoff(){
  const support=analyzeSupport(this.parts,()=>0),[x,z]=support.correction,n=Math.hypot(x,z);
  const direction:Vec3=n>1e-8?[-x/n,0,-z/n]:[0,0,-1];
  const frames=this.walker?captureUnitIKFrames(this.unit,this.parts,this.neutralFrames):this.frames;
  return {pose:this.parts.map(p=>({...p,a:[...p.a] as Vec3,b:[...p.b] as Vec3})),motion:this.motion.map(p=>({...p,linear:[...p.linear] as Vec3,angular:[...p.angular] as Vec3})),direction,hinges:captureRagdollHinges(this.unit,this.parts,frames,this.walker!==null),angularLimits:captureRagdollAngularLimits(this.unit,this.parts,frames,this.walker!==null,true)};
 }
 snapshot():UnitRigSnapshot{
  const limbs=this.unit.limbs.availability(this.active),support=analyzeSupport(this.parts,()=>0);
  const contacts=new Set(support.contacts.map(c=>c.segmentId));
  const planted=limbs.filter(l=>l.support&&l.source!==null&&contacts.has(l.source)).map(l=>l.id);
  return {tick:this.tick,segments:this.parts,health:this.health.snapshot(),oil:this.oil.snapshot(),limbs,support,planted,emitted:this.emitted,walk:this.walker?.snapshot()??null};
 }
}
