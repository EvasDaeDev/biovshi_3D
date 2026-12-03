import type {PhysicsSegmentPose} from '../types.js';
import type {AuthoredMotion} from '../rig/authored-motion.js';
import {closestAim} from './punch-choice.js';
import {compatibleChannels,punchPose,usableStrike,type Punch,type StrikeChannel} from './strike.js';
import {reserveTarget} from './reach-reserve.js';
import {firstStrikeContact} from './swept-contact.js';
import {STANDARD_P4_LIMBS,armChoices,legChoices} from '../rig/p4-limb-layout.js';
import {multiStrikeSupported} from './multi-leg-strike.js';
import {strikeBearing,SIDE_STRIKE_LIMIT} from './strike-sector.js';
/** Bounded shared-pose preview. No independent torso simulations or
 * guaranteed damage: both channels must intersect their own target. */
export function chooseSecondChannel(pose:readonly PhysicsSegmentPose[],ids:readonly string[],primary:Punch,victim:readonly PhysicsSegmentPose[],eligible:(id:string)=>boolean,otherId:number,other:readonly PhysicsSegmentPose[],otherEligible:(id:string)=>boolean,motion:AuthoredMotion,ground:(x:number,z:number)=>number,reserve=false):StrikeChannel|null{
 if(primary.prone||primary.kind==='head'||primary.targetId===otherId)return null;
 const primaryRange=reserve?reserveTarget(pose,victim):victim;
 const secondaryRange=reserve?reserveTarget(pose,other):other;
 const candidates:{channel:StrikeChannel;distance:number}[]=[];
 const layout=motion.armMounts?.layout??motion.multiSupport?.limbs??STANDARD_P4_LIMBS;
 const extended=!!(motion.armMounts||motion.multiSupport);
 for(const side of ['L','R'] as const)for(const limb of [...armChoices(layout,side),...(motion.multiSupport&&(primary.kind??'arm')==='arm'?legChoices(layout,side):[])]){
  const kind=limb.role,extra=limb!==layout[side][kind],limbId=extra?limb.id:undefined;
  if(!usableStrike(ids,kind,side,layout,limbId))continue;
  const origin=pose.find(p=>p.id===limb.chain[0])?.a;if(!origin)continue;
  const reach=extended?limb.chain.slice(0,2).reduce((n,id)=>{const p=pose.find(v=>v.id===id);return n+(p?Math.hypot(...p.a.map((v,i)=>v-p.b[i]!)):0);},0):.68;
  const tipRadius=extended?pose.find(p=>p.id===limb.chain.at(-1))?.radius??.083:.083;
  for(const part of other){
   if(!otherEligible(part.id))continue;
   const aim=closestAim(origin,part),distance=Math.hypot(...aim.map((v,i)=>v-origin[i]!));
   const bearing=Math.abs(strikeBearing(pose,aim,primary.yaw)),rear=kind==='leg';
   if(distance>reach+part.radius+tipRadius+.26||(rear?bearing<=SIDE_STRIKE_LIMIT:bearing>SIDE_STRIKE_LIMIT))continue;
   const channel:StrikeChannel={side,kind,targetId:otherId,aim,targetSegment:part.id,...(kind==='arm'&&extra?{arm:limb}:{}),...(rear?{leg:limb,rear:true}:{})};
   if(compatibleChannels(primary,channel))candidates.push({channel,distance});
  }
 }
 candidates.sort((a,b)=>a.distance-b.distance);
 for(const {channel} of candidates.slice(0,6)){
  const dual={...primary,secondary:channel};let a=false,b=false,before=punchPose(pose,dual,19,ground,motion);
  for(const tick of [23,27,31]){
   const after=punchPose(pose,dual,tick,ground,motion);
   if(motion.multiSupport&&!multiStrikeSupported(after,dual,motion.multiSupport,ground)){before=after;continue;}
   if(!a){
    const kind=primary.kind??'arm',limbId=(primary.arm??primary.leg)?.id;
    const id=firstStrikeContact(before,after,primaryRange,primaryRange,primary.side,kind,layout,limbId);
    const actual=id&&reserve?firstStrikeContact(before,after,victim,victim,primary.side,kind,layout,limbId):id;
    a=actual!==null&&eligible(actual);
   }
   if(!b){
    const limbId=(channel.arm??channel.leg)?.id;
    const id=firstStrikeContact(before,after,secondaryRange,secondaryRange,channel.side,channel.kind,layout,limbId);
    const actual=id&&reserve?firstStrikeContact(before,after,other,other,channel.side,channel.kind,layout,limbId):id;
    b=actual!==null&&otherEligible(actual);
   }
   if(a&&b)return channel;
   before=after;
  }
 }
 return null;
}
