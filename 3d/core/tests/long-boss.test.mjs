import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {longBossFighter} from '../dist/session/scaled-boss.js';
import {compileSpineExtension} from '../dist/session/spine-extension.js';
import {unitIdentity} from '../dist/session/unit-visual.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2);
const spec=JSON.parse(await readFile(new URL('../../lab-next/units/boss-long/p4-spine-extension.json',import.meta.url),'utf8'));
const boss=longBossFighter(config.fighters[1],config.patientScale,spec),ext=compileSpineExtension(boss.unitAnatomy,spec);
const fixture=(gap,seed=7)=>({...config,seed,fighters:[config.fighters[0],boss].map((f,i)=>({...f,origin:[0,0,i===0?gap/2:-gap/2],yawRad:i===0?0:Math.PI}))});
const cmd=(id,extra={})=>({fighterId:id,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false},...extra});
const delta=(a,b)=>a.map((v,i)=>v-b[i]);
function chain(parts){
 const p=['abdomen',...ext.segmentIds].map(id=>parts.find(p=>p.id===id));assert.ok(p.every(Boolean));
 for(let i=1;i<p.length;i++){
  assert.ok(Math.hypot(...delta(p[i-1].b,p[i].a))<1e-7);
  const v=delta(p[i].b,p[i].a);assert.ok(Math.abs(Math.hypot(...v)-spec.segments[i-1].length*boss.patientScale)<1e-7);
 }
 return p;
}
test('long boss uses native P4 contacts for manual arm, kick and head strikes',()=>{
 const c=new LabSimulationCore();try{
  for(const kind of ['arm','leg','head']){
   c.initialize(fixture(.85));let hits=0;const crouch=kind!=='leg',pitch=crouch?-.9:-.6;
   for(let t=0;t<80;t++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{attack:t===(crouch?25:1),attackKind:kind,player:{yawDelta:0,pitch,crouch}})]});
    const s=c.getSnapshot();assert.equal(s.rigSegments[1].length,20);assert.equal(s.health[1].baseEndurance,55);chain(s.rigSegments[1]);
    hits+=c.drainEvents().filter(e=>e.type==='fighter-damaged'&&e.attackerId===1).length;
   }
   assert.ok(hits>0,kind);
  }
  c.initialize(fixture(.85));let hit=false;
  for(let t=0;t<60;t++){c.step(FIXED_DT,{commands:[cmd(1),cmd(0,{attack:t===1,attackKind:'arm',player:{yawDelta:0,pitch:.8,crouch:false}})]});hit||=c.drainEvents().some(e=>e.type==='fighter-damaged'&&e.attackerId===0&&e.segmentId==='abdomen.ext.1');}
  assert.ok(hit,'ordinary fighter contacts the extra segment');
 }finally{c.dispose();}
});
test('standing strike articulates the inserted joints within their bounds',()=>{
 const c=new LabSimulationCore();try{c.initialize(fixture(1.7));let max=0;
  for(let t=0;t<70;t++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{attack:t===1,attackKind:'head',player:{yawDelta:0,pitch:-1.3,crouch:false}})]});
   const p=chain(c.getSnapshot().rigSegments[1]);for(let i=1;i<p.length;i++){const u=delta(p[i-1].b,p[i-1].a),v=delta(p[i].b,p[i].a),angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,j)=>n+x*v[j],0)/(Math.hypot(...u)*Math.hypot(...v)))));max=Math.max(max,angle);assert.ok(angle<=.250001);}
   c.drainEvents();
  }
  assert.ok(max>.05);
 }finally{c.dispose();}
});
test('real Rapier handoff preserves intact long boss and separated lower branch through floor archive',async()=>{
 await RAPIER.init();const c=new LabSimulationCore(),world=new DebrisWorld(RAPIER);
 const reset=()=>{c.initialize({...config,fighters:[config.fighters[0],boss]});world.reset([],null,'ring',ring,[],new Map([[1,ext.unit]]));};
 const accept=()=>{for(const e of c.drainEvents())world.accept(e);};
 const settle=()=>{for(let i=0;i<300;i++){world.step(FIXED_DT);world.syncBodies(c);}assert.ok(world.bodySnapshot()[0].settled);const floor=world.exportSettledFloor('ring',[],new Map(),new Map([[1,unitIdentity(boss)]]));assert.equal(floor.visuals.length,20);assert.equal(floor.visuals.filter(p=>p.segmentId.startsWith('abdomen.ext.')&&p.unitType==='boss-long').length,3);return floor;};
 try{
  reset();c.incapacitate(1);accept();assert.equal(world.bodyCounts().dynamicBodies,20);assert.equal(world.bodyCounts().joints,19);settle();
  reset();assert.ok(c.applyDamage({fighterId:1,segmentId:'abdomen.ext.2',amount:4}));accept();assert.equal(world.branchCounts().segments,9);assert.equal(c.getSnapshot().rigSegments[1].length,11);
  c.incapacitate(1);accept();assert.equal(world.bodyCounts().dynamicBodies,11);assert.equal(world.bodyCounts().joints,10);const floor=settle();
  world.reset([],floor,'ring',ring,[],new Map([[1,ext.unit]]));assert.equal(world.snapshot().length,20);
 }finally{world.dispose();c.dispose();}
});

