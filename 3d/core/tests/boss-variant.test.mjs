import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {compileBossVariant,bossBaseAnatomy} from '../dist/session/boss-variant.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
import {unitCapabilities} from '../dist/session/unit-capabilities.js';
import {unitIdentity} from '../dist/session/unit-visual.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import {editUnitSegment,cloneUnitLimb,removeUnitParts} from '../../lab-next/unit-authoring.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const expected=[['boss-brute',17,2,2,null],['boss-long',20,2,2,null],['boss-arms',26,4,2,'abdomen.ext.2'],['boss-legs',26,2,4,'abdomen.ext.1'],['boss-long_arms',28,4,2,'abdomen.ext.3'],['boss-long_legs',28,2,4,'abdomen.ext.1']];
const fixtures=await Promise.all(expected.map(async([type,count,arms,feet,anchor])=>{
 const entry=catalog.units[type],spec=entry.p4Extension?JSON.parse(await readFile(new URL(entry.p4Extension,root),'utf8')):undefined;
 return {type,count,arms,feet,anchor,spec,unit:compileBossVariant(type,spec)};
}));
const length=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
test('all six corrected P4 anatomies preserve the base skeleton, independent geometry, HP and visual aliases',()=>{
 const base=bossBaseAnatomy();
 for(const {type,count,arms,feet,anchor,spec,unit} of fixtures){
  assert.equal(unit.document.id,type);assert.equal(unit.anatomy.segments.length,count);assert.equal(unit.damage.traumaThreshold,55);
  for(const p of base.segments){
   assert.deepEqual(unit.anatomy.get(p.id),p.id==='chest'&&spec?{...p,parent:spec.segments.at(-1).id}:p);
   assert.equal(unit.damage.get(p.id).maxHp,base.damage.hp[p.id]);
  }
  const state=new UnitRigState(unit),s=state.snapshot();assert.equal(s.planted.length,feet);assert.equal(s.limbs.filter(l=>l.role==='arm'&&l.attack).length,arms);
  for(const p of s.segments)assert.ok(Math.abs(length(p)-unit.anatomy.get(p.id).nominalLength)<1e-8,p.id);
  for(const p of spec?.segments??[])assert.equal(unit.document.meshKeys[p.id],'abdomen');
  for(const limb of spec?.limbs??[]){
   assert.equal(unit.limbs.get(limb.id).anchor,anchor);
   assert.equal(unit.transforms.get(limb.segments[0].id).parent,anchor);
   for(const p of limb.segments){assert.equal(unit.document.meshKeys[p.id],p.meshKey);assert.notEqual(p.meshKey,p.id);assert.equal(unit.damage.get(p.id).maxHp,4);}
  }
  const caps=unitCapabilities(unit);assert.ok(caps.walking);assert.equal(caps.attackChains.length,arms+feet);
 }
 assert.throws(()=>compileBossVariant('boss-arms'),/Missing boss extension resource/);
 assert.throws(()=>compileBossVariant('boss-legs',fixtures[2].spec),/identity mismatch/);
 assert.throws(()=>compileBossVariant('boss-arms',{...fixtures[2].spec,limbs:[fixtures[2].spec.limbs[0],fixtures[2].spec.limbs[0]]}),/Invalid additional limb/);
 assert.throws(()=>compileUnitAnatomy({...fixtures[0].unit.document,meshKeys:{missing:'abdomen'}}),/Invalid mesh key mapping/);
});
test('neutral contact, diagnostic IK and branch severing work for every corrected anatomy',()=>{
 for(const {type,count,spec,unit} of fixtures){
  const state=new UnitRigState(unit);state.walk(120);const s=state.snapshot();
  assert.ok(s.walk.steps>0,type);assert.ok(s.walk.reachError<1e-6,type);
  for(const p of s.segments)assert.ok(Math.abs(length(p)-unit.anatomy.get(p.id).nominalLength)<1e-6,p.id);
  if(!spec?.limbs?.length)continue;
  const [limb,other]=spec.limbs,ids=limb.segments.map(p=>p.id),damaged=new UnitRigState(unit),hit=damaged.hit(ids[0],4);
  assert.deepEqual(hit.damage.detached,ids);assert.equal(damaged.snapshot().segments.length,count-3);assert.equal(damaged.snapshot().limbs.find(l=>l.id===limb.id).working,false);assert.equal(damaged.snapshot().limbs.find(l=>l.id===other.id).working,true);assert.ok(damaged.snapshot().oil.wounds.includes(ids[0]));
  const next=spec.segments[spec.segments.findIndex(p=>p.id===limb.anchor)+1];
  if(next){const cut=new UnitRigState(unit).hit(next.id,4);for(const l of spec.limbs)for(const p of l.segments)assert.ok(cut.damage.detached.includes(p.id),p.id);}
 }
});
test('editor exports independent mesh keys and cloned aliases without modifying the source',()=>{
 const {unit}=fixtures.find(v=>v.type==='boss-arms'),doc=unit.document,id='L.arm.2.lowerArm',part=unit.anatomy.get(id),joint=unit.joints.get(id),link=unit.transforms.get(id);
 const changed=compileUnitAnatomy(editUnitSegment(doc,id,{radius:part.radius,nominalLength:part.nominalLength,hp:6,protected:part.protected,offset:link.offset??[0,0,0],bind:joint.bind,min:joint.min,max:joint.max,meshKey:'R.lowerArm'}));
 assert.equal(changed.document.meshKeys[id],'R.lowerArm');assert.equal(changed.damage.get(id).maxHp,6);
 assert.equal(doc.meshKeys[id],'L.lowerArm');assert.equal(unit.damage.get(id).maxHp,4);
 const cloned=compileUnitAnatomy(cloneUnitLimb(doc,'L.arm','L.arm.3',[0,0,.4]));
 assert.equal(cloned.document.meshKeys['L.arm.3.2'],'L.lowerArm');
 const removed=compileUnitAnatomy(removeUnitParts(cloned.document,'L.arm.3',true));
 assert.equal(removed.anatomy.segments.length,doc.segments.length);assert.equal(removed.document.meshKeys['L.arm.3.2'],undefined);
});
test('real shared Rapier handoff and floor archive preserve every new physical ID',async()=>{
 await RAPIER.init();const world=new DebrisWorld(RAPIER);
 try{
  for(const {type,count,spec,unit} of fixtures){
   const reset=()=>world.reset([],null,'lab',null,[],new Map([[1,unit]]));
   const acceptBody=state=>{const h=state.handoff();world.accept({type:'fighter-incapacitated',fighterId:1,tick:1,bodyPose:h.pose,bodyMotion:h.motion,fallDirection:[0,0,-1]});};
   const settle=()=>{for(let i=0;i<300;i++)world.step(1/60);assert.ok(world.bodySnapshot()[0].settled);const floor=world.exportSettledFloor('lab',[],new Map(),new Map([[1,unitIdentity({id:1,unitType:type})]]));assert.equal(floor.visuals.length,count);assert.equal(new Set(floor.visuals.map(p=>p.segmentId)).size,count);assert.ok(floor.visuals.every(p=>p.unitType===type));return floor;};
   const state=new UnitRigState(unit);state.walk(120);reset();acceptBody(state);assert.equal(world.bodyCounts().dynamicBodies,count);assert.equal(world.bodyCounts().joints,count-1);settle();
   if(!spec?.limbs?.length)continue;
   const limb=spec.limbs[0],damaged=new UnitRigState(unit),hit=damaged.hit(limb.segments[0].id,4);
   reset();world.accept({type:'segment-detached',fighterId:1,tick:1,detachedParts:hit.detached});assert.equal(world.branchCounts().segments,3);
   acceptBody(damaged);assert.equal(world.bodyCounts().dynamicBodies,count-3);assert.equal(world.bodyCounts().joints,count-4);const floor=settle();
   world.reset([],floor,'lab');assert.equal(world.snapshot().length,count);
  }
 }finally{world.dispose();}
});
