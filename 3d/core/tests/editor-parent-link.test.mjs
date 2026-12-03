import test from 'node:test';
import assert from 'node:assert/strict';
import {parentRelation} from '../../lab-next/editor-parent-link.js';
test('selected bone highlights immediate transform parent, socket and child pivot',()=>{
 const graph=new Map([['root',{parent:null}],['extension',{parent:'root',parentT:.5,childT:0}],['arm',{parent:'extension',parentT:.25,childT:.5}]]);
 const parts=new Map([['extension',{a:[0,1,0],b:[0,2,0],radius:.1}],['arm',{a:[.2,1.25,0],b:[.6,1.25,0],radius:.08}]]);
 const r=parentRelation('arm',graph,id=>parts.get(id));
 assert.equal(r.parentId,'extension');assert.deepEqual(r.anchor,[0,1.25,0]);assert.deepEqual(r.pivot,[.4,1.25,0]);
 assert.equal(parentRelation('root',graph,id=>parts.get(id)),null);
 assert.equal(parentRelation('extension',graph,id=>parts.get(id)),null);
});
