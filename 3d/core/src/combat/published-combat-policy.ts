import {compileUnitCombatProfile,type UnitCombatProfile} from './unit-combat-profile.js';
import type {StrikeKind} from './strike.js';

/** Per-actor opt-in policy. It schedules decisions only; P4 keeps the
 * authority for IK, contact, cooldown, costs and manual input. */
export class PublishedCombatPolicy {
 readonly profile:UnitCombatProfile;
 private resting=false;
 private nextDecision=0;
 constructor(value:unknown){this.profile=compileUnitCombatProfile(value);}
 updateReserve(fraction:number):boolean{
  if(this.resting){if(fraction>=this.profile.resumeAbove)this.resting=false;}
  else if(fraction<this.profile.restBelow)this.resting=true;
  return this.resting;
 }
 get recovering():boolean{return this.resting;}
 canDecide(tick:number):boolean{return !this.resting&&tick>=this.nextDecision;}
 checked(tick:number):void{this.nextDecision=tick+this.profile.decisionTicks;}
 get allowsSecondary():boolean{return this.profile.maxChannels>=2;}
 get standoff():number{return this.profile.preferredGap;}
 shouldRetreat(distance:number):boolean{return this.resting&&distance<this.profile.retreatGap;}
 score(kind:StrikeKind,hp:number,maxHp:number):number{
  return (kind==='leg'?this.profile.kickBias??0:0)+(maxHp>0?(1-Math.max(0,Math.min(1,hp/maxHp)))*(this.profile.injuryBias??.15):0);
 }
}
