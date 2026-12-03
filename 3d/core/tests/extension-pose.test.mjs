import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {multiLegBossFighter,multiArmBossFighter,longBossFighter} from '../dist/session/scaled-boss.js';
import {compileExtensionPose,applyExtensionPose,blendExtensionPose} from '../dist/rig/extension-pose.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
import {bossPoseOverrides,poseDraftKey,extensionPoseDraftKey} from '../../lab-next/pose-draft.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const json=async p=>JSON.parse(await readFile(new URL('../../lab-next/'+p,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog(),patientPoses=await json('patient-poses.json');
const cmd=id=>({fighterId:id,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false}});
const len=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i])),dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const types=['boss-long','boss-arms','boss-long_arms','boss-legs','boss-long_legs'];
test('named extension poses are independently validated, used in native combat and preserve physical segment lengths',async()=>{
 for(const type of types){
  const cfg=createAuthoredCombatConfig(7,ring,2),boss=type==='boss-long'?longBossFighter(cfg.fighters[1],cfg.patientScale,await json('units/boss-long/p4-spine-extension.json')):(type.endsWith('legs')?multiLegBossFighter:multiArmBossFighter)(cfg.fighters[1],cfg.patientScale,type,await json('units/'+type+'/p4-anatomy-extension.json'));
  const init=extra=>({...cfg,patientPoses,fighters:[{...cfg.fighters[0],origin:[0,0,3],yawRad:0},{...boss,origin:[0,0,-3],yawRad:Math.PI,...extra}]});
  const a=new LabSimulationCore(),b=new LabSimulationCore();try{
   a.initialize(init({}));const unit=a.actors[1].unit,raw=a.getSnapshot(),id='abdomen.ext.1',angle=[.12,0,0];
   const doc={schemaVersion:1,unitType:type,slots:{stance:{[id]:angle},stalk:{[id]:angle},punch:{[id]:angle}}};
   const profile=compileExtensionPose(doc,type,unit);
   assert.throws(()=>compileExtensionPose(doc,'wrong',unit));assert.throws(()=>compileExtensionPose({...doc,slots:{stance:{head:angle}}},type,unit));assert.throws(()=>compileExtensionPose({...doc,slots:{stance:{[id]:[99,0,0]}}},type,unit));
   assert.deepEqual(compileExtensionPose(JSON.parse(JSON.stringify(profile.document)),type,unit).document,profile.document);
   const preview=new UnitRigState(unit),neutral=preview.snapshot().segments;
   preview.setExtensionPose(profile,'stance');const previewParts=preview.snapshot().segments;
   assert.equal(previewParts.length,neutral.length);assert.ok(dist(neutral.find(p=>p.id==='head').a,previewParts.find(p=>p.id==='head').a)>.01);
   for(const p of previewParts)assert.ok(Math.abs(len(p)-len(neutral.find(q=>q.id===p.id)))<1e-7);
   const noHead=neutral.filter(p=>p.id!=='head');assert.ok(!applyExtensionPose(noHead,profile,blendExtensionPose(profile,[['stance',1]]),0).some(p=>p.id==='head'));
   b.initialize(init({extensionPoses:doc}));const edited=b.getSnapshot();
   assert.deepEqual(raw.rigSegments[0],edited.rigSegments[0]);assert.ok(dist(raw.rigSegments[1].find(p=>p.id==='head').a,edited.rigSegments[1].find(p=>p.id==='head').a)>.01,type);
   const lengths=new Map(raw.rigSegments[1].map(p=>[p.id,len(p)]));
   for(let t=0;t<120;t++){
    b.step(FIXED_DT,{commands:[cmd(0),{...cmd(1),forward:t<60?.3:0,attack:t>=60,attackKind:'arm'}]});const snap=b.getSnapshot();
    for(const p of snap.rigSegments[1]){assert.ok([...p.a,...p.b].every(Number.isFinite));assert.ok(Math.abs(len(p)-lengths.get(p.id))<1e-7,type+' '+p.id);}
    b.drainEvents();
   }
   const storage=new Map([[extensionPoseDraftKey(type),JSON.stringify(doc)],[poseDraftKey(type),JSON.stringify(patientPoses)]]),adapter={getItem:k=>storage.get(k)??null};
   const overrides=bossPoseOverrides(patientPoses,adapter,type,unit);
   assert.deepEqual(overrides.extensionPoses,profile.document);assert.ok(overrides.patientPoses);
   assert.deepEqual(bossPoseOverrides(patientPoses,adapter,'boss-brute',null),{});
   storage.set(extensionPoseDraftKey(type),JSON.stringify({...doc,unitType:'wrong'}));
   assert.equal(bossPoseOverrides(patientPoses,adapter,type,unit).extensionPoses,undefined);
  }finally{a.dispose();b.dispose();}
 }
});
