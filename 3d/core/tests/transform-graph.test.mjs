import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyGraph,TransformGraph,attachmentPoint,assembleAttachedPose,STANDARD_TRANSFORMS} from '../dist/index.js';
import {LAB_SEGMENTS} from '../dist/rig/anatomy.js';
const part=(id,parent)=>({id,parent,radius:.1,nominalLength:1,protected:false});
const link=(id,parent,parentT=1,childT=0)=>({id,parent,parentT,childT});
const graph=new AnatomyGraph([part('core',null),part('spine','core'),part('upper','spine'),part('fore','upper'),part('extra','spine')]);
const links=[link('fore','upper'),link('extra','core',.25,.5),link('upper','spine',.5),link('spine','core'),link('core',null)];
const pose=(id,a,b)=>({id,a,b,radius:.1});

test('standard transform parent and every fitting socket preserve P4',()=>{
 assert.deepEqual(STANDARD_TRANSFORMS.order,LAB_SEGMENTS.map(p=>p.id));
 for(const part of LAB_SEGMENTS){
  const rule=STANDARD_TRANSFORMS.get(part.id);
  assert.equal(rule.parent,part.parent);
  const t=part.id==='abdomen'||part.id==='neck'?.5:/\.upper(Arm|Leg)$/.test(part.id)?(part.id.startsWith('L.')?0:1):part.parent===null?0:1;
  assert.equal(rule.parentT,t);
  assert.equal(rule.childT,part.id==='chest'||part.id==='pelvis'?.5:0);
  if(part.parent!==null){
   const parent=pose(part.parent,[1,2,3],[5,6,7]);
   const expected=t===0?parent.a:t===1?parent.b:[3,4,5];
   assert.deepEqual(attachmentPoint(parent,rule),expected);
  }
 }
});
test('arbitrary attachment order and distinct severing and transform parents',()=>{
 const transforms=new TransformGraph(graph,links);
 assert.equal(transforms.rootId,'core');
 assert.equal(transforms.get('extra').parent,'core');
 assert.equal(graph.get('extra').parent,'spine');
 assert.ok(transforms.order.indexOf('core')<transforms.order.indexOf('spine'));
 assert.ok(transforms.order.indexOf('upper')<transforms.order.indexOf('fore'));
 const raw=[pose('fore',[8,0,0],[10,0,0]),pose('extra',[10,0,0],[12,0,0]),pose('upper',[4,0,0],[6,0,0]),pose('spine',[2,0,0],[2,2,0]),pose('core',[0,0,0],[0,4,0])];
 const result=new Map(assembleAttachedPose(transforms,raw).map(p=>[p.id,p]));
 assert.deepEqual(result.get('spine').a,[0,4,0]);
 assert.deepEqual(result.get('upper').a,[0,5,0]);
 assert.deepEqual(result.get('fore').a,[2,5,0]);
 assert.deepEqual(result.get('extra').a,[-1,1,0]);
 assert.deepEqual(result.get('extra').b,[1,1,0]);
 assert.deepEqual(raw[1].a,[10,0,0]);
 assert.throws(()=>assembleAttachedPose(transforms,raw.slice(1)),/Incomplete/);
});
test('local offset follows a rotating parent and is copied on compile',()=>{
 const offset=[0,0,1],custom=links.map(l=>l.id==='extra'?{...l,offset}:l);
 const transforms=new TransformGraph(graph,custom),rule=transforms.get('extra');
 offset[2]=9;
 assert.deepEqual(rule.offset,[0,0,1]);assert.ok(Object.isFrozen(rule.offset));
 assert.deepEqual(attachmentPoint(pose('core',[0,0,0],[0,4,0]),rule),[0,1,-1]);
 assert.deepEqual(attachmentPoint(pose('core',[0,0,0],[4,0,0]),rule),[1,0,-1]);
 assert.throws(()=>attachmentPoint(pose('spine',[0,0,0],[0,4,0]),rule),/mismatch/);
});
test('invalid transform topology and socket parameters are rejected',()=>{
 const change=(id,patch)=>links.map(l=>l.id===id?{...l,...patch}:l);
 assert.throws(()=>new TransformGraph(graph,links.slice(1)),/Incomplete/);
 assert.throws(()=>new TransformGraph(graph,change('fore',{id:'extra'})),/duplicate/);
 assert.throws(()=>new TransformGraph(graph,change('fore',{parent:'missing'})),/parent/);
 assert.throws(()=>new TransformGraph(graph,change('fore',{parent:null})),/one root/);
 assert.throws(()=>new TransformGraph(graph,change('spine',{parent:'upper'})),/cycle/);
 assert.throws(()=>new TransformGraph(graph,change('extra',{childT:1.1})),/parameter/);
 assert.throws(()=>new TransformGraph(graph,change('extra',{offset:[0,Infinity,0]})),/offset/);
});
