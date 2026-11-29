import type {AnatomyGraph} from './anatomy-graph.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import {boneFrame} from './bone-frame.js';

/** Transform topology is independent of severing topology. Socket parameters
 * locate a point along the capsule axis; local offset is in bone-frame metres.
 * The child anchor locates the pivot along its own capsule axis. */
export interface TransformLink {
 readonly id:string;
 readonly parent:string|null;
 readonly parentT:number;
 readonly childT:number;
 readonly offset?:Vec3;
}
export class TransformGraph {
 readonly links:readonly TransformLink[];
 readonly order:readonly string[];
 readonly rootId:string;
 private readonly byId=new Map<string,TransformLink>();
 constructor(anatomy:AnatomyGraph,links:readonly TransformLink[]){
  if(!Array.isArray(links)||links.length!==anatomy.segments.length)throw Error('Incomplete transform graph');
  const roots:string[]=[];
  for(const raw of links){
   if(!raw||!anatomy.get(raw.id)||this.byId.has(raw.id))throw Error('Unknown or duplicate transform ID');
   if(raw.parent!==null&&!anatomy.get(raw.parent))throw Error('Unknown transform parent: '+raw.id);
   if(![raw.parentT,raw.childT].every(t=>Number.isFinite(t)&&t>=0&&t<=1))throw Error('Invalid attachment parameter: '+raw.id);
   if(raw.offset!==undefined&&(!Array.isArray(raw.offset)||raw.offset.length!==3||!raw.offset.every(Number.isFinite)))throw Error('Invalid attachment offset: '+raw.id);
   const link:TransformLink=Object.freeze({...raw,...(raw.offset?{offset:Object.freeze([...raw.offset]) as Vec3}:{})});
   this.byId.set(raw.id,link);
   if(raw.parent===null)roots.push(raw.id);
  }
  if(roots.length!==1)throw Error('Transform graph must have exactly one root');
  this.rootId=roots[0]!;
  this.links=Object.freeze([...this.byId.values()]);
  // Preserve the supplied relative ordering when dependencies allow it.
  const order:string[]=[],placed=new Set<string>();
  while(order.length<this.links.length){
   const before=order.length;
   for(const link of this.links){
    if(placed.has(link.id)||link.parent!==null&&!placed.has(link.parent))continue;
    order.push(link.id);placed.add(link.id);
   }
   if(order.length===before)throw Error('Transform graph contains a cycle');
  }
  this.order=Object.freeze(order);
 }
 get(id:string):TransformLink|undefined{return this.byId.get(id);}
}
const axisPoint=(p:PhysicsSegmentPose,t:number):Vec3=>{
 if(t===0)return p.a;
 if(t===1)return p.b;
 // Keep the exact P4 midpoint arithmetic for the standard girdles.
 if(t===.5)return [(p.a[0]+p.b[0])*.5,(p.a[1]+p.b[1])*.5,(p.a[2]+p.b[2])*.5];
 return [p.a[0]+(p.b[0]-p.a[0])*t,p.a[1]+(p.b[1]-p.a[1])*t,p.a[2]+(p.b[2]-p.a[2])*t];
};
export function attachmentPoint(parent:PhysicsSegmentPose,link:TransformLink,forward?:Vec3):Vec3{
 if(link.parent!==parent.id)throw Error('Attachment parent mismatch: '+link.id);
 const point=axisPoint(parent,link.parentT),offset=link.offset;
 if(!offset||!offset.some(Boolean))return point;
 const frame=boneFrame(parent.a,parent.b,forward);
 const [x,y,z]=offset;
 return [point[0]+x*frame.x[0]+y*frame.y[0]+z*frame.z[0],point[1]+x*frame.x[1]+y*frame.y[1]+z*frame.z[1],point[2]+x*frame.x[2]+y*frame.y[2]+z*frame.z[2]];
}
/** Assemble a complete neutral/directed pose without assuming limb names.
 * Directions and lengths are supplied by the caller; this is not IK or a
 * joint-angle solver. A partial pose must be assembled before sever filtering. */
export function assembleAttachedPose(graph:TransformGraph,pose:readonly PhysicsSegmentPose[],forward?:Vec3):readonly PhysicsSegmentPose[]{
 if(pose.length!==graph.links.length)throw Error('Incomplete transform pose');
 const raw=new Map<string,PhysicsSegmentPose>();
 for(const part of pose){
  if(!graph.get(part.id)||raw.has(part.id)||part.a.length!==3||part.b.length!==3||
   ![...part.a,...part.b,part.radius].every(Number.isFinite)||part.radius<=0)throw Error('Invalid transform pose segment: '+part.id);
  raw.set(part.id,part);
 }
 const placed=new Map<string,PhysicsSegmentPose>();
 for(const id of graph.order){
  const link=graph.get(id)!,part=raw.get(id)!;
  if(link.parent===null){placed.set(id,part);continue;}
  const parent=placed.get(link.parent)!,target=attachmentPoint(parent,link,forward),anchor=axisPoint(part,link.childT);
  const delta:Vec3=[target[0]-anchor[0],target[1]-anchor[1],target[2]-anchor[2]];
  const move=(point:Vec3):Vec3=>[point[0]+delta[0],point[1]+delta[1],point[2]+delta[2]];
  placed.set(id,{...part,a:move(part.a),b:move(part.b)});
 }
 return [...placed.values()];
}
