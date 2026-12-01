import {UnitArena} from '../arena/unit-arena.js';
import {FLOOR_OIL_LIMIT} from '../arena/floor-history.js';
import type {OilMark} from '../combat/oil.js';
import type {NativeLocation} from '../arena/location-adapter.js';
import {unitAimHit,unitViewDirection,type UnitAim} from '../combat/unit-manual-aim.js';
import {unitAttackOptions} from '../combat/unit-attack-options.js';
import type {MatchResult} from './quick-match.js';
import {FIXED_DT} from '../fixed-clock.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import {UnitRigState,type UnitRigHit,type UnitRigSnapshot} from './unit-rig-state.js';
import {UnitStrikeState,type UnitStrikeRequest,type UnitStrikeSnapshot} from '../combat/unit-strike.js';
import {createUnitStamina} from '../combat/unit-stamina.js';
import {planUnitKickRecovery,UNIT_KICK_RECOVERY_TICKS} from '../rig/unit-kick-recovery.js';
import {unitBodyIds,unitBodyPenetration} from '../collision/unit-body-contact.js';
import {recoverUnitArm,UNIT_ARM_RECOVERY_TICKS} from '../rig/unit-arm-recovery.js';
import {PatientBehavior,type PatientProfile} from '../combat/patient-profile.js';
import {ESCAPE,tacticalEscape} from '../combat/escape.js';
import {CombatPressure} from '../combat/combat-pressure.js';
import {STAMINA,type StaminaState,type StaminaSnapshot} from '../combat/stamina.js';
import {UnitFallMonitor,type UnitFallReason} from '../rig/unit-fall-monitor.js';
import type {StrikeContactDetail} from '../combat/swept-contact.js';
import {angleDelta,unitRootClearance,unitManeuverCommand,UNIT_MANEUVER,type UnitManeuverCommand} from '../combat/unit-maneuver.js';
import {UnitWalk,type UnitWalkDirection,type UnitWalkSnapshot} from '../rig/unit-walk.js';
import {compileUnitCombatProfile,DEFAULT_UNIT_COMBAT_PROFILE,type UnitCombatProfile} from '../combat/unit-combat-profile.js';
export type UnitDuelIntent='hold'|'approach'|'retreat'|'rest'|'attack'|'turn'|'circle'|'recover';
export interface UnitDuelActorConfig {
 readonly id:number;readonly unit:CompiledUnitAnatomy;readonly offset?:readonly [number,number];readonly seed?:number;readonly damage?:number;readonly yaw?:number;readonly profile?:UnitCombatProfile;readonly manual?:boolean;readonly patientProfile?:PatientProfile;
}
export interface UnitDuelActorSnapshot {
 readonly id:number;readonly rig:UnitRigSnapshot;readonly stamina:StaminaSnapshot;readonly strikes:readonly UnitStrikeSnapshot[];readonly fall:UnitFallReason|null;
 readonly intent:UnitDuelIntent;readonly walk:UnitWalkSnapshot|null;readonly yaw:number;readonly pressure:number;readonly countering:boolean;readonly recovering:readonly string[];readonly blockedSteps:number;readonly walkRecovering:boolean;readonly relocating:boolean;readonly targetId:number|null;readonly manual:boolean;
}
export type UnitDuelEvent=
 | {readonly type:'contact';readonly tick:number;readonly attackerId:number;readonly fighterId:number;readonly limbId:string;readonly contact:StrikeContactDetail}
 | {readonly type:'damage';readonly tick:number;readonly attackerId:number|null;readonly fighterId:number;readonly hit:UnitRigHit}
 | {readonly type:'fall';readonly tick:number;readonly fighterId:number;readonly reason:UnitFallReason;readonly handoff:ReturnType<UnitRigState['handoff']>};
