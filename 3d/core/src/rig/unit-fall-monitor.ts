import type {UnitRigSnapshot} from '../session/unit-rig-state.js';

export const UNIT_FALL_POLICY=Object.freeze({
 minWalkingLegs:2,missingSupportTicks:12,unstableTicks:18,unstableMargin:-.12
});
export type UnitFallReason='incapacitated'|'insufficient-legs'|'no-contact'|'unstable';
type PendingReason=Exclude<UnitFallReason,'incapacitated'>;
type Sample=Pick<UnitRigSnapshot,'tick'|'health'|'limbs'|'support'>;
export interface UnitFallStatus {
 readonly reason:UnitFallReason|null;
 readonly pending:PendingReason|null;
 readonly ticks:number;
}
/** Diagnostic policy, not a dynamic balance solver. Use actual current
 * contacts, never the projected future support margin during preparation.
 * One sample per fixed tick; repeated observations (e.g. rendering/hits)
 * cannot advance the grace period. Skipped ticks do not count as evidence. */
export class UnitFallMonitor {
 private lastTick:number|null=null;
 private pending:PendingReason|null=null;
 private ticks=0;
 private reason:UnitFallReason|null=null;
 reset():void{this.lastTick=null;this.pending=null;this.ticks=0;this.reason=null;}
 observe(s:Sample):UnitFallStatus{
  if(!Number.isSafeInteger(s.tick)||s.tick<0||(this.lastTick!==null&&s.tick<this.lastTick))throw Error('Invalid fall sample tick');
  if(this.reason)return this.snapshot();
  if(s.health.cause!==null){this.reason='incapacitated';this.pending=null;this.ticks=0;this.lastTick=s.tick;return this.snapshot();}
  const legs=s.limbs.filter(l=>l.role==='leg'&&l.support).length;
  const pending:PendingReason|null=legs<UNIT_FALL_POLICY.minWalkingLegs?'insufficient-legs':
   s.support.margin===null?'no-contact':
   s.support.margin<UNIT_FALL_POLICY.unstableMargin?'unstable':null;
  const elapsed=this.lastTick===null?0:s.tick-this.lastTick;
  if(pending===null)this.ticks=0;
  else if(pending!==this.pending||elapsed>1)this.ticks=elapsed>0?1:0;
  else if(elapsed===1)this.ticks++;
  this.pending=pending;this.lastTick=s.tick;
  if(pending&&this.ticks>=(pending==='unstable'?UNIT_FALL_POLICY.unstableTicks:UNIT_FALL_POLICY.missingSupportTicks))this.reason=pending;
  return this.snapshot();
 }
 snapshot():UnitFallStatus{return {reason:this.reason,pending:this.pending,ticks:this.ticks};}
}
