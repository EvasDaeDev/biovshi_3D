import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
import {physicalCapsule} from './shared-anatomy.js';
import {livePrefix,type LimbDefinition} from './limb-roles.js';
import {attachmentPoint} from './transform-graph.js';
import {replantSupportChain,verticalSupportReach} from './support-chain.js';
import type {FlexionLimits} from './two-bone.js';
import {analyzeSupport,rigCenterOfMass,type SupportState} from './support.js';
import {footSwingPoint} from './foot-swing.js';
import {boneFrame} from './bone-frame.js';
import {bindP4Limbs,type P4LimbLayout} from './p4-limb-layout.js';

const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const distance=(a:Vec3,b:Vec3)=>Math.hypot(...sub(a,b));
const horizontal=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
interface Leg {readonly limb:LimbDefinition;readonly ids:readonly [string,string,string];readonly upper:number;readonly lower:number;readonly radius:number;readonly limits?:FlexionLimits;readonly extra:boolean;readonly local:readonly PhysicsSegmentPose[]}
export interface MultiSupportLayout {readonly legs:readonly Leg[];readonly unit:CompiledUnitAnatomy;readonly limbs:P4LimbLayout}
export function compileMultiSupport(unit:CompiledUnitAnatomy):MultiSupportLayout{
 const limbs=bindP4Limbs(unit.limbs,false,true);
 const rest=unit.joints.solve([0,0,0]),byId=new Map(rest.segments.map(p=>[p.id,p]));
 const legs=unit.limbs.limbs.filter(l=>l.role==='leg').map(limb=>{
  if(limb.chain.length!==3||limb.supportMin!==3)throw Error('Expected three-part P4 support chain');
  const ids=limb.chain as readonly [string,string,string],u=unit.anatomy.get(ids[0])!,l=unit.anatomy.get(ids[1])!,f=unit.anatomy.get(ids[2])!,joint=unit.joints.get(ids[1])!;
  if(u.nominalLength<=0||l.nominalLength<=0||f.nominalLength!==0)throw Error('Invalid support geometry');
  const extra=limb.anchor!=='pelvis';
  const limits=extra?{min:Math.max(0,joint.min[0]),max:Math.min(Math.PI,joint.max[0])}:undefined;
  if(limits&&limits.max<limits.min)throw Error('Invalid support flexion');
  const anchor=byId.get(limb.anchor)!,frame=rest.frames.get(limb.anchor)!,center=anchor.a.map((v,i)=>(v+anchor.b[i]!)*.5) as unknown as Vec3;
  const localPoint=(p:Vec3):Vec3=>{const d=sub(p,center);const dot=(v:Vec3)=>d[0]*v[0]+d[1]*v[1]+d[2]*v[2];return [dot(frame.x),dot(frame.y),dot(frame.z)];};
  const local=ids.map(id=>{const p=byId.get(id)!;return {id,a:localPoint(p.a),b:localPoint(p.b),radius:p.radius};});
  return {limb,ids,local,upper:u.nominalLength,lower:l.nominalLength,radius:f.radius,extra,...(limits?{limits}:{})};
 });
 if(legs.length!==4||legs.filter(l=>l.extra).length!==2)throw Error('Expected four-leg P4 topology');
 return {legs,unit,limbs};
}
export function availableSupports(layout:MultiSupportLayout,active:readonly string[],exclude?:string):readonly string[]{
 return layout.legs.filter(l=>l.limb.id!==exclude&&livePrefix(l.limb,active)>=l.limb.supportMin).map(l=>l.limb.id);
}
/** Eligibility only; the live strike preview must still prove contact. */
export function availableLegSources(layout:MultiSupportLayout,active:readonly string[]):readonly {limbId:string;source:string}[]{
 return layout.legs.flatMap(l=>{const n=livePrefix(l.limb,active);return n>=l.limb.attackMin&&availableSupports(layout,active,l.limb.id).length>0?[{limbId:l.limb.id,source:l.ids[n-1]!}]:[];});
}
/** Mount independently authored additional chains on the current spine.
 * Preserve surviving stumps and use the exact same socket as the solver. */
