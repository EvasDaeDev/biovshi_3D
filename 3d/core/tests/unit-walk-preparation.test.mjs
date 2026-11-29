import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
test('all six rigs transfer weight before lifting a foot without moving planted targets',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),initial=state.snapshot();
  state.walk(1);
  const first=state.snapshot().walk,planned=first.preparing;
  assert.ok(planned,id);assert.equal(first.swing,null,id);
  assert.ok(Number.isFinite(first.preparationStartMargin),id);
  for(let i=1;i<=12;i++){
   const s=state.snapshot(),w=s.walk;
   assert.equal(w.preparing,planned,id);assert.equal(w.preparationTicks,i,id);
   assert.equal(w.distance,0,id);assert.equal(w.steps,0,id);assert.equal(w.swing,null,id);
   assert.deepEqual(s.planted,initial.planted,id);
   assert.deepEqual(w.targets,first.targets,id);
   assert.ok(w.stanceMargin>=w.preparationStartMargin-1e-9,id);
   assert.ok(w.reachError<1e-7,id);
   if(i<12)state.walk(1);
  }
  const ready=state.snapshot().walk;
  if(initial.planted.length===2)assert.ok(ready.stanceMargin>ready.preparationStartMargin+.01,id);
  state.walk(1);
  const lifted=state.snapshot().walk;
  assert.equal(lifted.preparing,null,id);assert.equal(lifted.swing,planned,id);
  assert.equal(lifted.liftMargin,ready.stanceMargin,id);
  assert.ok(lifted.distance>0,id);
 }
});
test('loss of either the planned foot or a future support restarts preparation',async()=>{
 const unit=await load('boss-legs');
 for(const removePlanned of [true,false]){
  const state=new UnitRigState(unit);state.walk(6);
  const before=state.snapshot().walk;
  const cut=removePlanned?before.preparing:before.targets.find(t=>t.id!==before.preparing).id;
  state.hit(unit.limbs.get(cut).chain[0],5);
  state.walk(1);
  const s=state.snapshot(),w=s.walk;
  assert.equal(w.preparationTicks,1);assert.equal(w.swing,null);
  assert.notEqual(w.preparing,cut);assert.equal(w.targets.length,3);
  assert.equal(s.planted.length,3);assert.equal(w.distance,0);
  assert.ok(!w.targets.some(t=>t.id===cut));
  state.walk(12);assert.ok(state.snapshot().walk.swing);
 }
});
