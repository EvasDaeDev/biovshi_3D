import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import {UnitRigState,type UnitRigHit,type UnitRigSnapshot} from './unit-rig-state.js';
import {UnitStrikeState,type UnitStrikeRequest,type UnitStrikeSnapshot} from '../combat/unit-strike.js';
import {createUnitStamina} from '../combat/unit-stamina.js';
import {CombatPressure} from '../combat/combat-pressure.js';
import {STAMINA,type StaminaState,type StaminaSnapshot} from '../combat/stamina.js';
import {UnitFallMonitor,type UnitFallReason} from '../rig/unit-fall-monitor.js';
import type {StrikeContactDetail} from '../combat/swept-contact.js';
import {UnitWalk,type UnitWalkDirection,type UnitWalkSnapshot} from '../rig/unit-walk.js';
import {compileUnitCombatProfile,DEFAULT_UNIT_COMBAT_PROFILE,type UnitCombatProfile} from '../combat/unit-combat-profile.js';
export type UnitDuelIntent='hold'|'approach'|'retreat'|'rest'|'attack';
export interface UnitDuelActorConfig {
 readonly id:number;readonly unit:CompiledUnitAnatomy;readonly offset?:readonly [number,number];readonly seed?:number;readonly damage?:number;readonly yaw?:number;readonly profile?:UnitCombatProfile;
}
export interface UnitDuelActorSnapshot {
 readonly id:number;readonly rig:UnitRigSnapshot;readonly stamina:StaminaSnapshot;readonly strikes:readonly UnitStrikeSnapshot[];readonly fall:UnitFallReason|null;
 readonly intent:UnitDuelIntent;readonly walk:UnitWalkSnapshot|null;readonly yaw:number;readonly pressure:number;readonly countering:boolean;
}
export type UnitDuelEvent=
 | {readonly type:'contact';readonly tick:number;readonly attackerId:number;readonly fighterId:number;readonly limbId:string;readonly contact:StrikeContactDetail}
 | {readonly type:'damage';readonly tick:number;readonly attackerId:number|null;readonly fighterId:number;readonly hit:UnitRigHit}
 | {readonly type:'fall';readonly tick:number;readonly fighterId:number;readonly reason:UnitFallReason;readonly handoff:ReturnType<UnitRigState['handoff']>};
interface Actor {
 id:number;rig:UnitRigState;base:readonly PhysicsSegmentPose[];stamina:StaminaState;strike:UnitStrikeState;monitor:UnitFallMonitor;damage:number;fall:UnitFallReason|null;sequence:number;profile:UnitCombatProfile;neutral:readonly PhysicsSegmentPose[];walker:UnitWalk|null;yaw:number;resting:boolean;intent:UnitDuelIntent;nextDecision:number;pressure:CombatPressure;countering:boolean;
}
/** Flat-floor diagnostic encounter, optionally moving on its initial lane. Commands choose a limb
 * and aim, the shared sweep alone authorizes combat damage. The caller
 * owns rendering and any Rapier world created from fall events. */
