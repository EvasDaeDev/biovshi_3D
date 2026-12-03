import {fitSharedAnatomy} from '../dist/rig/shared-anatomy.js';
import {withPublishedSockets} from '../dist/session/published-unit.js';
import {relocateLimbAnchor} from '../dist/session/limb-attachment.js';
import {reparentUnitSegment} from '../../lab-next/unit-authoring.js';
import {PublishedCombatPolicy} from '../dist/combat/published-combat-policy.js';
import {resolvePublishedRound} from '../../lab-next/published-units.js';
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
 const arm=anatomy.segments.find(p=>p.id==='L.upperArm');arm.nominalLength=.42;arm.collider={radius:.15,length:.2};
 const publication=compilePublishedUnit('basic',{schemaVersion:1,unitType:'basic',anatomy,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses});
 const fitted=withPublishedDimensions(poses,publication.unit,stock);
 assert.equal(fitted.slots.tPose.find(p=>p.id==='L.upperArm').collider.radius,.15*PATIENT_SCALE);
 assert.equal(fitted.slots.tPose.find(p=>p.id==='L.upperArm').length,.42*PATIENT_SCALE);
 const c=new LabSimulationCore(),cfg=createAuthoredCombatConfig(7,ring,2);
 try{
  const storage={getItem(){throw Error('Published defaults must not read localStorage');}};
  const resolved=resolvePublishedRound(cfg,poses,{getPublished:type=>type==='basic'?publication:null},storage,null,PATIENT_SCALE);
  assert.deepEqual(resolved.fighters[0].publishedBehavior,publication.behavior);
  c.initialize({...cfg,fighters:resolved.fighters,patientPoses:resolved.patientPoses});
  c.step(FIXED_DT,{commands:[]});const s=c.getSnapshot(),p=s.rigSegments[0].find(p=>p.id==='L.upperArm');
  assert.ok(Math.abs(p.collider.radius-.15*cfg.patientScale)<1e-8);
  assert.ok(Math.abs(Math.hypot(...p.a.map((v,i)=>v-p.b[i]))-.42*cfg.patientScale)<1e-7);
  assert.equal(s.health[0].segments.find(p=>p.id==='L.upperArm').maxHp,8);
 }finally{c.dispose();}
});
test('published extended boss loads through catalog, validates extensions, rejects unsupported base bind',async()=>{
 const type='boss-long_arms',catalog=await read('catalog.json'),spec=await read(catalog.units[type].p4Extension),stock=publishedBaseline(type,spec),anatomy=structuredClone(stock.document);
 anatomy.segments.find(p=>p.id==='L.arm.2.lowerArm').collider={radius:.12,length:.2};
 const packet={schemaVersion:1,unitType:type,anatomy,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses,extensionPoses:{schemaVersion:1,unitType:type,slots:{stance:{'abdomen.ext.1':[.1,0,0]}}}};
 const publication=compilePublishedUnit(type,packet,spec);
 assert.equal(publication.unit.anatomy.get('L.arm.2.lowerArm').collider.radius,.12);
 catalog.published={[type]:type+'/published.json'};
 const roster=await loadP4BossRoster(p=>p==='catalog.json'?catalog:p===catalog.published[type]?packet:read(p));
 assert.equal(roster.getPublished(type).unit.document.id,type);
 const cfg=createAuthoredCombatConfig(7,ring,2),boss=roster.fighter(cfg.fighters[1],cfg.patientScale,type);
 const c=new LabSimulationCore();
 try{
  const resolved=resolvePublishedRound({...cfg,fighters:[cfg.fighters[0],boss]},poses,roster,{getItem:()=>null},'stock',PATIENT_SCALE);
  assert.deepEqual(resolved.fighters[1].extensionPoses,publication.extensionPoses);
  c.initialize({...cfg,fighters:resolved.fighters,patientPoses:resolved.patientPoses});
  c.step(FIXED_DT,{commands:[]});assert.equal(c.getSnapshot().rigSegments[1].length,28);
  assert.ok(Math.abs(c.getSnapshot().rigSegments[1].find(p=>p.id==='L.arm.2.lowerArm').collider.radius-.12*boss.patientScale)<1e-8);
 }finally{c.dispose();}
 const bad=structuredClone(packet);bad.anatomy.joints.find(p=>p.id==='L.upperArm').bind[0]+=.1;
 assert.throws(()=>compilePublishedUnit(type,bad,spec),/bind\/limits/);
});

test('published poses are public defaults; local override is explicitly opt-in',()=>{
 const stock=publishedBaseline('basic'),anatomy=structuredClone(stock.document),custom=structuredClone(poses);
 custom.slots.punch.find(p=>p.id==='R.upperArm').rotation=[.3,0,0];
 const publication=compilePublishedUnit('basic',{schemaVersion:1,unitType:'basic',anatomy,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses:custom});
 const roster={getPublished:type=>type==='basic'?publication:null},cfg=createAuthoredCombatConfig(7,ring,2),draft=structuredClone(poses);
 draft.slots.punch.find(p=>p.id==='R.upperArm').rotation=[.6,0,0];
 const storage={getItem:()=>JSON.stringify(draft)};
 const rotation=mode=>resolvePublishedRound(cfg,poses,roster,storage,mode,PATIENT_SCALE).patientPoses.slots.punch.find(p=>p.id==='R.upperArm').rotation;
 assert.deepEqual(rotation(null),[.3,0,0]);assert.deepEqual(rotation('stock'),[.3,0,0]);assert.deepEqual(rotation('local'),[.6,0,0]);
});

