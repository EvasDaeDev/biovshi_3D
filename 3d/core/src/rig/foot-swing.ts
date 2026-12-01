import type {Vec3} from '../types.js';
import {patientSwingProgress} from './movement-timing.js';
/** Both locomotion paths sample world-space foot anchors with the same
 * interpolation; the accepted P4 authored and legacy curves stay distinct.
 * No ground query for the unconstrained diagnostic flat-floor case. */
export function footSwingPoint(start:Vec3,target:Vec3,phase:number,lift:number,ground:((x:number,z:number)=>number)|undefined,clearance:number,organic=false):Vec3{
 const progress=organic?patientSwingProgress(phase):{travel:phase*phase*(3-2*phase),lift:Math.sin(Math.PI*phase)};
 const t=progress.travel,x=start[0]+(target[0]-start[0])*t,y=start[1]+(target[1]-start[1])*t,z=start[2]+(target[2]-start[2])*t;
 const height=y+progress.lift*lift;
 return [x,ground?Math.max(ground(x,z)+clearance,height):height,z];
}
