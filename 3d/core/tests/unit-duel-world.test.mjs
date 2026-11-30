import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileUnitAnatomy} from '../dist/index.js';
import {UnitDuelWorld} from '../../lab-next/unit-duel-world.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(id+'/anatomy.json',root),'utf8')));
await RAPIER.init();
test('two falls and two detached heads share exactly one fixed physics clock',async()=>{
 const world=new UnitDuelWorld(RAPIER,[{id:0,unit:await load('boss-arms'),offset:[-.8,0]},{id:1,unit:await load('boss-brute'),offset:[.8,0]}]);
 try{
  world.diagnosticDamage(0,'head',99);world.diagnosticDamage(1,'head',99);
  const initial=world.snapshot();assert.equal(initial.branches.length,2);assert.equal(initial.hits,0);
  assert.ok(initial.actors.every(a=>a.fall==='incapacitated'&&a.physical.dynamicBodies>0));
  world.step(1);const next=world.snapshot();
  assert.ok(next.actors.every(a=>a.physical.age===1));assert.ok(next.branches.every(b=>b.age===1));
  assert.deepEqual(next.branches.map(b=>b.fighterId),[0,1]);
  world.step(299);const end=world.snapshot();
  assert.equal(end.tick,300);assert.ok(end.actors.every(a=>a.physical.settled&&a.physical.dynamicBodies===0&&!a.physical.parts.some(p=>p.id==='head')));
  assert.ok(end.branches.every(b=>b.settled&&b.parts.length===1&&b.parts[0].id==='head'));
 }finally{world.dispose();}
});
