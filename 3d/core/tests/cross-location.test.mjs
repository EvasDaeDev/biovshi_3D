import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {readCrossLocation} from '../scripts/cross-location.mjs';
import {PolygonNavigation} from '../dist/arena/polygon-navigation.js';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';

const bytes=await readFile(new URL('../../lab-next/models/arenas/eccepry_crossed_loc.glb',import.meta.url));
const cross=readCrossLocation(bytes),nav=new PolygonNavigation(cross);
test('GLB-derived cross floor, 12 walls, source dimensions and four end cameras',()=>{
 assert.equal(cross.navMesh.floorTriangles.length,10);
 assert.equal(cross.navMesh.wallTriangles,24);
 assert.equal(cross.navMesh.degenerateTriangles,24);
 assert.equal(cross.navMesh.perimeter.length,12);
 assert.ok(Math.abs(cross.width-14.757644)<.001);
 assert.ok(Math.abs(cross.depth-24.731999)<.001);
 assert.equal(cross.boundaryHeight,2.5);
 assert.equal(cross.objects.length,4);
 assert.equal(cross.spawnSlots.length,8);
 for(const p of cross.navMesh.cameraMounts)assert.ok(nav.clear(p,p,.18)&&Math.max(Math.abs(p.x),Math.abs(p.z))>5.65);
});
test('cross navigation blocks missing corners and routes around the reflex vertex',()=>{
 const a={x:0,z:-10},b={x:6,z:0};
 assert.ok(nav.clear(a,a,.65)&&nav.clear(b,b,.65));
 assert.equal(nav.clear(a,b,.55),false);
 assert.equal(nav.sightClear([0,1,-10],[6,1,0]),false);
 assert.ok(nav.reachable(a,b,.65));
 let p=a;
 const path=nav.plan(a,b,.65);
 assert.ok(path.length>1);
 for(const q of path){assert.ok(nav.clear(p,q,.65));p=q;}
 assert.deepEqual(p,b);
 const stop=nav.move(a,{x:6,z:-10},.50);
 assert.ok(nav.clear(stop,stop,.49)&&stop.x<3);
 assert.equal(nav.clear({x:6,z:8},{x:6,z:8},.1),false);
});
test('long-arm native simulation is not snapped back into old lab bounds',()=>{
 const c=new LabSimulationCore(),base=createAuthoredCombatConfig(7,cross,2);
 try{
  c.initialize({...base,combatEnabled:false,fighters:[{...base.fighters[0],origin:[0,0,-10],yawRad:0}]});
  c.step(FIXED_DT,{commands:[]});
  assert.ok(c.getSnapshot().roots[2]<-9);
 }finally{c.dispose();}
});
test('Rapier cross floor and twelve perimeter walls, no legacy box',async()=>{
 await RAPIER.init();
 const world=new DebrisWorld(RAPIER);
 try{
  world.reset([],null,'cross',cross);
  assert.equal(world.world.colliders.len(),13);
  world.world.step();
  const hit=world.world.castRay(new RAPIER.Ray({x:0,y:2,z:10},{x:0,y:-1,z:0}),5,true);
  assert.ok(hit&&Math.abs(hit.timeOfImpact-2)<.01);
  const outside=world.world.castRay(new RAPIER.Ray({x:6,y:2,z:10},{x:0,y:-1,z:0}),5,true);
  assert.equal(outside,null);
 }finally{world.dispose();}
});