export function mountMultiLegs(pose:readonly PhysicsSegmentPose[],layout:MultiSupportLayout,active:readonly string[],yaw:number):readonly PhysicsSegmentPose[]{
 const byId=new Map(pose.map(p=>[p.id,p])),extra:PhysicsSegmentPose[]=[];
 for(const leg of layout.legs){if(!leg.extra)continue;const parent=byId.get(leg.limb.anchor);if(!parent)continue;
  if(leg.ids.some(id=>byId.has(id)))throw Error('Additional leg already mounted');
  const f=boneFrame(parent.a,parent.b,[-Math.sin(yaw),0,Math.cos(yaw)]);
  const point=([x,y,z]:Vec3):Vec3=>add(f.center,[f.x[0]*x+f.y[0]*y+f.z[0]*z,f.x[1]*x+f.y[1]*y+f.z[1]*z,f.x[2]*x+f.y[2]*y+f.z[2]*z]);
  const n=livePrefix(leg.limb,active);
  for(const p of leg.local.slice(0,n))extra.push({...p,a:point(p.a),b:point(p.b)});
 }
 return [...pose,...extra];
}
export interface SupportTarget {readonly limbId:string;readonly point:Vec3;readonly moving:boolean}
export interface MultiSupportResult {readonly pose:readonly PhysicsSegmentPose[];readonly support:SupportState;readonly reachError:number;readonly planted:readonly string[]}
export interface MultiSupportTrial {readonly accepted:boolean;readonly result:MultiSupportResult}
function socket(leg:Leg,layout:MultiSupportLayout,parts:ReadonlyMap<string,PhysicsSegmentPose>,yaw:number):Vec3|undefined{
 const parent=parts.get(leg.limb.anchor);if(!parent)return undefined;
 // Primary P4 hip sockets follow the existing live pose. Additional legs
 // use their own spine frame, with the same dorsal convention as arms.
 return leg.extra?attachmentPoint(parent,layout.unit.transforms.get(leg.ids[0])!,[-Math.sin(yaw),0,Math.cos(yaw)]):parts.get(leg.ids[0])?.a;
}
const ankleOffset=(leg:Leg,yaw:number):Vec3=>leg.extra?[0,0,0]:[-Math.sin(yaw)*.055,.04,Math.cos(yaw)*.055];
/** Geometry only: no root motion or second combat state. Reuse P4's fixed
 * length support-chain IK. Explicit reach error prevents claiming support
 * at an unreachable target. All lengths are nominal P4 units. */