test('extended boss bends down and lands standing arm strikes without changing bone lengths or granting distant damage',()=>{
 const c=new LabSimulationCore();try{
  for(const gap of [.65,.85,1.05,3]){
   c.initialize(fixture(gap));const initial=c.getSnapshot().rigSegments[1],lengths=new Map(initial.map(p=>[p.id,Math.hypot(...delta(p.b,p.a))]));
   let hits=0;const maxFlex=ext.segmentIds.map(()=>0);
   for(let t=0;t<80;t++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{attack:t===1,attackKind:'arm',player:{yawDelta:0,pitch:-1.2,crouch:false}})]});
    const s=c.getSnapshot(),pose=s.rigSegments[1],strike=s.strikes[1],parts=chain(pose);
    for(const p of pose)assert.ok(Math.abs(Math.hypot(...delta(p.b,p.a))-lengths.get(p.id))<1e-7,p.id);
    if(strike.phase==='thrust'){
     assert.equal(s.postures[1],'upright');assert.ok(!strike.crouch);
     for(let i=1;i<parts.length;i++){
      const u=delta(parts[i-1].b,parts[i-1].a),v=delta(parts[i].b,parts[i].a);
      const angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,j)=>n+x*v[j],0)/(Math.hypot(...u)*Math.hypot(...v)))));
      maxFlex[i-1]=Math.max(maxFlex[i-1],angle);assert.ok(angle<=.250001);
     }
    }
    hits+=c.drainEvents().filter(e=>e.type==='fighter-damaged'&&e.attackerId===1).length;
   }
   assert.ok(maxFlex.every(angle=>angle>.05),'every inserted joint rotates during standing strike');
   if(gap===3)assert.equal(hits,0,'no free damage at distant target');else assert.ok(hits>0,'standing hit at '+gap);
  }
 }finally{c.dispose();}
});

/** Signed sagittal rotation at each link, rather than shoulder height.
 * The chest capsule is transverse, so its longitudinal axis is the
 * actual attachment-to-center vector. Neck/head retain their own IK. */
function spinePitchAngles(s){
 const pose=s.rigSegments[1],get=id=>pose.find(p=>p.id===id),yaw=s.roots[7],pitch=v=>Math.atan2(v[0]*Math.sin(yaw)-v[2]*Math.cos(yaw),v[1]);
 const center=p=>p.a.map((v,i)=>(v+p.b[i])*.5),parts=['abdomen',...ext.segmentIds].map(get);
 const vectors=[delta(parts[0].a,center(get('pelvis'))),...parts.map(p=>delta(p.b,p.a)),delta(center(get('chest')),parts.at(-1).b)];
 const absolute=vectors.map(pitch);
 return absolute.slice(1).map((v,i)=>Math.atan2(Math.sin(v-absolute[i]),Math.cos(v-absolute[i])));
}
test('every back joint rotates forward at actual standing arm contact and the inserted chain unfolds again',()=>{
 const c=new LabSimulationCore();try{
  c.initialize(fixture(.85));const rest=spinePitchAngles(c.getSnapshot());let contact=null;
  for(let t=0;t<80;t++){
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{attack:t===1,attackKind:'arm',player:{yawDelta:0,pitch:-1.2,crouch:false}})]});
   const s=c.getSnapshot(),events=c.drainEvents();chain(s.rigSegments[1]);
   if(events.some(e=>e.type==='fighter-damaged'&&e.attackerId===1)){
    assert.equal(s.postures[1],'upright');assert.ok(!s.strikes[1].crouch);
    contact=spinePitchAngles(s);assert.ok(contact[0]-rest[0]>.2,'lumbar rotation');
    for(let i=1;i<=ext.segmentIds.length;i++)assert.ok(contact[i]-rest[i]>.05&&contact[i]<=.250001,ext.segmentIds[i-1]);
    assert.ok(contact.at(-1)-rest.at(-1)>.03,'thorax rotation');
   }
  }
  assert.ok(contact,'physical contact must occur');
  const recovered=spinePitchAngles(c.getSnapshot());
  for(let i=0;i<=ext.segmentIds.length;i++)assert.ok(Math.abs(recovered[i]-rest[i])<1e-7,'spine returns to its neutral joint angle');
 }finally{c.dispose();}
});
