import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inspectBiolab,readBiolabLocation,BIOLAB_FILE} from '../scripts/biolab-location.mjs';
import {createSquareLocation} from '../dist/arena/square.js';
import {PolygonNavigation,createAuthoredCombatConfig} from '../dist/index.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {DebrisWorld} from '../../lab-next/debris.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';

test('authored biolab has validated geometry, embedded textures, and isolated square navigation',async t=>{
 let bytes;try{bytes=await readFile(new URL('../../lab-next/models/arenas/'+BIOLAB_FILE,import.meta.url));}catch(e){if(e.code==='ENOENT'){t.skip('optional biolab absent');return;}throw e;}
 const stats=inspectBiolab(bytes),arena=readBiolabLocation(bytes),square=createSquareLocation();
 console.log('BIOLAB_ASSET',JSON.stringify(stats));
 assert.equal(arena.id,'biolab');
 assert.deepEqual(arena.boundary,square.boundary);
 assert.deepEqual(arena.spawnSlots,square.spawnSlots);
 assert.equal(arena.boundaryHeight,3.1);
 assert.equal(arena.objects.length,1);
 assert.deepEqual(arena.objects[0].points,square.objects[0].points);
 assert.ok(arena.objects[0].height>=3.7);
 assert.ok(stats.textures>0&&stats.triangles>0);
 const nav=new PolygonNavigation(arena);
 const a={x:-3,z:0},b={x:3,z:0};
 assert.equal(nav.clear(a,b,.5),false);
 assert.equal(nav.sightClear([-3,1,0],[3,1,0]),false);
 assert.ok(nav.reachable(a,b,.65));
 let p=a;
 for(const q of nav.plan(a,b,.65)){assert.ok(nav.clear(p,q,.65));p=q;}
 assert.deepEqual(p,b);
 const catalog=await buildLocationCatalog();
 assert.equal(catalog.biolab.id,'biolab');
 for(let count=2;count<=8;count++){
  const config=createAuthoredCombatConfig(7,catalog.biolab,count);
  assert.equal(config.fighters.length,count);
  for(const {origin:[x,,z]} of config.fighters)assert.ok(nav.clear({x,z},{x,z},.5));
 }
 await RAPIER.init();
 const debris=new DebrisWorld(RAPIER);
 try{
  debris.reset(arena.walls,null,arena.id,arena);
  debris.world.step();
  const ray=new RAPIER.Ray({x:-2,y:3.5,z:0},{x:1,y:0,z:0});
  const hit=debris.world.castRay(ray,4,true);
  assert.ok(hit&&Math.abs(hit.timeOfImpact-1.75)<.05,'full-height column must be physical');
 }finally{debris.dispose();}
});
