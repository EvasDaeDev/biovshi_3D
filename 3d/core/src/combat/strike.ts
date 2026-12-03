import {applyExtensionPose,blendExtensionPose} from '../rig/extension-pose.js';
import {bossSweepTarget} from './boss-tactics.js';
import {STANDARD_P4_LIMBS,armById,legById,legChoices,type P4LimbLayout} from '../rig/p4-limb-layout.js';
import {livePrefix,distalSource,type LimbDefinition} from '../rig/limb-roles.js';
import type {StaminaState} from './stamina.js';
import {fitSharedAnatomy} from '../rig/shared-anatomy.js';
import {crouchPunchBase} from './crouch-punch.js';
import {clampStrikeAim,strikeBearing} from './strike-sector.js';
import {compensateHead} from '../animation/body-compensation.js';
import {lowTargetAmount,strikeTrajectory} from './strike-trajectory.js';
import {coordinatedStrikeBody} from './coordinated-strike.js';
import {strikeBody,type AuthoredMotion} from '../rig/authored-motion.js';
import type { Vec3,PhysicsSegmentPose } from '../types.js';
import { FIXED_DT } from '../fixed-clock.js';
import { proneStrikePose } from './prone-strike.js';
import {supportMultiStrike,multiKickPose} from './multi-leg-strike.js';
import { extraStrikePose } from './extra-strikes.js';
import {ARM_REACH,authoredArmStrike} from '../rig/arm-strike-ik.js';
import { solveTwoBone } from '../rig/two-bone.js';
export const STRIKE=Object.freeze({windup:.32,thrust:.20,recover:.26,cooldown:.90});
const ticks=(s:number)=>Math.ceil(s/FIXED_DT-1e-9);
const W=ticks(STRIKE.windup),T=ticks(STRIKE.thrust),R=ticks(STRIKE.recover),C=ticks(STRIKE.cooldown);
const smooth=(t:number)=>{const v=Math.max(0,Math.min(1,t));return v*v*(3-2*v);};
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
export type StrikePhase='idle'|'windup'|'thrust'|'recover';
export type StrikeKind='arm'|'leg'|'head';
const CANCEL_TICKS=ticks(.24),FALL_WINDUP_TICKS=ticks(.16),AUTHORED_KICK_WINDUP_TICKS=ticks(.23);
export interface StrikeVisual {readonly punch:Punch;readonly tick:number;readonly weight:number}
export interface StrikeChannel {readonly arm?:LimbDefinition;readonly leg?:LimbDefinition;readonly rear?:boolean;readonly side:'L'|'R';readonly kind:'arm'|'leg';readonly targetId:number;readonly aim:Vec3;readonly targetSegment?:string}
export interface Punch {/** Explicit extra arm; absence retains the primary P4 chain. */ readonly arm?:LimbDefinition;readonly leg?:LimbDefinition;readonly rear?:boolean;readonly sharedWindup?:boolean;readonly sweep?:boolean;readonly aimedByPlayer?:boolean;readonly airborne?:boolean;readonly quickWindup?:boolean;readonly fastThrust?:boolean;readonly pounce?:boolean;readonly crouch?:boolean;readonly secondary?:StrikeChannel;readonly kind?:StrikeKind;readonly prone?:boolean;readonly side:'L'|'R';readonly targetId:number;readonly aim:Vec3;readonly start:number;readonly yaw:number;readonly targetSegment?:string;readonly tempo?:number}
export interface StrikeSnapshot {readonly sweep?:boolean;readonly phase:StrikePhase;readonly kind?:StrikeKind;readonly prone?:boolean;readonly source:string|null;readonly targetId:number|null;readonly resolved:boolean;readonly hitIds?:readonly number[];readonly targetIds?:readonly number[];readonly secondarySource?:string;readonly crouch?:boolean;readonly pounce?:boolean}
export function usableArm(ids:readonly string[],side:'L'|'R',layout:P4LimbLayout=STANDARD_P4_LIMBS):boolean{
 return livePrefix(layout[side].arm,ids)>=2;
}
export function usableStrike(ids:readonly string[],kind:StrikeKind,side:'L'|'R',layout:P4LimbLayout=STANDARD_P4_LIMBS,armId?:string):boolean{
 if(kind==='leg'&&layout.additionalLegs?.length){const limb=legById(layout,side,armId);return !!limb&&livePrefix(limb,ids)>=limb.attackMin&&(['L','R'] as const).flatMap(s=>legChoices(layout,s)).some(l=>l.id!==limb.id&&livePrefix(l,ids)>=l.supportMin);}
 if(armId!==undefined){const arm=kind==='arm'?armById(layout,side,armId):undefined;return !!arm&&livePrefix(arm,ids)>=arm.attackMin;}
 if(kind==='head')return ['chest','neck','head'].every(id=>ids.includes(id));
 const limb=layout[side][kind];
 if(livePrefix(limb,ids)<limb.attackMin)return false;
 const support=layout[side==='L'?'R':'L'].leg;
 return kind==='arm'||livePrefix(support,ids)>=support.supportMin;
}
export function strikeLimb(kind:'arm'|'leg',side:'L'|'R',layout:P4LimbLayout,armId?:string):LimbDefinition{
 const limb=armId===undefined?layout[side][kind]:kind==='arm'?armById(layout,side,armId):legById(layout,side,armId);
 if(!limb)throw Error('Unknown physical strike limb');return limb;
}
export function strikeSource(kind:StrikeKind,side:'L'|'R',ids?:readonly string[],layout:P4LimbLayout=STANDARD_P4_LIMBS,armId?:string):string{
 if(kind==='head'){if(armId!==undefined)throw Error('Head strike cannot select an arm');return 'head';}
 const limb=strikeLimb(kind,side,layout,armId);
 return armId!==undefined&&ids?limb.chain[Math.max(0,livePrefix(limb,ids)-1)]!:distalSource(limb,ids);
}
export function strikeOrigin(kind:StrikeKind,side:'L'|'R',layout:P4LimbLayout=STANDARD_P4_LIMBS,armId?:string):string{
 if(kind==='head'){if(armId!==undefined)throw Error('Head strike cannot select an arm');return 'neck';}
 return strikeLimb(kind,side,layout,armId).chain[0]!;
}
/** A grounded dual attack always leaves a leg available for support.
 * The primary must own the kick when present, so locomotion sees it. */
