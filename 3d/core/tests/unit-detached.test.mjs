import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
import {UnitDetachedWorld} from '../../lab-next/unit-detached.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
await RAPIER.init();
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const lift=(p,x)=>({...p,a:[p.a[0]+x,p.a[1]+4,p.a[2]],b:[p.b[0]+x,p.b[1]+4,p.b[2]]});
const stop=rb=>{rb.setGravityScale(0,true);rb.setLinvel({x:0,y:0,z:0},true);rb.setAngvel({x:0,y:0,z:0},true);};
test('detached branches retain captured endpoints and independent 300 tick budgets',()=>{
 const state=new UnitRigState(unit),world=new UnitDetachedWorld(RAPIER);
 try{
  const hit=state.hit('L.leg.2.upper',5),parts=hit.detached.map(p=>lift(p,0));assert.equal(parts.length,3);
  world.add(parts,hit.detachedMotion);
  const initial=world.snapshot()[0];
  for(const p of initial.parts){const old=parts.find(v=>v.id===p.id);for(const k of ['a','b'])assert.ok(Math.hypot(...p[k].map((v,i)=>v-old[k][i]))<1e-5);}
  stop(world.branches[0].rb);world.step(120);
  const second=state.hit('R.leg.2.upper',5);world.add(second.detached.map(p=>lift(p,3)),second.detachedMotion);stop(world.branches[1].rb);
  world.step(179);assert.ok(world.snapshot().every(b=>!b.settled));
  world.step(1);const frozen=world.snapshot()[0];assert.equal(frozen.age,300);assert.equal(frozen.reason,'deadline');assert.equal(world.branches[0].rb,null);
  assert.equal(world.snapshot()[1].age,180);assert.equal(world.snapshot()[1].settled,false);
  world.step(120);assert.equal(world.active,false);assert.deepEqual(world.snapshot()[0],frozen);
  assert.equal(world.snapshot()[1].age,300);
 }finally{world.dispose();}
});
test('ragdoll handoff shares the debris world without double stepping or resurrecting severed parts',()=>{
 const state=new UnitRigState(unit),world=new UnitDetachedWorld(RAPIER);let rag;
 try{
  state.walk(18);const hit=state.hit('L.leg.2.upper',5);
  assert.equal(hit.detachedMotion.length,3);
  world.add(hit.detached,hit.detachedMotion);world.step(12);
  rag=new UnitRagdollWorld(RAPIER,unit,state.handoff(),world);
  assert.equal(rag.world,world.world);
  assert.equal(rag.snapshot().dynamicBodies,23);assert.equal(rag.snapshot().joints,22);
  assert.ok(rag.snapshot().parts.every(p=>!hit.damage.detached.includes(p.id)));
  rag.step(60);assert.equal(world.snapshot()[0].age,72);
  rag.step(300);assert.equal(world.active,false);assert.equal(rag.snapshot().settled,true);
  rag.dispose();rag=null;assert.ok(world.world);
 }finally{rag?.dispose();world.dispose();}
});
