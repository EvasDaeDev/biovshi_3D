/** Lab Next anatomy and nominal capsule dimensions (metres).
 * Parent here means severing dependency, not transform hierarchy.
 */
import {AnatomyGraph,type AnatomySegment} from './anatomy-graph.js';
export type LabSegment=AnatomySegment;
const segment=(id:string,parent:string|null,radius:number,nominalLength:number,protectedSegment=false):LabSegment=>Object.freeze({id,parent,radius,nominalLength,protected:protectedSegment});
export const LAB_SEGMENTS:readonly LabSegment[]=Object.freeze([
  segment('pelvis',null,.135,.34,true),segment('abdomen','pelvis',.135,.31,true),segment('chest','abdomen',.16,.68,true),segment('neck','chest',.082,.23),segment('head','neck',.19,0),
  ...['L','R'].flatMap(s=>[
    segment(s+'.upperLeg','pelvis',.124,.49),segment(s+'.lowerLeg',s+'.upperLeg',.103,.50),segment(s+'.foot',s+'.lowerLeg',.13,0),
    segment(s+'.upperArm','chest',.100,.36),segment(s+'.lowerArm',s+'.upperArm',.083,.32),segment(s+'.hand',s+'.lowerArm',.083,0)
  ])
]);
export const STANDARD_ANATOMY=new AnatomyGraph(LAB_SEGMENTS);
export function severingChain(id:string):readonly string[]{
  return [...STANDARD_ANATOMY.severingChain(id)];
}

export const TORSO_SEGMENT_IDS = ['pelvis','abdomen','chest'] as const;
export function isProtectedSegment(id:string):boolean{return id==='torso'||STANDARD_ANATOMY.isProtected(id);}
/** Accept old Lab config IDs, emit only v2 segment IDs. */
export function expandLegacyTorso(ids:readonly string[]):string[]{return [...new Set(ids.flatMap(id=>id==='torso'?[...TORSO_SEGMENT_IDS]:[id]))];}
