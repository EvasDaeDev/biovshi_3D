import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {createSquareLocation} from '../dist/arena/square.js';
import {createRingLocation} from '../dist/arena/ring.js';
import {compileUnitAnatomy,UnitRigState} from '../dist/index.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import {UnitDetachedWorld} from '../../lab-next/unit-detached.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
import {unitBodyMounds} from '../../lab-next/unit-remains-terrain.js';
await RAPIER.init();
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
test('P4 and mixed physics install identical static arena collider budgets and column geometry',()=>{
 for(const location of [createSquareLocation(),createRingLocation()]){
  const old=new DebrisWorld(RAPIER),next=new UnitDetachedWorld(RAPIER,{location});
  try{
   old.reset(location.walls,null,location.id,location);
   assert.equal(next.staticArenaColliders,old.world.colliders.len());
   assert.equal(next.staticArenaColliders,5+location.boundary.length+location.objects.reduce((n,o)=>n+o.convexParts.length,0));
   old.world.step();next.world.step();
   const ray=new RAPIER.Ray({x:-2,y:1,z:0},{x:1,y:0,z:0});
   const a=old.world.castRay(ray,3,true),b=next.world.castRay(ray,3,true);
   assert.equal(a?.timeOfImpact,b?.timeOfImpact);
   if(location.id==='square')assert.ok(b&&Math.abs(b.timeOfImpact-1.75)<.05);
  }finally{old.dispose();next.dispose();}
 }
});
test('native cut branch hits column, settles into one low cone and keeps visible geometry',()=>{
 const location=createSquareLocation(),w=new UnitDetachedWorld(RAPIER,{location});
 try{
  w.add([{id:'probe',a:[-1,.8,0],b:[-1,.8,0],radius:.12}],[{id:'probe',linear:[4,0,0],angular:[0,0,0]}]);
  w.step(60);assert.ok(w.snapshot()[0].parts[0].a[0]<-.25);
  w.step(240);const frozen=w.snapshot()[0];assert.ok(frozen.settled&&frozen.age<=300);
  assert.equal(w.moundSnapshot().length,1);assert.ok(w.moundSnapshot()[0].height<=.3);
  assert.equal(w.world.colliders.len(),w.staticArenaColliders+1);
  w.step(1);assert.deepEqual(w.snapshot()[0],frozen);
 }finally{w.dispose();}
});
test('arbitrary boss rig settles into at most four low cones, not one per segment',()=>{
 const location=createRingLocation(),w=new UnitDetachedWorld(RAPIER,{location}),s=new UnitRigState(unit,1,[1.5,0]);let rag;
 try{
  const parts=s.snapshot().segments;
  assert.ok(unitBodyMounds(unit,parts,()=>0).length<=4);
  rag=new UnitRagdollWorld(RAPIER,unit,s.handoff(),w,0);
  rag.step(300);const frozen=rag.snapshot();assert.ok(frozen.settled);assert.equal(frozen.dynamicBodies,0);assert.equal(frozen.parts.length,parts.length);
  const m=w.moundSnapshot();assert.ok(m.length>0&&m.length<=4&&m.every(p=>p.height<=.3));
  assert.equal(w.world.colliders.len(),w.staticArenaColliders+m.length);
 }finally{rag?.dispose();w.dispose();}
});
