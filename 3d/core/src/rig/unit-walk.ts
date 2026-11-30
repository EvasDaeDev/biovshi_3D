import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {solveLimitedTwoBone} from './two-bone.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {analyzeSupport,type PointXZ} from './support.js';

const STRIDE=.30,PREPARE_TICKS=12,SWING_TICKS=24,LIFT=.09,DROP=.10;
const MAX_SHIFT=.26,SHIFT_PER_TICK=.018;
type Foot={id:string;chain:readonly [string,string,string];rest:Vec3;plant:Vec3;hip:Vec3;upper:number;lower:number;maxFlexion:number};
export type UnitWalkDirection=-1|0|1;
interface Swing {id:string;start:Vec3;end:Vec3;tick:number;direction:Exclude<UnitWalkDirection,0>}
interface Preparation {id:string;tick:number;direction:Exclude<UnitWalkDirection,0>}
export interface UnitWalkSnapshot {
 readonly distance:number;readonly swing:string|null;readonly steps:number;readonly stopped:boolean;
 readonly targets:readonly {id:string;point:Vec3;moving:boolean}[];
 readonly balanceOffset:PointXZ;readonly stanceMargin:number|null;readonly priorMargin:number|null;readonly reachError:number;
 /** During preparation stanceMargin is projected onto the future support feet. */
 readonly preparing:string|null;readonly preparationTicks:number;
 readonly preparationStartMargin:number|null;readonly liftMargin:number|null;
}
const move=(p:Vec3,distance:number,drop:number,heading:PointXZ,offset:PointXZ=[0,0]):Vec3=>[p[0]+distance*heading[0]+offset[0],p[1]-drop,p[2]+distance*heading[1]+offset[1]];
const mix=(a:Vec3,b:Vec3,t:number):Vec3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const bound=(x:number,z:number,max:number):PointXZ=>{const n=Math.hypot(x,z),k=n>max?max/n:1;return [x*k,z*k];};
/** Slow sequential stepping on a flat floor. Uses world-space planted feet
 * and the existing length-preserving analytic IK. Only contiguous two-bone
 * legs with point feet are supported by this first gait. No force solver,
 * body-turn controller or general constrained shoulder IK. */
