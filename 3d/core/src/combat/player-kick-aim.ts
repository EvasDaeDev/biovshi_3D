import {headAimPoint,type HeadFrame} from '../rig/head-frame.js';
import type {Vec3} from '../types.js';

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));

/** Nominal rig units. A steep gaze retains the reachable ray aim; near
 * horizontal, reserve extension for a body-level kick rather than trying
 * to lift the foot to eye height. No target selection or damage here. */
export function manualKickAim(frame:HeadFrame,hip:Vec3,length:number,pitch:number):Vec3{
 const [x,y,z]=headAimPoint(frame,0),[dx,dy,dz]=frame.forward;
 const ax=hip[0]-x,ay=hip[1]-y,az=hip[2]-z;
 const depth=ax*dx+ay*dy+az*dz;
 const lateralSquared=Math.max(0,ax*ax+ay*ay+az*az-depth*depth);
 const span=Math.sqrt(Math.max(0,(length*.96)**2-lateralSquared));
 const ray=headAimPoint(frame,clamp(1.1,Math.max(0,depth-span),Math.max(0,depth+span)));
 // Continuous transition; a deliberately upward view retains the high miss.
 const weight=clamp(Math.min((pitch+.65)/.40,(.35-pitch)/.35),0,1);
 if(weight===0)return ray;
 // The target may be slightly beyond nominal reach: the support solver
 // moves the pelvis during the kick, and the existing IK clamps actual
 // extension. No change to physical bone lengths or capsule sizes.
 const horizontal=length*1.10;
 const aim=headAimPoint(frame,horizontal/Math.max(.2,Math.hypot(dx,dz)));
 const yTarget=Math.min(aim[1],hip[1]+length*.15);
 const maxFlat=Math.sqrt(Math.max(0,(length*1.10)**2-(yTarget-hip[1])**2));
 const ox=aim[0]-hip[0],oz=aim[2]-hip[2];
 const factor=Math.min(1,maxFlat/Math.max(1e-8,Math.hypot(ox,oz)));
 const adjusted:Vec3=[hip[0]+ox*factor,yTarget,hip[2]+oz*factor];
 return [ray[0]+(adjusted[0]-ray[0])*weight,ray[1]+(adjusted[1]-ray[1])*weight,ray[2]+(adjusted[2]-ray[2])*weight];
}
