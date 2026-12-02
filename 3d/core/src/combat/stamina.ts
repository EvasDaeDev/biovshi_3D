import {STANDARD_P4_LIMBS,type P4LimbLayout} from '../rig/p4-limb-layout.js';
import {livePrefix} from '../rig/limb-roles.js';
import {FIXED_DT} from '../fixed-clock.js';
import type {StrikeKind} from './strike.js';
export const STAMINA=Object.freeze({base:100,arm:6,leg:9,head:7,dual:11,pounce:15,jump:10,hit:4,critical:8,run:7,walk:7.5,backward:4.5,rest:18,delay:.15});
export interface StaminaSnapshot {readonly current:number;readonly maximum:number;readonly base:number}
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const ARM_LOSS=[15,10,5,0] as const,LEG_LOSS=[25,16,8,0] as const;
export function staminaCapacity(ids:readonly string[],layout:P4LimbLayout=STANDARD_P4_LIMBS):number{
 // A new multi-leg topology shares the accepted total leg capacity budget.
 // No change to the original two-leg or four-arm arithmetic.
 if(layout.additionalLegs?.length){
  const arms=[layout.L.arm,layout.R.arm,...(layout.additionalArms??[]).map(a=>a.limb)];
  const legs=[layout.L.leg,layout.R.leg,...layout.additionalLegs.map(l=>l.limb)];
  const armLoss=arms.reduce((n,arm)=>n+ARM_LOSS[livePrefix(arm,ids,false)]!,0)*2/arms.length;
  const legLoss=legs.reduce((n,leg)=>n+LEG_LOSS[livePrefix(leg,ids,false)]!,0)*2/legs.length;
  return STAMINA.base-armLoss-legLoss;
 }
 // Keep the accepted total arm and leg capacity budgets; distribute the
 // arm pool over actual functional chains for the opt-in multi-arm rig.
 if(layout.additionalArms?.length){
  const arms=[layout.L.arm,layout.R.arm,...layout.additionalArms.map(a=>a.limb)];
  const armLoss=arms.reduce((n,arm)=>n+ARM_LOSS[livePrefix(arm,ids,false)]!,0)*2/arms.length;
  return STAMINA.base-armLoss-LEG_LOSS[livePrefix(layout.L.leg,ids,false)]!-LEG_LOSS[livePrefix(layout.R.leg,ids,false)]!;
 }
 let loss=0;for(const side of ['L','R'] as const){
  loss+=ARM_LOSS[livePrefix(layout[side].arm,ids,false)]!;
  loss+=LEG_LOSS[livePrefix(layout[side].leg,ids,false)]!;
 }return STAMINA.base-loss;
}
/** Fixed-step physiological reserve, independent of irreversible endurance. */
export class StaminaState{
 private current:number;private maximum:number;private recoveryAt=0;private sprintExhausted=false;
 constructor(ids:readonly string[],private readonly capacity:(ids:readonly string[])=>number=staminaCapacity){this.maximum=this.capacity(ids);this.current=this.maximum;}
 get fraction():number{return this.current/this.maximum;}
 get attackTempo():number{return 1+Math.max(0, .75-this.fraction)*.8;}
 get sprintScale():number{return this.fraction>=.75?1:this.sprintExhausted||this.fraction<=.01?0:.5+.5*this.fraction/.75;}
 snapshot():StaminaSnapshot{return {current:this.current,maximum:this.maximum,base:STAMINA.base};}
 anatomy(ids:readonly string[]):void{this.maximum=this.capacity(ids);this.current=Math.min(this.current,this.maximum);}
 spend(amount:number,tick:number):void{this.current=clamp(this.current-amount,0,this.maximum);if(this.fraction<=.01)this.sprintExhausted=true;this.delay(tick);}
 delay(tick:number):void{this.recoveryAt=Math.max(this.recoveryAt,tick+Math.ceil(STAMINA.delay/FIXED_DT));}
 attack(kind:StrikeKind,dual:boolean,pounce:boolean,tick:number):void{this.spend(pounce?STAMINA.pounce:dual?STAMINA.dual:STAMINA[kind],tick);}
 advance(tick:number,active:boolean,running:boolean,moving:boolean,backward:boolean):void{
  if(running){this.spend(STAMINA.run*FIXED_DT,tick);if(this.fraction<=.01)this.sprintExhausted=true;return;}
  if(active){this.delay(tick);return;}
  if(tick<this.recoveryAt)return;
  this.current=Math.min(this.maximum,this.current+(moving?(backward?STAMINA.backward:STAMINA.walk):STAMINA.rest)*FIXED_DT);
  if(this.fraction>=.15)this.sprintExhausted=false;
 }
}