export class UnitWalk {
 private readonly feet:Foot[]=[];
 private swing:Swing|null=null;
 private preparation:Preparation|null=null;
 private preparationStartMargin:number|null=null;
 private liftMargin:number|null=null;
 private distance=0;
 private steps=0;
 private stopped=false;
 private live=new Set<string>();
 private targets=new Map<string,Vec3>();
 private offset:PointXZ=[0,0];
 private stanceMargin:number|null=null;
 private priorMargin:number|null=null;
 private reachError=0;
 constructor(private readonly unit:CompiledUnitAnatomy,private readonly neutral:readonly PhysicsSegmentPose[],private readonly heading:PointXZ=[0,-1]){
  if(!heading.every(Number.isFinite)||Math.abs(Math.hypot(...heading)-1)>1e-6)throw Error('Invalid walking heading');
  const byId=new Map(neutral.map(p=>[p.id,p]));
  for(const limb of unit.limbs.limbs){
   if(limb.role!=='leg')continue;
   if(limb.chain.length!==3||limb.supportMin!==3)throw Error('Unsupported walking chain: '+limb.id);
   const [u,l,f]=limb.chain as readonly [string,string,string],upper=unit.anatomy.get(u)!,lower=unit.anatomy.get(l)!,foot=unit.anatomy.get(f)!;
   const lowerJoint=unit.joints.get(l)!,lowerLink=unit.transforms.get(l)!,footLink=unit.transforms.get(f)!;
   const rest=byId.get(f)?.a,hip=byId.get(u)?.a;
   if(!rest||!hip||upper.nominalLength<=DROP||lower.nominalLength<=DROP||foot.nominalLength!==0||lowerLink.parentT!==1||lowerLink.childT!==0||footLink.parentT!==1||footLink.childT!==0||lowerLink.offset?.some(Boolean)||footLink.offset?.some(Boolean)||lowerJoint.min[0]!==0||lowerJoint.max[0]<=0)throw Error('Unsupported walking geometry: '+limb.id);
   this.feet.push({id:limb.id,chain:[u,l,f],rest:[...rest],plant:[...rest],hip:[...hip],upper:upper.nominalLength,lower:lower.nominalLength,maxFlexion:lowerJoint.max[0]});
   this.targets.set(limb.id,[...rest]);
  }
 }
 /** Reconcile capability before every tick; never schedule a severed leg. */
 step(active:readonly string[],direction:UnitWalkDirection=1):readonly PhysicsSegmentPose[]{
  if(direction!==-1&&direction!==0&&direction!==1)throw Error('Invalid walking direction');
  const previousLive=this.live;
  this.live=new Set(this.unit.limbs.availability(active).filter(l=>l.role==='leg'&&l.support).map(l=>l.id));
  const changed=previousLive.size!==this.live.size||[...previousLive].some(id=>!this.live.has(id));
  const feet=this.feet.filter(f=>this.live.has(f.id));
  for(const id of this.targets.keys())if(!this.live.has(id))this.targets.delete(id);
  if(this.swing&&!this.live.has(this.swing.id)){this.swing=null;this.liftMargin=null;}
  // Replan if the intended lifting foot OR any future support was lost.
  if(this.preparation&&changed){this.preparation=null;this.preparationStartMargin=null;this.liftMargin=null;}
  this.stopped=feet.length<2;
  if(this.stopped){
   this.swing=null;this.preparation=null;this.preparationStartMargin=null;this.liftMargin=null;
   for(const f of feet)this.targets.set(f.id,f.plant);
   return this.balancedPose(active,feet);
  }
  if(!this.swing){
   // Stop or reverse before lifting, never teleport a planted foot.
   if(this.preparation&&this.preparation.direction!==direction){this.preparation=null;this.preparationStartMargin=null;this.liftMargin=null;}
   if(direction===0)return this.balancedPose(active,feet);
   if(!this.preparation){
    let foot=feet[0]!;
    const lag=(f:Foot)=>-direction*((f.plant[0]-f.rest[0])*this.heading[0]+(f.plant[2]-f.rest[2])*this.heading[1]);
    for(const candidate of feet)if(lag(candidate)>lag(foot)+1e-9)foot=candidate;
    this.preparation={id:foot.id,tick:0,direction};
    this.preparationStartMargin=null;this.liftMargin=null;
   }
   const prep=this.preparation;
   if(prep.tick<PREPARE_TICKS){
    // All feet stay planted. Shift toward the future stance polygon
    // before lifting the selected foot. No root travel during preparation.
    const result=this.balancedPose(active,feet,prep.id);
    if(prep.tick===0)this.preparationStartMargin=this.priorMargin;
    prep.tick++;
    return result;
   }
   const foot=feet.find(f=>f.id===prep.id)!;
   this.liftMargin=this.stanceMargin;
   const end=move(foot.rest,this.distance+STRIDE*prep.direction,0,this.heading);
   this.swing={id:foot.id,start:[...foot.plant],end,tick:0,direction:prep.direction};
   this.preparation=null;
  }
  const swing=this.swing,foot=feet.find(f=>f.id===swing.id)!;
  this.distance+=swing.direction*STRIDE/(SWING_TICKS*feet.length);
  swing.tick++;
  const phase=swing.tick/SWING_TICKS,t=phase*phase*(3-2*phase),p=mix(swing.start,swing.end,t);
  this.targets.set(foot.id,[p[0],p[1]+Math.sin(Math.PI*phase)*LIFT,p[2]]);
  if(swing.tick>=SWING_TICKS){foot.plant=swing.end;this.targets.set(foot.id,foot.plant);this.swing=null;this.steps++;}
  return this.balancedPose(active,feet);
 }
 private fits(offset:PointXZ,feet:readonly Foot[]):boolean{
  return feet.every(f=>{
   const hip=move(f.hip,this.distance,DROP,this.heading,offset),target=this.targets.get(f.id)??f.plant;
   const d=Math.hypot(hip[0]-target[0],hip[1]-target[1],hip[2]-target[2]);
   const min=Math.hypot(f.upper-f.lower,2*Math.sqrt(f.upper*f.lower)*Math.cos(f.maxFlexion/2));
   return d<=f.upper+f.lower+1e-9&&d>=min-1e-9;
  });
 }
 /** Backtrack a desired body shift toward a known reachable reference.
  * Never change the actual foot targets to conceal an IK reach error. */
 private fitOffset(desired:PointXZ,reference:PointXZ,feet:readonly Foot[]):PointXZ{
  if(this.fits(desired,feet))return desired;
  if(!this.fits(reference,feet))return reference;
  let low=0,high=1,best=reference;
  for(let i=0;i<16;i++){
   const t=(low+high)/2,p:PointXZ=[reference[0]+(desired[0]-reference[0])*t,reference[1]+(desired[1]-reference[1])*t];
   if(this.fits(p,feet)){low=t;best=p;}else high=t;
  }
  return best;
 }
 private balancedPose(active:readonly string[],feet:readonly Foot[],excluded=this.swing?.id):readonly PhysicsSegmentPose[]{
  const zero:PointXZ=[0,0];
  const base=this.fitOffset(this.offset,zero,feet);
  const eligible=new Set(feet.filter(f=>f.id!==excluded).map(f=>f.chain[2]));
  let result=this.pose(active,base),support=analyzeSupport(result,()=>0,eligible);
  this.priorMargin=support.margin;
  this.offset=base;
  if(support.margin!==null&&support.margin<0){
   const delta=bound(support.correction[0],support.correction[1],SHIFT_PER_TICK);
   const desired=bound(base[0]+delta[0],base[1]+delta[1],MAX_SHIFT);
   const fitted=this.fitOffset(desired,base,feet);
   if(fitted[0]!==base[0]||fitted[1]!==base[1]){
    const candidate=this.pose(active,fitted),next=analyzeSupport(candidate,()=>0,eligible);
    if(next.margin!==null&&next.margin>=support.margin-1e-9){this.offset=fitted;result=candidate;support=next;}
   }
  }
  this.stanceMargin=support.margin;
  const parts=new Map(result.map(p=>[p.id,p]));
  this.reachError=0;
  for(const f of feet){const tip=parts.get(f.chain[2])!,target=this.targets.get(f.id)??f.plant;this.reachError=Math.max(this.reachError,Math.hypot(tip.a[0]-target[0],tip.a[1]-target[1],tip.a[2]-target[2]));}
  return result;
 }
 private pose(active:readonly string[],offset:PointXZ):readonly PhysicsSegmentPose[]{
  const ids=new Set(active),out=new Map<string,PhysicsSegmentPose>();
  for(const p of this.neutral)if(ids.has(p.id))out.set(p.id,{...p,a:move(p.a,this.distance,DROP,this.heading,offset),b:move(p.b,this.distance,DROP,this.heading,offset)});
  for(const foot of this.feet){
   if(!this.live.has(foot.id))continue;
   const [u,l,f]=foot.chain,upper=out.get(u)!,lower=out.get(l)!,tip=out.get(f)!;
   const target=this.targets.get(foot.id)??foot.plant;
   const ik=solveLimitedTwoBone(upper.a,target,foot.upper,foot.lower,[this.heading[0],0,this.heading[1]],{min:0,max:foot.maxFlexion});
   out.set(u,{...upper,b:ik.joint});out.set(l,{...lower,a:ik.joint,b:ik.end});out.set(f,{...tip,a:ik.end,b:ik.end});
  }
  return [...out.values()];
 }
 snapshot():UnitWalkSnapshot{
  return {distance:this.distance,swing:this.swing?.id??null,steps:this.steps,stopped:this.stopped,targets:[...this.targets].map(([id,point])=>({id,point:[...point] as Vec3,moving:id===this.swing?.id})),balanceOffset:[...this.offset],stanceMargin:this.stanceMargin,priorMargin:this.priorMargin,reachError:this.reachError,preparing:this.preparation?.id??null,preparationTicks:this.preparation?.tick??0,preparationStartMargin:this.preparationStartMargin,liftMargin:this.liftMargin};
 }
}
