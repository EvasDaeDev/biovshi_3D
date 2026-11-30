import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,unitAttackOptions,unitAttackContact} from '../dist/index.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const query=(unit)=>({target:[0,1,-1],targetRadius:.15,planted:unit.limbs.limbs.filter(l=>l.role==='leg').map(l=>l.id),staminaFraction:1});
test('all configured limbs can be enumerated without humanoid names; reservation retains support',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),pose=state.snapshot().segments,q=query(unit),options=unitAttackOptions(unit,pose,q);
  assert.equal(options.length,unit.limbs.limbs.length,id);
  assert.ok(options.every(o=>o.reach>0&&Number.isFinite(o.score)));
  assert.deepEqual(options,unitAttackOptions(unit,pose,q));
  const legs=unit.limbs.limbs.filter(l=>l.role==='leg'),reserved=legs.slice(0,-1).map(l=>l.id);
  assert.ok(unitAttackOptions(unit,pose,{...q,reserved}).every(o=>o.role==='arm'),id);
  assert.ok(unitAttackOptions(unit,pose,{...q,planted:[]}).every(o=>o.role==='arm'),id);
 }
});
test('distal injury reduces reach and changing a committed source cancels contact',async()=>{
 const unit=await load('boss-long_arms'),state=new UnitRigState(unit),pose=state.snapshot().segments,q=query(unit);
 const option=unitAttackOptions(unit,pose,q).find(o=>o.limbId==='L.arm.2');
 state.hit(option.source,5);const current=state.snapshot().segments;
 const stump=unitAttackOptions(unit,current,q).find(o=>o.limbId===option.limbId);
 assert.ok(stump.stump);assert.notEqual(stump.source,option.source);assert.ok(stump.reach<option.reach);
 const source=current.find(p=>p.id===stump.source),victim=[{id:'target',a:source.b,b:source.b,radius:.1}];
 assert.equal(unitAttackContact(unit,option,pose,current,victim,victim),null);
 assert.equal(unitAttackContact(unit,stump,current,current,victim,victim)?.source,stump.source);
});
test('explicit extra arm source uses actual swept capsule contact, not radial reach',async()=>{
 const unit=await load('boss-arms'),state=new UnitRigState(unit),pose=state.snapshot().segments;
 const option=unitAttackOptions(unit,pose,query(unit)).find(o=>o.limbId==='R.arm.2');
 const source=pose.find(p=>p.id===option.source),a=[-1,2,0],b=[1,2,0];
 const previous=pose.map(p=>p.id===source.id?{...p,a,b:a}:p),current=pose.map(p=>p.id===source.id?{...p,a:b,b}:p);
 const victim=[{id:'arbitrary',a:[0,2,0],b:[0,2,0],radius:.1}];
 const hit=unitAttackContact(unit,option,previous,current,victim,victim);
 assert.equal(hit?.id,'arbitrary');assert.equal(hit?.source,source.id);assert.ok(hit.time>0&&hit.time<1);
 const far=[{...victim[0],a:[0,8,0],b:[0,8,0]}];
 assert.equal(unitAttackContact(unit,option,previous,current,far,far),null);
});