export function compatibleChannels(primary:Pick<Punch,'kind'|'side'|'targetId'|'prone'|'arm'|'leg'>,secondary:StrikeChannel):boolean{
 const kind=primary.kind??'arm';
 if(primary.prone||secondary.targetId===primary.targetId)return false;
 if(secondary.kind==='leg')return kind==='arm'&&secondary.rear===true&&!!secondary.leg;
 if(secondary.rear)return false;
 return kind==='leg'||kind==='arm'&&(primary.arm?.id??primary.side+'.arm')!==(secondary.arm?.id??secondary.side+'.arm');
}
export function strikeChannels(p:Punch):readonly Punch[]{
 if(!p.secondary)return [p];
 const {secondary,...primary}=p;
 return [{...primary,...(primary.leg?{sharedWindup:true}:{})},{...secondary,start:p.start,yaw:p.yaw,...(secondary.leg?{sharedWindup:true}:{}),...(p.tempo===undefined?{}:{tempo:p.tempo}),...(p.fastThrust?{fastThrust:true}:{})}];
}
export const AUTHORED_THRUST_SECONDS=.15;
/** Map the shorter attack phases onto the canonical pose samples while
 * preserving the full recovery and individual tempo. */
export function strikeAge(p:Punch,tick:number):number{
 let age=(tick-p.start)/(p.tempo??1);
 const windup=p.quickWindup?FALL_WINDUP_TICKS:p.fastThrust&&p.kind==='leg'&&!p.pounce&&!p.secondary&&!p.sharedWindup?AUTHORED_KICK_WINDUP_TICKS:W;
 if(windup!==W)age=age<windup?age*W/windup:age+W-windup;
 if(!p.fastThrust||age<W)return age;
 const fast=ticks(AUTHORED_THRUST_SECONDS);
 return age<W+fast?W+(age-W)*T/fast:age+(T-fast);
}
const sourcesUsable=(p:Punch,ids:readonly string[],layout:P4LimbLayout)=>strikeChannels(p).every(c=>usableStrike(ids,c.kind??'arm',c.side,layout,(c.arm??c.leg)?.id))&&(!p.pounce||usableStrike(ids,'leg','L',layout)&&usableStrike(ids,'leg','R',layout));
export class StrikeState{
 private current:Punch|null=null;private last=-Infinity;private done=false;private sequence=0;
 private contacted=new Set<number>();
 private anatomy:readonly string[]|undefined;
 private cancelled:{punch:Punch;tick:number}|null=null;
 private committedTempo:number;
 constructor(private readonly tempo=1,private readonly fastThrust=false,private readonly stamina?:StaminaState,private readonly layout:P4LimbLayout=STANDARD_P4_LIMBS){this.committedTempo=tempo;}
 get cooldownTicks():number{return Math.ceil(C*Math.max(this.tempo,this.committedTempo)-1e-9);}
 get attempts():number{return this.sequence;}
 ready(tick:number):boolean{return !this.current&&tick-this.last>=this.cooldownTicks&&(!this.cancelled||tick>=this.cancelled.tick+CANCEL_TICKS);}
 get punch():Punch|null{return this.current;}
 releaseControl():void{this.current=null;this.cancelled=null;this.contacted.clear();this.done=false;this.last=-Infinity;}
 phase(tick:number):StrikePhase{
  if(!this.current)return 'idle';
  const age=strikeAge(this.current,tick);
  return age<W?'windup':age<W+T?'thrust':age<W+T+R?'recover':'idle';
 }
 /** Cancel combat authority immediately; optionally retain an inert visual
  * sample. The sample has no target tracking or swept-contact authority. */
 advance(tick:number,allowed:boolean,ids:readonly string[],fade=false):void{
  this.anatomy=ids;
  if(this.cancelled&&(tick>=this.cancelled.tick+CANCEL_TICKS||!sourcesUsable(this.cancelled.punch,ids,this.layout)))this.cancelled=null;
  if(this.current&&(!allowed||!sourcesUsable(this.current,ids,this.layout)||this.phase(tick)==='idle')){
   if(fade&&!this.current.prone&&this.phase(tick)!=='idle'&&sourcesUsable(this.current,ids,this.layout))
    this.cancelled={punch:this.current,tick};
   this.current=null;
  }
 }
 visual(tick:number):StrikeVisual|null{
  if(this.current)return {punch:this.current,tick,weight:1};
  if(!this.cancelled||tick>=this.cancelled.tick+CANCEL_TICKS)return null;
  return {punch:this.cancelled.punch,tick:this.cancelled.tick,weight:1-smooth((tick-this.cancelled.tick)/CANCEL_TICKS)};
 }
 start(tick:number,side:'L'|'R',targetId:number,aim:Vec3,yaw:number,targetSegment?:string,kind:StrikeKind='arm',prone:boolean|'falling'=false,secondary?:StrikeChannel,crouch=false,pounce=false,aimedByPlayer=false,airAttack=false,sweep=false,armId?:string):boolean{
  const arm=armId!==undefined&&kind==='arm'?armById(this.layout,side,armId):undefined;
  const leg=kind==='leg'&&this.layout.additionalLegs?.length?legById(this.layout,side,armId):undefined;
  if(this.layout.additionalLegs?.length&&(pounce||airAttack||crouch||kind==='leg'&&(!leg||prone||this.anatomy!==undefined&&!usableStrike(this.anatomy,kind,side,this.layout,armId))))return false;
  // Extra sources share the same commitment, but prone/pounce/airborne
  // still require a matching source-specific pose before admission.
  if(armId!==undefined&&(!arm&&!leg||prone||pounce||airAttack||this.anatomy!==undefined&&!usableStrike(this.anatomy,kind,side,this.layout,armId)))return false;
  if(sweep&&(kind!=='arm'||prone||secondary||crouch||pounce||aimedByPlayer||airAttack))return false;
  if(crouch&&(prone||kind!=='arm'||secondary||pounce)||pounce&&(prone||secondary))return false;
  if(secondary){
   // Resolve IDs back to this actor's resource; a supplied chain can never
   // substitute arbitrary segments for the selected physical limb.
   const secondaryArm=secondary.arm?armById(this.layout,secondary.side,secondary.arm.id):undefined;
   const secondaryLeg=secondary.leg?legById(this.layout,secondary.side,secondary.leg.id):undefined;
   if(secondary.arm&&!secondaryArm||secondary.leg&&!secondaryLeg||secondary.kind==='arm'&&secondary.leg||secondary.kind==='leg'&&(!secondary.rear||!secondaryLeg||!this.layout.additionalLegs?.length||secondary.arm)||secondary.kind==='arm'&&secondary.rear)return false;
   if(this.anatomy&&!usableStrike(this.anatomy,secondary.kind,secondary.side,this.layout,(secondaryArm??secondaryLeg)?.id))return false;
   secondary={...secondary,...(secondaryArm?{arm:secondaryArm}:{}),...(secondaryLeg?{leg:secondaryLeg}:{})};
  }
  if(!this.ready(tick)||secondary&&!compatibleChannels({side,kind,targetId,prone:!!prone,...(arm?{arm}:{}),...(leg?{leg}:{})},secondary))return false;
  this.cancelled=null;
  this.committedTempo=this.tempo*(this.stamina?.attackTempo??1);
  this.stamina?.attack(kind,!!secondary,pounce,tick);
  this.current={side,kind,...(arm?{arm}:{}),...(leg?{leg}:{}),...(sweep?{sweep:true}:{}),...(aimedByPlayer?{aimedByPlayer:true}:{}),prone:!!prone,...(prone==='falling'||airAttack?{quickWindup:true}:{}),targetId,aim:[...aim],start:tick,yaw,...(crouch?{crouch:true}:{}),...(pounce?{pounce:true}:{}),...(this.fastThrust||pounce?{fastThrust:true}:{}),...(secondary?{secondary:{...secondary,aim:[...secondary.aim] as Vec3}}:{}),...(this.committedTempo===1||pounce?{}:{tempo:this.committedTempo}),...(targetSegment===undefined?{}:{targetSegment})};this.last=tick;this.done=false;this.contacted.clear();this.sequence++;return true;
 }
 /** Track the target only during preparation; commit the aim for thrust. */
 track(tick:number,aim:Vec3,targetId?:number):void{
  if(!this.current||this.phase(tick)!=='windup')return;
  if(targetId===undefined||targetId===this.current.targetId)this.current={...this.current,aim:[...aim]};
  else if(this.current.secondary?.targetId===targetId)this.current={...this.current,secondary:{...this.current.secondary,aim:[...aim]}};
 }
 get resolved():boolean{return this.done;}
 get multiTarget():boolean{return !!this.current?.secondary;}
 get exhausted():boolean{return !this.current||!this.current.sweep&&(this.contacted.size>=(this.multiTarget?2:1)||this.done&&!this.multiTarget);}
 canContact(id:number):boolean{return !!this.current&&!this.exhausted&&!this.contacted.has(id)&&(this.current.sweep||this.current.aimedByPlayer||id===this.current.targetId||id===this.current.secondary?.targetId);}
 resolveTarget(id:number):boolean{if(!this.canContact(id))return false;this.contacted.add(id);this.done=true;return true;}
 resolve():void{if(this.current)for(const p of strikeChannels(this.current))this.contacted.add(p.targetId);this.done=true;}
 snapshot(tick:number):StrikeSnapshot{return {phase:this.phase(tick),kind:this.current?.kind??'arm',prone:this.current?.prone??false,source:this.current?strikeSource(this.current.kind??'arm',this.current.side,this.anatomy,this.layout,(this.current.arm??this.current.leg)?.id):null,targetId:this.current?.aimedByPlayer?null:this.current?.targetId??null,resolved:this.current!==null&&this.done,...(this.current?.crouch?{crouch:true}:{}),...(this.current?.pounce?{pounce:true}:{}),...(this.current?.sweep?{sweep:true,hitIds:[...this.contacted]}:{}),...(this.current&&this.multiTarget?{hitIds:[...this.contacted],targetIds:strikeChannels(this.current).map(p=>p.targetId),secondarySource:strikeSource(this.current.secondary!.kind,this.current.secondary!.side,this.anatomy,this.layout,(this.current.secondary!.arm??this.current.secondary!.leg)?.id)}:{})};}
}
/** Both arm bones drive the distal contact point through IK.
 * Preserve girdle attachment and nominal bone lengths. Aim is locked at start. */
