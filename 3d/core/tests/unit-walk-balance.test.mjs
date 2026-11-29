import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
test('all six walking rigs improve stance margin without stretching or moving planted targets over 600 ticks',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit);let improved=0,previous=null;
  for(let tick=0;tick<600;tick++){
   state.walk(1);const s=state.snapshot(),w=s.walk;
   assert.ok(Math.hypot(...w.balanceOffset)<=.260000001,id);
   assert.ok(w.reachError<1e-7,id);
   assert.ok(Number.isFinite(w.stanceMargin)&&Number.isFinite(w.priorMargin),id);
   assert.ok(w.stanceMargin>=w.priorMargin-1e-9,id);
   if(w.stanceMargin>w.priorMargin+1e-7)improved++;
   for(const t of w.targets){const old=previous?.targets.find(p=>p.id===t.id);if(old&&!old.moving&&!t.moving)assert.deepEqual(t.point,old.point);}
   for(const p of s.segments)assert.ok(Math.abs(Math.hypot(...p.b.map((v,i)=>v-p.a[i]))-unit.anatomy.get(p.id).nominalLength)<1e-7,id);
   previous=w;
  }
  assert.ok(improved>0,id);assert.equal(previous.steps,16,id);
 }
});
test('balance is recalculated after losing a leg and exposes no support when all legs are lost',async()=>{
 const unit=await load('boss-legs'),s=new UnitRigState(unit);s.walk(18);
 const cut=s.snapshot().walk.swing;s.hit(unit.limbs.get(cut).chain[0],5);s.walk(240);
 let w=s.snapshot().walk;assert.equal(w.targets.length,3);assert.ok(w.reachError<1e-7);assert.ok(Number.isFinite(w.stanceMargin));
 for(const target of w.targets)s.hit(unit.limbs.get(target.id).chain[0],5);
 const distance=w.distance;s.walk(1);w=s.snapshot().walk;
 assert.equal(w.stopped,true);assert.equal(w.distance,distance);assert.equal(w.targets.length,0);assert.equal(w.stanceMargin,null);assert.equal(w.reachError,0);
});
