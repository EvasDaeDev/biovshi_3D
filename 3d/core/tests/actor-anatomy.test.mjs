import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT,standardUnit} from '../dist/index.js';
const json=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog();
const document=standardUnit('basic').document;
const command=(i)=>({fighterId:0,forward:i<40?1:0,turn:0,sprint:i<40,jump:i===15,attack:[15,65,125].includes(i),attackKind:i<40?'head':i<100?'leg':'arm',player:{yawDelta:i<40?.005:0,pitch:-.25,crouch:i>=95&&i<120,strafe:0}});
const fixture=(count=2)=>createAuthoredCombatConfig(7,ring,count);
const explicit=config=>({...config,fighters:config.fighters.map(f=>({...f,unitAnatomy:document}))});
function pair(a,b,config,n=180){
 a.initialize(config);b.initialize(explicit(config));
 assert.deepEqual(a.getSnapshot(),b.getSnapshot());
 for(let i=0;i<n;i++){
  const input={commands:[command(i)]};a.step(FIXED_DT,input);b.step(FIXED_DT,input);
  if(i===90){const hit={fighterId:0,segmentId:'L.hand',amount:3};assert.equal(a.applyDamage(hit),b.applyDamage(hit));}
  const snapshot=a.getSnapshot();
  assert.deepEqual(snapshot,b.getSnapshot(),`snapshot ${i}`);assert.deepEqual(a.drainEvents(),b.drainEvents(),`events ${i}`);
  for(const route of snapshot.routes)for(const point of route)assert.deepEqual(Object.keys(point).sort(),['x','z']);
 }
}
test('explicit standard anatomy preserves the P4 snapshot and event sequence',()=>{
 for(const count of [2,4]){
  const a=new LabSimulationCore(),b=new LabSimulationCore();
  try{pair(a,b,fixture(count));}finally{a.dispose();b.dispose();}
 }
});
test('individual damage and oil policy use the existing actor state, without shared mutable HP',()=>{
 const config=fixture(),custom=structuredClone(document);custom.id='custom-patient';custom.damage.hp['L.hand']=5;custom.damage.traumaThreshold=50;custom.leaks['L.hand']=null;
 const core=new LabSimulationCore();
 try{
  core.initialize({...config,fighters:config.fighters.map((f,i)=>({...f,unitAnatomy:i===0?custom:document}))});
  custom.damage.hp['L.hand']=99;
  const hand=i=>core.getSnapshot().health[i].segments.find(p=>p.id==='L.hand');
  assert.equal(hand(0).hp,5);assert.equal(hand(1).hp,3);assert.equal(core.getSnapshot().health[0].baseEndurance,50);
  assert.equal(core.applyDamage({fighterId:0,segmentId:'L.hand',amount:5}),true);
  assert.equal(hand(0).attached,false);assert.equal(hand(1).attached,true);assert.equal(hand(1).hp,3);
  assert.deepEqual(core.getSnapshot().oil[0].wounds,[]);
  assert.equal(core.applyDamage({fighterId:1,segmentId:'L.hand',amount:3}),true);
  assert.deepEqual(core.getSnapshot().oil[1].wounds,['L.hand']);
  assert.equal(core.getSnapshot().stamina[0].maximum,95);assert.equal(core.getSnapshot().stamina[1].maximum,95);
  assert.equal(core.drainEvents().filter(e=>e.type==='segment-detached').length,2);
 }finally{core.dispose();}
});
test('unsupported resource cannot replace a live world or silently drop geometry',async()=>{
 const config=fixture(),core=new LabSimulationCore(),boss=await json('../../lab-next/units/boss-arms/anatomy.json');
 const badDimension=structuredClone(document);badDimension.segments[0].radius+=.01;
 const badPolicy=structuredClone(document);badPolicy.damage.vitalSegments=['neck'];
 try{
  core.initialize(config);core.step(FIXED_DT,{commands:[]});const before=core.getSnapshot();
  for(const [resource,error] of [[boss,/geometry or topology/],[badDimension,/geometry or topology/],[badPolicy,/damage topology/]]){
   assert.throws(()=>core.initialize({...config,fighters:config.fighters.map((f,i)=>i===0?{...f,unitAnatomy:resource}:f)}),error);
   assert.deepEqual(core.getSnapshot(),before);
  }
  assert.throws(()=>core.initialize({...config,fighters:config.fighters.map((f,i)=>i===0?{...f,unitAnatomy:document,segmentIds:[...f.segmentIds,'unknown']}:f)}),/Unknown active segment/);
  assert.deepEqual(core.getSnapshot(),before);
 }finally{core.dispose();}
});
