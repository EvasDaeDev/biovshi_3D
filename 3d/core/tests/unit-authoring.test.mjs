import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitDraft,editUnitSegment,cloneUnitLimb,exportUnitDraft} from '../../lab-next/unit-authoring.js';
const root=new URL('../../lab-next/units/boss-brute/',import.meta.url),anatomy=JSON.parse(await readFile(new URL('anatomy.json',root),'utf8')),behavior=JSON.parse(await readFile(new URL('behavior.json',root),'utf8'));
test('authoring creates a validated copy and round-trips the portable bundle',()=>{
 const old=JSON.stringify(anatomy),p=editUnitSegment(anatomy,'head',{radius:.16,nominalLength:0,hp:14,protected:false,offset:[0,0,0],bind:[0,0,0],min:[-.1,-.2,-.3],max:[.1,.2,.3]});
 const result=compileUnitDraft(p,behavior);assert.equal(result.unit.damage.get('head').maxHp,14);
 assert.equal(JSON.stringify(anatomy),old);assert.equal(result.unit.anatomy.get('head').radius,.16);
 const bundle=JSON.parse(JSON.stringify(exportUnitDraft(p,behavior)));
 assert.equal(compileUnitDraft(bundle.anatomy,bundle.behavior).unit.damage.get('head').maxHp,14);
 assert.throws(()=>compileUnitDraft({...p,eyes:'missing'},behavior),/eye/);
});
test('cloning a limb remaps both graphs and its leak references without changing template',()=>{
 const next=cloneUnitLimb(anatomy,'L.arm.1','L.arm.custom',[0,0,.2]),u=compileUnitDraft(next,behavior).unit;
 assert.equal(u.anatomy.segments.length,anatomy.segments.length+3);
 const l=u.limbs.get('L.arm.custom');assert.equal(l.chain.length,3);assert.equal(u.transforms.get(l.chain[1]).parent,l.chain[0]);assert.equal(u.anatomy.get(l.chain[1]).parent,l.chain[0]);
 assert.equal(u.oil.socket(l.chain[1]).parent,l.chain[0]);assert.ok(!anatomy.limbs.some(l=>l.id==='L.arm.custom'));
 assert.throws(()=>cloneUnitLimb(next,'L.arm.1','L.arm.custom',[0,0,0]),/ID/);
});
