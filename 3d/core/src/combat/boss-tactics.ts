import type {HealthSnapshot} from './damage.js';
import type {StrikeKind} from './strike.js';
import type {Vec3} from '../types.js';
import {FIXED_DT} from '../fixed-clock.js';
const ticks=(s:number)=>Math.ceil(s/FIXED_DT-1e-9);
/** Additional AI recovery, beyond the normal committed attack cooldown. */
export const BOSS_ATTACK_PAUSE_TICKS=ticks(1);
type Side='L'|'R';
type Source={readonly kind:StrikeKind;readonly side:Side};
type Series=Source&{readonly target:number;readonly until:number};
type Point={readonly x:number;readonly z:number};
type Charge={readonly target:number;readonly origin:Point;readonly goal:Point;readonly yaw:number;phase:'prepare'|'dash'|'recover';since:number};
export interface BossChargeInput {readonly here:Point;readonly yaw:number;readonly target:Point&{readonly id:number};readonly visible:boolean;readonly ready:boolean;readonly stamina:number;readonly clear:(goal:Point)=>boolean}
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const wrap=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));
const turn=(v:number,limit=1)=>Math.max(-limit,Math.min(limit,2*v));
type Attempt=Source&{readonly target:number;readonly index:1|2;readonly sweep:boolean;landed:boolean};
/** Boss-specific decisions only. The shared StrikeState owns all attack
 * timing, stamina, pose and damage authority. */
export class BossTactics{
 private phase:1|2=1;private cycles=0;private follow:Series|null=null;private active:Attempt|null=null;
 private charge:Charge|null=null;private nextCharge=ticks(6);private chargeFollow:{target:number;until:number}|null=null;
 private readonly failures=new Map<number,Map<string,number>>();
 constructor(private readonly initialHP:number,private readonly initialLimbs:number){}
 update(tick:number,health:HealthSnapshot,working:number,manual=false):void{
  const hp=health.segments.reduce((n,p)=>n+(p.attached?p.hp:0),0);
  if(hp<=this.initialHP*.60||working<=this.initialLimbs*.75)this.phase=2;
  if(this.follow&&tick>this.follow.until)this.follow=null;
  if(this.chargeFollow&&tick>this.chargeFollow.until)this.chargeFollow=null;
  if(manual){this.follow=null;this.active=null;this.cancelCharge(tick);}
 }
 pressing(target:number):boolean{return this.following(target)||this.chargeFollow?.target===target;}
 following(target:number):boolean{return this.follow?.target===target;}
 allows(target:number,kind:StrikeKind,side:Side):boolean{return !this.following(target)||kind!=='head'&&(this.follow!.kind!==kind||this.follow!.side!==side);}
 wantsSweep(target:number):boolean{return this.following(target)?this.phase===2:this.cycles%(this.phase===2?2:3)===(this.phase===2?1:2);}
 score(target:number,kind:StrikeKind,side:Side,contact:string,sweep=false):number{
  return (contact==='head'?.45:contact==='chest'||contact==='abdomen'?.22:0)+(sweep?1.5:0)-.25*(this.failures.get(target)?.get(kind+':'+side)??0);
 }
 committed(target:number,kind:StrikeKind,side:Side,sweep:boolean):void{
  const index=this.following(target)&&this.allows(target,kind,side)?2:1;
  if(index===1)this.cycles++;
  this.follow=null;this.chargeFollow=null;this.active={target,kind,side,index,sweep,landed:false};
 }
 landed(target:number):void{if(this.active?.target===target)this.active.landed=true;}
 finished(tick:number,completed:boolean):void{
  const a=this.active;this.active=null;
  if(!completed){this.follow=null;return;}if(!a)return;
  const memory=this.failures.get(a.target)??new Map<string,number>();this.failures.set(a.target,memory);
  const key=a.kind+':'+a.side;memory.set(key,a.landed?0:Math.min(5,(memory.get(key)??0)+1));
  this.follow=a.index===1&&a.kind!=='head'?{target:a.target,kind:a.kind,side:a.side,until:tick+ticks(1.5)+BOSS_ATTACK_PAUSE_TICKS}:null;
 }
 /** A committed sprint request through the ordinary P4 gait. No root
  * teleport, collision exemption, stamina bypass or damage on the dash. */
 cancelCharge(tick:number):void{if(this.charge){this.charge=null;this.nextCharge=tick+ticks(2.5);}this.chargeFollow=null;}
 chargeIntent(tick:number,input:BossChargeInput):{forward:number;turn:number;sprint:boolean}|null{
  const {here,yaw,target,visible,ready,stamina,clear}=input;
  if(this.charge&&(!ready||!visible||target.id!==this.charge.target)){this.cancelCharge(tick);return null;}
  if(!this.charge){
   const d=gap(here,target),heading=Math.atan2(target.x-here.x,here.z-target.z);
   if(tick<this.nextCharge||!ready||!visible||stamina<.45||d<1.8||d>3.5||Math.abs(wrap(heading-yaw))>.35||this.follow||this.chargeFollow)return null;
   const travel=Math.min(1.8,d-1.05),goal={x:here.x+Math.sin(heading)*travel,z:here.z-Math.cos(heading)*travel};
   if(!clear(goal)){this.nextCharge=tick+ticks(1);return null;}
   this.charge={target:target.id,origin:{x:here.x,z:here.z},goal,yaw:heading,phase:'prepare',since:tick};this.nextCharge=tick+ticks(this.phase===2?9.6:12);
  }
  const c=this.charge,error=wrap(c.yaw-yaw),age=tick-c.since;
  if(c.phase==='prepare'){
   if(age<ticks(.8))return {forward:0,turn:turn(error),sprint:false};
   if(Math.abs(error)>.26||gap(target,c.goal)>1.7||!clear(c.goal)){this.cancelCharge(tick);return {forward:0,turn:0,sprint:false};}
   c.phase='dash';c.since=tick;
  }
  if(c.phase==='dash'){
   if(tick-c.since<ticks(.55)&&gap(here,c.goal)>.18&&gap(here,target)>1.05&&gap(here,c.origin)<1.9&&clear(c.goal))return {forward:1,turn:turn(error,.25),sprint:true};
   c.phase='recover';c.since=tick;
  }
  if(tick-c.since<ticks(.65))return {forward:0,turn:0,sprint:false};
  this.charge=null;this.chargeFollow={target:target.id,until:tick+ticks(.25)};return null;
 }
 snapshot(){return {charge:this.charge?{phase:this.charge.phase,target:this.charge.target}:null,phase:this.phase,cycles:this.cycles,followup:this.follow?{...this.follow}:null,active:this.active?{...this.active}:null};}
}
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
/** Horizontal 140-degree arc from src/boss/attacks.js, adapted to a
 * 3D target height. Existing arm IK remains responsible for reach. */
export function bossSweepTarget(base:Vec3,shoulder:Vec3,aim:Vec3,yaw:number,side:Side,reach:number,phase:'windup'|'thrust'|'recover',progress:number):Vec3{
 const radius=reach*.97,dy=Math.max(-radius*.9,Math.min(radius*.9,aim[1]-shoulder[1])),r=Math.sqrt(radius*radius-dy*dy),sign=side==='L'?-1:1;
 const point=(t:number):Vec3=>{const angle=yaw+sign*70*Math.PI/180*(1-2*t);return [shoulder[0]+Math.sin(angle)*r,shoulder[1]+dy,shoulder[2]-Math.cos(angle)*r];};
 return phase==='windup'?mix(base,point(0),progress):phase==='thrust'?point(progress):mix(point(1),base,progress);
}
