import type {AnatomyGraph} from '../rig/anatomy-graph.js';
import type {LimbRoles} from '../rig/limb-roles.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';

/** Socket position along the surviving segment's capsule axis. A later
 * transform/socket contract can extend this to local 3D attachment frames. */
export interface LeakSocket {readonly parent:string;readonly t:number}
export type LeakOverrides=Readonly<Record<string,LeakSocket|null>>;
export class OilRules {
 private readonly sockets=new Map<string,LeakSocket>();
 constructor(graph:AnatomyGraph,private readonly limbs:LimbRoles,overrides:LeakOverrides={}){
  for(const id of Object.keys(overrides))if(!graph.get(id))throw Error('Unknown leak root: '+id);
  for(const part of graph.segments){
   const socket=Object.hasOwn(overrides,part.id)?overrides[part.id]:part.parent===null?null:{parent:part.parent,t:1};
   if(socket===null)continue;
   if(!socket||socket.parent===part.id||!graph.get(socket.parent)||!Number.isFinite(socket.t)||socket.t<0||socket.t>1)
    throw Error('Invalid leak socket: '+part.id);
   this.sockets.set(part.id,Object.freeze({...socket}));
  }
 }
 socket(id:string):LeakSocket|undefined{return this.sockets.get(id);}
 hasWorkingLimb(active:readonly string[]):boolean{return this.limbs.hasWorkingLimb(active);}
}
export function leakPoint(socket:LeakSocket,part:PhysicsSegmentPose):Vec3{
 if(socket.t===0)return part.a;
 if(socket.t===1)return part.b;
 return [part.a[0]+(part.b[0]-part.a[0])*socket.t,part.a[1]+(part.b[1]-part.a[1])*socket.t,part.a[2]+(part.b[2]-part.a[2])*socket.t];
}
