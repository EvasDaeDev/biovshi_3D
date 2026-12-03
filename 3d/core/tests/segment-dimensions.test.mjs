import test from 'node:test';
import assert from 'node:assert/strict';
import {editDimension} from '../../lab-next/segment-dimensions.js';
test('independent visual dimensions and mirrored physical changes preserve other fields',()=>{
 const doc={segments:[{id:'L.arm',radius:.1,nominalLength:.3},{id:'R.arm',radius:.12,nominalLength:.4}],damage:{hp:{'L.arm':4,'R.arm':5}}};
 const v=editDimension(doc,'L.arm','visualRadius',.2);
 assert.deepEqual(v.visualDimensions['L.arm'],{radius:.2,length:.3});assert.deepEqual(v.segments,doc.segments);
 const n=editDimension(v,'L.arm','radius',.15,'R.arm');assert.deepEqual(n.segments.map(p=>p.radius),[.15,.15]);assert.deepEqual(n.damage,doc.damage);assert.deepEqual(n.visualDimensions,v.visualDimensions);
});
