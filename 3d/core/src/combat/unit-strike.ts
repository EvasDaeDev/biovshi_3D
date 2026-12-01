import {rotateAuthored} from '../rig/authored-upper-body.js';
import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {FIXED_DT} from '../fixed-clock.js';
import {STRIKE,type StrikePhase} from './strike.js';
import type {StaminaState} from './stamina.js';
import {unitAttackOptions,unitAttackContact,type UnitAttackOption,type UnitAttackQuery} from './unit-attack-options.js';
import type {StrikeContactDetail} from './swept-contact.js';
import {closestAim} from './punch-choice.js';
import {KICK_PREP_TICKS,KICK_RETURN_TICKS,planUnitKick,unitKickBase,unitKickSupported,type UnitKickBalance} from '../rig/unit-kick-balance.js';
import {solveLimitedTwoBone} from '../rig/two-bone.js';
const ticks=(s:number)=>Math.ceil(s/FIXED_DT-1e-9);
const W=ticks(STRIKE.windup),T=ticks(STRIKE.thrust),R=ticks(STRIKE.recover),C=ticks(STRIKE.cooldown);
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:Vec3,n:number):Vec3=>[a[0]*n,a[1]*n,a[2]*n];
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>add(a,mul(sub(b,a),t));
const norm=(a:Vec3,fallback:Vec3):Vec3=>{const n=Math.hypot(...a);return n>1e-8?mul(a,1/n):fallback;};
const smooth=(t:number)=>{const v=Math.max(0,Math.min(1,t));return v*v*(3-2*v);};
export interface UnitStrikeRequest {readonly limbId:string;readonly targetId:number;readonly aim:Vec3;readonly targetRadius:number}
interface ActiveStrike {readonly option:UnitAttackOption;readonly targetId:number;aim:Vec3;readonly start:number;readonly tempo:number;readonly kick?:UnitKickBalance;readonly pole?:Vec3;resolved:boolean}
export interface UnitStrikeSnapshot {readonly limbId:string;readonly source:string;readonly targetId:number;readonly phase:StrikePhase;readonly resolved:boolean}
export function supportsUnitStrikeChain(unit:CompiledUnitAnatomy,o:Pick<UnitAttackOption,'chain'>):boolean{
 if(o.chain.length<1||o.chain.length>3)return false;
 for(let i=0;i<o.chain.length;i++){
  const id=o.chain[i]!,part=unit.anatomy.get(id)!,link=unit.transforms.get(id)!;
  if(link.childT!==0||i>0&&(link.parentT!==1||link.offset?.some(Boolean)))return false;
  if(i<2&&part.nominalLength<=0||i===2&&part.nominalLength!==0)return false;
 }
 if(o.chain.length>1){
  const j=unit.joints.get(o.chain[1]!)!;
  if(j.bind.some(Boolean)||j.min.some(Boolean)||j.max[0]<=0||j.max[1]!==0||j.max[2]!==0)return false;
 }
 return true;
}
const age=(a:ActiveStrike,tick:number)=>(tick-a.start-(a.kick?KICK_PREP_TICKS:0))/a.tempo;
function phase(a:ActiveStrike,tick:number):StrikePhase{const t=age(a,tick);return t<W?'windup':t<W+T?'thrust':t<W+T+R+(a.kick?KICK_RETURN_TICKS/a.tempo:0)?'recover':'idle';}
/** Solve a contiguous one/two bone chain with optional point tip. The
 * caller supplies a fresh base pose, never the previous strike output. */
function strikeChain(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],a:ActiveStrike,tick:number):readonly PhysicsSegmentPose[]{
 const elapsed=tick-a.start,t=age(a,tick);
 if(a.kick){
  const weight=elapsed<KICK_PREP_TICKS?elapsed/KICK_PREP_TICKS:t>=W+T+R?Math.max(0,1-(t-W-T-R)*a.tempo/KICK_RETURN_TICKS):1;
  const balanced=unitKickBase(unit,pose,a.kick,weight);if(!balanced)return pose;
  pose=balanced;
  if(elapsed<=KICK_PREP_TICKS||t>=W+T+R)return pose;
 }
 return executeChain(unit,pose,a,tick);
}
function executeChain(unit:CompiledUnitAnatomy,pose:readonly PhysicsSegmentPose[],a:ActiveStrike,tick:number):readonly PhysicsSegmentPose[]{
 const [u,l,f]=a.option.chain,upper=pose.find(p=>p.id===u),lower=pose.find(p=>p.id===l),tip=pose.find(p=>p.id===f);
 if(!upper)return pose;
 const t=age(a,tick),p=phase(a,tick);if(t<=0||p==='idle')return pose;
 const origin=upper.a,rest=(tip??lower??upper).b,direction=norm(sub(a.aim,origin),[0,0,-1]);
 const back=add(origin,add(mul(direction,-.12),[0,-.12,0]));
 const target=p==='windup'?mix(rest,back,smooth(t/W)):p==='thrust'?mix(back,a.aim,smooth((t-W+1)/T)):mix(a.aim,rest,smooth((t-W-T+1)/R));
 if(!lower){
  const end=add(origin,mul(norm(sub(target,origin),norm(sub(upper.b,origin),[0,-1,0])),unit.anatomy.get(upper.id)!.nominalLength));
  return pose.map(p=>p.id===upper.id?{...p,b:end}:p);
 }
 const pole=a.pole??norm(sub(upper.b,origin),[0,-1,0]),limit=unit.joints.get(lower.id)!.max[0];
 const ik=solveLimitedTwoBone(origin,target,unit.anatomy.get(upper.id)!.nominalLength,unit.anatomy.get(lower.id)!.nominalLength,pole,{min:0,max:limit});
 return pose.map(p=>p.id===upper.id?{...p,b:ik.joint}:p.id===lower.id?{...p,a:ik.joint,b:ik.end}:p.id===tip?.id?{...p,a:ik.end,b:ik.end}:p);
}
/** Fixed-tick execution separate from locomotion and damage authority.
 * One channel per limb, one contact per channel, deterministic reservation.
 * No global humanoid side IDs, no artificial damage. */