export function solveMultiSupport(pose:readonly PhysicsSegmentPose[],layout:MultiSupportLayout,active:readonly string[],targets:readonly SupportTarget[],yaw:number,ground:(x:number,z:number)=>number):MultiSupportResult{
 const live=new Set(active),byId=new Map(pose.map(p=>[p.id,p])),targetById=new Map(targets.map(t=>[t.limbId,t]));
 const eligible=layout.legs.filter(l=>livePrefix(l.limb,active)>=l.limb.supportMin&&socket(l,layout,byId,yaw)!==undefined&&targetById.has(l.limb.id));
 if(eligible.some(l=>l.ids.some(id=>!byId.has(id))))throw Error('Support target requires mounted physical chain');
 const stance=eligible.filter(l=>!targetById.get(l.limb.id)!.moving);
 const samples=stance.map(l=>{const point=targetById.get(l.limb.id)!.point;return {id:l.ids[2],a:point,b:point,radius:l.radius};});
 const supportIds=new Set(samples.map(p=>p.id));
 const supportProbe=pose.filter(p=>live.has(p.id)&&!supportIds.has(p.id)).concat(samples);
 const correction=analyzeSupport(supportProbe,ground,supportIds).correction;
 const bound=(x:number,z:number,max:number):readonly [number,number]=>{const n=Math.hypot(x,z),k=n>max?max/n:1;return [x*k,z*k];};
 // The larger multi-leg correction envelope lets the trunk transfer its
 // mass over a surviving pair, including two legs on the same side.
 // Bounds remain finite; the reach/margin test still rejects unsafe travel.
 const slideLimit=.40,tiltLimit=.85;
 let [dx,dz]=bound(correction[0],correction[1],slideLimit),tx=0,tz=0;
 const pelvis=byId.get('pelvis')??byId.get('abdomen');
 const pivot:Vec3=pelvis?[(pelvis.a[0]+pelvis.b[0])*.5,(pelvis.a[1]+pelvis.b[1])*.5,(pelvis.a[2]+pelvis.b[2])*.5]:[0,0,0];
 const build=():MultiSupportResult=>{
  const angle=Math.hypot(tx,tz),ux=angle>1e-9?tx/angle:1,uz=angle>1e-9?tz/angle:0,c=Math.cos(angle),s=Math.sin(angle);
  const rot=(p:Vec3):Vec3=>{
   const x=p[0]-pivot[0],y=p[1]-pivot[1],z=p[2]-pivot[2],h=x*ux+z*uz,delta=h*(c-1)+y*s;
   return [p[0]+ux*delta+dx,pivot[1]+y*c-h*s,p[2]+uz*delta+dz];
  };
  const rotated=new Map(pose.map(p=>[p.id,{...p,a:rot(p.a),b:rot(p.b)}]));
  // Reattach the rigid branches to the rotated parent's anatomical socket.
  // This includes stumps and the currently excluded attacking leg.
  for(const leg of layout.legs){if(!leg.extra)continue;const u=rotated.get(leg.ids[0]),root=socket(leg,layout,rotated,yaw);if(!u||!root)continue;
   const shift=sub(root,u.a);for(const id of leg.ids){const p=rotated.get(id);if(p)rotated.set(id,{...p,a:add(p.a,shift),b:add(p.b,shift)});}
  }
  let lo=-.25,hi=.15;
  // Find the common vertical reach interval for all planted and swinging
  // targets. Report residual error rather than silently stretching bones.
  for(const leg of eligible){
   const root=socket(leg,layout,rotated,yaw)!,ankle=add(targetById.get(leg.limb.id)!.point,ankleOffset(leg,yaw));
   const reach=leg.upper+leg.lower-.002,h2=(root[0]-ankle[0])**2+(root[2]-ankle[2])**2;
   const v=verticalSupportReach(reach,h2);
   hi=Math.min(hi,ankle[1]+v-root[1]);lo=Math.max(lo,ankle[1]-v-root[1]);
  }
  const shift:Vec3=[0,lo<=hi?clamp(0,lo,hi):clamp(hi,-.25,.15),0];
  const moved=new Map([...rotated].map(([id,p])=>[id,{...p,a:add(p.a,shift),b:add(p.b,shift)}]));
  let reachError=0;const planted:string[]=[];
  for(const leg of eligible){
   const [u,l,f]=leg.ids,root=socket(leg,layout,moved,yaw)!,target=targetById.get(leg.limb.id)!,offset=ankleOffset(leg,yaw);
   const upper=moved.get(u)!,lower=moved.get(l)!,foot=moved.get(f)!;
   const result=replantSupportChain(upper,lower,foot,root,add(target.point,offset),leg.upper,leg.lower,[Math.sin(yaw),.02,-Math.cos(yaw)],offset,leg.limits);
   moved.set(u,result.upper);moved.set(l,result.lower);moved.set(f,result.foot!);
   const error=distance(result.foot!.a,target.point);reachError=Math.max(reachError,error);
   if(!target.moving&&error<1e-6&&Math.abs(result.foot!.a[1]-leg.radius-ground(result.foot!.a[0],result.foot!.a[2]))<.025)planted.push(f);
  }
  const result=[...moved.values()].filter(p=>live.has(p.id));
  return {pose:result,reachError,planted,support:analyzeSupport(result,ground,new Set(planted))};
 };
 let result=build();
 // The existing P4 single-support solver uses bounded torso rotation to
 // transfer mass without relocating the foot. Generalize that correction
 // to the actual surviving support hull, then replant every leg by ID.
 for(let i=0;i<12;i++){
  const [x,z]=result.support.correction;if(Math.hypot(x,z)<.005)break;
  const tilt=bound(tx+x/.55,tz+z/.55,tiltLimit);
  const slide=bound(dx+x*.75,dz+z*.75,slideLimit);
  if(Math.hypot(tilt[0]-tx,tilt[1]-tz,slide[0]-dx,slide[1]-dz)<1e-6)break;
  [tx,tz]=tilt;[dx,dz]=slide;
  const candidate=build();
  if(candidate.reachError>Math.max(1e-6,result.reachError)||candidate.planted.length<result.planted.length||(candidate.support.margin??-Infinity)<(result.support.margin??-Infinity))break;
  result=candidate;
 }
 return result;
}
interface FootState {point:Vec3;start:Vec3;target:Vec3;phase:number;moving:boolean}
/** Independent world-space foot anchors. Called once per fixed tick by a
 * PatientGait adapter; sampling does not mutate state. At most one
 * swing with >=2 live supports, never schedule a severed or attacking leg. */