test('published policy respects reserve hysteresis, decision interval and channel budget',()=>{
 const policy=new PublishedCombatPolicy({...DEFAULT_UNIT_COMBAT_PROFILE,restBelow:.3,resumeAbove:.7,decisionTicks:18,maxChannels:1,kickBias:.4,injuryBias:.2});
 assert.equal(policy.updateReserve(.29),true);assert.equal(policy.updateReserve(.69),true);assert.equal(policy.canDecide(100),false);
 assert.equal(policy.updateReserve(.7),false);assert.equal(policy.canDecide(100),true);
 policy.checked(100);assert.equal(policy.canDecide(117),false);assert.equal(policy.canDecide(118),true);
 assert.equal(policy.allowsSecondary,false);assert.equal(policy.standoff,.85);
 assert.ok(Math.abs(policy.score('leg',1,2)-.5)<1e-9);assert.ok(Math.abs(policy.score('arm',1,2)-.1)<1e-9);
 const two=new PublishedCombatPolicy({...DEFAULT_UNIT_COMBAT_PROFILE,maxChannels:3});
 assert.equal(two.allowsSecondary,true);
});

test('additional limb root can move to another spine segment with both graphs and cut rules',async()=>{
 const type='boss-long_arms',catalog=await read('catalog.json'),spec=await read(catalog.units[type].p4Extension),stock=publishedBaseline(type,spec);
 const limb=stock.limbs.get('L.arm.2'),anchor=spec.segments.find(p=>p.id!==limb.anchor).id;
 const doc=reparentUnitSegment(stock.document,limb.chain[0],anchor,anchor,.4,0);
 const publication=compilePublishedUnit(type,{schemaVersion:1,unitType:type,anatomy:doc,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses},spec);
 assert.equal(publication.unit.limbs.get(limb.id).anchor,anchor);
 assert.equal(publication.unit.transforms.get(limb.chain[0]).parent,anchor);
 assert.equal(publication.unit.anatomy.get(limb.chain[0]).parent,anchor);
 for(const p of stock.anatomy.segments){
  if(limb.chain.includes(p.id))continue;
  const cut=publication.unit.damage.get(p.id).sever;
  assert.equal(cut.includes(anchor),limb.chain.every(id=>cut.includes(id)),p.id);
 }
 const cfg=createAuthoredCombatConfig(7,ring,2),roster=await loadP4BossRoster(async p=>p==='catalog.json'?{...catalog,published:{[type]:type+'/published.json'}}:p===type+'/published.json'?{schemaVersion:1,unitType:type,anatomy:doc,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses}:read(p));
 const resolved=resolvePublishedRound({...cfg,fighters:[cfg.fighters[0],roster.fighter(cfg.fighters[1],cfg.patientScale,type)]},poses,roster,{getItem:()=>null},'stock',PATIENT_SCALE);
 const c=new LabSimulationCore();try{
  c.initialize({...cfg,fighters:resolved.fighters,patientPoses:resolved.patientPoses});
  for(let i=0;i<60;i++)c.step(FIXED_DT,{commands:[]});
  assert.equal(c.getSnapshot().rigSegments[1].length,28);
 }finally{c.dispose();}
});

test('native shoulder socket moves the whole arm in the current parent frame, not its length',()=>{
 const stock=publishedBaseline('basic'),doc=structuredClone(stock.document),id='L.upperArm';
 doc.transforms.find(p=>p.id===id).offset=[0,.12,0];
 const publication=compilePublishedUnit('basic',{schemaVersion:1,unitType:'basic',anatomy:doc,behavior:DEFAULT_UNIT_COMBAT_PROFILE,poses});
 const rig=stock.joints.solve([0,0,0]).segments;
 const fit=fitSharedAnatomy(rig,withPublishedSockets(undefined,publication.unit,stock));
 const before=new Map(rig.map(p=>[p.id,p])),after=new Map(fit.map(p=>[p.id,p]));
 const delta=p=>after.get(p).a.map((v,i)=>v-before.get(p).a[i]);
 for(const part of ['L.upperArm','L.lowerArm','L.hand'])assert.ok(Math.abs(delta(part)[0]-.12)<1e-8,part);
 assert.deepEqual(after.get('R.upperArm'),before.get('R.upperArm'));
 const cfg=createAuthoredCombatConfig(7,ring,2),c=new LabSimulationCore();try{
  const resolved=resolvePublishedRound(cfg,poses,{getPublished:type=>type==='basic'?publication:null}, {getItem:()=>null},'stock',PATIENT_SCALE);
  c.initialize({...cfg,fighters:resolved.fighters,patientPoses:resolved.patientPoses});
  for(let i=0;i<60;i++)c.step(FIXED_DT,{commands:[]});
  assert.ok(c.getSnapshot().rigSegments.flat().every(p=>[...p.a,...p.b].every(Number.isFinite)));
 }finally{c.dispose();}
});
