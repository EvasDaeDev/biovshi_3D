import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {Punch,StrikePhase} from './strike.js';
import {solveMultiSupport,type MultiSupportLayout} from '../rig/multi-support.js';
import {replantSupportChain} from '../rig/support-chain.js';
import {attachmentPoint} from '../rig/transform-graph.js';
import {strikeBearing} from './strike-sector.js';
import {lowTargetAmount,strikeTrajectory} from './strike-trajectory.js';
import {analyzeSupport} from '../rig/support.js';
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:Vec3,n:number):Vec3=>[a[0]*n,a[1]*n,a[2]*n];
const mix=(a:Vec3,b:Vec3,n:number):Vec3=>add(a,mul(sub(b,a),n));
const length=(p:PhysicsSegmentPose)=>Math.hypot(...sub(p.b,p.a));
const chosen=(p:Punch,layout:MultiSupportLayout)=>p.kind==='leg'?p.leg??layout.limbs[p.side].leg:p.secondary?.kind==='leg'?p.secondary.leg??layout.limbs[p.secondary.side].leg:undefined;
/** Same kick trajectory, actual independent socket and resource lengths. */
export function multiKickPose(pose:readonly PhysicsSegmentPose[],p:Punch,phase:StrikePhase,t:number,layout:MultiSupportLayout,ground:(x:number,z:number)=>number,weight:number):readonly PhysicsSegmentPose[]{
 const limb=chosen(p,layout),leg=layout.legs.find(l=>l.limb.id===limb?.id);if(!leg)return pose;
 const [u,l,f]=leg.ids,upper=pose.find(v=>v.id===u),lower=pose.find(v=>v.id===l),foot=lower?pose.find(v=>v.id===f):undefined;
 if(!upper)return pose;
 const source=foot??lower??upper,base=foot?.a??source.b,low=lowTargetAmount(p.aim,ground),yaw=p.yaw+strikeBearing(pose,p.aim,p.yaw);
 const back:Vec3=[upper.a[0]-Math.sin(yaw)*.14,Math.max(base[1]+.23,upper.a[1]-.48)+.08*low,upper.a[2]+Math.cos(yaw)*.14];
 const aim:Vec3=[p.aim[0],Math.max(ground(p.aim[0],p.aim[2])+source.radius,p.aim[1]),p.aim[2]];
 const target=mix(base,strikeTrajectory(base,back,aim,phase,t,low,'leg',yaw,p.side),weight);
 if(!lower){const d=sub(target,upper.a),n=Math.hypot(...d);return n<1e-8?pose:pose.map(v=>v.id===u?{...upper,b:add(upper.a,mul(d,length(upper)/n))}:v);}
 const offset=foot?sub(lower.b,foot.a):[0,0,0] as Vec3;
 const result=replantSupportChain(upper,lower,foot,upper.a,add(target,offset),length(upper),length(lower),[Math.sin(yaw),.02,-Math.cos(yaw)],offset,leg.limits);
 return pose.map(v=>v.id===u?result.upper:v.id===l?result.lower:result.foot&&v.id===f?result.foot:v);
}
/** Keep the original non-attacking ground anchors. Reconnect branches to
 * their actual sockets before common support IK; never re-fit after IK. */
export function supportMultiStrike(base:readonly PhysicsSegmentPose[],posed:readonly PhysicsSegmentPose[],p:Punch,layout:MultiSupportLayout,ground:(x:number,z:number)=>number):readonly PhysicsSegmentPose[]{
 if(base===posed)return base;
 const byId=new Map(posed.map(v=>[v.id,v])),original=new Map(base.map(v=>[v.id,v])),excluded=chosen(p,layout)?.id;
 for(const leg of layout.legs){
  const upper=byId.get(leg.ids[0]),parent=byId.get(leg.limb.anchor);if(!upper||!parent)continue;
  const root=leg.extra?attachmentPoint(parent,layout.unit.transforms.get(upper.id)!,[-Math.sin(p.yaw),0,Math.cos(p.yaw)]):leg.limb.id.startsWith('L.')?parent.a:parent.b;
  const shift=sub(root,upper.a);
  for(const id of leg.ids){const part=byId.get(id);if(part)byId.set(id,{...part,a:add(part.a,shift),b:add(part.b,shift)});}
 }
 const targets=layout.legs.flatMap(leg=>{const foot=original.get(leg.ids[2]);return foot&&leg.limb.id!==excluded?[{limbId:leg.limb.id,point:foot.a,moving:Math.abs(foot.a[1]-foot.radius-ground(foot.a[0],foot.a[2]))>=.025}]:[];});
 if(!targets.some(t=>!t.moving))return Array.from(byId.values());
 return solveMultiSupport(Array.from(byId.values()),layout,base.map(v=>v.id),targets,p.yaw,ground).pose;
}
export function multiStrikeSupported(pose:readonly PhysicsSegmentPose[],p:Punch,layout:MultiSupportLayout,ground:(x:number,z:number)=>number):boolean{
 const excluded=chosen(p,layout)?.id;
 const feet=new Set(layout.legs.filter(l=>{if(l.limb.id===excluded||!l.ids.every(id=>pose.some(v=>v.id===id)))return false;const foot=pose.find(v=>v.id===l.ids[2])!;return Math.abs(foot.a[1]-foot.radius-ground(foot.a[0],foot.a[2]))<.025;}).map(l=>l.ids[2]));
 const state=analyzeSupport(pose,ground,feet);
 return feet.size>=2&&state.contacts.length>=2&&state.margin!==null&&state.margin>=-.01;
}
