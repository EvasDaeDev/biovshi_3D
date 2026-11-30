import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,compileUnitCombatProfile,standardUnit,UnitRigState,UnitDuelState,towerBossActors,unitCapabilities} from '../dist/index.js';
import {createTowerPlan,prepareTowerBossEncounter,newTowerProgress} from '../dist/session/tower.js';
import {STANDARD_DAMAGE_RULES} from '../dist/combat/damage.js';
import {LAB_SEGMENTS} from '../dist/rig/anatomy.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {UnitDuelWorld} from '../../lab-next/unit-duel-world.js';
const root=new URL('../../lab-next/units/boss-arms/',import.meta.url),read=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const boss={unit:compileUnitAnatomy(await read('anatomy.json')),profile:compileUnitCombatProfile(await read('behavior.json'))};
const progress={...newTowerProgress(),level:20,record:19},plan=createTowerPlan(20,{ring:{id:'ring',capacity:8}},1),encounter=prepareTowerBossEncounter(progress,plan,0,'local',19);
const spawns=[{id:0,offset:[-1.8,0],yaw:Math.PI/2},{id:1,offset:[0,0],yaw:-Math.PI/2},{id:2,offset:[2,0],yaw:-Math.PI/2},{id:3,offset:[0,2.4],yaw:0}];
const config=()=>towerBossActors(encounter,spawns,boss);
test('standard patients retain all native IDs, dimensions, damage and sever rules',()=>{
 const u=standardUnit('basic'),s=new UnitRigState(u).snapshot();assert.equal(s.segments.length,17);assert.equal(s.planted.length,2);assert.ok(unitCapabilities(u).walking);
 for(const p of LAB_SEGMENTS){assert.equal(u.anatomy.get(p.id).nominalLength,p.nominalLength);assert.deepEqual(u.damage.get(p.id),STANDARD_DAMAGE_RULES.get(p.id));}
 assert.equal(standardUnit('basic'),u);
});
test('mixed roster resolves actual boss resource and leaves player under manual control',()=>{
 const c=config();assert.deepEqual(c.map(a=>a.unit.document.id),['basic','boss-arms','basic','basic']);assert.deepEqual(c.map(a=>a.manual),[true,false,false,false]);assert.throws(()=>towerBossActors(encounter,spawns,{...boss,unit:standardUnit('basic')}),/Wrong boss/);
 const a=new UnitDuelState(c),b=new UnitDuelState([...c].reverse());
 for(let i=0;i<36;i++){a.autoDecide(true);b.autoDecide(true);assert.deepEqual(a.step(true,true),b.step(true,true));}
 assert.deepEqual(a.snapshot(),b.snapshot());
 const p=a.snapshot().actors[0];assert.equal(p.walk,null);assert.equal(p.strikes.length,0);assert.equal(p.targetId,1);
 a.step(true,true,new Map([[0,{direction:1,sideways:0,turn:0}]]));assert.ok(a.snapshot().actors[0].walk);
 assert.throws(()=>a.step(true,true,new Map([[1,{direction:1,sideways:0,turn:0}]])),/manual/);
});
await RAPIER.init();
test('four-rig world uses independent physical handoffs and a single physics clock',()=>{
 const w=new UnitDuelWorld(RAPIER,config());
 try{
  for(const id of [1,2,3])w.diagnosticDamage(id,'head',999);
  w.step(1);const s=w.snapshot();assert.equal(s.actors.length,4);assert.ok(s.actors.slice(1).every(a=>a.physical.age===1));assert.ok(s.branches.every(b=>b.age===1));
  assert.equal(s.actors[0].targetId,null);assert.equal(w.autoAttack(0),false);
  w.step(299);const end=w.snapshot();assert.ok(end.actors.slice(1).every(a=>a.physical.settled));assert.equal(end.actors[0].fall,null);
 }finally{w.dispose();}
});
