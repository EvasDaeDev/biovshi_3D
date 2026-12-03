import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compilePublishedUnit,withPublishedDimensions,publishedBaseline} from '../dist/session/published-unit.js';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {DEFAULT_UNIT_COMBAT_PROFILE} from '../dist/combat/unit-combat-profile.js';
import {PATIENT_SCALE} from '../dist/rig/patient-scale.js';
import {loadP4BossRoster} from '../../lab-next/p4-boss-roster.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const read=async p=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const {ring}=await buildLocationCatalog(),poses=ring.patientPoses;
test('published ordinary unit changes physical capsule and HP without localStorage',()=>{
 const stock=publishedBaseline('basic'),anatomy=structuredClone(stock.document);
 anatomy.damage.hp['L.upperArm']=8;
 anatomy.segments.find(p=>p.id==='L.upperArm').collider={radius:.15,length:.2};
 const publication=compilePublishedUnit('basic',{schemaVersion:1,unitType:'basic',anatomy,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses});
 const fitted=withPublishedDimensions(poses,publication.unit,stock);
 assert.equal(fitted.slots.tPose.find(p=>p.id==='L.upperArm').collider.radius,.15*PATIENT_SCALE);
 const c=new LabSimulationCore(),cfg=createAuthoredCombatConfig(7,ring,2);
 try{
  c.initialize({...cfg,fighters:cfg.fighters.map((f,i)=>i===0?{...f,publishedAnatomy:anatomy,patientPoses:fitted}:f)});
  c.step(FIXED_DT,{commands:[]});const s=c.getSnapshot(),p=s.rigSegments[0].find(p=>p.id==='L.upperArm');
  assert.ok(Math.abs(p.collider.radius-.15*cfg.patientScale)<1e-8);
  assert.equal(s.health[0].segments.find(p=>p.id==='L.upperArm').maxHp,8);
 }finally{c.dispose();}
});
test('published extended boss loads through catalog, validates extensions, rejects unsupported base bind',async()=>{
 const type='boss-long_arms',catalog=await read('catalog.json'),spec=await read(catalog.units[type].p4Extension),stock=publishedBaseline(type,spec),anatomy=structuredClone(stock.document);
 anatomy.segments.find(p=>p.id==='L.arm.2.lowerArm').collider={radius:.12,length:.2};
 const packet={schemaVersion:1,unitType:type,anatomy,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses,extensionPoses:{schemaVersion:1,unitType:type,slots:{stance:{'abdomen.ext.1':[.1,0,0]}}}};
 const publication=compilePublishedUnit(type,packet,spec);
 assert.equal(publication.unit.anatomy.get('L.arm.2.lowerArm').collider.radius,.12);
 catalog.units[type].published=type+'/published.json';
 const roster=await loadP4BossRoster(p=>p==='catalog.json'?catalog:p===catalog.units[type].published?packet:read(p));
 assert.equal(roster.getPublished(type).unit.document.id,type);
 const cfg=createAuthoredCombatConfig(7,ring,2),boss=roster.fighter(cfg.fighters[1],cfg.patientScale,type);
 const c=new LabSimulationCore();
 try{
  c.initialize({...cfg,fighters:[cfg.fighters[0],{...boss,publishedAnatomy:anatomy,patientPoses:withPublishedDimensions(poses,publication.unit,stock),extensionPoses:publication.extensionPoses}]});
  c.step(FIXED_DT,{commands:[]});assert.equal(c.getSnapshot().rigSegments[1].length,28);
  assert.ok(Math.abs(c.getSnapshot().rigSegments[1].find(p=>p.id==='L.arm.2.lowerArm').collider.radius-.12*boss.patientScale)<1e-8);
 }finally{c.dispose();}
 const bad=structuredClone(packet);bad.anatomy.joints.find(p=>p.id==='L.upperArm').bind[0]+=.1;
 assert.throws(()=>compilePublishedUnit(type,bad,spec),/bind\/limits/);
});