export class UnitStrikeState {
 private active:ActiveStrike[]=[];
 private last=new Map<string,number>();
 constructor(private readonly unit:CompiledUnitAnatomy,private readonly stamina:StaminaState,private readonly maxChannels=2,private readonly ground:(x:number,z:number)=>number=()=>0){
  if(!Number.isSafeInteger(maxChannels)||maxChannels<1||maxChannels>8)throw Error('Invalid channel count');
 }
 get reserved():readonly string[]{return this.active.map(a=>a.option.limbId);}
 /** Bounded static preview for the fixed-root diagnostic duel. This is
  * not damage, and a moving target may still evade the actual strike.
  * Kicks require a separately checked support transfer. */
 choose(tick:number,base:readonly PhysicsSegmentPose[],planted:readonly string[],targetId:number,victim:readonly PhysicsSegmentPose[],eligible:(id:string)=>boolean,sequence=0,tactics:{kickBias?:number;injuryScore?:(id:string)=>number;counter?:boolean;heading?:Vec3}={}):UnitStrikeRequest|null{
  if(this.active.length>=this.maxChannels||this.active.some(a=>a.kick)||this.stamina.fraction<.20)return null;
  const options: {option:UnitAttackOption;request:UnitStrikeRequest;score:number}[]=[];
  for(const part of victim){
   if(!eligible(part.id))continue;
   const middle:Vec3=mul(add(part.a,part.b),.5);
   for(const option of unitAttackOptions(this.unit,base,{target:middle,targetRadius:part.radius+Math.hypot(...sub(part.b,part.a))*.5,planted,staminaFraction:this.stamina.fraction,reserved:this.reserved})){
    if(option.role==='leg'&&(!tactics.kickBias||this.active.length>0||this.stamina.fraction<.35)||option.gap>1e-6||tick<(this.last.get(option.limbId)??-Infinity)||!supportsUnitStrikeChain(this.unit,option))continue;
    const aim=closestAim(option.origin,part),distance=Math.hypot(...sub(aim,option.origin));
    if(distance>option.reach+part.radius+1e-6)continue;
    const request={limbId:option.limbId,targetId,aim,targetRadius:part.radius};
    options.push({option,request,score:distance/Math.max(.01,option.reach)+(option.stump?.2:0)-(option.role==='leg'?(tactics.kickBias??0):0)-(tactics.injuryScore?.(part.id)??0)+(tactics.counter&&option.role==='leg'?.25:0)});
   }
  }
  options.sort((a,b)=>a.score-b.score);
  const choices:UnitStrikeRequest[]=[],seen=new Set<string>(),tempo=this.stamina.attackTempo,kicks=new Map<string,UnitKickBalance|null>();
  // At most eight candidate sweeps per decision; choose a different limb
  // on consecutive decisions where multiple valid candidates exist.
  for(const {option,request} of options.slice(0,8)){
   if(seen.has(option.limbId))continue;
   if(option.role==='leg'&&!kicks.has(option.limbId))kicks.set(option.limbId,planUnitKick(this.unit,base,planted,option.limbId,tactics.heading??[0,0,-1],this.ground));
   const kick=kicks.get(option.limbId);if(option.role==='leg'&&!kick)continue;
   const a:ActiveStrike={option,targetId,aim:request.aim,start:tick,tempo,resolved:false,...this.authoredPole(option,tactics.heading??[0,0,-1]),...(kick?{kick}:{})};
   const prep=kick?KICK_PREP_TICKS:0,begin=prep+Math.ceil(W*tempo),end=prep+Math.ceil((W+T)*tempo);
   if(kick&&!this.safeKick(base,a))continue;
   let previous=strikeChain(this.unit,base,a,tick+begin-1);
   for(let age=begin;age<end;age++){
    const current=strikeChain(this.unit,base,a,tick+age),contact=unitAttackContact(this.unit,option,previous,current,victim,victim);
    if(contact&&eligible(contact.id)){choices.push(request);seen.add(option.limbId);break;}
    previous=current;
   }
  }
  return choices[sequence%choices.length]??null;
 }
 private authoredPole(option:UnitAttackOption,heading:Vec3):{pole?:Vec3}{
  const reference=this.unit.authoredMotion?.[option.role==='arm'?'punch':'kick']?.get(option.chain[0]!);
  return reference?{pole:rotateAuthored(norm(sub(reference.b,reference.a),[0,-1,0]),Math.atan2(heading[0],-heading[2]))}:{};
 }
 private safeKick(base:readonly PhysicsSegmentPose[],a:ActiveStrike):boolean{
  if(!a.kick)return true;
  // Check every active sample: no support foot slides, no loss of the
  // geometric COM margin while lifting, striking or returning.
  const end=KICK_PREP_TICKS+Math.ceil((W+T+R)*a.tempo);
  for(let t=KICK_PREP_TICKS;t<end;t++)if(!unitKickSupported(strikeChain(this.unit,base,a,a.start+t),a.kick,this.ground))return false;
  return true;
 }
 start(tick:number,pose:readonly PhysicsSegmentPose[],planted:readonly string[],request:UnitStrikeRequest,heading:Vec3=[0,0,-1]):boolean{
  if(!Number.isSafeInteger(tick)||tick<0||!Number.isSafeInteger(request.targetId)||!request.aim.every(Number.isFinite)||!Number.isFinite(request.targetRadius)||request.targetRadius<0)return false;
  if(this.active.length>=this.maxChannels||this.active.some(a=>a.kick)||this.reserved.includes(request.limbId)||tick<(this.last.get(request.limbId)??-Infinity))return false;
  const q:UnitAttackQuery={target:request.aim,targetRadius:request.targetRadius,planted,staminaFraction:this.stamina.fraction,reserved:this.reserved};
  const option=unitAttackOptions(this.unit,pose,q).find(o=>o.limbId===request.limbId);
  if(!option||option.gap>1e-6||!supportsUnitStrikeChain(this.unit,option))return false;
  const tempo=this.stamina.attackTempo;
  const kick=option.role==='leg'?planUnitKick(this.unit,pose,planted,option.limbId,heading,this.ground):null;
  if(option.role==='leg'&&(this.active.length>0||!kick||this.stamina.fraction<.35))return false;
  const active:ActiveStrike={option,targetId:request.targetId,aim:[...request.aim],start:tick,tempo,resolved:false,...this.authoredPole(option,heading),...(kick?{kick}:{})};
  if(!this.safeKick(pose,active))return false;
  this.active.push(active);
  this.last.set(option.limbId,tick+Math.ceil(C*tempo)+(kick?KICK_PREP_TICKS+KICK_RETURN_TICKS:0));this.stamina.spend(option.staminaCost,tick);return true;
 }
 track(tick:number,targetId:number,aim:Vec3):void{
  if(!aim.every(Number.isFinite))return;
  for(const a of this.active)if(!a.kick&&a.targetId===targetId&&phase(a,tick)==='windup')a.aim=[...aim];
 }
 advance(tick:number,pose:readonly PhysicsSegmentPose[],planted:readonly string[],allowed=true):void{
  if(!allowed){this.active=[];return;}
  const available=this.unit.limbs.availability(pose.map(p=>p.id));
  this.active=this.active.filter(a=>phase(a,tick)!=='idle'&&available.some(l=>l.id===a.option.limbId&&l.attack&&l.source===a.option.source&&l.remaining===a.option.chain.length));
  const supports=available.filter(l=>l.role==='leg'&&l.support&&planted.includes(l.id)&&!this.reserved.includes(l.id));
  this.active=this.active.filter(a=>a.option.role!=='leg'||!!a.kick&&a.kick.supports.every(id=>supports.some(l=>l.id===id)));
 }
 pose(tick:number,base:readonly PhysicsSegmentPose[]):readonly PhysicsSegmentPose[]{
  let result=base;
  for(const a of this.active)result=strikeChain(this.unit,result,a,tick);
  return result;
 }
 contact(tick:number,limbId:string,targetId:number,previous:readonly PhysicsSegmentPose[],current:readonly PhysicsSegmentPose[],victimPrevious:readonly PhysicsSegmentPose[],victimCurrent:readonly PhysicsSegmentPose[]):StrikeContactDetail|null{
  const a=this.active.find(a=>a.option.limbId===limbId&&a.targetId===targetId);
  if(!a||a.resolved||phase(a,tick)!=='thrust')return null;
  const hit=unitAttackContact(this.unit,a.option,previous,current,victimPrevious,victimCurrent);
  if(hit)a.resolved=true;return hit;
 }
 snapshot(tick:number):readonly UnitStrikeSnapshot[]{return this.active.map(a=>({limbId:a.option.limbId,source:a.option.source,targetId:a.targetId,phase:phase(a,tick),resolved:a.resolved}));}
}
