import {solveTwoBone,solveLimitedTwoBone,type FlexionLimits} from './two-bone.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';

/** Rebuild a two-bone support from an actual root and ankle target. The
 * named segments and lengths come from the caller's anatomy; the solver
 * owns the chain geometry, not the walking/attack phase. P4 uses an
 * ankle-to-foot offset, while point-foot articulated rigs use none. */
export function replantSupportChain(upper:PhysicsSegmentPose,lower:PhysicsSegmentPose,foot:PhysicsSegmentPose|undefined,root:Vec3,ankle:Vec3,upperLength:number,lowerLength:number,pole:Vec3,ankleOffset?:Vec3,limits?:FlexionLimits){
 const ik=limits?solveLimitedTwoBone(root,ankle,upperLength,lowerLength,pole,limits):solveTwoBone(root,ankle,upperLength,lowerLength,pole);
 const point:Vec3=ankleOffset?[ik.end[0]-ankleOffset[0],ik.end[1]-ankleOffset[1],ik.end[2]-ankleOffset[2]]:ik.end;
 return {upper:{...upper,a:root,b:ik.joint},lower:{...lower,a:ik.joint,b:ik.end},foot:foot?{...foot,a:point,b:point}:undefined,end:ik.end};
}
/** Vertical part of a reach sphere at a given horizontal squared distance.
 * Callers separately reject an impossible horizontal/vertical interval. */
export function verticalSupportReach(reach:number,horizontalSquared:number):number{
 return Math.sqrt(Math.max(0,reach*reach-horizontalSquared));
}
