import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {unitIdentity} from '../dist/session/unit-visual.js';
import {readFloorHistory} from '../dist/arena/floor-history.js';
import {loadP4BossRoster,bossMeshKey,P4_BOSS_TYPES,P4_BOSS_TEST_TYPES} from '../../lab-next/p4-boss-roster.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const root=new URL('../../lab-next/units/',import.meta.url);
const roster=await loadP4BossRoster(async path=>JSON.parse(await readFile(new URL(path,root),'utf8')));
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2);
const types=['boss-arms','boss-long_arms'];
const cmd=(id,attack=false,pitch=0)=>({fighterId:id,forward:0,turn:0,sprint:false,attack,attackKind:'arm',player:{yawDelta:0,pitch,crouch:false}});
function fixture(type,gap,seed=7){
 const boss=roster.fighter(config.fighters[1],config.patientScale,type);
 return {...config,seed,fighters:[config.fighters[0],boss].map((f,i)=>({...f,origin:[0,0,i===0?gap/2:-gap/2],yawRad:i===0?0:Math.PI}))};
}
test('product boss roster uses the shared resource and keeps four-legged variants gated',()=>{
 assert.deepEqual(P4_BOSS_TYPES,['boss-brute','boss-long','boss-arms','boss-long_arms']);
 for(const [type,count] of [['boss-brute',17],['boss-long',20],['boss-arms',26],['boss-long_arms',28]]){
  const entry=roster.get(type),fighter=roster.fighter(config.fighters[1],config.patientScale,type);
  assert.equal(fighter.unitType,type);assert.equal(fighter.segmentIds.length,count);assert.equal(entry.anatomy.anatomy.segments.length,count);
  assert.equal(fighter.patientScale,config.patientScale*1.5);
  for(const id of fighter.segmentIds)assert.equal(bossMeshKey(roster,type,id,{liveUnit:entry.anatomy}),entry.anatomy.document.meshKeys?.[id]??id);
 }
 assert.deepEqual(P4_BOSS_TEST_TYPES,['boss-legs','boss-long_legs']);
 for(const [type,count] of [['boss-legs',26],['boss-long_legs',28]]){
  assert.throws(()=>roster.fighter(config.fighters[1],config.patientScale,type),/Требуется тестовый режим/);
  const entry=roster.get(type),fighter=roster.fighter(config.fighters[1],config.patientScale,type,true);
  assert.equal(fighter.segmentIds.length,count);
  for(const id of fighter.segmentIds)assert.equal(bossMeshKey(roster,type,id,{liveUnit:entry.anatomy}),entry.anatomy.document.meshKeys?.[id]??id);
  assert.equal(bossMeshKey(roster,type,'L.leg.2.foot',{archived:true,unitId:entry.spec.id}),'L.foot');
 }
 const id='L.arm.2.hand',entry=roster.get('boss-arms');
 assert.equal(bossMeshKey(roster,'boss-arms',id,{liveUnit:roster.get('boss-long').anatomy}),null);
 assert.equal(bossMeshKey(roster,'boss-arms',id,{archived:true,unitId:entry.spec.id,liveUnit:roster.get('boss-long').anatomy}),'L.hand');
 assert.equal(bossMeshKey(roster,'boss-arms',id,{archived:true}),'L.hand');
 assert.equal(bossMeshKey(roster,'boss-arms',id,{archived:true,unitId:'legacy-boss'}),null);
});
test('both four-arm bosses actually land standing manual strikes with all four sources',()=>{
 const c=new LabSimulationCore();try{
  for(const type of types){
   c.initialize(fixture(type,.65));const sources=new Set();
   for(let t=0;t<240;t++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,true,-1.3)]});
    const events=c.drainEvents();
    for(const e of events)if(e.type==='strike-contact'&&e.attackerId===1&&events.some(d=>d.type==='fighter-damaged'&&d.attackerId===1&&d.segmentId===e.segmentId))sources.add(e.sourceSegment);
   }
   assert.deepEqual([...sources].sort(),['L.arm.2.hand','L.hand','R.arm.2.hand','R.hand'].sort(),type);
  }
 }finally{c.dispose();}
});
test('autonomous native P4 bosses can damage the opponent using additional arms',()=>{
 const c=new LabSimulationCore();try{
  for(const type of types)for(const seed of [3,7]){
   c.initialize(fixture(type,1.05,seed));let extraHits=0;
   for(let t=0;t<480;t++){
    c.step(FIXED_DT,{commands:[cmd(0)]});const events=c.drainEvents();
    for(const e of events)if(e.type==='strike-contact'&&e.attackerId===1&&/^[LR]\.arm\.2\./.test(e.sourceSegment)){
     if(events.some(d=>d.type==='fighter-damaged'&&d.attackerId===1&&d.segmentId===e.segmentId))extraHits++;
    }
    if(c.getSnapshot().fight.ended)break;
   }
   assert.ok(extraHits>0,type+' seed '+seed);
  }
 }finally{c.dispose();}
});
test('live multi-arm handoff preserves real Rapier joints and archived model resource identity',async()=>{
 await RAPIER.init();const world=new DebrisWorld(RAPIER),c=new LabSimulationCore();
 try{
  for(const type of types){
   const entry=roster.get(type),cfg=fixture(type,3),boss=cfg.fighters[1],count=boss.segmentIds.length;
   c.initialize(cfg);world.reset([],null,'ring',ring,[],new Map([[1,entry.anatomy]]));
   assert.ok(c.applyDamage({fighterId:1,segmentId:'L.arm.2.upperArm',amount:4}));
   for(const e of c.drainEvents())world.accept(e);
   assert.equal(world.branchCounts().segments,3);assert.ok(c.incapacitate(1));
   for(const e of c.drainEvents())world.accept(e);
   assert.equal(world.bodyCounts().dynamicBodies,count-3);assert.equal(world.bodyCounts().joints,count-4);
   for(let t=0;t<300;t++){world.step(FIXED_DT);world.syncBodies(c);}
   assert.ok(world.bodySnapshot()[0].settled);
   const identity={...unitIdentity(boss),unitId:entry.spec.id};
   const floor=readFloorHistory(JSON.parse(JSON.stringify(world.exportSettledFloor('ring',[],new Map(),new Map([[1,identity]])))),'ring');
   assert.equal(floor.visuals.length,count);assert.equal(new Set(floor.visuals.map(d=>d.segmentId)).size,count);
   const other=roster.get('boss-long').anatomy;
   for(const d of floor.visuals){
    assert.equal(d.unitType,type);assert.equal(d.unitId,entry.spec.id);
    assert.equal(bossMeshKey(roster,d.unitType,d.segmentId,{archived:true,unitId:d.unitId,liveUnit:other}),entry.anatomy.document.meshKeys?.[d.segmentId]??d.segmentId);
   }
   world.reset([],floor,'ring',ring,[],new Map([[1,other]]));assert.equal(world.snapshot().length,count);
  }
 }finally{world.dispose();c.dispose();}
});
