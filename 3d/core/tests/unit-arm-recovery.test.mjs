import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverUnitArm} from '../dist/index.js';
const p=(id,a,b)=>({id,a,b,radius:.1}),base=[p('upper',[0,0,0],[0,-1,0]),p('lower',[0,-1,0],[0,-2,0])],from=[p('upper',[0,0,0],[0,1,0]),p('lower',[0,1,0],[1,1,0]),p('cut',[1,1,0],[1,1,0])];
test('interrupted arm recovery preserves each bone length even at opposite directions and never resurrects a cut tip',()=>{
 for(let i=0;i<=12;i++){
  const pose=recoverUnitArm(base,from,['upper','lower','cut'],i/12);
  assert.equal(pose.length,2);
  for(const p of pose)assert.ok(Math.abs(Math.hypot(...p.b.map((v,j)=>v-p.a[j]))-1)<1e-8);
  assert.deepEqual(pose[0].b,pose[1].a);
 }
 assert.deepEqual(recoverUnitArm(base,from,['upper','lower'],0),from.slice(0,2));
 assert.deepEqual(recoverUnitArm(base,from,['upper','lower'],1),base);
});
