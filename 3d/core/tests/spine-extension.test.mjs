import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {scaledBossFighter} from '../dist/session/scaled-boss.js';
import {compileSpineExtension,extendSpinePose} from '../dist/session/spine-extension.js';
import {DamageState} from '../dist/combat/damage.js';
import {OilState} from '../dist/combat/oil.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2);
const fighter=scaledBossFighter(config.fighters[1],config.patientScale),base=fighter.unitAnatomy;
const spec=JSON.parse(await readFile(new URL('../../lab-next/units/boss-long/p4-spine-extension.json',import.meta.url),'utf8'));
const ext=compileSpineExtension(base,spec),ids=ext.segmentIds;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const length=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
const command=(id,extra={})=>({fighterId:id,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false},...extra});
test('extended resource preserves the girdles, limbs and approved base balance, with distinct spine IDs',()=>{
 const {unit}=ext;assert.equal(unit.anatomy.segments.length,20);assert.equal(ids.length,3);
 for(const p of base.segments){const expected=p.id==='chest'?{...p,parent:ids.at(-1)}:p;assert.deepEqual(unit.anatomy.get(p.id),expected);assert.equal(unit.damage.get(p.id).maxHp,base.damage.hp[p.id]);}
 assert.deepEqual(unit.document.limbs,base.limbs);assert.deepEqual(unit.document.damage.vitalSegments,base.damage.vitalSegments);assert.deepEqual(unit.document.damage.failureSegments,base.damage.failureSegments);assert.equal(unit.damage.traumaThreshold,55);
 for(const [i,id] of ids.entries()){
  const parent=i===0?'abdomen':ids[i-1];assert.equal(unit.anatomy.get(id).parent,parent);assert.equal(unit.transforms.get(id).parent,parent);assert.equal(unit.damage.get(id).maxHp,4);assert.equal(ext.meshKeys.get(id),'abdomen');assert.deepEqual(unit.joints.get(id).min,spec.segments[i].joint.min);
 }
 assert.equal(unit.transforms.get('chest').parent,ids.at(-1));
 const pose=unit.joints.solve([0,0,0]).segments;assert.equal(pose.length,20);
 assert.throws(()=>compileSpineExtension(base,{...spec,segments:[spec.segments[0],spec.segments[0]]}),/Invalid spine extension segment/);
 assert.throws(()=>compileSpineExtension(base,{...spec,segments:[{...spec.segments[0],id:'chest'}]}),/Invalid spine extension segment/);
});
test('new IDs own damage and existing lower-body separation and oil contracts',()=>{
 const all=ext.unit.anatomy.segments.map(p=>p.id),damage=new DamageState(all,ext.unit.damage);
 assert.equal(damage.apply(ids[1],1,0).remainingHP,3);assert.equal(damage.snapshot().segments.find(p=>p.id===ids[0]).hp,4);
 const result=damage.apply(ids[1],3,60);assert.equal(result.detached[0],ids[0]);assert.ok(result.detached.includes('abdomen'));assert.ok(result.detached.includes('pelvis'));assert.ok(!result.detached.includes('chest'));
 const active=all.filter(id=>!result.detached.includes(id)),oil=new OilState(ext.unit.oil);
 oil.cut(result.detached[0],result.detached,active,60,()=>0);assert.deepEqual(oil.snapshot().wounds,[ids[0]]);assert.equal(ext.unit.oil.socket(ids[0]).parent,ids[1]);
});
test('geometry extends real accepted P4 samples without altering lengths, planted feet or original simulation',()=>{
 const c=new LabSimulationCore(),reference=new LabSimulationCore();
 const fixture={...config,fighters:config.fighters.map((f,i)=>({...i===1?fighter:f,origin:[0,0,i===0?2:-2],yawRad:i===0?0:Math.PI}))};
 try{
  c.initialize(fixture);reference.initialize(fixture);let sampled=0;const phases=new Set();
  for(let t=0;t<240;t++){
   const input={commands:[command(0),command(1,{forward:t<60?.5:0,jump:t===65,attack:t===140||t===195,attackKind:t===140?'arm':'head',player:{yawDelta:0,pitch:-.5,crouch:t>=95&&t<115}})]};
   c.step(FIXED_DT,input);reference.step(FIXED_DT,input);const snapshot=c.getSnapshot(),pose=snapshot.rigSegments[1];
   assert.deepEqual(snapshot,reference.getSnapshot());assert.deepEqual(c.drainEvents(),reference.drainEvents());
   if(pose.length!==17)continue;phases.add(snapshot.hopPhases[1]);
   const result=extendSpinePose(pose,ext,fighter.patientScale),byId=new Map(result.map(p=>[p.id,p]));assert.equal(result.length,20);
   for(const p of pose){const q=byId.get(p.id);near(length(p),length(q));if(!ext.upperIds.has(p.id))assert.deepEqual(q,p);else for(let i=0;i<3;i++)near(q.a[i]-p.a[i],q.b[i]-p.b[i]);}
   let previous=byId.get('abdomen');for(const id of ids){const p=byId.get(id);assert.deepEqual(p.a,previous.b);near(length(p),ext.unit.anatomy.get(id).nominalLength*fighter.patientScale);previous=p;}
   const delta=byId.get('chest').a.map((v,i)=>v-pose.find(p=>p.id==='chest').a[i]);near(Math.hypot(...delta),spec.segments.reduce((n,p)=>n+p.length,0)*fighter.patientScale);sampled++;
  }
  assert.equal(sampled,240);assert.ok(phases.has('flight'));assert.throws(()=>extendSpinePose(c.getSnapshot().rigSegments[1].slice(1),ext,fighter.patientScale),/complete P4 source pose/);
 }finally{c.dispose();reference.dispose();}
});
