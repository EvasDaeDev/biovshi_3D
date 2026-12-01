import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT,compileUnitAnatomy} from '../dist/index.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import {advanceCombatStep} from '../../lab-next/combat-step.js';
const {ring}=await buildLocationCatalog(),base=createAuthoredCombatConfig(7,ring,2);
const names=['boss-brute','boss-long'];
const docs=new Map(await Promise.all(names.map(async name=>[name,JSON.parse(await readFile(new URL('../../lab-next/units/'+name+'/anatomy.json',import.meta.url),'utf8'))])));
const fixture=(name,gap=2.4)=>({...base,fighters:base.fighters.map((f,i)=>({...f,origin:[0,0,i===0?gap/2:-gap/2],yawRad:i===0?0:Math.PI,...(i===1?{unitAnatomy:docs.get(name),segmentIds:docs.get(name).segments.map(p=>p.id)}:{})}))});
const cmd=(fighterId,extra={})=>({fighterId,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:-.2,crouch:false},...extra});
const idle={commands:[cmd(0),cmd(1)]};
test('two articulated bosses fight with actual dimensions, damage and sources in LabSimulationCore',()=>{
 for(const name of names){
  const c=new LabSimulationCore(),doc=docs.get(name);
  try{
   c.initialize(fixture(name,.85));const initial=c.getSnapshot(),events=[];
   assert.equal(initial.health[1].baseEndurance,70);assert.equal(initial.health[0].baseEndurance,35);
   assert.equal(initial.rigSegments[1].length,doc.segments.length);assert.equal(initial.supports[1].contacts.length,2);
   for(let i=0;i<180;i++){c.step(FIXED_DT,{commands:[cmd(0,{attack:i%60===1,attackKind:'arm'}),cmd(1,{attack:i%60===1,attackKind:'arm',player:{yawDelta:0,pitch:-.45,crouch:false}})]});events.push(...c.drainEvents());}
   assert.ok(events.some(e=>e.type==='fighter-damaged'&&e.attackerId===0&&e.fighterId===1),name);
   assert.ok(events.some(e=>e.type==='fighter-damaged'&&e.attackerId===1&&e.fighterId===0),name);
   assert.ok(events.filter(e=>e.type==='strike-contact'&&e.attackerId===1).every(e=>doc.segments.some(p=>p.id===e.sourceSegment)));
   assert.ok(c.getSnapshot().rigSegments[1].every(p=>doc.segments.some(d=>d.id===p.id)));
  }finally{c.dispose();}
 }
});
test('existing AI, gait and actual damage handoff work on biped boss resources',()=>{
 for(const name of names){
  const c=new LabSimulationCore(),doc=docs.get(name);
  try{
   c.initialize(fixture(name));const events=[];
   // The new global stamina rates change the time to the first real
   // contact. Keep both original resources and seed; bound the search.
   for(let i=0;i<1200;i++){c.step(FIXED_DT,{commands:[]});events.push(...c.drainEvents());if(events.some(e=>e.type==='strike-contact'&&e.attackerId===1))break;}
   assert.ok(events.some(e=>e.type==='combat-windup'&&e.fighterId===1),name);
   assert.ok(events.some(e=>e.type==='strike-contact'&&e.attackerId===1),name);
   c.initialize(fixture(name,4));let flight=0;
   for(let i=0;i<300;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{forward:i<40?1:i>=200?-.5:0,sprint:i<40,jump:i===70,player:{yawDelta:i>=130&&i<170?.015:0,pitch:-.2,crouch:i>=100&&i<130}})]});
    const s=c.getSnapshot();if(s.hopPhases[1]==='flight')flight++;
    for(const p of s.rigSegments[1])assert.ok(Math.abs(Math.hypot(...p.a.map((v,j)=>p.b[j]-v))-doc.segments.find(v=>v.id===p.id).nominalLength)<1e-6);
    c.drainEvents();
   }
   assert.ok(flight>0);assert.ok(c.getSnapshot().stepCounts[1]>0);
   assert.ok(c.applyDamage({fighterId:1,segmentId:'L.arm.1.lower',amount:100}));
   assert.deepEqual(c.drainEvents().find(e=>e.type==='segment-detached').detachedParts.map(p=>p.id),['L.arm.1.lower','L.arm.1.tip']);
   assert.equal(c.getSnapshot().stamina[1].maximum,90);
   assert.ok(!c.getSnapshot().segmentIds[1].includes('L.arm.1.lower'));
   for(let i=0;i<100;i++){c.step(FIXED_DT,idle);c.drainEvents();}
   assert.ok(c.applyDamage({fighterId:1,segmentId:'head',amount:100}));
   const fall=c.drainEvents().find(e=>e.type==='fighter-incapacitated');assert.equal(fall.bodyPose.length,doc.segments.length-3);
   c.step(FIXED_DT,idle);assert.equal(c.getSnapshot().fight.winnerId,0);
  }finally{c.dispose();}
 }
});
test('one shared Rapier world settles actual boss joints and archives physical IDs',async()=>{
 await RAPIER.init();const c=new LabSimulationCore(),d=new DebrisWorld(RAPIER),unit=compileUnitAnatomy(docs.get('boss-brute'));
 try{
  c.initialize(fixture('boss-brute'));d.reset([],null,'boss-test',ring,[],new Map([[1,unit]]));
  advanceCombatStep(c,d,FIXED_DT,idle,{fighterId:1,segmentId:'L.arm.1.lower',amount:100});
  advanceCombatStep(c,d,FIXED_DT,idle,{fighterId:1,segmentId:'head',amount:100});
  assert.equal(d.incapacitated.counts().dynamicBodies,15);assert.equal(d.incapacitated.counts().joints,14);
  for(let i=0;i<300;i++)advanceCombatStep(c,d,FIXED_DT,idle);
  assert.equal(d.incapacitated.counts().dynamicBodies,0);assert.equal(c.getSnapshot().fight.winnerId,0);
  assert.ok(d.isFloorSettled());const archive=d.exportSettledFloor('boss-test');
  assert.equal(archive.visuals.length,18);assert.ok(archive.visuals.every(p=>unit.anatomy.get(p.segmentId)));assert.ok(archive.mounds.every(m=>m.height<=.300001));
 }finally{c.dispose();d.dispose();}
});
