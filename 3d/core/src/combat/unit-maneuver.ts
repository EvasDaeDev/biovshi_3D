import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {UnitWalkDirection,UnitSteering} from '../rig/unit-walk.js';
export const UNIT_MANEUVER=Object.freeze({turnStep:.30,turnThreshold:.16,rootPadding:.06,closingReserve:.36,arenaHalf:3.5,orbitPeriod:240,orbitTicks:36});
export interface UnitManeuverCommand extends UnitSteering {readonly direction:UnitWalkDirection;readonly intent:'hold'|'approach'|'retreat'|'rest'|'turn'|'circle'}
export const angleDelta=(target:number,current:number)=>Math.atan2(Math.sin(target-current),Math.cos(target-current));
/** Conservative horizontal root-capsule envelope. It does not replace
 * physical collision detection for arms, feet, or the dynamic ragdoll. */
export function unitRootClearance(root:PhysicsSegmentPose):number{return root.radius+Math.hypot(root.b[0]-root.a[0],root.b[2]-root.a[2])*.5;}
export function unitManeuverCommand(origin:Vec3,target:Vec3,yaw:number,clearance:number,preferredGap:number,retreatGap:number,resting:boolean,countering:boolean,orbit:boolean,side:Exclude<UnitWalkDirection,0>,arenaHalf:number=UNIT_MANEUVER.arenaHalf):UnitManeuverCommand{
 const dx=target[0]-origin[0],dz=target[2]-origin[2],gap=Math.hypot(dx,dz),desired=gap>1e-8?Math.atan2(dx,-dz):yaw,error=angleDelta(desired,yaw);
 const hold:UnitManeuverCommand={direction:0,sideways:0,turn:0,intent:resting&&!countering?'rest':'hold'};
 if(Math.abs(error)>UNIT_MANEUVER.turnThreshold)return {...hold,turn:Math.max(-UNIT_MANEUVER.turnStep,Math.min(UNIT_MANEUVER.turnStep,error)),intent:'turn'};
 const safeGap=Math.max(preferredGap,clearance+UNIT_MANEUVER.closingReserve),safeRetreat=Math.max(retreatGap,clearance);
 let command=hold;
 if(resting&&!countering&&gap<safeRetreat)command={...hold,direction:-1,intent:'retreat'};
 else if((!resting||countering)&&gap>safeGap+.10)command={...hold,direction:1,intent:'approach'};
 else if(!resting&&!countering&&orbit&&gap>=clearance+.12)command={...hold,sideways:side,intent:'circle'};
 const h=[Math.sin(yaw),-Math.cos(yaw)],x=(h[0]!*command.direction-h[1]!*command.sideways)*.30,z=(h[1]!*command.direction+h[0]!*command.sideways)*.30;
 if(Math.max(Math.abs(origin[0]+x),Math.abs(origin[2]+z))>arenaHalf)return hold;
 if(command.direction===1&&Math.hypot(dx-x,dz-z)<clearance+UNIT_MANEUVER.closingReserve*.5)return hold;
 return command;
}
