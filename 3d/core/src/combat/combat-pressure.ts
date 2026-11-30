import {FIXED_DT} from '../fixed-clock.js';
/** Bounded, per-target tactical memory. Repeated calls on one tick (raid
 * transitions) do not charge pressure twice. No hidden enemy stamina. */
export class CombatPressure{
 private value=0;private last=-1;private target:number|null=null;private until=0;private retry=0;
 hit():void{this.value=Math.min(100,this.value+12);}
 advance(tick:number,target:number|null,pressing:boolean,withdrawing:boolean):boolean{
  if(tick!==this.last){
   this.last=tick;
   if(target!==null&&this.target!==null&&this.target!==target){this.value*=.5;this.until=0;}
   if(target!==null)this.target=target;
   this.value=Math.max(0,Math.min(100,this.value+(pressing?(withdrawing?24:14):-18)*FIXED_DT));
   if(pressing&&this.value>=65&&tick>=this.retry){
    this.until=tick+Math.ceil(1.8/FIXED_DT);this.retry=this.until+Math.ceil(1.2/FIXED_DT);
    this.value=Math.max(0,this.value-35);
   }
  }
  return target!==null&&tick<this.until;
 }
 snapshot(){return {value:this.value,until:this.until};}
}
