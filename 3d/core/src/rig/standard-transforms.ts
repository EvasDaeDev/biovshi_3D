import {STANDARD_ANATOMY} from './anatomy.js';
import {TransformGraph,type TransformLink} from './transform-graph.js';
/** Explicit legacy fitting sockets. The old authored pose pivots and
 * thorax/head offsets remain in the existing P4 pose/constraint solvers. */
const link=(id:string,parent:string|null,parentT=1,childT=0):TransformLink=>({id,parent,parentT,childT});
const links:TransformLink[]=[
 link('pelvis',null,0,.5),link('abdomen','pelvis',.5),link('chest','abdomen',1,.5),
 link('neck','chest',.5),link('head','neck')
];
for(const side of ['L','R']){
 const t=side==='L'?0:1;
 links.push(link(side+'.upperLeg','pelvis',t),link(side+'.lowerLeg',side+'.upperLeg'),link(side+'.foot',side+'.lowerLeg'),
  link(side+'.upperArm','chest',t),link(side+'.lowerArm',side+'.upperArm'),link(side+'.hand',side+'.lowerArm'));
}
export const STANDARD_TRANSFORMS=new TransformGraph(STANDARD_ANATOMY,links);
