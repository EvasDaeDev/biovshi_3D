import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
await RAPIER.init();
const length=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
const top=parts=>Math.max(...parts.map(p=>Math.max(p.a[1],p.b[1])+p.radius));
test('all six configured ragdolls preserve captured geometry, topology and finite dimensions in Rapier',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit);state.walk(18);
  const handoff=state.handoff();
  assert.ok(handoff.motion.some(p=>Math.hypot(...p.linear)>1e-4),id);
  const world=new UnitRagdollWorld(RAPIER,unit,handoff);
  try{
   const first=world.snapshot();
   assert.equal(first.dynamicBodies,handoff.pose.length,id);
   assert.equal(first.joints,handoff.pose.length-1,id);
   for(const p of first.parts){const old=handoff.pose.find(v=>v.id===p.id);for(const k of ['a','b'])assert.ok(Math.hypot(...p[k].map((v,i)=>v-old[k][i]))<1e-5,id);}
   world.step(180);
   const end=world.snapshot();
   assert.deepEqual(end.parts.map(p=>p.id),first.parts.map(p=>p.id));
   for(const p of end.parts){assert.ok([...p.a,...p.b].every(Number.isFinite),id);assert.ok(Math.abs(length(p)-unit.anatomy.get(p.id).nominalLength)<1e-5,id);}
   assert.ok(top(end.parts)<top(first.parts)-.2,id);
  }finally{world.dispose();}
 }
});
test('damaged extra limb does not reappear; motion clears during stationary time',async()=>{
 const unit=await load('boss-long_arms'),state=new UnitRigState(unit);state.walk(18);
 const hit=state.hit('L.arm.2.upper',5),handoff=state.handoff();
 assert.equal(hit.detached.length,3);assert.equal(handoff.pose.length,25);
 assert.ok(handoff.motion.every(p=>!hit.damage.detached.includes(p.id)));
 const world=new UnitRagdollWorld(RAPIER,unit,handoff);
 try{
  assert.equal(world.snapshot().dynamicBodies,25);assert.equal(world.snapshot().joints,24);
  world.step(120);
  assert.ok(world.snapshot().parts.every(p=>!hit.damage.detached.includes(p.id)));
 }finally{world.dispose();}
 state.advance(1);assert.deepEqual(state.handoff().motion,[]);
});
test('manual stationary pose produces no inherited motion and disposed world cannot step',async()=>{
 const unit=await load('boss-brute'),state=new UnitRigState(unit);
 state.walk(18);state.setAngles(new Map());assert.deepEqual(state.handoff().motion,[]);
 const world=new UnitRagdollWorld(RAPIER,unit,state.handoff());
 world.dispose();world.dispose();assert.throws(()=>world.step(1),/disposed/);
});
