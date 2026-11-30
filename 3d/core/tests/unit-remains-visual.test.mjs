import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy,UnitRigState} from '../dist/index.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
import {UnitDetachedWorld} from '../../lab-next/unit-detached.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-brute/anatomy.json',import.meta.url),'utf8')));
await RAPIER.init();
const d=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),valid=p=>{const {up,forward}=p.orientation;assert.ok(Math.abs(Math.hypot(...up)-1)<1e-5);assert.ok(Math.abs(Math.hypot(...forward)-1)<1e-5);assert.ok(Math.abs(up.reduce((n,v,i)=>n+v*forward[i],0))<1e-5);};
test('rigid segment visual orientation persists through FK, detachment, Rapier and settlement',()=>{
 const state=new UnitRigState(unit),initial=state.snapshot().segments.find(p=>p.id==='head');
 state.setAngles(new Map([['head',[.25,.25,0]]]));const rotated=state.snapshot().segments.find(p=>p.id==='head');
 assert.ok(d(initial.orientation.forward,rotated.orientation.forward)>.1);
 const detached=new UnitDetachedWorld(RAPIER);let rag;
 try{const hit=state.hit('L.arm.1.lower',99);detached.add(hit.detached,hit.detachedMotion);
  rag=new UnitRagdollWorld(RAPIER,unit,state.handoff(),detached);
  const first=rag.snapshot().parts.find(p=>p.id==='head');assert.ok(d(first.orientation.forward,rotated.orientation.forward)<1e-6);
  rag.step(60);const moved=rag.snapshot().parts.find(p=>p.id==='head');valid(moved);assert.ok(d(moved.orientation.forward,first.orientation.forward)>.01);
  rag.step(240);const end=rag.snapshot(),branches=detached.snapshot();assert.ok(end.settled&&branches.every(b=>b.settled));end.parts.forEach(valid);branches.flatMap(b=>b.parts).forEach(valid);
  const before=JSON.stringify(end.parts);rag.step(1);assert.equal(JSON.stringify(rag.snapshot().parts),before);
 }finally{rag?.dispose();detached.dispose();}
});