export interface UnitDuelOptions {readonly location?:NativeLocation;readonly trackResult?:boolean;readonly ground?:(x:number,z:number)=>number}
export interface UnitMoveCommand {readonly direction:UnitWalkDirection;readonly sideways:UnitWalkDirection;readonly turn:number;readonly sprint?:boolean}
interface ArmRecovery {readonly limbId:string;readonly chain:readonly string[];readonly from:readonly PhysicsSegmentPose[];readonly start:number}
interface Actor {
 id:number;rig:UnitRigState;base:readonly PhysicsSegmentPose[];stamina:StaminaState;strike:UnitStrikeState;monitor:UnitFallMonitor;damage:number;fall:UnitFallReason|null;sequence:number;profile:UnitCombatProfile;neutral:readonly PhysicsSegmentPose[];walker:UnitWalk|null;spawnYaw:number;yaw:number;resting:boolean;intent:UnitDuelIntent;nextDecision:number;pressure:CombatPressure;countering:boolean;recovery:ArmRecovery[];kickRecovery:{limbId:string;start:number;poses:readonly (readonly PhysicsSegmentPose[])[]}|null;failedRecovery:boolean;bodyIds:ReadonlySet<string>;blockedSteps:number;blockedRun:number;walkRecovering:boolean;stalledTicks:number;relocation:{target:number;goal:Vec3;until:number}|null;manual:boolean;targetId:number|null;behavior:PatientBehavior|null;route:{target:number;tick:number;goal:Vec3;waypoint:Vec3}|null;
}
/** Flat-floor diagnostic encounter, optionally moving on its initial lane. Commands choose a limb
 * and aim, the shared sweep alone authorizes combat damage. The caller
 * owns rendering and any Rapier world created from fall events. */
