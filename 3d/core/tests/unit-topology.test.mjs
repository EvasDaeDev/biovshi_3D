import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitDraft,addUnitSegment,reparentUnitSegment,removeUnitParts,cloneUnitLimb} from '../../lab-next/unit-authoring.js';
import {unitCapabilities} from '../dist/index.js';
import {inspectUnitModel} from '../../lab-next/unit-model-contract.js';
const root=new URL('../../lab-next/units/boss-brute/',import.meta.url),anatomy=JSON.parse(await readFile(new URL('anatomy.json',root),'utf8')),behavior=JSON.parse(await readFile(new URL('behavior.json',root),'utf8'));
const compile=d=>compileUnitDraft(d,behavior).unit;
test('topology editing preserves independent parent graphs, validates cycles and removes only safe leaves',()=>{
 const added=addUnitSegment(anatomy,'antenna','head'),changed=reparentUnitSegment(added,'antenna','head','neck',.5,0),u=compile(changed);
 assert.equal(u.anatomy.get('antenna').parent,'head');assert.equal(u.transforms.get('antenna').parent,'neck');
 assert.throws(()=>compile(reparentUnitSegment(changed,'antenna','antenna','neck',.5,0)));
 assert.throws(()=>removeUnitParts(changed,'neck'));
 assert.equal(compile(removeUnitParts(changed,'antenna')).anatomy.segments.length,anatomy.segments.length);
 const cloned=cloneUnitLimb(anatomy,'L.arm.1','extra',[0,0,.2]);assert.equal(compile(removeUnitParts(cloned,'extra',true)).anatomy.segments.length,anatomy.segments.length);
 assert.throws(()=>removeUnitParts(anatomy,'head'));
});
test('structural IK report distinguishes valid authored graphs from current gait capabilities',()=>{
 const u=compile(anatomy);assert.equal(unitCapabilities(u).walking,true);assert.equal(unitCapabilities(u).attackChains.length,4);
 const draft=structuredClone(anatomy),leg=draft.limbs.find(l=>l.role==='leg');leg.supportMin=2;
 assert.equal(unitCapabilities(compile(draft)).walking,false);
});
test('GLB contract rejects missing, extra, duplicate and malformed segment metadata',()=>{
 const node=id=>({userData:{segment_id:id,bone_a_blender:[0,0,0],bone_b_blender:[0,0,1],bone_length_m:1,radius_m:.1}});
 const root=nodes=>({traverse:f=>nodes.forEach(f)}),a=node('a'),b=node('b');
 assert.equal(inspectUnitModel(root([a,b]),['a','b']).compatible,true);
 const report=inspectUnitModel(root([a,a,node('x'),{userData:{segment_id:'c'}}]),['a','b','c']);
 assert.deepEqual(report.missing,['b']);assert.deepEqual(report.extra,['x']);assert.deepEqual(report.duplicates,['a']);assert.deepEqual(report.invalid,['c']);assert.equal(report.compatible,false);
});
