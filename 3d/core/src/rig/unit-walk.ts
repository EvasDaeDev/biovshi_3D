import type {Vec3,PhysicsSegmentPose} from '../types.js';
import {solveLimitedTwoBone} from './two-bone.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {analyzeSupport,type PointXZ} from './support.js';

const STRIDE=.30,PREPARE_TICKS=12,SWING_TICKS=24,LIFT=.09,DROP=.10;
const MAX_SHIFT=.26,SHIFT_PER_TICK=.018;
type Foot={id:string;chain:readonly [string,string,string];rest:Vec3;plant:Vec3;hip:Vec3;upper:number;lower:number;maxFlexion:number};
export type UnitWalkDirection=-1|0|1;
export interface UnitWalkTempo {readonly movement:number;readonly turning:number}
export interface UnitSteering {readonly sideways:UnitWalkDirection;readonly turn:number;readonly pace?:number}
interface StepPlan {direction:UnitWalkDirection;sideways:UnitWalkDirection;turn:number;delta:PointXZ;steered:boolean;pace:number;prepareTicks:number;swingTicks:number}
interface Swing extends StepPlan {id:string;start:Vec3;end:Vec3;tick:number;safeOffset:PointXZ;supportCount:number}
interface Preparation extends StepPlan {id:string;tick:number}
export interface UnitWalkSnapshot {
 readonly distance:number;readonly translation:PointXZ;readonly turn:number;readonly swing:string|null;readonly steps:number;readonly stopped:boolean;
 readonly targets:readonly {id:string;point:Vec3;moving:boolean}[];
 readonly balanceOffset:PointXZ;readonly stanceMargin:number|null;readonly priorMargin:number|null;readonly reachError:number;
 /** During preparation stanceMargin is projected onto the future support feet. */
 readonly preparing:string|null;readonly preparationTicks:number;
 readonly preparationStartMargin:number|null;readonly liftMargin:number|null;
}
const rotate=(p:PointXZ,yaw:number):PointXZ=>[Math.cos(yaw)*p[0]-Math.sin(yaw)*p[1],Math.sin(yaw)*p[0]+Math.cos(yaw)*p[1]];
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
 private translation:PointXZ=[0,0];
 private turn=0;
 private readonly pivot:PointXZ;
 private safeOffset:PointXZ=[0,0];
 private steps=0;
 private stopped=false;
 private live=new Set<string>();
 private targets=new Map<string,Vec3>();
 private offset:PointXZ=[0,0];
 private stanceMargin:number|null=null;
 private priorMargin:number|null=null;
 private reachError=0;
 constructor(private readonly unit:CompiledUnitAnatomy,private readonly neutral:readonly PhysicsSegmentPose[],private readonly heading:PointXZ=[0,-1],private readonly ground?: (x:number,z:number)=>number,private readonly tempo:UnitWalkTempo={movement:1,turning:1}){
  if(![tempo.movement,tempo.turning].every(v=>Number.isFinite(v)&&v>=.5&&v<=2))throw Error('Invalid walk tempo');
  if(!heading.every(Number.isFinite)||Math.abs(Math.hypot(...heading)-1)>1e-6)throw Error('Invalid walking heading');
  const byId=new Map(neutral.map(p=>[p.id,p])),root=byId.get(unit.transforms.rootId)!;
  this.pivot=[(root.a[0]+root.b[0])/2,(root.a[2]+root.b[2])/2];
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
 /** Transactional walking sample: restore all gait state if the caller's
  * narrow-phase body contact check rejects the candidate. No foot target
  * or root translation is committed on rejection. */
 stepChecked(active:readonly string[],direction:UnitWalkDirection,steering:UnitSteering|undefined,accept:(pose:readonly PhysicsSegmentPose[])=>boolean):readonly PhysicsSegmentPose[]|null{
  return this.checked(()=>this.step(active,direction,steering),accept,!!this.ground);
 }
 /** Retract an interrupted step along its original swing, one sample per
  * tick. The same collision predicate and IK guard apply in reverse. */
 recoverChecked(active:readonly string[],accept:(pose:readonly PhysicsSegmentPose[])=>boolean):readonly PhysicsSegmentPose[]|null{
  return this.checked(()=>{
   const live=new Set(this.unit.limbs.availability(active).filter(l=>l.role==='leg'&&l.support).map(l=>l.id));
   if(!this.swing||!live.has(this.swing.id)||live.size<2)return this.step(active,0);
   const swing=this.swing,feet=this.feet.filter(f=>live.has(f.id)),foot=feet.find(f=>f.id===swing.id)!;
   const increment=1/(swing.swingTicks*swing.supportCount);
   this.live=live;for(const id of this.targets.keys())if(!live.has(id))this.targets.delete(id);
   this.distance-=swing.direction*Math.hypot(...swing.delta)*increment;
   this.translation=[this.translation[0]-swing.delta[0]*increment,this.translation[1]-swing.delta[1]*increment];this.turn-=swing.turn*increment;
   swing.tick=Math.max(0,swing.tick-1);
   this.targets.set(foot.id,this.swingTarget(foot,swing,swing.tick/swing.swingTicks));
   if(swing.tick===0){foot.plant=this.groundFoot(foot,swing.start);this.targets.set(foot.id,foot.plant);this.swing=null;this.liftMargin=null;}
   return this.balancedPose(active,feet);
  },accept);
 }
 private checked(sample:()=>readonly PhysicsSegmentPose[],accept:(pose:readonly PhysicsSegmentPose[])=>boolean,requireReach=true):readonly PhysicsSegmentPose[]|null{
  const state={swing:this.swing?{...this.swing}:null,preparation:this.preparation?{...this.preparation}:null,preparationStartMargin:this.preparationStartMargin,liftMargin:this.liftMargin,distance:this.distance,translation:this.translation,turn:this.turn,safeOffset:this.safeOffset,steps:this.steps,stopped:this.stopped,live:this.live,targets:new Map(this.targets),offset:this.offset,stanceMargin:this.stanceMargin,priorMargin:this.priorMargin,reachError:this.reachError};
  const plants=this.feet.map(f=>f.plant);
  const pose=sample();if((!requireReach||this.reachError<1e-6)&&accept(pose))return pose;
  Object.assign(this,state);this.feet.forEach((f,i)=>{f.plant=plants[i]!;});return null;
 }
 /** A newly settled cone may change ground under a stationary foot.
  * Keep its XZ anchor; update height through the same IK as a step. */
 get sprinting():boolean{return ((this.swing??this.preparation)?.pace??1)>1;}
 needsGroundUpdate():boolean{
  return !!this.ground&&this.feet.some(f=>this.live.has(f.id)&&Math.abs(f.plant[1]-this.groundFoot(f,f.plant)[1])>1e-7);
 }
 private groundFoot(foot:Foot,p:Vec3):Vec3{return this.ground?[p[0],foot.rest[1]+this.ground(p[0],p[2]),p[2]]:p;}
 private swingTarget(foot:Foot,swing:Swing,phase:number):Vec3{
  const t=phase*phase*(3-2*phase),p=mix(swing.start,swing.end,t),y=p[1]+Math.sin(Math.PI*phase)*LIFT;
  return [p[0],this.ground?Math.max(y,this.groundFoot(foot,p)[1]):y,p[2]];
 }
 /** Reconcile capability before every tick; never schedule a severed leg. */
 step(active:readonly string[],direction:UnitWalkDirection=1,steering?:UnitSteering):readonly PhysicsSegmentPose[]{
  const sideways=steering?.sideways??0,turn=steering?.turn??0,pace=steering?.pace??1;
  if(![-1,0,1].includes(direction)||![-1,0,1].includes(sideways)||!Number.isFinite(turn)||Math.abs(turn)>.35||!Number.isFinite(pace)||pace<1||pace>1.6)throw Error('Invalid walking command');
  const moving=direction!==0||sideways!==0||Math.abs(turn)>1e-5;
  const previousLive=this.live;
  this.live=new Set(this.unit.limbs.availability(active).filter(l=>l.role==='leg'&&l.support).map(l=>l.id));
  const changed=previousLive.size!==this.live.size||[...previousLive].some(id=>!this.live.has(id));
  const feet=this.feet.filter(f=>this.live.has(f.id));
  for(const id of this.targets.keys())if(!this.live.has(id))this.targets.delete(id);
  if(this.swing&&!this.live.has(this.swing.id)){this.swing=null;this.liftMargin=null;}
  if(this.ground)for(const f of feet){if(this.swing?.id===f.id)continue;
   const target=this.groundFoot(f,f.plant),dy=Math.max(-.025,Math.min(.025,target[1]-f.plant[1]));
   if(Math.abs(dy)>1e-8){f.plant=[f.plant[0],f.plant[1]+dy,f.plant[2]];this.targets.set(f.id,f.plant);}
  }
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
   if(this.preparation&&(!moving||this.preparation.direction!==direction||this.preparation.sideways!==sideways||Math.sign(this.preparation.turn)!==Math.sign(turn))){this.preparation=null;this.preparationStartMargin=null;this.liftMargin=null;}
   if(!moving)return this.balancedPose(active,feet);
   if(!this.preparation){
    let foot=feet[0]!;
    const h=rotate(this.heading,this.turn),scale=STRIDE/Math.max(1,Math.hypot(direction,sideways)),delta:PointXZ=[(h[0]*direction-h[1]*sideways)*scale,(h[1]*direction+h[0]*sideways)*scale];
    const steered=!!this.ground||!!steering||Math.abs(this.turn)>1e-8;
    const lag=(f:Foot)=>{if(!steered)return -direction*((f.plant[0]-f.rest[0])*this.heading[0]+(f.plant[2]-f.rest[2])*this.heading[1]);const end=this.position(f.rest,0,[0,0],[this.translation[0]+delta[0],this.translation[1]+delta[1]],this.turn+turn);return Math.hypot(end[0]-f.plant[0],end[2]-f.plant[2]);};
    for(const candidate of feet)if(lag(candidate)>lag(foot)+1e-9)foot=candidate;
    const speed=direction||sideways?this.tempo.movement:this.tempo.turning,rate=turn&&(direction||sideways)?Math.min(speed,this.tempo.turning):speed;
    this.preparation={id:foot.id,tick:0,direction,sideways,turn,delta,steered,pace,prepareTicks:Math.max(1,Math.round(PREPARE_TICKS/rate)),swingTicks:Math.max(1,Math.round(SWING_TICKS/(rate*pace)))};
    this.preparationStartMargin=null;this.liftMargin=null;
   }
   const prep=this.preparation;
   if(prep.tick<prep.prepareTicks){
    // All feet stay planted. Shift toward the future stance polygon
    // before lifting the selected foot. No root travel during preparation.
    const result=this.balancedPose(active,feet,prep.id);
    if(prep.tick===0)this.preparationStartMargin=this.priorMargin;
    prep.tick++;
    return result;
   }
   const foot=feet.find(f=>f.id===prep.id)!;
   this.liftMargin=this.stanceMargin;
   const plan=prep.steered?this.planSwing(foot,feet,prep):this.makeSwing(foot,prep,1);
   this.preparation=null;
   if(!plan)return this.balancedPose(active,feet);
   this.swing=plan;this.safeOffset=plan.safeOffset;
  }
  const swing=this.swing,foot=feet.find(f=>f.id===swing.id)!;
  const increment=1/(swing.swingTicks*swing.supportCount);
  this.distance+=swing.direction*Math.hypot(...swing.delta)*increment;
  this.translation=[this.translation[0]+swing.delta[0]*increment,this.translation[1]+swing.delta[1]*increment];this.turn+=swing.turn*increment;
  swing.tick++;
  const phase=swing.tick/swing.swingTicks,p=this.swingTarget(foot,swing,phase);
  this.targets.set(foot.id,p);
  if(swing.tick>=swing.swingTicks){foot.plant=this.groundFoot(foot,swing.end);this.targets.set(foot.id,foot.plant);this.swing=null;this.steps++;}
  return this.balancedPose(active,feet);
 }
 private position(p:Vec3,drop:number,offset:PointXZ,translation=this.translation,turn=this.turn):Vec3{
  if(Math.abs(turn)<1e-12)return [p[0]+translation[0]+offset[0],p[1]-drop,p[2]+translation[1]+offset[1]];
  const r=rotate([p[0]-this.pivot[0],p[2]-this.pivot[1]],turn);return [this.pivot[0]+r[0]+translation[0]+offset[0],p[1]-drop,this.pivot[1]+r[1]+translation[1]+offset[1]];
 }
 private makeSwing(foot:Foot,plan:StepPlan,scale:number):Swing{
  const delta:PointXZ=[plan.delta[0]*scale,plan.delta[1]*scale],turn=plan.turn*scale;
  return {...plan,delta,turn,id:foot.id,start:[...foot.plant],end:this.groundFoot(foot,this.position(foot.rest,0,[0,0],[this.translation[0]+delta[0],this.translation[1]+delta[1]],this.turn+turn)),tick:0,safeOffset:[...this.offset],supportCount:this.live.size};
 }
 /** Preflight the complete swing against a fixed reachable body offset.
  * Shorten a turn or sidestep rather than sliding a planted foot. */
 private planSwing(foot:Foot,feet:readonly Foot[],plan:StepPlan):Swing|null{
  for(const scale of [1,.5,.25,.125]){
   const swing=this.makeSwing(foot,plan,scale);let valid=true;
   for(let i=1;i<=swing.swingTicks;i++){
    const phase=i/swing.swingTicks,p=this.swingTarget(foot,swing,phase),fraction=phase/swing.supportCount;
    const translation:PointXZ=[this.translation[0]+swing.delta[0]*fraction,this.translation[1]+swing.delta[1]*fraction];
    if(!this.fits(swing.safeOffset,feet,translation,this.turn+swing.turn*fraction,foot.id,p)){valid=false;break;}
   }
   if(valid)return swing;
  }
  return null;
 }
 /** Intersect the hip-height intervals of all complete legs. The body
  * rises with the mean support elevation, constrained by real IK reach.
  * This adds no rigid bodies and never scales a bone. */
 private elevation(offset:PointXZ,feet:readonly Foot[],translation=this.translation,turn=this.turn,movingId?:string,movingTarget?:Vec3):number{
  if(!this.ground||!feet.length)return 0;
  let lo=-Infinity,hi=Infinity,total=0;
  for(const f of feet){
   const hip=this.position(f.hip,DROP,offset,translation,turn),target=f.id===movingId&&movingTarget?movingTarget:this.targets.get(f.id)??f.plant;
   const horizontal=(hip[0]-target[0])**2+(hip[2]-target[2])**2,max=f.upper+f.lower,min=Math.hypot(f.upper-f.lower,2*Math.sqrt(f.upper*f.lower)*Math.cos(f.maxFlexion/2));
   const base=target[1]-hip[1];lo=Math.max(lo,base+Math.sqrt(Math.max(0,min*min-horizontal)));hi=Math.min(hi,base+Math.sqrt(Math.max(0,max*max-horizontal)));
   total+=this.ground(target[0],target[2]);
  }
  const desired=total/feet.length;
  return lo<=hi?Math.max(lo,Math.min(hi,desired)):desired;
 }
 private fits(offset:PointXZ,feet:readonly Foot[],translation=this.translation,turn=this.turn,movingId?:string,movingTarget?:Vec3):boolean{
  const elevation=this.elevation(offset,feet,translation,turn,movingId,movingTarget);
  return feet.every(f=>{
   const hip=this.position(f.hip,DROP,offset,translation,turn),target=f.id===movingId&&movingTarget?movingTarget:this.targets.get(f.id)??f.plant;
   const d=Math.hypot(hip[0]-target[0],hip[1]+elevation-target[1],hip[2]-target[2]);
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
  const reference=this.fits(this.safeOffset,feet)?this.safeOffset:zero;
  const base=this.fitOffset(this.offset,reference,feet);
  const eligible=new Set(feet.filter(f=>f.id!==excluded).map(f=>f.chain[2]));
  let result=this.pose(active,base),support=analyzeSupport(result,this.ground??(()=>0),eligible);
  this.priorMargin=support.margin;
  this.offset=base;
  if(support.margin!==null&&support.margin<0){
   const delta=bound(support.correction[0],support.correction[1],SHIFT_PER_TICK);
   const desired=bound(base[0]+delta[0],base[1]+delta[1],MAX_SHIFT);
   const fitted=this.fitOffset(desired,base,feet);
   if(fitted[0]!==base[0]||fitted[1]!==base[1]){
    const candidate=this.pose(active,fitted),next=analyzeSupport(candidate,this.ground??(()=>0),eligible);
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
  const elevation=this.elevation(offset,this.feet.filter(f=>this.live.has(f.id))),position=(v:Vec3):Vec3=>{const p=this.position(v,DROP,offset);return [p[0],p[1]+elevation,p[2]];};
  for(const p of this.neutral)if(ids.has(p.id))out.set(p.id,{...p,a:position(p.a),b:position(p.b)});
  for(const foot of this.feet){
   if(!this.live.has(foot.id))continue;
   const [u,l,f]=foot.chain,upper=out.get(u)!,lower=out.get(l)!,tip=out.get(f)!;
   const target=this.targets.get(foot.id)??foot.plant;
   const h=rotate(this.heading,this.turn),ik=solveLimitedTwoBone(upper.a,target,foot.upper,foot.lower,[h[0],0,h[1]],{min:0,max:foot.maxFlexion});
   out.set(u,{...upper,b:ik.joint});out.set(l,{...lower,a:ik.joint,b:ik.end});out.set(f,{...tip,a:ik.end,b:ik.end});
  }
  return [...out.values()];
 }
 snapshot():UnitWalkSnapshot{
  return {distance:this.distance,translation:[...this.translation],turn:this.turn,swing:this.swing?.id??null,steps:this.steps,stopped:this.stopped,targets:[...this.targets].map(([id,point])=>({id,point:[...point] as Vec3,moving:id===this.swing?.id})),balanceOffset:[...this.offset],stanceMargin:this.stanceMargin,priorMargin:this.priorMargin,reachError:this.reachError,preparing:this.preparation?.id??null,preparationTicks:this.preparation?.tick??0,preparationStartMargin:this.preparationStartMargin,liftMargin:this.liftMargin};
 }
}