export class MultiFootPlan {
 private readonly feet=new Map<string,FootState>();
 private steps=0;
 get stepCount():number{return this.steps;}
 constructor(private readonly layout:MultiSupportLayout){}
 private ideal(leg:Leg,parts:ReadonlyMap<string,PhysicsSegmentPose>,yaw:number,ground:(x:number,z:number)=>number,offset?:Vec3):Vec3|undefined{
  const root=socket(leg,this.layout,parts,yaw);if(!root)return undefined;
  const raw=parts.get(leg.ids[2])?.a;
  let x=leg.extra?root[0]+Math.cos(yaw)*(leg.limb.id.startsWith('L.')?-.09:.09)-Math.sin(yaw)*.16:raw?.[0]??root[0];
  let z=leg.extra?root[2]+Math.sin(yaw)*(leg.limb.id.startsWith('L.')?-.09:.09)+Math.cos(yaw)*.16:raw?.[2]??root[2];
  if(offset){x+=offset[0];z+=offset[2];}
  return [x,ground(x,z)+leg.radius,z];
 }
 advance(pose:readonly PhysicsSegmentPose[],active:readonly string[],yaw:number,dt:number,ground:(x:number,z:number)=>number,excluded?:string,cadence=1,offsets?:ReadonlyMap<string,Vec3>):readonly SupportTarget[]{
  if(!Number.isFinite(dt)||dt<0||dt>.1)throw Error('Invalid support timestep');
  const byId=new Map(pose.map(p=>[p.id,p])),live=new Set(availableSupports(this.layout,active,excluded)),goals=new Map<string,Vec3>();
  for(const id of this.feet.keys())if(!live.has(id))this.feet.delete(id);
  for(const leg of this.layout.legs){const id=leg.limb.id;if(!live.has(id))continue;const goal=this.ideal(leg,byId,yaw,ground,offsets?.get(id));if(!goal){this.feet.delete(id);continue;}goals.set(id,goal);
   let f=this.feet.get(id);if(!f){f={point:goal,start:goal,target:goal,phase:1,moving:false};this.feet.set(id,f);}
   if(f.moving&&live.size===1){f.point=[f.point[0],ground(f.point[0],f.point[2])+leg.radius,f.point[2]];f.target=f.point;f.start=f.point;f.phase=1;f.moving=false;}
   if(f.moving){f.phase=Math.min(1,f.phase+dt/.18*clamp(cadence,1,1.5));f.point=footSwingPoint(f.start,f.target,f.phase,.075,ground,leg.radius,true);if(f.phase===1)f.moving=false;}
   else f.point=[f.point[0],ground(f.point[0],f.point[2])+leg.radius,f.point[2]];
  }
  if(this.feet.size>=2&&![...this.feet.values()].some(f=>f.moving)){
   const com=rigCenterOfMass(pose,new Set(active));
   const candidates=[...this.feet].filter(([id,f])=>goals.has(id)&&horizontal(f.point,goals.get(id)!)>.12).map(([id,f])=>{
    const other=[...this.feet].filter(([key])=>key!==id).map(([,s])=>s.point);
    const center:Vec3=[other.reduce((n,p)=>n+p[0],0)/other.length,0,other.reduce((n,p)=>n+p[2],0)/other.length];
    return {id,f,score:horizontal(f.point,goals.get(id)!)-(com?horizontal(com,center)*.25:0)};
   }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
   // Evaluate the future stance using the same fixed-length geometry.
   // The caller must wait/transfer weight if no candidate can be lifted.
   const best=candidates.find(({id})=>{const probe=this.snapshot().map(f=>f.limbId===id?{...f,moving:true}:f);const result=solveMultiSupport(pose,this.layout,active,probe,yaw,ground);return result.reachError<1e-6&&result.support.margin!==null&&result.support.margin>=-.01;});
   if(best){best.f.start=best.f.point;best.f.target=goals.get(best.id)!;best.f.phase=0;best.f.moving=true;this.steps++;}
  }
  return this.snapshot();
 }
 /** Transactional geometry probe for the existing navigation/travel path.
  * Rejected travel does not move a planted anchor or advance swing time.
  * Damage remains authoritative: never restore an unavailable foot. */
 tryAdvance(pose:readonly PhysicsSegmentPose[],active:readonly string[],yaw:number,dt:number,ground:(x:number,z:number)=>number,excluded?:string,cadence=1,offsets?:ReadonlyMap<string,Vec3>):MultiSupportTrial{
  const before=new Map([...this.feet].map(([id,f])=>[id,{...f}])),beforeSteps=this.steps;
  const targets=this.advance(pose,active,yaw,dt,ground,excluded,cadence,offsets);
  const result=solveMultiSupport(pose,this.layout,active,targets,yaw,ground);
  const accepted=result.reachError<1e-6&&result.support.margin!==null&&result.support.margin>=-.01;
  if(!accepted){
   this.steps=beforeSteps;
   const live=new Set(availableSupports(this.layout,active,excluded));this.feet.clear();
   for(const [id,f] of before)if(live.has(id))this.feet.set(id,f);
  }
  return {accepted,result};
 }
 /** During an actual HopCycle flight these are landing references, not
  * stance contacts. Follow the accepted horizontal navigation delta and
  * sample the destination ground; never translate planted walking feet. */
 translateLanding(dx:number,dz:number,ground:(x:number,z:number)=>number):void{
  for(const [id,f] of this.feet){
   const leg=this.layout.legs.find(l=>l.limb.id===id)!;
   const x=f.point[0]+dx,z=f.point[2]+dz,p:Vec3=[x,ground(x,z)+leg.radius,z];
   f.point=p;f.start=p;f.target=p;f.phase=1;f.moving=false;
  }
 }
 footStates():readonly {readonly limbId:string;readonly point:Vec3;readonly target:Vec3;readonly moving:boolean}[]{return [...this.feet].map(([limbId,f])=>({limbId,point:[...f.point] as Vec3,target:[...f.target] as Vec3,moving:f.moving}));}
 retain(active:readonly string[]):void{const live=new Set(availableSupports(this.layout,active));for(const id of this.feet.keys())if(!live.has(id))this.feet.delete(id);}
 reset():void{this.feet.clear();}
 snapshot():readonly SupportTarget[]{return [...this.feet].map(([limbId,f])=>({limbId,point:[...f.point] as Vec3,moving:f.moving}));}
}

/** Preliminary multi-leg squat: translate the whole mounted chain before
 * replanting the actual feet. No arm stretching or per-foot teleport. */
export function lowerMultiBody(pose:readonly PhysicsSegmentPose[],amount:number):readonly PhysicsSegmentPose[]{
 const drop=.30*clamp(amount,0,1);if(!drop)return pose;
 const shift:Vec3=[0,-drop,0];
 return pose.map(p=>({...p,a:add(p.a,shift),b:add(p.b,shift)}));
}

/** The original ground blend sees 17 base slots. After mounting the full
 * anatomy, also check the added segments and physical collider envelope.
 * A rigid vertical correction preserves every segment and socket length. */
export function groundMultiBody(pose:readonly PhysicsSegmentPose[],ground:(x:number,z:number)=>number):readonly PhysicsSegmentPose[]{
 let lift=0;
 for(const part of pose)for(const p of [part,physicalCapsule(part)])for(const q of [p.a,p.b,[(p.a[0]+p.b[0])*.5,(p.a[1]+p.b[1])*.5,(p.a[2]+p.b[2])*.5] as Vec3])lift=Math.max(lift,ground(q[0],q[2])+p.radius-q[1]);
 return lift>1e-8?pose.map(p=>({...p,a:add(p.a,[0,lift,0]),b:add(p.b,[0,lift,0])})):pose;
}
