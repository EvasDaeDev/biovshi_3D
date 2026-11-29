import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {solveLimitedTwoBone} from './two-bone.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';

const STRIDE=.30,SWING_TICKS=24,LIFT=.09,DROP=.10;
type Foot={id:string;chain:readonly [string,string,string];rest:Vec3;plant:Vec3;upper:number;lower:number;maxFlexion:number};
interface Swing {id:string;start:Vec3;end:Vec3;tick:number}
export interface UnitWalkSnapshot {readonly distance:number;readonly swing:string|null;readonly steps:number;readonly stopped:boolean;readonly targets:readonly {id:string;point:Vec3;moving:boolean}[]}
const move=(p:Vec3,distance:number,drop:number):Vec3=>[p[0],p[1]-drop,p[2]-distance];
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
/** Slow sequential stepping on a flat floor. Uses world-space planted feet
 * and the existing length-preserving analytic IK. Only contiguous two-bone
 * legs with point feet are supported by this first gait. No force solver,
 * body-turn controller or general constrained shoulder IK. */
export class UnitWalk {
 private readonly feet:Foot[]=[];
 private swing:Swing|null=null;
 private distance=0;
 private steps=0;
 private stopped=false;
 private live=new Set<string>();
 private targets=new Map<string,Vec3>();
 constructor(private readonly unit:CompiledUnitAnatomy,private readonly neutral:readonly PhysicsSegmentPose[]){
  const byId=new Map(neutral.map(p=>[p.id,p]));
  for(const limb of unit.limbs.limbs){
   if(limb.role!=='leg')continue;
   if(limb.chain.length!==3||limb.supportMin!==3)throw Error('Unsupported walking chain: '+limb.id);
   const [u,l,f]=limb.chain as readonly [string,string,string],upper=unit.anatomy.get(u)!,lower=unit.anatomy.get(l)!,foot=unit.anatomy.get(f)!;
   const lowerJoint=unit.joints.get(l)!,lowerLink=unit.transforms.get(l)!,footLink=unit.transforms.get(f)!;
   const rest=byId.get(f)?.a;
   if(!rest||upper.nominalLength<=DROP||lower.nominalLength<=DROP||foot.nominalLength!==0||lowerLink.parentT!==1||lowerLink.childT!==0||footLink.parentT!==1||footLink.childT!==0||lowerLink.offset?.some(Boolean)||footLink.offset?.some(Boolean)||lowerJoint.min[0]!==0||lowerJoint.max[0]<=0)throw Error('Unsupported walking geometry: '+limb.id);
   this.feet.push({id:limb.id,chain:[u,l,f],rest:[...rest],plant:[...rest],upper:upper.nominalLength,lower:lower.nominalLength,maxFlexion:lowerJoint.max[0]});
   this.targets.set(limb.id,[...rest]);
  }
 }
 /** Reconcile capability before every tick; never schedule a severed leg. */
 step(active:readonly string[]):readonly PhysicsSegmentPose[]{
  this.live=new Set(this.unit.limbs.availability(active).filter(l=>l.role==='leg'&&l.support).map(l=>l.id));
  const feet=this.feet.filter(f=>this.live.has(f.id));
  for(const id of this.targets.keys())if(!this.live.has(id))this.targets.delete(id);
  if(this.swing&&!this.live.has(this.swing.id))this.swing=null;
  this.stopped=feet.length<2;
  if(this.stopped){
   // Keep the remaining foot anchored. This is a stop, not a hop or fall.
   this.swing=null;
   for(const f of feet)this.targets.set(f.id,f.plant);
   return this.pose(active);
  }
  if(!this.swing){
   // The most lagging foot moves next; stable ordering breaks ties.
   let foot=feet[0]!;
   for(const candidate of feet)if(candidate.plant[2]-candidate.rest[2]>foot.plant[2]-foot.rest[2]+1e-9)foot=candidate;
   const end=move(foot.rest,this.distance+STRIDE,0);
   this.swing={id:foot.id,start:[...foot.plant],end,tick:0};
  }
  const swing=this.swing,foot=feet.find(f=>f.id===swing.id)!;
  // Advance the body by one stride over a complete pass of working feet.
  this.distance+=STRIDE/(SWING_TICKS*feet.length);
  swing.tick++;
  const phase=swing.tick/SWING_TICKS,t=phase*phase*(3-2*phase),p=mix(swing.start,swing.end,t);
  this.targets.set(foot.id,[p[0],p[1]+Math.sin(Math.PI*phase)*LIFT,p[2]]);
  if(swing.tick>=SWING_TICKS){foot.plant=swing.end;this.targets.set(foot.id,foot.plant);this.swing=null;this.steps++;}
  return this.pose(active);
 }
 private pose(active:readonly string[]):readonly PhysicsSegmentPose[]{
  const ids=new Set(active),out=new Map<string,PhysicsSegmentPose>();
  for(const p of this.neutral)if(ids.has(p.id))out.set(p.id,{...p,a:move(p.a,this.distance,DROP),b:move(p.b,this.distance,DROP)});
  for(const foot of this.feet){
   if(!this.live.has(foot.id))continue;
   const [u,l,f]=foot.chain,upper=out.get(u)!,lower=out.get(l)!,tip=out.get(f)!;
   const target=this.targets.get(foot.id)??foot.plant;
   const ik=solveLimitedTwoBone(upper.a,target,foot.upper,foot.lower,[0,0,-1],{min:0,max:foot.maxFlexion});
   out.set(u,{...upper,b:ik.joint});out.set(l,{...lower,a:ik.joint,b:ik.end});out.set(f,{...tip,a:ik.end,b:ik.end});
  }
  return [...out.values()];
 }
 snapshot():UnitWalkSnapshot{
  return {distance:this.distance,swing:this.swing?.id??null,steps:this.steps,stopped:this.stopped,targets:[...this.targets].map(([id,point])=>({id,point:[...point] as Vec3,moving:id===this.swing?.id}))};
 }
}
