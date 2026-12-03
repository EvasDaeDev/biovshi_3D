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

const wideFixture=f=>({...f.config,fighters:f.config.fighters.map((p,i)=>({...p,origin:[0,0,i===0?3:-3]}))});
test('all six surviving-leg pairs can transfer weight and walk after two independent severings',t=>{
 const upperIds=['L.upperLeg','R.upperLeg','L.leg.2.upperLeg','R.leg.2.upperLeg'];
 for(const f of fixtures)for(let l=0;l<upperIds.length;l++)for(let r=l+1;r<upperIds.length;r++){
  const c=new LabSimulationCore();try{
   c.initialize(wideFixture(f));
   for(const id of [upperIds[l],upperIds[r]])assert.ok(c.applyDamage({fighterId:1,segmentId:id,amount:4}));
   let before=c.getSnapshot(),start=before.roots[6],lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)])),moving=new Set();
   assert.equal(before.footStates[1].length,2);
   for(let i=0;i<180;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,.35)]});const s=c.getSnapshot();
    assert.equal(s.postures[1],'upright');assert.equal(s.mobilityModes[1],'biped');
    assert.equal(checkFeet(s,before,moving),2);assert.ok(s.footStates[1].some(p=>!p.moving));
    for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
    before=s;c.drainEvents();
   }
   assert.ok(before.roots[6]-start>.70,f.type+' surviving pair '+l+'/'+r);
   assert.ok(before.stepCounts[1]>=8);
   assert.equal(moving.size,2);
   assert.equal(before.stamina[1].maximum,75);
   t.diagnostic(f.type+' lost '+upperIds[l]+' / '+upperIds[r]+': '+(before.roots[6]-start).toFixed(3)+' m');
  }finally{c.dispose();}
 }
});
test('four intact legs accelerate with the existing sprint request and expenditure, without losing three-foot stance',t=>{
 for(const f of fixtures){const c=new LabSimulationCore();try{
  const outcomes=[];
  for(const sprint of [false,true]){
   c.initialize(wideFixture(f));let before=c.getSnapshot(),start=before.roots[6],moving=new Set(),lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)]));
   const time=performance.now();
   for(let i=0;i<180;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,1,0,0,{sprint})]});
    const s=c.getSnapshot();assert.equal(checkFeet(s,before,moving),4);assert.ok(s.footStates[1].filter(p=>!p.moving).length>=3);
    for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
    assert.equal(s.hopPhases[1],'idle');before=s;c.drainEvents();
   }
   assert.equal(moving.size,4);
   outcomes.push({travel:before.roots[6]-start,steps:before.stepCounts[1],stamina:before.stamina[1].current});
   t.diagnostic(f.type+' sprint='+sprint+' '+((performance.now()-time)/180).toFixed(3)+' ms/tick with assertions');
  }
  assert.ok(outcomes[0].travel>2.5);
  assert.ok(outcomes[1].travel>outcomes[0].travel*1.35);
  assert.ok(outcomes[1].steps>outcomes[0].steps);
  near(outcomes[0].stamina,100);near(outcomes[1].stamina,79);
 }finally{c.dispose();}}
});
test('manual multi-leg crouch folds the knees with fixed feet and returns to standing',()=>{
 for(const f of fixtures){const c=new LabSimulationCore();try{
  c.initialize(f.config);let before=c.getSnapshot();
  const hip=s=>{const p=s.rigSegments[1].find(v=>v.id==='pelvis');return (p.a[1]+p.b[1])*.5;};
  const start=hip(before),lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)])),anchors=before.footStates[1];let low=start;
  for(let i=0;i<120;i++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,0,0,0,{player:{yawDelta:0,pitch:0,crouch:i<60}})]});
   const s=c.getSnapshot();assert.equal(checkFeet(s,before),4);
   assert.ok(s.footStates[1].every(p=>!p.moving));
   for(const foot of s.footStates[1]){const old=anchors.find(v=>v.limbId===foot.limbId);near(distance(foot.point,old.point),0);}
   for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
   low=Math.min(low,hip(s));before=s;c.drainEvents();
  }
  assert.ok(start-low>.25);assert.ok(Math.abs(hip(before)-start)<.05);assert.equal(before.stepCounts[1],0);
 }finally{c.dispose();}}
});