export class UnitDuelState{
 private readonly actors:readonly Actor[];
 private tick=0;
 private readonly arena:UnitArena|null;
 private readonly trackResult:boolean;
 private readonly ground:((x:number,z:number)=>number)|undefined;
 private result:MatchResult|null=null;
 private tainted=false;private hits=0;private detachedCount=0;
 constructor(config:readonly UnitDuelActorConfig[],options:UnitDuelOptions={}){
  this.arena=options.location?new UnitArena(options.location):null;this.trackResult=options.trackResult===true;this.ground=options.ground;
  if(options.location&&config.length>options.location.capacity)throw Error('Too many fighters for arena');
  if(config.length<2||config.length>10||new Set(config.map(c=>c.id)).size!==config.length||config.some(c=>!Number.isSafeInteger(c.id)||c.id<0||!Number.isSafeInteger(c.damage??1)||(c.damage??1)<=0))throw Error('Invalid duel configuration');
  this.actors=[...config].sort((a,b)=>a.id-b.id).map(c=>{
   const yaw=c.yaw??0,profile=c.profile?compileUnitCombatProfile(c.profile):DEFAULT_UNIT_COMBAT_PROFILE;
   const rig=new UnitRigState(c.unit,c.seed??1,c.offset??[0,0],yaw,this.ground),s=rig.snapshot(),stamina=createUnitStamina(c.unit,s.segments.map(p=>p.id)),monitor=new UnitFallMonitor();
   if(this.arena&&!this.arena.allowsPose(s.segments))throw Error('Invalid arena spawn: '+c.id);
   monitor.observe(s);
   return {id:c.id,rig,base:s.segments,stamina,strike:new UnitStrikeState(c.unit,stamina,profile.maxChannels,this.ground),monitor,damage:c.damage??1,fall:null,sequence:0,profile,neutral:s.segments,walker:null,spawnYaw:yaw,yaw,resting:false,intent:'hold' as UnitDuelIntent,nextDecision:0,pressure:new CombatPressure(),countering:false,recovery:[],kickRecovery:null,failedRecovery:false,bodyIds:unitBodyIds(c.unit),blockedSteps:0,blockedRun:0,walkRecovering:false,stalledTicks:0,relocation:null,manual:c.manual===true,targetId:null,behavior:c.patientProfile?new PatientBehavior(c.seed??1,c.id,c.patientProfile):null,route:null};
  });
 }
 get currentTick():number{return this.tick;}
 matchResult():MatchResult|null{return this.tainted?null:this.result;}
 private finishResult():void{
  if(!this.trackResult||this.tainted||this.result)return;
  const active=this.actors.filter(a=>!a.fall);
  if(active.length>1)return;
  this.result=Object.freeze({winnerId:active[0]?.id??null,elapsedSeconds:this.tick*FIXED_DT,hits:this.hits,detached:this.detachedCount,tick:this.tick});
 }
 private recovering(a:Actor):boolean{return a.recovery.length>0||a.kickRecovery!==null;}
 private moving(a:Actor):boolean{const w=a.walker?.snapshot();return !!(w?.swing||w?.preparing);}
 private reserve(a:Actor):void{if(a.resting){if(a.stamina.fraction>=a.profile.resumeAbove)a.resting=false;}else if(a.stamina.fraction<a.profile.restBelow)a.resting=true;}
 private root(a:Actor,s:UnitRigSnapshot):Vec3|null{const p=s.segments.find(p=>p.id===a.rig.unit.transforms.rootId);return p?[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2]:null;}
 private nearest(a:Actor,samples:readonly UnitRigSnapshot[]):Actor|null{
  const i=this.actors.indexOf(a),origin=this.root(a,samples[i]!);if(!origin)return null;
  let best:Actor|null=null,distance=Infinity;
  for(const [j,b] of this.actors.entries()){
   if(a===b||b.fall||samples[j]!.health.cause)continue;
   const goal=this.root(b,samples[j]!);if(!goal)continue;
   const d=(goal[0]-origin[0])**2+(goal[2]-origin[2])**2;
   if(d<distance){distance=d;best=b;}
  }
  return best;
 }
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
 private maneuver(a:Actor,b:Actor,s:UnitRigSnapshot,target:UnitRigSnapshot):UnitManeuverCommand{
  this.reserve(a);const origin=this.root(a,s),goal=this.root(b,target);
  if(!origin||!goal||b.fall||a.strike.reserved.length)return {direction:0,sideways:0,turn:0,intent:'hold'};
  const ar=s.segments.find(p=>p.id===a.rig.unit.transforms.rootId)!,br=target.segments.find(p=>p.id===b.rig.unit.transforms.rootId)!;
  const clearance=unitRootClearance(ar)+unitRootClearance(br)+UNIT_MANEUVER.rootPadding;
  const orbit=(this.tick+a.id*53)%UNIT_MANEUVER.orbitPeriod<UNIT_MANEUVER.orbitTicks;
  let destination=goal,preferred=a.profile.preferredGap;
  // Reuse P3 tacticalEscape only for stalled autonomous navigation. A
  // manual fighter never receives a substitute input or retreat command.
  const pad=Math.ceil((unitRootClearance(ar)+.12)*10)/10,others=this.actors.filter(v=>v!==a&&!v.fall).flatMap(v=>{const state=v.rig.snapshot(),center=this.root(v,state),root=state.segments.find(p=>p.id===v.rig.unit.transforms.rootId);return center&&root?[{x:center[0],z:center[2],radius:unitRootClearance(root)}]:[];});
  const clear=(q:{x:number;z:number})=>(this.arena?this.arena.navigation.reachable({x:origin[0],z:origin[2]},q,pad):Math.max(Math.abs(q.x),Math.abs(q.z))<=UNIT_MANEUVER.arenaHalf-pad)&&others.every(o=>Math.hypot(o.x-q.x,o.z-q.z)>=o.radius+pad);
  if(a.relocation&&(a.relocation.target!==b.id||this.tick>=a.relocation.until||Math.hypot(origin[0]-a.relocation.goal[0],origin[2]-a.relocation.goal[2])<ESCAPE.arrival||!others.every(o=>Math.hypot(o.x-a.relocation!.goal[0],o.z-a.relocation!.goal[2])>=o.radius+pad)))a.relocation=null;
  if(a.resting||a.countering)a.relocation=null;
  if(!a.relocation&&!a.resting&&!a.countering&&a.stalledTicks>=Math.ceil(ESCAPE.stuckSeconds/FIXED_DT)){
   const side=(a.id+Math.floor(this.tick/150))%2===0?1:-1,q=tacticalEscape({x:origin[0],z:origin[2]},{x:goal[0],z:goal[2]},side,others,clear,this.arena?Math.max(this.arena.location.width,this.arena.location.depth)/2:UNIT_MANEUVER.arenaHalf);
   a.stalledTicks=0;if(q){a.relocation={target:b.id,goal:[q.x,origin[1],q.z],until:this.tick+Math.ceil(ESCAPE.relocateSeconds/FIXED_DT)};a.route=null;}
  }
  if(a.relocation){destination=a.relocation.goal;preferred=.15;}
  if(this.arena){
   const routeGoal=destination,start={x:origin[0],z:origin[2]},end={x:routeGoal[0],z:routeGoal[2]};
   if(!this.arena.navigation.clear(start,end,pad)){
    const r=a.route;
    if(!r||r.target!==b.id||this.tick-r.tick>=24||Math.hypot(routeGoal[0]-r.goal[0],routeGoal[2]-r.goal[2])>.25||Math.hypot(origin[0]-r.waypoint[0],origin[2]-r.waypoint[2])<.20)a.route={target:b.id,tick:this.tick,goal:routeGoal,waypoint:this.arena.waypoint(origin,routeGoal,pad)};
    destination=a.route!.waypoint;preferred=.15;
    if(Math.hypot(destination[0]-origin[0],destination[2]-origin[2])<.025)return {direction:0,sideways:0,turn:0,intent:'hold'};
   }else a.route=null;
  }
  return unitManeuverCommand(origin,destination,a.yaw,destination===goal?clearance:0,preferred,a.profile.retreatGap,a.resting,a.countering,orbit&&destination===goal,a.id%2===0?1:-1,this.arena?Infinity:undefined);
 }
 private actor(id:number):Actor{const a=this.actors.find(a=>a.id===id);if(!a)throw Error('Unknown duel fighter');return a;}
 start(fighterId:number,request:UnitStrikeRequest):boolean{
  const a=this.actor(fighterId),b=this.actor(request.targetId);
  if(this.result||a===b||a.fall||b.fall||this.moving(a)||this.recovering(a))return false;
  const s=a.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  return a.strike.start(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,request,[Math.sin(a.yaw),0,-Math.cos(a.yaw)]);
 }
 /** Manual view-ray attack; does not auto-select an opponent behind the
  * view or a wall. Unsupported headbutts remain outside this contract. */
 aimAttack(fighterId:number,aim:UnitAim):boolean{
  const a=this.actor(fighterId);if(!a.manual||a.fall||this.result||this.moving(a)||this.recovering(a)||!['arm','leg'].includes(aim.role))return false;
  const s=a.rig.snapshot(),eye=s.segments.find(p=>p.id===a.rig.unit.document.eyes);if(!eye)return false;
  const origin:Vec3=[(eye.a[0]+eye.b[0])/2,(eye.a[1]+eye.b[1])/2,(eye.a[2]+eye.b[2])/2];
  const hit=unitAimHit(origin,unitViewDirection(aim.yaw,aim.pitch),this.actors.filter(b=>b!==a&&!b.fall).map(b=>({id:b.id,parts:b.rig.snapshot().segments})),(from,to)=>this.arena?.sight(from,to)??true);
  if(!hit)return false;
  const options=unitAttackOptions(a.rig.unit,a.base,{target:hit.aim,targetRadius:hit.radius,planted:s.planted,staminaFraction:a.stamina.fraction,reserved:a.strike.reserved}).filter(o=>o.role===aim.role&&o.gap<=1e-6);
  for(const o of options)if(this.start(a.id,{limbId:o.limbId,targetId:hit.targetId,aim:hit.aim,targetRadius:hit.radius}))return true;
  return false;
 }
 /** One optional automatic decision per fighter, separate from step(). */
 autoAttack(fighterId:number):boolean{
  const a=this.actor(fighterId),b=this.nearest(a,this.actors.map(v=>v.rig.snapshot()));
  if(!b||this.result)return false;
  this.reserve(a);
  if(a.fall||b.fall||a.resting&&!a.countering||this.moving(a)||this.recovering(a))return false;
  const s=a.rig.snapshot(),target=b.rig.snapshot(),live=new Set(s.segments.map(p=>p.id));
  const origin=this.root(a,s);
  const eligible=new Map(target.health.segments.filter(p=>p.attached&&p.hp>0&&(!this.arena||!!origin&&target.segments.some(v=>v.id===p.id&&this.arena!.sight(origin,[(v.a[0]+v.b[0])/2,(v.a[1]+v.b[1])/2,(v.a[2]+v.b[2])/2])))).map(p=>[p.id,p]));
  const request=a.strike.choose(this.tick,a.base.filter(p=>live.has(p.id)),s.planted,b.id,target.segments,id=>eligible.has(id),a.sequence,{kickBias:a.profile.kickBias??0,injuryScore:id=>{const h=eligible.get(id);return h?(1-h.hp/h.maxHp)*(a.profile.injuryBias??.15):0;},counter:a.countering,heading:[Math.sin(a.yaw),0,-Math.cos(a.yaw)]});
  if(!request||!this.start(a.id,request))return false;
  a.targetId=b.id;a.sequence++;return true;
 }
 /** Retry on the first stationary tick after a step, rather than wasting
  * decisions while the support foot is in flight. */
 autoDecide(maneuver=false):void{
  if(this.result)return;
  const samples=this.actors.map(a=>a.rig.snapshot());
  for(const [i,a] of this.actors.entries()){if(a.manual||a.fall||this.moving(a)||this.recovering(a)||this.tick<a.nextDecision)continue;
   const b=this.nearest(a,samples);if(!b)continue;
   a.behavior?.notice(b.id,this.tick);if(a.behavior&&!a.behavior.ready(this.tick))continue;
   if(maneuver){const o=this.root(a,samples[i]!),g=this.root(b,samples[this.actors.indexOf(b)]!);if(!o||!g||Math.abs(angleDelta(Math.atan2(g[0]-o[0],o[2]-g[2]),a.yaw))>.45)continue;}
   a.nextDecision=this.tick+a.profile.decisionTicks;if(this.autoAttack(a.id))a.behavior?.started(this.tick,a.profile.decisionTicks);
  }
 }
 private cancelLost(a:Actor):void{
  const s=a.rig.snapshot(),before=a.strike.reserved;
  a.strike.advance(this.tick,s.segments,s.planted,!a.fall&&!s.health.cause);
  if(a.fall||s.health.cause){a.recovery=[];a.kickRecovery=null;return;}
  const live=new Set(s.segments.map(p=>p.id));
  const cancelledKick=before.find(id=>!a.strike.reserved.includes(id)&&a.rig.unit.limbs.get(id)?.role==='leg')??a.kickRecovery?.limbId;
  if(cancelledKick){
   const poses=planUnitKickRecovery(a.rig.unit,s.segments,a.base.filter(p=>live.has(p.id)),[Math.sin(a.yaw),0,-Math.cos(a.yaw)]);
   a.kickRecovery=poses?{limbId:cancelledKick,start:this.tick,poses}:null;a.failedRecovery=!poses;
  }
  for(const id of before){
   if(a.strike.reserved.includes(id))continue;
   const limb=a.rig.unit.limbs.get(id);
   if(limb?.role!=='arm')continue;
   const chain=limb.chain.slice(0,a.rig.unit.limbs.remaining(id,[...live]));
   if(chain.length&&chain.every(id=>live.has(id)))a.recovery.push({limbId:limb.id,chain,from:s.segments,start:this.tick});
  }
  a.recovery=a.recovery.filter(r=>live.has(r.chain[0]!));
 }
 private observe(a:Actor,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const s=a.rig.snapshot(),reason=a.monitor.observe(s).reason??(a.failedRecovery?'unstable':null);
  if(!reason)return;
  a.fall=reason;a.intent='hold';a.walkRecovering=false;a.relocation=null;a.recovery=[];a.kickRecovery=null;a.strike.advance(this.tick,s.segments,s.planted,false);
  events.push({type:'fall',tick:this.tick,fighterId:a.id,reason,handoff:a.rig.handoff()});
 }
 private damage(a:Actor,segmentId:string,amount:number,attackerId:number|null,events:UnitDuelEvent[]):void{
  if(a.fall)return;
  const hit=a.rig.hit(segmentId,amount);if(!hit)return;
  if(attackerId!==null)a.pressure.hit();
  a.stamina.spend(hit.damage.critical?STAMINA.critical:STAMINA.hit,this.tick);
  a.stamina.anatomy(a.rig.snapshot().segments.map(p=>p.id));this.cancelLost(a);
  if(attackerId!==null){this.hits++;this.detachedCount+=hit.detached.length;}
  events.push({type:'damage',tick:this.tick,attackerId,fighterId:a.id,hit});
 }
 /** Explicit test/authoring injection, not a combat hit. */
 diagnosticDamage(fighterId:number,segmentId:string,amount:number):readonly UnitDuelEvent[]{
  const a=this.actor(fighterId),events:UnitDuelEvent[]=[];
  this.tainted=true;
  this.damage(a,segmentId,amount,null,events);this.observe(a,events);return events;
 }
 step(mobile=false,maneuver=false,manualMoves:ReadonlyMap<number,UnitMoveCommand>=new Map()):readonly UnitDuelEvent[]{
  if(this.result)return [];
  for(const [id,m] of manualMoves){if(!this.actor(id).manual||![-1,0,1].includes(m.direction)||![-1,0,1].includes(m.sideways)||!Number.isFinite(m.turn)||Math.abs(m.turn)>.35||m.sprint!==undefined&&typeof m.sprint!=='boolean')throw Error('Invalid manual move');}
  const events:UnitDuelEvent[]=[],previous=this.actors.map(a=>a.rig.snapshot());
  this.tick++;
  // Observe both previous poses and committed attack phases before updating
  // either actor; use no hidden opponent stamina or planned AI decisions.
  for(const [i,a] of this.actors.entries()){
   const b=this.nearest(a,previous),origin=this.root(a,previous[i]!),goal=b?this.root(b,previous[this.actors.indexOf(b)]!):null;
   a.targetId=b?.id??null;
   const near=!!origin&&!!goal&&Math.hypot(goal[0]-origin[0],goal[2]-origin[2])<a.profile.preferredGap+.45;
   const pressing=near&&!!b&&b.strike.snapshot(this.tick-1).some(s=>(this.actors.length===2||s.targetId===a.id)&&(s.phase==='windup'||s.phase==='thrust'));
   a.countering=!a.fall&&a.pressure.advance(this.tick,b?.id??null,pressing,a.resting)&&a.stamina.fraction>=.20;
  }
  for(const [i,a] of this.actors.entries()){
   if(a.fall)continue;
   const old=previous[i]!,live=new Set(old.segments.map(p=>p.id)),other=a.targetId===null?null:this.actor(a.targetId),target=other?previous[this.actors.indexOf(other)]!:old;
   a.base=a.base.filter(p=>live.has(p.id));
   a.strike.advance(this.tick,a.base,old.planted,!old.health.cause);
   a.recovery=a.recovery.filter(r=>this.tick-r.start<UNIT_ARM_RECOVERY_TICKS);
   if(a.kickRecovery&&this.tick-a.kickRecovery.start>UNIT_KICK_RECOVERY_TICKS)a.kickRecovery=null;
   const free=!a.strike.reserved.length&&!this.recovering(a),manual=a.manual&&free?manualMoves.get(a.id):undefined;
   const command:UnitManeuverCommand|null=a.manual?(manual?{...manual,intent:manual.direction===1?'approach':manual.direction===-1?'retreat':manual.sideways?'circle':manual.turn?'turn':'hold'}:null):mobile&&maneuver&&free&&other?this.maneuver(a,other,old,target):null;
   const direction=!free?0:command?command.direction:!a.manual&&other?this.direction(a,other,old,target,mobile):0,walking=direction!==0||!!command&&(command.sideways!==0||Math.abs(command.turn)>1e-5)||this.moving(a)||!!a.walker?.needsGroundUpdate()||!a.walker&&!!this.ground&&old.segments.some(p=>a.rig.unit.limbs.limbs.some(l=>l.role==='leg'&&l.chain.at(-1)===p.id)&&p.a[1]-p.radius<this.ground!(p.a[0],p.a[2])-1e-7);
   if(!command&&!other&&!a.strike.reserved.length)a.intent='hold';
   if(a.manual&&!command)a.intent=a.strike.reserved.length?'attack':'hold';
   if(this.recovering(a))a.intent='recover';else if(a.strike.reserved.length)a.intent='attack';else if(command)a.intent=command.intent;
   const before=a.walker?.snapshot(),wasSprinting=a.walker?.sprinting??false;
   // Accelerate the committed swing, not its support preparation. Use
   // the existing fatigue curve and leave backward/sideways turns alone.
   const pace=manual?.sprint&&manual.direction===1&&manual.sideways===0&&Math.abs(manual.turn)<.1?1+.6*a.stamina.sprintScale:1;
   const steering=command&&pace>1?{...command,pace}:command??undefined;
   if(!a.strike.reserved.length&&!this.recovering(a)&&walking){
    a.walker??=new UnitWalk(a.rig.unit,a.neutral,[Math.sin(a.spawnYaw),-Math.cos(a.spawnYaw)],this.ground,a.behavior?{movement:a.behavior.traits.movementMultiplier,turning:a.behavior.traits.turnMultiplier}:undefined);
    if(this.arena||maneuver||a.manual||this.actors.length>2){
     const obstacles=this.actors.filter(b=>b!==a&&!b.fall).map(b=>{const parts=b.rig.snapshot().segments;return {parts,ids:b.bodyIds,prior:unitBodyPenetration(a.base,parts,a.bodyIds,b.bodyIds)};});
     const accept=(pose:readonly PhysicsSegmentPose[])=>(!this.arena||this.arena.allowsStep(a.base,pose))&&obstacles.every(o=>unitBodyPenetration(pose,o.parts,a.bodyIds,o.ids)<=o.prior+1e-7);
     const candidate=a.walkRecovering?a.walker.recoverChecked([...live],accept):a.walker.stepChecked([...live],direction,steering,accept);
     if(candidate){a.base=candidate;a.blockedRun=0;if(a.walkRecovering&&!this.moving(a)){a.walkRecovering=false;if(!a.manual)a.stalledTicks=Math.ceil(ESCAPE.stuckSeconds/FIXED_DT);}}
     else{
      a.blockedSteps++;a.blockedRun++;
      if(a.blockedRun>=6&&this.moving(a))a.walkRecovering=true;
      // Do not topple a stationary fighter merely because a wall blocks
      // input. Only an unsupported raised foot that cannot retract is fatal.
      if(a.walkRecovering&&a.blockedRun>=60&&a.walker.snapshot().swing)a.failedRecovery=true;
     }
    }else a.base=a.walker.step([...live],direction,steering);
   }
   const after=a.walker?.snapshot(),travel=(after?.distance??0)-(before?.distance??0),moved=after&&Math.hypot(after.translation[0]-(before?.translation[0]??0),after.translation[1]-(before?.translation[1]??0))>1e-8;
   const turning=Math.abs((after?.turn??0)-(before?.turn??0))>1e-8;
   if(!a.manual&&mobile&&maneuver&&!a.walkRecovering){if((moved||turning)&&a.blockedRun===0)a.stalledTicks=0;else if(direction!==0||!!command&&(command.sideways!==0||Math.abs(command.turn)>1e-5))a.stalledTicks++;else if(!a.relocation)a.stalledTicks=0;}
   a.yaw=a.spawnYaw+(after?.turn??0);
   let pose=a.strike.pose(this.tick,a.base);
   for(const r of a.recovery)pose=recoverUnitArm(pose,r.from,r.chain,(this.tick-r.start)/UNIT_ARM_RECOVERY_TICKS);
   if(a.kickRecovery)pose=a.kickRecovery.poses[Math.min(UNIT_KICK_RECOVERY_TICKS,this.tick-a.kickRecovery.start)]!;
   a.rig.stepCombatPose(pose,a.yaw);
   a.stamina.advance(this.tick,a.strike.reserved.length>0||this.recovering(a),!!moved&&travel>0&&(wasSprinting||!!a.walker?.sprinting),!!moved||Math.abs((after?.turn??0)-(before?.turn??0))>1e-8,travel<0);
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
    if(contact){const limb=a.rig.unit.limbs.get(strike.limbId),source=current[i]!.segments.find(p=>p.id===limb?.chain[0]);
     if(!this.arena||source&&this.arena.sight(source.a,contact.point))contacts.push({a,b,limbId:strike.limbId,contact});
    }
   }
  }
  contacts.sort((a,b)=>a.contact.time-b.contact.time||a.a.id-b.a.id||(a.limbId<b.limbId?-1:a.limbId>b.limbId?1:0));
  for(const {a,b,limbId,contact} of contacts){
   events.push({type:'contact',tick:this.tick,attackerId:a.id,fighterId:b.id,limbId,contact});
   this.damage(b,contact.id,a.behavior?.damage()??a.damage,a.id,events);
  }
  for(const a of this.actors)this.observe(a,events);
  this.finishResult();return events;
 }
 floorOilMarks():readonly OilMark[]{return this.actors.flatMap(a=>a.rig.floorOilMarks().map(m=>({...m,fighterId:a.id}))).sort((a,b)=>a.tick-b.tick||a.fighterId-b.fighterId||a.id-b.id).slice(-FLOOR_OIL_LIMIT);}
 snapshot():{readonly tick:number;readonly actors:readonly UnitDuelActorSnapshot[]}{
  return {tick:this.tick,actors:this.actors.map(a=>({id:a.id,rig:a.rig.snapshot(),stamina:a.stamina.snapshot(),strikes:a.strike.snapshot(this.tick),fall:a.fall,intent:a.intent,walk:a.walker?.snapshot()??null,yaw:a.yaw,pressure:a.pressure.snapshot().value,countering:a.countering,recovering:[...a.recovery.map(r=>r.limbId),...(a.kickRecovery?[a.kickRecovery.limbId]:[])],blockedSteps:a.blockedSteps,walkRecovering:a.walkRecovering,relocating:!!a.relocation,targetId:a.targetId,manual:a.manual}))};
 }
}
