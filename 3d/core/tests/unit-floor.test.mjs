import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy,standardUnit} from '../dist/index.js';
import {createRingLocation} from '../dist/arena/ring.js';
import {readFloorHistory} from '../dist/arena/floor-history.js';
import {UnitDuelWorld} from '../../lab-next/unit-duel-world.js';
import {unitFloorPart} from '../../lab-next/unit-floor.js';
import {segmentOrientation} from '../../lab-next/compound.js';
await RAPIER.init();
const location=createRingLocation();
const boss=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-arms/anatomy.json',import.meta.url),'utf8')));
const patient=standardUnit('basic');
const roster=[{id:2,unit:boss,offset:[-1.6,0]},{id:7,unit:patient,offset:[1.6,0]}];
const prior={schemaVersion:1,arenaId:location.id,mounds:[{id:'old',source:'body',x:0,z:2.5,height:.12,radius:.4}],visuals:[{id:'old',fighterId:2,segmentId:'old.arm',settled:true,length:.3,radius:.06,position:{x:0,y:.1,z:2.5},rotation:{x:0,y:0,z:0,w:1},unitId:'custom-old'}],oilMarks:[{id:'old',fighterId:2,tick:-1080,point:[0,0,2.5]}],oilTexture:new Blob(['existing layer'],{type:'image/png'})};
const close=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))<1e-6;

test('native mixed floor captures real settled branches and bodies and restores only the low colliders',()=>{
 const world=new UnitDuelWorld(RAPIER,roster,{location,previousFloor:prior});let next;
 try{
  assert.equal(world.detached.world.colliders.len(),world.detached.staticArenaColliders+1);
  assert.deepEqual(world.exportSettledFloor(),world.archivedFloor());
  world.diagnosticDamage(2,'L.arm.2.lower',99);
  assert.equal(world.isFloorSettled(),false);
  assert.throws(()=>world.exportSettledFloor(),/falling/);
  world.step(90);
  assert.ok(world.core.floorOilMarks().some(m=>m.fighterId===2));
  world.diagnosticDamage(2,'head',99);
  assert.throws(()=>world.exportSettledFloor(),/falling/);
  world.step(300);
  assert.equal(world.isFloorSettled(),true);
  const state=world.snapshot(),archive=world.exportSettledFloor();
  assert.deepEqual(archive,world.exportSettledFloor(),'capture is not a mutating append');
  assert.equal(archive.visuals.length,1+boss.anatomy.segments.length);
  assert.ok(archive.visuals.slice(1).every(v=>v.fighterId===2&&v.unitType==='boss-arms'&&v.unitId==='boss-arms'));
  assert.ok(archive.visuals.every(v=>v.fighterId!==7),'living patient is not archived');
  assert.equal(new Set(archive.visuals.map(v=>v.id)).size,archive.visuals.length);
  const parts=[...state.branches.flatMap(b=>b.parts),...state.actors.find(a=>a.id===2).physical.parts];
  for(const p of parts){
   const v=archive.visuals.find(v=>v.segmentId===p.id),restored=unitFloorPart(v);
   assert.ok(close(restored.a,p.a)&&close(restored.b,p.b),p.id);
   const q=segmentOrientation(p),r=v.rotation;assert.ok(Math.abs(Math.abs(q.x*r.x+q.y*r.y+q.z*r.z+q.w*r.w)-1)<1e-6,p.id);
  }
  assert.ok(archive.oilMarks.some(o=>o.radius>0));assert.ok(archive.oilMarks.length>2);
  assert.equal(archive.oilTexture,prior.oilTexture);
  assert.ok(archive.mounds.length>1&&archive.mounds.length<=7&&archive.mounds.every(m=>m.height<=.300001));
  next=new UnitDuelWorld(RAPIER,roster,{location,previousFloor:archive});
  assert.equal(next.detached.world.colliders.len(),next.detached.staticArenaColliders+archive.mounds.length);
  assert.deepEqual(next.archivedFloor(),archive);
  assert.deepEqual(next.exportSettledFloor(),archive);
  const copy=next.archivedFloor();copy.visuals[0].position.x=999;
  assert.equal(next.archivedFloor().visuals[0].position.x,0);
  next.diagnosticDamage(7,'L.hand',99);next.step(300);
  const second=next.exportSettledFloor();
  assert.deepEqual(second.visuals.slice(0,archive.visuals.length),archive.visuals);
  assert.ok(second.visuals.slice(archive.visuals.length).some(v=>v.fighterId===7&&v.unitId==='basic'&&v.segmentId==='L.hand'));
  assert.equal(new Set(second.visuals.map(v=>v.id)).size,second.visuals.length);
  assert.equal(second.oilTexture,prior.oilTexture);
  assert.ok(second.mounds.length>archive.mounds.length);
 }finally{next?.dispose();world.dispose();}
});

test('custom unit archive identity is validated and legacy archive remains readable',()=>{
 const custom=readFloorHistory({...prior,visuals:[{...prior.visuals[0],segmentId:'x'.repeat(80)}]},location.id);
 assert.equal(custom.visuals[0].unitId,'custom-old');
 assert.throws(()=>readFloorHistory({...prior,visuals:[{...prior.visuals[0],segmentId:'x'.repeat(81)}]},location.id));
 const bad=readFloorHistory({...prior,visuals:[{...prior.visuals[0],unitId:'../asset'}]},location.id);
 assert.equal(bad.visuals[0].unitId,undefined);
 assert.throws(()=>new UnitDuelWorld(RAPIER,roster,{location,previousFloor:{...prior,arenaId:'square'}}),/scope/);
 assert.throws(()=>new UnitDuelWorld(RAPIER,roster,{location,previousFloor:{...prior,oilTexture:new Blob(['bad'],{type:'text/plain'})}}),/texture/);
});
