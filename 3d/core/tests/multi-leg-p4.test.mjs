import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {multiLegBossFighter} from '../dist/session/scaled-boss.js';
import {compileBossVariant} from '../dist/session/boss-variant.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const json=async path=>JSON.parse(await readFile(new URL('../../lab-next/'+path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2),patientPoses=await json('patient-poses.json');
const types=['boss-legs','boss-long_legs'];
const fixtures=await Promise.all(types.map(async type=>{
 const spec=await json('units/'+type+'/p4-anatomy-extension.json'),unit=compileBossVariant(type,spec),boss=multiLegBossFighter(config.fighters[1],config.patientScale,type,spec);
 return {type,spec,unit,boss,config:{...config,patientPoses,fighters:[config.fighters[0],boss].map((f,i)=>({...f,origin:[0,0,i===0?2:-2],yawRad:i===0?0:Math.PI}))}};
}));
const cmd=(id,forward=0,yawDelta=0,strafe=0,extra={})=>({fighterId:id,forward,turn:0,sprint:false,player:{yawDelta,pitch:0,crouch:false,strafe},...extra});
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const footId=id=>id.endsWith('.2')?id+'.foot':id[0]+'.foot';
const all=['L.leg','R.leg','L.leg.2','R.leg.2'];
function checkFeet(s,previous,moving){
 const feet=s.footStates[1],parts=s.rigSegments[1];
 assert.ok(feet.filter(f=>f.moving).length<=1);
 assert.equal(new Set(feet.map(f=>f.limbId)).size,feet.length);
 for(const f of feet){
  const p=parts.find(p=>p.id===footId(f.limbId));assert.ok(p,f.limbId);near(distance(f.point,p.a),0);
  if(!f.moving)near(f.point[1]-p.radius,0);else moving?.add(f.limbId);
  const old=previous?.footStates[1].find(v=>v.limbId===f.limbId);
  if(old&&!old.moving&&!f.moving){assert.equal(f.point[0],old.point[0]);assert.equal(f.point[2],old.point[2]);}
 }
 return feet.length;
}
test('four independent world anchors drive live P4 travel without changing lengths or planted XZ',t=>{
 for(const f of fixtures){const c=new LabSimulationCore();try{
  c.initialize(f.config);let before=c.getSnapshot(),start=before.roots[6],lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)])),moving=new Set();
  assert.equal(before.rigSegments[1].length,f.boss.segmentIds.length);assert.equal(checkFeet(before),4);
  const time=performance.now();
  for(let i=0;i<180;i++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,.4)]});
   const s=c.getSnapshot();assert.equal(s.postures[1],'upright');assert.equal(checkFeet(s,before,moving),4);
   assert.ok(s.footStates[1].filter(p=>!p.moving).length>=3);
   for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
   if(i%30===0)assert.deepEqual(c.getSnapshot(),s,'snapshot must not advance anchors');
   c.drainEvents();before=s;
  }
  assert.ok(before.roots[6]-start>.8,f.type);assert.ok(before.stepCounts[1]>=8);
  assert.deepEqual([...moving].sort(),all.slice().sort());
  t.diagnostic(f.type+' 180 ticks with assertions: '+((performance.now()-time)/180).toFixed(3)+' ms/tick');
 }finally{c.dispose();}}
});
test('native navigation handles turn, reverse and strafe with the same four planted-foot identities',()=>{
 for(const f of fixtures){const c=new LabSimulationCore();try{
  c.initialize(f.config);let before=c.getSnapshot(),start=before.roots.slice(),moving=new Set();
  for(let i=0;i<180;i++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,i<60?.3:i<120?-.2:0,i<120?.004:0,i>=120?.3:0)]});
   const s=c.getSnapshot();assert.equal(checkFeet(s,before,moving),4);assert.equal(s.hopPhases[1],'idle');before=s;c.drainEvents();
  }
  const angle=Math.atan2(Math.sin(before.roots[7]-start[7]),Math.cos(before.roots[7]-start[7]));
  assert.ok(angle>.3);assert.ok(Math.abs(before.roots[4]-start[4])>.1);assert.deepEqual([...moving].sort(),all.slice().sort());
 }finally{c.dispose();}}
});
test('detaching either primary or extra leg removes its anchor immediately and three remaining legs can step',()=>{
 for(const f of fixtures)for(const lost of ['L.upperLeg','L.leg.2.upperLeg']){
  const c=new LabSimulationCore();try{
   c.initialize(f.config);const initial=c.getSnapshot(),limb=f.unit.limbs.limbs.find(l=>l.chain[0]===lost);
   assert.ok(c.applyDamage({fighterId:1,segmentId:lost,amount:4}));
   let before=c.getSnapshot();assert.equal(before.footStates[1].length,3);assert.ok(!before.footStates[1].some(p=>p.limbId===limb.id));
   assert.equal(before.stamina[1].maximum,87.5);assert.equal(before.rigSegments[1].length,initial.rigSegments[1].length-3);
   const detached=c.drainEvents().find(e=>e.type==='segment-detached');
   assert.deepEqual(detached.detachedParts.map(p=>p.id),limb.chain);
   for(let i=0;i<180;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,.35)]});const s=c.getSnapshot();
    assert.equal(s.mobilityModes[1],'biped');assert.equal(s.postures[1],'upright');
    assert.equal(checkFeet(s,before),3);assert.ok(s.footStates[1].filter(p=>!p.moving).length>=2);
    assert.ok(limb.chain.every(id=>!s.rigSegments[1].some(p=>p.id===id)));
    before=s;c.drainEvents();
   }
   assert.ok(before.roots[6]-initial.roots[6]>.1);assert.ok(before.stepCounts[1]>0);
   assert.ok(c.incapacitate(1));const event=c.drainEvents().find(e=>e.type==='fighter-incapacitated'&&e.fighterId===1);
   assert.equal(event.bodyPose.length,initial.rigSegments[1].length-3);
   assert.equal(new Set(event.bodyPose.map(p=>p.id)).size,event.bodyPose.length);
   assert.equal(c.getSnapshot().footStates[1].length,0);
  }finally{c.dispose();}
 }
});
test('severe damage preserves surviving IDs; no-legged case uses the existing crawl, not a second controller',()=>{
 for(const f of fixtures)for(const lost of [
  ['L.upperLeg','R.upperLeg'],['L.upperLeg','R.upperLeg','L.leg.2.upperLeg'],['L.upperLeg','R.upperLeg','L.leg.2.upperLeg','R.leg.2.upperLeg']
 ]){const c=new LabSimulationCore();try{
  c.initialize(f.config);for(const id of lost)assert.ok(c.applyDamage({fighterId:1,segmentId:id,amount:4}));
  const count=4-lost.length;let s=c.getSnapshot();assert.equal(s.footStates[1].length,count);
  const start=s.roots[6];
  for(let i=0;i<180;i++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,.35,0,0,{attack:true,attackKind:'leg',jump:true,sprint:true})]});s=c.getSnapshot();
   assert.equal(s.rigSegments[1].length,f.boss.segmentIds.length-3*lost.length);
   assert.equal(s.footStates[1].length,count);assert.ok(s.rigSegments[1].every(p=>[...p.a,...p.b].every(Number.isFinite)));
   assert.ok(!c.drainEvents().some(e=>e.type==='combat-windup'&&e.fighterId===1),'internal locomotion admission must not use a two-leg strike');
  }
  assert.equal(s.stamina[1].maximum,100-12.5*lost.length);
  if(count===1){assert.equal(s.mobilityModes[1],'single-support');assert.equal(s.stepCounts[1],0);}
  if(count===0){assert.equal(s.mobilityModes[1],'arm-crawl');assert.equal(s.postures[1],'prone');assert.ok(s.roots[6]-start>.1);}
 }finally{c.dispose();}}
});
