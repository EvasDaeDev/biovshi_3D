import {plantPunchDrive} from './punch-drive.js';
import {strikeBearing} from './strike-sector.js';
import {counterArms} from '../animation/body-compensation.js';
import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {Punch} from './strike.js';
import type {AuthoredMotion} from '../rig/authored-motion.js';
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mid=(p:PhysicsSegmentPose):Vec3=>[(p.a[0]+p.b[0])*.5,(p.a[1]+p.b[1])*.5,(p.a[2]+p.b[2])*.5];
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const yaw=(v:Vec3,a:number):Vec3=>[v[0]*Math.cos(a)+v[2]*Math.sin(a),v[1],-v[0]*Math.sin(a)+v[2]*Math.cos(a)];
const pitch=(v:Vec3,a:number):Vec3=>[v[0],v[1]*Math.cos(a)-v[2]*Math.sin(a),v[1]*Math.sin(a)+v[2]*Math.cos(a)];
/** Coherent torso turn. The abdomen starts at its original attachment;
 * the chest and all upper descendants follow the same rigid transform.
 * Kick pelvis is reconnected to the legs by the shared support IK. */
export function coordinatedStrikeBody(pose:readonly PhysicsSegmentPose[],p:Punch,amount:number,motion:AuthoredMotion,drive=0):readonly PhysicsSegmentPose[]{
 if(amount===0&&drive===0)return pose;
 const kind=p.kind??'arm',side=p.side==='L'?-1:1;
 const planted=kind==='arm'&&!p.secondary&&!p.pounce&&!p.crouch;
 if(planted)pose=plantPunchDrive(pose,p.yaw,side*drive*.23,drive);
 const hip=pose.find(v=>v.id==='pelvis'),abdomen=pose.find(v=>v.id==='abdomen'),chest=pose.find(v=>v.id==='chest');
 if(!hip||!abdomen||!chest)return pose;
 const slot=kind==='leg'?'kick':kind==='head'?'headbutt':'punch';
 const reference=motion[slot]?.get(kind==='leg'?'pelvis':'chest');
 const axis=reference?sub(reference.b,reference.a):[1,0,0];
 const authoredTurn=Math.abs(Math.atan2(axis[2]!,axis[0]!));
 const directional=kind==='head'?0:strikeBearing(pose,p.aim,p.yaw)*.18*amount;
 // A single punch leads with its striking shoulder. Keep the shared
 // torso more neutral when two arms strike in different directions.
 const amplitude=kind==='arm'&&!p.secondary?Math.min(.95,.62+authoredTurn*.40):Math.min(.65,.32+authoredTurn*.35);
 const singleTurn=side*amount*amplitude-directional;
 const otherTurn=p.secondary? (p.secondary.side==='L'?-1:1)*amount*.32-strikeBearing(pose,p.secondary.aim,p.yaw)*.18*amount:singleTurn;
 const turn=p.secondary&&kind==='arm'?(singleTurn+otherTurn)*.5:singleTurn;
 const pivot=kind==='leg'?mid(hip):abdomen.a;
 const shoulder=pose.find(v=>v.id===p.side+'.upperArm')?.a??mid(chest);
 // Low arm attacks bend toward a real target; no scaling of reach.
 const low=kind==='arm'?clamp((shoulder[1]-p.aim[1]-.35)*.55,0,.48):0;
 // Real shoulder advancement for a punch; counter-lean against the
 // extended kicking leg. No change to bone lengths or damage reach.
 const stump=kind==='arm'&&!pose.some(v=>v.id===p.side+'.hand');
 const armBend=-((planted?.30:.22)+low)*(stump?(pose.some(v=>v.id===p.side+'.lowerArm')?.72:.50):1);
 const edit=motion.torso?.[slot];
 // Additional forward articulation for the scaled boss's low single
 // arm/head strikes, using the existing torso transform and source IK.
 // Preserve the approved sweep, kick, pounce and dual-channel trajectories.
 const leanOrigin=kind==='head'?pose.find(v=>v.id==='neck')?.a??shoulder:shoulder;
 const supported=motion.bossForwardLean&&kind!=='leg'&&!p.sweep&&!p.secondary&&!p.pounce&&!p.crouch&&!p.airborne&&!p.quickWindup&&['L','R'].every(side=>pose.some(v=>v.id===side+'.foot'));
 const extraLean=supported?Math.max(0,amount)*clamp((leanOrigin[1]-p.aim[1]-.25)*1.2,0,1)*(kind==='head'?Math.PI/9:Math.PI/15):0;
 const bend=amount*(kind==='head'?-.26:kind==='arm'?armBend:.20)-Math.max(0,amount)*(edit?.spine??0)-extraLean;
 const baseYaw=kind==='leg'?turn:kind==='head'?side*amount*.08:turn*(planted?.34:.45);
 const body=(point:Vec3):Vec3=>{
  const local=yaw(sub(point,pivot),p.yaw);
  return add(pivot,yaw(yaw(pitch(local,bend),-p.yaw),baseYaw));
 };
 // Continue the curvature in the same direction, rather than undoing
 // lumbar pitch. Thorax adds a smaller local bend on top of the lower
 // spine angle. Rotate around the actual upper abdomen attachment.
 const spine=motion.spine,tip=spine?pose.find(v=>v.id===spine.segmentIds[spine.segmentIds.length-1])??abdomen:abdomen;
 const localYaw=p.yaw-baseYaw;
 let flexedBody=body;
 const flexedParts=new Map<string,PhysicsSegmentPose>();
 if(spine){
  const bendOrigin=kind==='head'?pose.find(v=>v.id==='head')?.a??leanOrigin:shoulder;
  const flex=supported?clamp(Math.max(0,amount)*clamp((bendOrigin[1]-p.aim[1]-.1)*1.2,0,1),0,1):0;
  for(const id of spine.segmentIds){
   const part=pose.find(v=>v.id===id);if(!part)continue;
   const prev=flexedBody,at=prev(part.a),joint=spine.unit.joints.get(id)!,angle=joint.min[0]*flex;
   if(angle!==0)flexedBody=(point:Vec3):Vec3=>add(at,yaw(pitch(yaw(sub(prev(point),at),localYaw),angle),-localYaw));
   flexedParts.set(id,{...part,a:at,b:flexedBody(part.b)});
  }
 }
 const upperPivot=flexedBody(tip.b);
 const thorax=(point:Vec3):Vec3=>add(upperPivot,yaw(pitch(yaw(sub(flexedBody(point),upperPivot),localYaw),bend*.22-Math.max(0,amount)*((edit?.thorax??0)-(edit?.spine??0))),-localYaw));
 const chestCenter=thorax(mid(chest));
 const upper=(point:Vec3):Vec3=>add(chestCenter,yaw(sub(thorax(point),chestCenter),kind==='leg'?-turn*.55:kind==='arm'?turn*(planted?.42:.55):0));
 const moved=pose.map(v=>{
  if(kind==='leg'&&v.id==='pelvis')return {...v,a:body(v.a),b:body(v.b)};
  const extensionPart=flexedParts.get(v.id);if(extensionPart)return extensionPart;
  if(v.id==='abdomen')return {...v,a:body(v.a),b:body(v.b)};
  if(v.id==='chest'||v.id==='neck'||v.id==='head'||/Arm$|hand$/.test(v.id))return {...v,a:upper(v.a),b:upper(v.b)};
  return v;
 });
 return p.secondary?moved:counterArms(moved,kind,p.side,p.yaw,amount,planted);
}
