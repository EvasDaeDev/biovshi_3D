import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyGraph} from '../dist/rig/anatomy-graph.js';
import {LAB_SEGMENTS,STANDARD_ANATOMY,severingChain,isProtectedSegment} from '../dist/rig/anatomy.js';

const segment=(id,parent,extra={})=>({id,parent,radius:.1,nominalLength:.3,protected:false,...extra});
test('standard anatomy graph is exactly compatible with P4 severing order',()=>{
 assert.equal(STANDARD_ANATOMY.rootId,'pelvis');
 assert.equal(STANDARD_ANATOMY.segments.length,17);
 for(const part of LAB_SEGMENTS){
  const legacy=part.protected?[]:[part.id];
  for(let i=0;i<legacy.length;i++)for(const s of LAB_SEGMENTS)if(s.parent===legacy[i])legacy.push(s.id);
  assert.deepEqual(severingChain(part.id),legacy);
  assert.equal(isProtectedSegment(part.id),part.protected);
 }
 assert.equal(isProtectedSegment('torso'),true);
 assert.deepEqual(severingChain('unknown'),[]);
});
test('extra limbs and arbitrary IDs do not require hardcoded side names',()=>{
 const source=[segment('core',null,{protected:true}),segment('joint.tail','core'),segment('tail.tip','joint.tail'),
  segment('extra-arm','core'),segment('extra-hand','extra-arm'),segment('extra-digit','extra-hand',{nominalLength:0})];
 const graph=new AnatomyGraph(source);
 assert.deepEqual(graph.descendants('core'),['core','joint.tail','extra-arm','tail.tip','extra-hand','extra-digit']);
 assert.deepEqual(graph.severingChain('extra-arm'),['extra-arm','extra-hand','extra-digit']);
 assert.deepEqual(graph.severingChain('core'),[]);
 source[1].radius=5;assert.equal(graph.get('joint.tail').radius,.1);
 assert.ok(Object.isFrozen(graph.segments));assert.ok(Object.isFrozen(graph.descendants('core')));
});
test('reject invalid topology and dimensions before simulation',()=>{
 const root=segment('root',null);
 assert.throws(()=>new AnatomyGraph([]),/contain segments/);
 assert.throws(()=>new AnatomyGraph([root,root]),/duplicate/);
 assert.throws(()=>new AnatomyGraph([root,segment('extra',null)]),/one root/);
 assert.throws(()=>new AnatomyGraph([root,segment('extra','missing')]),/Missing/);
 assert.throws(()=>new AnatomyGraph([root,segment('a','b'),segment('b','a')]),/cycle/);
 assert.throws(()=>new AnatomyGraph([root,segment('extra','root',{radius:0})]),/dimensions/);
 assert.throws(()=>new AnatomyGraph([root,segment('extra','root',{nominalLength:NaN})]),/dimensions/);
});