export class UnitDuelState{
 private readonly actors:readonly Actor[];
 private tick=0;
 constructor(config:readonly UnitDuelActorConfig[]){
  if(config.length!==2||new Set(config.map(c=>c.id)).size!==2||config.some(c=>!Number.isSafeInteger(c.id)||c.id<0||!Number.isSafeInteger(c.damage??1)||(c.damage??1)<=0))throw Error('Invalid duel configuration');
  this.actors=[...config].sort((a,b)=>a.id-b.id).map(c=>{
   const yaw=c.yaw??0,profile=c.profile?compileUnitCombatProfile(c.profile):DEFAULT_UNIT_COMBAT_PROFILE;
   const rig=new UnitRigState(c.unit,c.seed??1,c.offset??[0,0],yaw),s=rig.snapshot(),stamina=createUnitStamina(c.unit,s.segments.map(p=>p.id)),monitor=new UnitFallMonitor();
   monitor.observe(s);
   return {id:c.id,rig,base:s.segments,stamina,strike:new UnitStrikeState(c.unit,stamina,profile.maxChannels),monitor,damage:c.damage??1,fall:null,sequence:0,profile,neutral:s.segments,walker:null,yaw,resting:false,intent:'hold' as UnitDuelIntent,nextDecision:0,pressure:new CombatPressure(),countering:false};
  });
 }
 get currentTick():number{return this.tick;}
 private moving(a:Actor):boolean{const w=a.walker?.snapshot();return !!(w?.swing||w?.preparing);}
 private reserve(a:Actor):void{if(a.resting){if(a.stamina.fraction>=a.profile.resumeAbove)a.resting=false;}else if(a.stamina.fraction<a.profile.restBelow)a.resting=true;}
 private root(a:Actor,s:UnitRigSnapshot):Vec3|null{const p=s.segments.find(p=>p.id===a.rig.unit.transforms.rootId);return p?[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2]:null;}
 private direction(a:Actor,b:Actor,s:UnitRigSnapshot,target:UnitRigSnapshot,mobile:boolean):UnitWalkDirection{
  this.reserve(a);
  if(a.strike.reserved.length){a.intent='attack';return 0;}
  if(!mobile||b.fall){a.intent='hold';return 0;}
  const origin=this.root(a,s),goal=this.root(b,target);
  if(!origin||!goal){a.intent='hold';return 0;}
  // Facing is chosen at spawn. Use signed separation along that lane;
  // never pursue through a crossed root or take a step toward the rear.
  const gap=(goal[0]-origin[0])*Math.sin(a.yaw)-(goal[2]-origin[2])*Math.cos(a.yaw);
  if(a.resting){if(a.countering){a.intent='hold';return 0;}a.intent=gap<a.profile.retreatGap?'retreat':'rest';return gap<a.profile.retreatGap?-1:0;}
  if(gap>a.profile.preferredGap+.10){a.intent='approach';return 1;}
  a.intent='hold';return 0;
 }
 private actor(id:number):Actor{const a=this.actors.find(a=>a.id===id);if(!a)throw Error('Unknown duel fighter');return a;}
 start(fighterId:number,request:UnitStrikeRequest):boolean{
  const a=this.actor(fighterId),b=this.actor(request.targetId);
  if(a===b||a.fall||b.fall||this.moving(a))return false;
  const s=a.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  return a.strike.start(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,request,[Math.sin(a.yaw),0,-Math.cos(a.yaw)]);
 }
 /** One optional automatic decision per fighter, separate from step(). */
 autoAttack(fighterId:number):boolean{
  const a=this.actor(fighterId),b=this.actors.find(b=>b!==a)!;
  this.reserve(a);
  if(a.fall||b.fall||a.resting&&!a.countering||this.moving(a))return false;
  const s=a.rig.snapshot(),target=b.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  const eligible=new Map(target.health.segments.filter(p=>p.attached&&p.hp>0).map(p=>[p.id,p]));
  const request=a.strike.choose(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,b.id,target.segments,id=>eligible.has(id),a.sequence,{kickBias:a.profile.kickBias??0,injuryScore:id=>{const h=eligible.get(id);return h?(1-h.hp/h.maxHp)*(a.profile.injuryBias??.15):0;},counter:a.countering,heading:[Math.sin(a.yaw),0,-Math.cos(a.yaw)]});
  if(!request||!this.start(a.id,request))return false;
  a.sequence++;return true;
 }
 /** Retry on the first stationary tick after a step, rather than wasting
  * decisions while the support foot is in flight. */
 autoDecide():void{
  for(const a of this.actors){if(a.fall||this.moving(a)||this.tick<a.nextDecision)continue;
   a.nextDecision=this.tick+a.profile.decisionTicks;this.autoAttack(a.id);
  }
 }
 private cancelLost(a:Actor):void{const s=a.rig.snapshot();a.strike.advance(this.tick,s.segments,s.planted,!a.fall&&!s.health.cause);}
 private observe(a:Actor,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const s=a.rig.snapshot(),reason=a.monitor.observe(s).reason;
  if(!reason)return;
  a.fall=reason;a.intent='hold';a.strike.advance(this.tick,s.segments,s.planted,false);
  events.push({type:'fall',tick:this.tick,fighterId:a.id,reason,handoff:a.rig.handoff()});
 }
 private damage(a:Actor,segmentId:string,amount:number,attackerId:number|null,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const hit=a.rig.hit(segmentId,amount);if(!hit)return;
  if(attackerId!==null)a.pressure.hit();
  a.stamina.spend(hit.damage.critical?STAMINA.critical:STAMINA.hit,this.tick);
  a.stamina.anatomy(a.rig.snapshot().segments.map(p=>p.id));this.cancelLost(a);
  events.push({type:'damage',tick:this.tick,attackerId,fighterId:a.id,hit});
 }
 /** Explicit test/authoring injection, not a combat hit. */
 diagnosticDamage(fighterId:number,segmentId:string,amount:number):readonly UnitDuelEvent[]{
  const a=this.actor(fighterId),events:UnitDuelEvent[]=[];
  this.damage(a,segmentId,amount,null,events);this.observe(a,events);return events;
 }
 step(mobile=false):readonly UnitDuelEvent[]{
  const events:UnitDuelEvent[]=[],previous=this.actors.map(a=>a.rig.snapshot());
  this.tick++;
  // Observe both previous poses and committed attack phases before updating
  // either actor; use no hidden opponent stamina or planned AI decisions.
  for(const [i,a] of this.actors.entries()){
   const b=this.actors[1-i]!,origin=this.root(a,previous[i]!),goal=this.root(b,previous[1-i]!);
   const near=!!origin&&!!goal&&Math.hypot(goal[0]-origin[0],goal[2]-origin[2])<a.profile.preferredGap+.45;
   const pressing=near&&!b.fall&&b.strike.snapshot(this.tick-1).some(s=>s.phase==='windup'||s.phase==='thrust');
   a.countering=!a.fall&&a.pressure.advance(this.tick,b.fall?null:b.id,pressing,a.resting)&&a.stamina.fraction>=.20;
  }
  for(const [i,a] of this.actors.entries()){
   if(a.fall)continue;
   const old=previous[i]!,live=new Set(old.segments.map(p=>p.id)),other=this.actors[1-i]!,target=previous[1-i]!;
   a.base=a.base.filter(p=>live.has(p.id));
   a.strike.advance(this.tick,a.base,old.planted,!old.health.cause);
   const direction=this.direction(a,other,old,target,mobile),walking=direction!==0||this.moving(a);
   const before=a.walker?.snapshot().distance??0;
   if(!a.strike.reserved.length&&walking){
    a.walker??=new UnitWalk(a.rig.unit,a.neutral,[Math.sin(a.yaw),-Math.cos(a.yaw)]);
    a.base=a.walker.step([...live],direction);
   }
   const travel=(a.walker?.snapshot().distance??0)-before;
   a.rig.stepCombatPose(a.strike.pose(this.tick,a.base));
   a.stamina.advance(this.tick,a.strike.reserved.length>0,false,Math.abs(travel)>1e-8,travel<0);
  }
  // Both moving geometries are captured before any damage changes anatomy.
  const current=this.actors.map(a=>a.rig.snapshot());
  const contacts:{a:Actor;b:Actor;limbId:string;contact:StrikeContactDetail}[]=[];
  for(const [i,a] of this.actors.entries()){
   if(a.fall||current[i]!.health.cause)continue;
   for(const strike of a.strike.snapshot(this.tick)){
    const j=this.actors.findIndex(b=>b.id===strike.targetId),b=this.actors[j];
    if(!b||b.fall||current[j]!.health.cause)continue;
    const contact=a.strike.contact(this.tick,strike.limbId,b.id,previous[i]!.segments,current[i]!.segments,previous[j]!.segments,current[j]!.segments);
    if(contact)contacts.push({a,b,limbId:strike.limbId,contact});
   }
  }
  contacts.sort((a,b)=>a.contact.time-b.contact.time||a.a.id-b.a.id||(a.limbId<b.limbId?-1:a.limbId>b.limbId?1:0));
  for(const {a,b,limbId,contact} of contacts){
   events.push({type:'contact',tick:this.tick,attackerId:a.id,fighterId:b.id,limbId,contact});
   this.damage(b,contact.id,a.damage,a.id,events);
  }
  for(const a of this.actors)this.observe(a,events);
  return events;
 }
 snapshot():{readonly tick:number;readonly actors:readonly UnitDuelActorSnapshot[]}{
  return {tick:this.tick,actors:this.actors.map(a=>({id:a.id,rig:a.rig.snapshot(),stamina:a.stamina.snapshot(),strikes:a.strike.snapshot(this.tick),fall:a.fall,intent:a.intent,walk:a.walker?.snapshot()??null,yaw:a.yaw,pressure:a.pressure.snapshot().value,countering:a.countering}))};
 }
}
