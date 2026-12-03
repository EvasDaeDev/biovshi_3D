import test from 'node:test';
import assert from 'node:assert/strict';
import {movedAttachment} from '../../lab-next/anatomy-gizmo.js';
test('world drag is converted to actual parent frame and reflected for the opposite side',()=>{
 const doc={transforms:[{id:'root',parent:null},{id:'L.arm',parent:'root',offset:[1,2,3]},{id:'R.arm',parent:'root'}]};
 const frames=new Map([['root',{x:[0,1,0],y:[-1,0,0],z:[0,0,1]}]]);
 const next=movedAttachment(doc,frames,'L.arm',[.2,.3,.4],'R.arm');
 assert.deepEqual(next.transforms[1].offset,[1.3,1.8,3.4]);assert.deepEqual(next.transforms[2].offset,[.3,.2,.4]);assert.deepEqual(doc.transforms[1].offset,[1,2,3]);assert.equal(doc.transforms[2].offset,undefined);
});
