import test from 'node:test';
import assert from 'node:assert/strict';
import {editDimension} from '../../lab-next/segment-dimensions.js';
test('independent visual dimensions and mirrored physical changes preserve other fields',()=>{
 const doc={segments:[{id:'L.arm',radius:.1,nominalLength:.3},{id:'R.arm',radius:.12,nominalLength:.4}],damage:{hp:{'L.arm':4,'R.arm':5}}};
 const v=editDimension(doc,'L.arm','visualRadius',.2);
 assert.deepEqual(v.visualDimensions['L.arm'],{radius:.2,length:.3});assert.deepEqual(v.segments,doc.segments);
 const n=editDimension(v,'L.arm','radius',.15,'R.arm');assert.deepEqual(n.segments.map(p=>p.radius),[.15,.15]);assert.deepEqual(n.damage,doc.damage);assert.deepEqual(n.visualDimensions,v.visualDimensions);
});

test('collider changes preserve bone and GLB; bone edits preserve independent dimensions',()=>{
 const doc={segments:[{id:'L.arm',radius:.1,nominalLength:.3},{id:'R.arm',radius:.12,nominalLength:.4}],damage:{hp:{}}};
 const c=editDimension(doc,'L.arm','colliderLength',.2,'R.arm');
 assert.deepEqual(c.segments.map(p=>p.nominalLength),[.3,.4]);assert.deepEqual(c.segments.map(p=>p.collider),[{radius:.1,length:.2},{radius:.12,length:.2}]);assert.equal(c.visualDimensions,undefined);
 const b=editDimension(c,'L.arm','nominalLength',.5);
 assert.equal(b.segments[0].nominalLength,.5);assert.deepEqual(b.segments[0].collider,c.segments[0].collider);assert.deepEqual(b.visualDimensions['L.arm'],{radius:.1,length:.3});
});