/** Airborne references are not contacts: snapshot reports the actual foot
 * geometry, not the next landing target. Grounded anchors remain unchanged. */
function checkHopFeet(s,previous,count){
 const feet=s.footStates[1],parts=s.rigSegments[1],flight=s.hopPhases[1]==='flight';
 assert.equal(feet.length,count);
 if(!flight)return checkFeet(s,previous);
 assert.equal(s.supports[1].contacts.length,0);assert.equal(s.supports[1].margin,null);
 for(const f of feet){const p=parts.find(p=>p.id===footId(f.limbId));assert.ok(p);assert.ok(f.moving);near(distance(f.point,p.a),0);assert.ok(p.a[1]-p.radius>=-1e-7);}
 return feet.length;
}
const upperLegIds=['L.upperLeg','R.upperLeg','L.leg.2.upperLeg','R.leg.2.upperLeg'];
test('manual four-leg jump uses native preparation, flight and absorption, landing anchors and one stamina charge',()=>{
 for(const f of fixtures)for(const drive of [0,.5,1]){
  const c=new LabSimulationCore();try{
   c.initialize(wideFixture(f));let before=c.getSnapshot(),start=before.roots[6],lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)]));
   const phases=[];let flight=0,lift=0,stamina=100,landing=0;
   for(let i=0;i<120;i++){
    const attack=before.hopPhases[1]==='flight';
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,drive,0,0,{jump:i<90,attack,attackKind:'leg'})]});
    const s=c.getSnapshot(),phase=s.hopPhases[1];assert.equal(s.postures[1],'upright');checkHopFeet(s,before,4);
    if(phase!==before.hopPhases[1]){phases.push(phase);if(phase==='pause')landing=s.roots[6]-start;}
    if(phase==='flight'){flight++;for(const foot of s.footStates[1]){const p=s.rigSegments[1].find(v=>v.id===footId(foot.limbId));lift=Math.max(lift,p.a[1]-p.radius);}}
    for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
    if(i%20===0)assert.deepEqual(c.getSnapshot(),s);
    assert.ok(!c.drainEvents().some(e=>e.type==='combat-windup'&&e.fighterId===1));
    stamina=Math.min(stamina,s.stamina[1].current);before=s;
   }
   assert.deepEqual(phases,['prepare','flight','pause','idle']);assert.ok(flight>15);assert.ok(lift>.20&&lift<.50);near(stamina,90);
   if(drive)assert.ok(landing>.05);else near(landing,0);
   assert.equal(before.footStates[1].length,4);
  }finally{c.dispose();}
 }
});
test('every one-leg survivor can use native support hops without fabricating a second foot',()=>{
 for(const f of fixtures)for(const survivor of upperLegIds){
  const c=new LabSimulationCore();try{
   c.initialize(wideFixture(f));for(const id of upperLegIds.filter(id=>id!==survivor))assert.ok(c.applyDamage({fighterId:1,segmentId:id,amount:4}));
   let before=c.getSnapshot(),start=before.roots[6],lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)])),hops=0;
   const limb=f.unit.limbs.limbs.find(l=>l.chain[0]===survivor);
   for(let i=0;i<180;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,1)]});const s=c.getSnapshot();
    assert.equal(s.mobilityModes[1],'single-support');assert.equal(checkHopFeet(s,before,1),1);assert.equal(s.footStates[1][0].limbId,limb.id);
    if(s.hopPhases[1]==='flight'&&before.hopPhases[1]!=='flight')hops++;
    assert.equal(s.rigSegments[1].length,lengths.size);
    for(const p of s.rigSegments[1])near(distance(p.a,p.b),lengths.get(p.id));
    before=s;c.drainEvents();
   }
   assert.ok(hops>=3);assert.ok(before.roots[6]-start>.40);assert.equal(before.stamina[1].maximum,62.5);
  }finally{c.dispose();}
 }
});
test('mid-flight severing cannot restore destroyed landing references or leave incapacitated actors airborne',()=>{
 for(const f of fixtures)for(const count of [3,2,1,0]){
  const c=new LabSimulationCore();try{
   c.initialize(wideFixture(f));let before=c.getSnapshot(),landed=false,flight=false;
   for(let i=0;i<120;i++){
    if(i===20){assert.equal(before.hopPhases[1],'flight');for(const id of upperLegIds.slice(count))assert.ok(c.applyDamage({fighterId:1,segmentId:id,amount:4}));before=c.getSnapshot();}
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,.5,0,0,{jump:i<90})]});const s=c.getSnapshot();
    if(s.hopPhases[1]==='flight')flight=true;if(s.hopPhases[1]==='pause'&&i>20)landed=true;
    const activeCount=i>=20?count:4;
    assert.equal(s.rigSegments[1].length,f.boss.segmentIds.length-3*(4-activeCount));
    assert.equal(s.footStates[1].length,activeCount);
    assert.ok(s.rigSegments[1].every(p=>[...p.a,...p.b].every(Number.isFinite)));
    if(activeCount)checkHopFeet(s,before,activeCount);
    if(i>=20)for(const id of upperLegIds.slice(count)){const limb=f.unit.limbs.limbs.find(l=>l.chain[0]===id);assert.ok(limb.chain.every(id=>!s.rigSegments[1].some(p=>p.id===id)));}
    before=s;c.drainEvents();
   }
   assert.ok(flight);if(count)assert.ok(landed);else assert.equal(before.postures[1],'prone');
   assert.equal(before.stamina[1].maximum,100-12.5*(4-count));
   c.initialize(wideFixture(f));
   for(let i=0;i<20;i++)c.step(FIXED_DT,{commands:[cmd(0),cmd(1,0,0,0,{jump:true})]});
   assert.equal(c.getSnapshot().hopPhases[1],'flight');assert.ok(c.incapacitate(1));assert.equal(c.getSnapshot().hopPhases[1],'idle');assert.equal(c.getSnapshot().footStates[1].length,0);
  }finally{c.dispose();}
 }
});
test('native knockdown and rise of complete and impaired multi-leg bodies correct the full capsule envelope and restore anchors on recovery',()=>{
 for(const f of fixtures)for(const lost of [[],['L.upperLeg'],['L.upperLeg','R.upperLeg']]){
  const c=new LabSimulationCore();try{
   c.initialize(wideFixture(f));for(const id of lost)assert.ok(c.applyDamage({fighterId:1,segmentId:id,amount:4}));
   // Deliberately drive the existing knockdown gate in isolation rather
   // than depending on a random combat critical or a particular animation.
   assert.ok(c.startCombatFall(c.actors[1],0,-1,.12,-.05));
   let before=c.getSnapshot(),recovered=false;const phases=new Set([before.balanceStates[1]]),lengths=new Map(before.rigSegments[1].map(p=>[p.id,distance(p.a,p.b)]));
   for(let i=0;i<180;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1)]});const s=c.getSnapshot();phases.add(s.balanceStates[1]);
    for(const p of s.rigSegments[1]){near(distance(p.a,p.b),lengths.get(p.id));assert.ok(Math.min(p.a[1],p.b[1])-p.radius>=-1e-7,p.id);}
    for(const e of c.drainEvents())if(e.type==='fighter-recovered'&&e.fighterId===1){assert.equal(s.balanceStates[1],'standing');assert.equal(checkFeet(s),4-lost.length);recovered=true;}
    before=s;
   }
   assert.ok(phases.has('down')&&phases.has('rising')&&phases.has('standing'));assert.ok(recovered);assert.equal(before.footStates[1].length,4-lost.length);
  }finally{c.dispose();}
 }
});
