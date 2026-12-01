import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitWalk} from '../dist/index.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const len=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
test('mid-swing collision rolls back, then checked reverse samples restore the stance without moving other feet',()=>{
 const state=new UnitRigState(unit).snapshot(),walk=new UnitWalk(unit,state.segments,[0,-1],()=>0),ids=state.segments.map(p=>p.id);
 for(let i=0;i<18;i++)assert.ok(walk.stepChecked(ids,1,{sideways:0,turn:0},()=>true));
 const blocked=walk.snapshot();assert.ok(blocked.swing);assert.ok(blocked.distance>0);
 assert.equal(walk.stepChecked(ids,1,{sideways:0,turn:0},()=>false),null);assert.deepEqual(walk.snapshot(),blocked);
 assert.equal(walk.recoverChecked(ids,()=>false),null);assert.deepEqual(walk.snapshot(),blocked);
 let n=0;
 while(walk.snapshot().swing&&n++<24){
  const pose=walk.recoverChecked(ids,()=>true);assert.ok(pose);
  for(const p of pose)assert.ok(Math.abs(len(p)-unit.anatomy.get(p.id).nominalLength)<1e-6);
  for(const t of walk.snapshot().targets)if(t.id!==blocked.swing)assert.deepEqual(t.point,blocked.targets.find(p=>p.id===t.id).point);
 }
 const done=walk.snapshot();assert.equal(done.swing,null);assert.equal(done.steps,0);assert.ok(Math.abs(done.distance)<1e-8);
 assert.ok(Math.hypot(...done.translation)<1e-8);
 for(const t of done.targets){const foot=state.segments.find(p=>p.id===unit.limbs.get(t.id).chain.at(-1));assert.ok(Math.hypot(...t.point.map((v,i)=>v-foot.a[i]))<1e-8);}
 assert.ok(walk.stepChecked(ids,-1,{sideways:0,turn:0},()=>true));assert.ok(walk.snapshot().preparing);
});
test('blocked preparation can be cancelled without a fake step or moving a foot',()=>{
 const state=new UnitRigState(unit).snapshot(),walk=new UnitWalk(unit,state.segments),ids=state.segments.map(p=>p.id);
 for(let i=0;i<4;i++)assert.ok(walk.stepChecked(ids,1,undefined,()=>true));
 const before=walk.snapshot();assert.ok(before.preparing);
 assert.ok(walk.recoverChecked(ids,()=>true));const after=walk.snapshot();
 assert.equal(after.preparing,null);assert.equal(after.swing,null);assert.equal(after.steps,0);assert.deepEqual(after.targets,before.targets);
});
