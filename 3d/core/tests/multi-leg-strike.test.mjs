import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {multiLegBossFighter} from '../dist/session/scaled-boss.js';
import {compileBossVariant} from '../dist/session/boss-variant.js';
import {compileMultiSupport} from '../dist/rig/multi-support.js';
import {StrikeState,usableStrike,strikeSource} from '../dist/combat/strike.js';
import {firstStrikeContactDetail} from '../dist/combat/swept-contact.js';
import {multiStrikeSupported} from '../dist/combat/multi-leg-strike.js';
import {unitIdentity} from '../dist/session/unit-visual.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const json=async path=>JSON.parse(await readFile(new URL('../../lab-next/'+path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2),patientPoses=await json('patient-poses.json');
const types=['boss-legs','boss-long_legs'];
const fixtures=await Promise.all(types.map(async type=>{
 const spec=await json('units/'+type+'/p4-anatomy-extension.json'),unit=compileBossVariant(type,spec),layout=compileMultiSupport(unit),boss=multiLegBossFighter(config.fighters[1],config.patientScale,type,spec);
 return {type,spec,unit,layout,boss};
}));
const fixture=(f,gap,seed=7)=>({...config,seed,patientPoses,fighters:[config.fighters[0],f.boss].map((p,i)=>({...p,origin:[0,0,i===0?gap/2:-gap/2],yawRad:i===0?0:Math.PI}))});
const cmd=(id,attack=false,pitch=-.8)=>({fighterId:id,forward:0,turn:0,sprint:false,attack,attackKind:'leg',player:{yawDelta:0,pitch,crouch:false}});
const sources=['R.foot','L.foot','R.leg.2.foot','L.leg.2.foot'];
const len=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
test('four independent legs use physical source IDs and no fallback to another foot',()=>{
 for(const f of fixtures){const layout=f.layout.limbs,ids=f.boss.segmentIds;
  const leg=layout.additionalLegs.find(l=>l.side==='L').limb;
  assert.ok(usableStrike(ids,'leg','L',layout,leg.id));assert.ok(!usableStrike(ids,'leg','R',layout,leg.id));
  assert.equal(strikeSource('leg','L',ids,layout,leg.id),leg.chain[2]);
  const missing=ids.filter(id=>!leg.chain.includes(id));assert.ok(!usableStrike(missing,'leg','L',layout,leg.id));
  const state=new StrikeState(1,true,undefined,layout);state.advance(0,true,ids);
  assert.ok(state.start(0,'L',0,[0,0,-1],0,undefined,'leg',false,undefined,false,false,false,false,false,leg.id));
  assert.equal(state.snapshot(1).source,leg.chain[2]);
  state.advance(2,true,missing);assert.equal(state.snapshot(2).source,null);
  const ball=(id,a)=>({id,a,b:a,radius:.1});
  const target=[ball('head',[0,0,0])],fixed=[ball('pelvis',[0,3,0]),ball(leg.anchor,[0,3,0]),ball(leg.chain[0],[0,3,0]),ball(leg.chain[1],[0,3,0]),ball('R.upperLeg',[0,3,0]),ball('R.lowerLeg',[0,3,0]),ball('R.foot',[0,3,0])];
  const a=[...fixed,ball('L.foot',[-1,0,0]),ball(leg.chain[2],[-1,3,0])],b=[...fixed,ball('L.foot',[1,0,0]),ball(leg.chain[2],[1,3,0])];
  assert.equal(firstStrikeContactDetail(a,b,target,target,'L','leg',undefined,layout,leg.id),null);
  const c=[...fixed,ball(leg.chain[2],[-1,0,0])],d=[...fixed,ball(leg.chain[2],[1,0,0])];
  assert.equal(firstStrikeContactDetail(c,d,target,target,'L','leg',undefined,layout,leg.id)?.source,leg.chain[2]);
 }
});
test('both four-leg bosses land manual kicks using each leg; no distant damage; support anchors and lengths are preserved',t=>{
 for(const f of fixtures){const c=new LabSimulationCore();try{
  for(const gap of [.65,3]){
   c.initialize(fixture(f,gap));const start=c.getSnapshot(),lengths=new Map(start.rigSegments[1].map(p=>[p.id,len(p)])),windups=[],hits=new Set();
   const time=performance.now();
   for(let i=0;i<240;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,true)]});
    const s=c.getSnapshot(),parts=s.rigSegments[1],events=c.drainEvents();
    for(const p of parts)assert.ok(Math.abs(len(p)-lengths.get(p.id))<1e-7,p.id);
    for(const e of events){if(e.type==='combat-windup'&&e.fighterId===1)windups.push(e.segmentId);
     if(e.type==='strike-contact'&&e.attackerId===1&&events.some(d=>d.type==='fighter-damaged'&&d.attackerId===1&&d.segmentId===e.segmentId))hits.add(e.sourceSegment);}
    if(s.strikes[1].phase==='thrust'){
     const attack=s.strikes[1].source,other=f.layout.legs.filter(l=>l.ids[2]!==attack);
     for(const leg of other){const foot=parts.find(p=>p.id===leg.ids[2]),anchor=s.footStates[1].find(p=>p.limbId===leg.limb.id);assert.ok(Math.hypot(...foot.a.map((v,k)=>v-anchor.point[k]))<1e-7);}
     assert.equal(s.footStates[1].filter(p=>p.moving).length,1);
    }
   }
   assert.deepEqual(windups,sources);
   assert.deepEqual([...hits].sort(),gap===3?[]:sources.slice().sort(),f.type+' gap '+gap);
   t.diagnostic(f.type+' '+gap+'m: '+((performance.now()-time)/240).toFixed(3)+' ms/tick including assertions');
  }
 }finally{c.dispose();}}
});
test('autonomous native P4 chooses additional legs and lands real damage in six seeded fights',()=>{
 const c=new LabSimulationCore();try{for(const f of fixtures)for(const seed of [3,7,19]){
  c.initialize(fixture(f,1.05,seed));let extra=0;
  for(let i=0;i<480;i++){
   c.step(FIXED_DT,{commands:[cmd(0)]});const events=c.drainEvents();
   for(const e of events)if(e.type==='strike-contact'&&e.attackerId===1&&e.sourceSegment.includes('.leg.2.')&&events.some(d=>d.type==='fighter-damaged'&&d.attackerId===1&&d.segmentId===e.segmentId))extra++;
   if(c.getSnapshot().fight.ended)break;
  }
  assert.ok(extra>0,f.type+' seed '+seed);
 }}finally{c.dispose();}
});
test('real shared Rapier handoff and floor archive preserve all four-leg physical IDs',async()=>{
 await RAPIER.init();const c=new LabSimulationCore(),world=new DebrisWorld(RAPIER);
 try{for(const f of fixtures){
  c.initialize(fixture(f,4));const count=f.boss.segmentIds.length;
  world.reset([],null,'ring',ring,[],new Map([[1,f.unit]]));assert.ok(c.applyDamage({fighterId:1,segmentId:'L.leg.2.upperLeg',amount:4}));
  for(const e of c.drainEvents())world.accept(e);
  assert.equal(world.branchCounts().segments,3);assert.ok(c.incapacitate(1));for(const e of c.drainEvents())world.accept(e);
  assert.equal(world.bodyCounts().dynamicBodies,count-3);assert.equal(world.bodyCounts().joints,count-4);
  for(let i=0;i<300;i++){world.step(FIXED_DT);world.syncBodies(c);}
  assert.ok(world.bodySnapshot()[0].settled);
  const floor=world.exportSettledFloor('ring',[],new Map(),new Map([[1,{...unitIdentity(f.boss),unitId:f.spec.id}]]));
  assert.equal(floor.visuals.length,count);assert.equal(new Set(floor.visuals.map(p=>p.segmentId)).size,count);assert.ok(floor.visuals.every(p=>p.unitType===f.type&&p.unitId===f.spec.id));
  world.reset([],floor,'ring',ring);assert.equal(world.snapshot().length,count);
 }}finally{world.dispose();c.dispose();}
});
