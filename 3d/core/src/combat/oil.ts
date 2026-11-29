import type { Vec3,PhysicsSegmentPose } from '../types.js';
import {STANDARD_ANATOMY} from '../rig/anatomy.js';
import {STANDARD_LIMB_ROLES} from '../rig/standard-limbs.js';
import {OilRules,leakPoint,type LeakSocket} from './oil-rules.js';
import { FIXED_DT } from '../fixed-clock.js';
/** Source: v1 config, render/effects.js, game/loop.js.
 * Leaks at surviving stumps and seeded 10–15 s loss of consciousness.
 * Chest destruction uses the same timer without requiring an open stump. */
export const OIL=Object.freeze({minInterval:.5,maxInterval:.7,limit:2000,drySeconds:18,failureMin:10,failureMax:15});
export interface OilMark {readonly id:number;readonly fighterId:number;readonly point:Vec3;readonly tick:number}
export interface OilSnapshot {readonly wounds:readonly string[];readonly failureTick:number|null;readonly failureStartTick:number|null;readonly remainingTicks:number|null}
interface Wound {id:string;socket:LeakSocket;nextTick:number}
// Match every legacy endpoint, including central segments attached at b
// and pelvis separation leaking from the surviving abdomen at a.
export const STANDARD_OIL_RULES=new OilRules(STANDARD_ANATOMY,STANDARD_LIMB_ROLES,{
 pelvis:{parent:'abdomen',t:0},
 'L.upperArm':{parent:'chest',t:0},
 'L.upperLeg':{parent:'pelvis',t:0}
});
const ticks=(s:number)=>Math.ceil(s/FIXED_DT);
const span=(lo:number,hi:number,r:number)=>ticks(lo+(hi-lo)*r);
export function hasWorkingLimb(ids:readonly string[]):boolean{
 return STANDARD_OIL_RULES.hasWorkingLimb(ids);
}
export class OilState{
 private wounds=new Map<string,Wound>();
 private deadline:number|null=null;private failureStart:number|null=null;private lastTick=0;
 constructor(private readonly rules:OilRules=STANDARD_OIL_RULES){}
 cut(root:string,removed:readonly string[],active:readonly string[],tick:number,random:()=>number):void{
  for(const [id,w] of this.wounds)if(removed.includes(w.socket.parent))this.wounds.delete(id);
  const socket=this.rules.socket(root);
  if(socket&&active.includes(socket.parent))this.wounds.set(root,{id:root,socket,nextTick:tick+span(OIL.minInterval,OIL.maxInterval,random())});
 }
 advance(tick:number,active:readonly string[],pose:()=>readonly PhysicsSegmentPose[],random:()=>number,emit:(id:string,origin:Vec3)=>void,chestDestroyed=false):boolean{
  this.lastTick=tick;
  const failing=chestDestroyed||(this.wounds.size>0&&!this.rules.hasWorkingLimb(active));
  if(!failing){this.deadline=null;this.failureStart=null;}
  else if(this.deadline===null){
   this.failureStart=tick;
   this.deadline=tick+span(OIL.failureMin,OIL.failureMax,random());
  }
  if(this.deadline!==null&&tick>=this.deadline)return true;
  let parts:readonly PhysicsSegmentPose[]|undefined;
  for(const w of this.wounds.values()){
   if(tick<w.nextTick)continue;
   parts??=pose();const p=parts.find(v=>v.id===w.socket.parent);
   if(p)emit(w.id,leakPoint(w.socket,p));
   w.nextTick=tick+span(OIL.minInterval,OIL.maxInterval,random());
  }
  return false;
 }
 clear():void{this.wounds.clear();this.deadline=null;this.failureStart=null;}
 snapshot():OilSnapshot{return {wounds:[...this.wounds.keys()],failureTick:this.deadline,failureStartTick:this.failureStart,remainingTicks:this.deadline===null?null:Math.max(0,this.deadline-this.lastTick)};}
}
