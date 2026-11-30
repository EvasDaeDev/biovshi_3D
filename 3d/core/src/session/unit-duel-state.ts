import type {PhysicsSegmentPose} from '../types.js';
import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import {UnitRigState,type UnitRigHit,type UnitRigSnapshot} from './unit-rig-state.js';
import {UnitStrikeState,type UnitStrikeRequest,type UnitStrikeSnapshot} from '../combat/unit-strike.js';
import {createUnitStamina} from '../combat/unit-stamina.js';
import {STAMINA,type StaminaState,type StaminaSnapshot} from '../combat/stamina.js';
import {UnitFallMonitor,type UnitFallReason} from '../rig/unit-fall-monitor.js';
import type {StrikeContactDetail} from '../combat/swept-contact.js';
export interface UnitDuelActorConfig {
 readonly id:number;readonly unit:CompiledUnitAnatomy;readonly offset?:readonly [number,number];readonly seed?:number;readonly damage?:number;
}
export interface UnitDuelActorSnapshot {
 readonly id:number;readonly rig:UnitRigSnapshot;readonly stamina:StaminaSnapshot;readonly strikes:readonly UnitStrikeSnapshot[];readonly fall:UnitFallReason|null;
}
export type UnitDuelEvent=
 | {readonly type:'contact';readonly tick:number;readonly attackerId:number;readonly fighterId:number;readonly limbId:string;readonly contact:StrikeContactDetail}
 | {readonly type:'damage';readonly tick:number;readonly attackerId:number|null;readonly fighterId:number;readonly hit:UnitRigHit}
 | {readonly type:'fall';readonly tick:number;readonly fighterId:number;readonly reason:UnitFallReason;readonly handoff:ReturnType<UnitRigState['handoff']>};
interface Actor {
 id:number;rig:UnitRigState;base:readonly PhysicsSegmentPose[];stamina:StaminaState;strike:UnitStrikeState;monitor:UnitFallMonitor;damage:number;fall:UnitFallReason|null;sequence:number;
}
/** Fixed-root, flat-floor diagnostic encounter. Commands choose a limb
 * and aim, the shared sweep alone authorizes combat damage. The caller
 * owns rendering and any Rapier world created from fall events. */
export class UnitDuelState{
 private readonly actors:readonly Actor[];
 private tick=0;
 constructor(config:readonly UnitDuelActorConfig[]){
  if(config.length!==2||new Set(config.map(c=>c.id)).size!==2||config.some(c=>!Number.isSafeInteger(c.id)||c.id<0||!Number.isSafeInteger(c.damage??1)||(c.damage??1)<=0))throw Error('Invalid duel configuration');
  this.actors=[...config].sort((a,b)=>a.id-b.id).map(c=>{
   const rig=new UnitRigState(c.unit,c.seed??1,c.offset??[0,0]),s=rig.snapshot(),stamina=createUnitStamina(c.unit,s.segments.map(p=>p.id)),monitor=new UnitFallMonitor();
   monitor.observe(s);
   return {id:c.id,rig,base:s.segments,stamina,strike:new UnitStrikeState(c.unit,stamina),monitor,damage:c.damage??1,fall:null,sequence:0};
  });
 }
 private actor(id:number):Actor{const a=this.actors.find(a=>a.id===id);if(!a)throw Error('Unknown duel fighter');return a;}
 start(fighterId:number,request:UnitStrikeRequest):boolean{
  const a=this.actor(fighterId),b=this.actor(request.targetId);
  if(a===b||a.fall||b.fall)return false;
  const s=a.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  return a.strike.start(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,request);
 }
 /** One optional automatic decision per fighter, separate from step(). */
 autoAttack(fighterId:number):boolean{
  const a=this.actor(fighterId),b=this.actors.find(b=>b!==a)!;
  if(a.fall||b.fall)return false;
  const s=a.rig.snapshot(),target=b.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  const eligible=new Set(target.health.segments.filter(p=>p.attached&&p.hp>0).map(p=>p.id));
  const request=a.strike.choose(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,b.id,target.segments,id=>eligible.has(id),a.sequence);
  if(!request||!this.start(a.id,request))return false;
  a.sequence++;return true;
 }
 private cancelLost(a:Actor):void{const s=a.rig.snapshot();a.strike.advance(this.tick,s.segments,s.planted,!a.fall&&!s.health.cause);}
 private observe(a:Actor,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const s=a.rig.snapshot(),reason=a.monitor.observe(s).reason;
  if(!reason)return;
  a.fall=reason;a.strike.advance(this.tick,s.segments,s.planted,false);
  events.push({type:'fall',tick:this.tick,fighterId:a.id,reason,handoff:a.rig.handoff()});
 }
 private damage(a:Actor,segmentId:string,amount:number,attackerId:number|null,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const hit=a.rig.hit(segmentId,amount);if(!hit)return;
  a.stamina.spend(hit.damage.critical?STAMINA.critical:STAMINA.hit,this.tick);
  a.stamina.anatomy(a.rig.snapshot().segments.map(p=>p.id));this.cancelLost(a);
  events.push({type:'damage',tick:this.tick,attackerId,fighterId:a.id,hit});
 }
 /** Explicit test/authoring injection, not a combat hit. */
 diagnosticDamage(fighterId:number,segmentId:string,amount:number):readonly UnitDuelEvent[]{
  const a=this.actor(fighterId),events:UnitDuelEvent[]=[];
  this.damage(a,segmentId,amount,null,events);this.observe(a,events);return events;
 }
 step():readonly UnitDuelEvent[]{
  const events:UnitDuelEvent[]=[],previous=this.actors.map(a=>a.rig.snapshot());
  this.tick++;
  for(const [i,a] of this.actors.entries()){
   if(a.fall)continue;
   const old=previous[i]!,live=new Set(old.segments.map(p=>p.id)),base=a.base.filter(p=>live.has(p.id));
   a.strike.advance(this.tick,base,old.planted,!old.health.cause);
   a.rig.stepCombatPose(a.strike.pose(this.tick,base));
   a.stamina.advance(this.tick,a.strike.reserved.length>0,false,false,false);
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
  return {tick:this.tick,actors:this.actors.map(a=>({id:a.id,rig:a.rig.snapshot(),stamina:a.stamina.snapshot(),strikes:a.strike.snapshot(this.tick),fall:a.fall}))};
 }
}
