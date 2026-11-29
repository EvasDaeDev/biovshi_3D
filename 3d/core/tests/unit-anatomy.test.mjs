import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {compileUnitAnatomy,groundedUnitPose} from '../dist/session/unit-anatomy.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const load=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const catalog=await load('catalog.json');
const specs={'boss-brute':[4,2,2],'boss-long':[6,2,2],'boss-legs':[6,2,4],'boss-arms':[6,4,2],'boss-long_legs':[8,2,4],'boss-long_arms':[8,4,2]};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('all six authored boss resources compile and produce grounded complete geometry',async()=>{
 assert.deepEqual(Object.keys(catalog.units).sort(),Object.keys(specs).sort());
 for(const [id,[spine,arms,legs]] of Object.entries(specs)){
  const entry=catalog.units[id],doc=await load(entry.anatomy),unit=compileUnitAnatomy(doc),pose=groundedUnitPose(unit);
  await access(new URL('../models/patients/'+entry.model,root));
  assert.equal(doc.id,id);assert.equal(doc.model,entry.model);
  assert.equal(unit.anatomy.segments.filter(p=>p.id.startsWith('spine-')).length,spine);
  assert.equal(unit.limbs.limbs.filter(p=>p.role==='arm').length,arms);
  assert.equal(unit.limbs.limbs.filter(p=>p.role==='leg').length,legs);
  assert.equal(pose.segments.length,spine+2+3*(arms+legs));
  near(Math.min(...pose.segments.map(p=>Math.min(p.a[1],p.b[1])-p.radius)),0);
  const high=Math.max(...pose.segments.map(p=>Math.max(p.a[1],p.b[1])+p.radius));
  assert.ok(high>2&&high<4,`${id}: ${high}`);
  for(const p of pose.segments){assert.ok([...p.a,...p.b].every(Number.isFinite));near(Math.hypot(...p.b.map((v,i)=>v-p.a[i])),unit.anatomy.get(p.id).nominalLength);}
  assert.equal(unit.damage.get('head').maxHp,12);assert.equal(unit.damage.get(unit.anatomy.rootId).maxHp,8);assert.equal(unit.damage.get('neck').maxHp,5);
  assert.equal(unit.anatomy.get('head').radius,.154);
  for(const limb of unit.limbs.limbs.filter(l=>l.role==='leg')){const p=pose.segments.find(p=>p.id===limb.chain.at(-1));assert.ok(Math.abs(p.a[1]-p.radius)<1e-5,`${id}: ${limb.id} feet at ${p.a[1]}`);}
 }
});
test('extra limbs keep their original anchor indices and independent severing branches',async()=>{
 for(const [id,anchor] of [['boss-legs','spine-3'],['boss-arms','spine-2'],['boss-long_legs','spine-5'],['boss-long_arms','spine-3']]){
  const unit=compileUnitAnatomy(await load(catalog.units[id].anatomy));
  const extra=unit.limbs.limbs.filter(l=>l.id.endsWith('.2'));
  assert.equal(extra.length,2);
  for(const limb of extra){assert.equal(limb.anchor,anchor);assert.equal(unit.transforms.get(limb.chain[0]).parent,anchor);assert.deepEqual(unit.damage.get(limb.chain[0]).sever,limb.chain);}
  const removed=new Set(extra[0].chain),active=unit.anatomy.segments.map(p=>p.id).filter(id=>!removed.has(id));
  assert.equal(unit.limbs.availability(active).filter(l=>l.attack).length,unit.limbs.limbs.length-1);
 }
});
test('compiler rejects malformed and cross-inconsistent documents; input is isolated',async()=>{
 const doc=await load(catalog.units['boss-brute'].anatomy),unit=compileUnitAnatomy(doc);
 doc.segments[0].radius=99;assert.notEqual(unit.document.segments[0].radius,99);assert.ok(Object.isFrozen(unit.document.joints[0].bind));
 const base=await load(catalog.units['boss-brute'].anatomy);
 for(const patch of [{schemaVersion:2},{model:'../../other.glb'},{eyes:'missing'},{segments:[]},{damage:{...base.damage,hp:3}},{leaks:{missing:null}}])assert.throws(()=>compileUnitAnatomy({...base,...patch}));
 const transforms=base.transforms.map(l=>l.id==='L.arm.1.upper'?{...l,parent:'spine-1'}:l);
 assert.throws(()=>compileUnitAnatomy({...base,transforms}),/Limb transform chain mismatch/);
});