export function punchPose(pose:readonly PhysicsSegmentPose[],punch:Punch,tick:number,ground:(x:number,z:number)=>number=()=>0,motion?:AuthoredMotion,weight=1,supportPlant?:Vec3,bodyAlreadyCoordinated=false,crouchManaged=false):readonly PhysicsSegmentPose[]{
 const profile=motion?.extensionPose,age=strikeAge(punch,tick);
 const slot=punch.kind==='leg'?'kick':punch.kind==='head'?'headbutt':'punch';
 const load=age<=0||age>=W+T+R?0:age<W?smooth(age/W):age<W+T?1:1-smooth((age-W-T)/R);
 // These are additive strike corrections, not another strike state or
 // replacement of IK. The original ground pose still owns support anchors.
 const base=profile&&load&&!punch.prone?applyExtensionPose(pose,profile,blendExtensionPose(profile,[[slot,load*weight]]),punch.yaw):pose;
 const result=strikePose(base,punch,tick,ground,motion,weight,supportPlant,bodyAlreadyCoordinated,crouchManaged);
 if(motion?.multiSupport)return supportMultiStrike(pose,result,punch,motion.multiSupport,ground);
 return fitSharedAnatomy(result,motion?.anatomy,motion?.armMounts?.transforms??motion?.spine?.unit.transforms);
}
function strikePose(pose:readonly PhysicsSegmentPose[],punch:Punch,tick:number,ground:(x:number,z:number)=>number=()=>0,motion?:AuthoredMotion,weight=1,supportPlant?:Vec3,bodyAlreadyCoordinated=false,crouchManaged=false):readonly PhysicsSegmentPose[]{
 weight=Math.max(0,Math.min(1,weight));if(weight===0)return pose;
 const age=strikeAge(punch,tick);if(age<0||age>=W+T+R||age===0)return pose;
 if(punch.prone)return proneStrikePose(pose,punch,age<W?'windup':age<W+T?'thrust':'recover',age<W?smooth(age/W):age<W+T?smooth((age-W+1)/T):smooth((age-W-T)/R),ground);
 const coordinated=!!motion?.stalk;
 // Full squat reached before thrust; rise throughout recovery. The same
 // trajectory runs in preview, collision and render. Cancellation weight
 // also releases the squat rather than snapping the pelvis upward.
 if(coordinated&&punch.crouch&&!bodyAlreadyCoordinated&&!crouchManaged){
  const squat=age<W?smooth(age/W):age<W+T?1:1-smooth((age-W-T)/R);
  pose=crouchPunchBase(pose,punch.yaw,squat*weight,ground);
 }
 if(coordinated&&punch.kind!=='head')punch={...punch,aim:punch.rear?punch.aim:clampStrikeAim(pose,punch.aim,punch.yaw),...(punch.secondary?{secondary:{...punch.secondary,aim:punch.secondary.rear?punch.secondary.aim:clampStrikeAim(pose,punch.secondary.aim,punch.yaw)}}:{})};
 const headReference=coordinated&&!bodyAlreadyCoordinated&&punch.kind!=='head'?pose.find(p=>p.id==='head')?.a:undefined;
 const stabilized=(parts:readonly PhysicsSegmentPose[])=>headReference?compensateHead(parts,headReference,punch.kind==='leg'?.78:.48):parts;
 const phase=age<W?'windup':age<W+T?'thrust':'recover';
 const progress=age<W?smooth(age/W):age<W+T?smooth((age-W+1)/T):smooth((age-W-T)/R);
 const load=phase==='windup'?progress:phase==='recover'?1-progress:1;
 if(motion&&!bodyAlreadyCoordinated){
  const amount=age<W?-.32*smooth(age/W):age<W+T?-.32+1.32*smooth((age-W+1)/T):1-smooth((age-W-T)/R);
  // The hips start driving before the fist reaches full extension.
  // During recovery the arm folds first and the lower body settles last.
  const drive=age<W?-.34*smooth(age/W):age<W+T?-.34+1.34*smooth((age-W+1)/(T*.80)):1-smooth(((age-W-T)/R)**1.35);
  pose=coordinated?coordinatedStrikeBody(pose,punch,amount*weight,motion,drive*weight):strikeBody(pose,punch.kind==='leg'?'kick':punch.kind==='head'?'headbutt':'punch',punch.side,amount,motion);
 }
 // Both arm chains are solved against the same shared torso. For a
 // mixed attack, solve the arm before the kick's support/COM correction.
 if(coordinated&&punch.secondary&&!bodyAlreadyCoordinated){
  const [primary,secondary]=strikeChannels(punch);
  const other=strikePose(pose,secondary!,tick,ground,motion,weight,undefined,true);
  return stabilized(strikePose(other,primary!,tick,ground,motion,weight,supportPlant,true));
 }
 if(punch.kind==='leg'&&motion?.multiSupport)return stabilized(multiKickPose(pose,punch,phase,progress,motion.multiSupport,ground,weight));
 if(punch.kind&&punch.kind!=='arm')return stabilized(extraStrikePose(pose,punch,phase,progress,ground,coordinated?load*weight:1,coordinated,weight,supportPlant));
 const key=punch.side+'.',chain=punch.arm?.chain??[key+'upperArm',key+'lowerArm',key+'hand'];
 const u=pose.find(p=>p.id===chain[0]),l=pose.find(p=>p.id===chain[1]),h=l?pose.find(p=>p.id===chain[2]):undefined;
 if(!u)return pose;
 const lengths:readonly [number,number]|undefined=(punch.arm||motion?.multiSupport)?[Math.hypot(u.b[0]-u.a[0],u.b[1]-u.a[1],u.b[2]-u.a[2]),l?Math.hypot(l.b[0]-l.a[0],l.b[1]-l.a[1],l.b[2]-l.a[2]):0]:undefined;
 const armReach=lengths?lengths[0]+lengths[1]:ARM_REACH;
 const a=u.a,low=coordinated?lowTargetAmount(punch.aim,ground):0;
 const aimYaw=coordinated?punch.yaw+strikeBearing(pose,punch.aim,punch.yaw):punch.yaw;
 const outward=punch.side==='L'?-1:1;
 const lateral=coordinated?.38*outward:0;
 const back:Vec3=[a[0]-Math.sin(aimYaw)*.17+Math.cos(aimYaw)*lateral,a[1]-.16+.13*low,a[2]+Math.cos(aimYaw)*.17+Math.sin(aimYaw)*lateral];
 const base=l?.b??u.b;
 const aim:Vec3=coordinated?[punch.aim[0],Math.max(punch.aim[1],ground(punch.aim[0],punch.aim[2])+(h??l??u).radius),punch.aim[2]]:punch.aim;
 // The shoulder advances into the swing. Contact can occur along the
 // sweep, but finishing at the target centre would fold the elbow again.
 let sweepAim=aim;
 if(coordinated&&l&&phase!=='windup'){
  const amount=phase==='thrust'?smooth((progress-.48)/.42):1-smooth(progress/.8);
  const reach=Math.hypot(aim[0]-a[0],aim[1]-a[1],aim[2]-a[2]);
  if(reach>1e-8&&reach<armReach)sweepAim=mix(aim,mix(a,aim,armReach/reach),amount);
 }
 const legacyBack:Vec3=[a[0]-Math.sin(aimYaw)*.13,a[1]-.25,a[2]+Math.cos(aimYaw)*.13];
 const rawTarget=punch.sweep?bossSweepTarget(base,a,aim,punch.yaw,punch.side,l?armReach:lengths?.[0]??.36,phase,progress):coordinated?strikeTrajectory(base,back,sweepAim,phase,progress,low,'arm',aimYaw,punch.side):phase==='windup'?mix(base,legacyBack,progress):phase==='thrust'?mix(legacyBack,aim,progress):mix(aim,base,progress);
 const target=weight===1?rawTarget:mix(base,rawTarget,weight);
 if(age===0)return pose;
 const strikePole:Vec3=[Math.cos(punch.yaw)*(punch.side==='L'?-1:1),-.65,Math.sin(punch.yaw)*(punch.side==='L'?-1:1)];
 if(!l){
  const d:Vec3=[target[0]-a[0],target[1]-a[1],target[2]-a[2]],n=Math.hypot(...d);
  if(n<1e-8)return pose;
  const end=mix(a,target,Math.hypot(u.b[0]-a[0],u.b[1]-a[1],u.b[2]-a[2])/n);
  return stabilized(pose.map(p=>p===u?{...p,b:end}:p));
 }
 const ik=coordinated?authoredArmStrike(u,l,target,punch.yaw,punch.side,load*weight,lengths):solveTwoBone(a,target,lengths?.[0]??.36,lengths?.[1]??.32,strikePole);
 const end=ik.end;
 return stabilized(pose.map(p=>p.id===u.id?{...p,b:ik.joint}:p.id===l.id?{...p,a:ik.joint,b:end}:h&&p.id===h.id?{...p,a:end,b:end}:p));
}
