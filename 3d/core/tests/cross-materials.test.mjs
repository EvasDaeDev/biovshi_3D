import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {recoverCrossColors,colorFactor,CROSS_PALETTE} from '../scripts/cross-materials.mjs';
import {readCrossLocation} from '../scripts/cross-location.mjs';
const jsonEnd=b=>20+b.readUInt32LE(12);
const json=b=>JSON.parse(b.toString('utf8',20,jsonEnd(b)));
function glb(doc){
 const j=Buffer.from(JSON.stringify(doc));
 const padded=Buffer.concat([j,Buffer.alloc((4-j.length%4)%4,32)]);
 const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);
 header.writeUInt32LE(20+padded.length,8);header.writeUInt32LE(padded.length,12);header.write('JSON',16);
 return Buffer.concat([header,padded]);
}
test('cross color recovery preserves intentional exports and ignores foreign materials',()=>{
 const materials=[
  {name:'Cross_floor_Gradient.001',pbrMetallicRoughness:{roughnessFactor:.88,metallicFactor:0}},
  {name:'Cross_iron_Gradient',pbrMetallicRoughness:{baseColorFactor:[1,1,1,1]}},
  {name:'Cross_rust_Gradient',pbrMetallicRoughness:{baseColorTexture:{index:0}}},
  {name:'Cross_unknown_Gradient'},
  {name:'Cross_floor_Flat'},
  {name:'Cross_red_Gradient',pbrMetallicRoughness:{baseColorFactor:[.7,.05,.04,1]},emissiveFactor:[1,.1,.1]},
 ];
 const result=recoverCrossColors(glb({asset:{version:'2.0'},materials}));
 assert.deepEqual(result.restored,['Cross_floor_Gradient.001']);
 const output=json(result.bytes).materials;
 assert.deepEqual(output[0].pbrMetallicRoughness,{roughnessFactor:.88,metallicFactor:0,baseColorFactor:colorFactor(CROSS_PALETTE.floor)});
 assert.deepEqual(output.slice(1),materials.slice(1));
 assert.equal(recoverCrossColors(result.bytes).bytes,result.bytes);
});
test('authored cross GLB keeps binary geometry, physics and original emissive values',async t=>{
 let bytes;try{bytes=await readFile(new URL('../../lab-next/models/arenas/eccepry_crossed_loc.glb',import.meta.url));}catch(e){if(e.code==='ENOENT'){t.skip('optional cross asset absent');return;}throw e;}
 const before=json(bytes),fixed=recoverCrossColors(bytes),after=json(fixed.bytes);
 assert.deepEqual(fixed.bytes.subarray(jsonEnd(fixed.bytes)),bytes.subarray(jsonEnd(bytes)));
 assert.deepEqual(readCrossLocation(fixed.bytes),readCrossLocation(bytes));
 assert.deepEqual(after.materials.map(m=>m.emissiveFactor),before.materials.map(m=>m.emissiveFactor));
 assert.deepEqual(after.materials.map(m=>m.extensions),before.materials.map(m=>m.extensions));
 const expected=before.materials.filter(m=>/^Cross_([a-z0-9]+)_Gradient(?:\.\d+)?$/.test(m.name??'')&&Object.hasOwn(CROSS_PALETTE,m.name.match(/^Cross_([a-z0-9]+)_Gradient/)[1])&&!Object.hasOwn(m.pbrMetallicRoughness??{},'baseColorFactor')&&!Object.hasOwn(m.pbrMetallicRoughness??{},'baseColorTexture'));
 assert.equal(fixed.restored.length,expected.length);
 for(const m of after.materials)if(fixed.restored.includes(m.name))assert.deepEqual(m.pbrMetallicRoughness.baseColorFactor,colorFactor(CROSS_PALETTE[m.name.match(/^Cross_([a-z0-9]+)_Gradient/)[1]]));
 assert.equal(recoverCrossColors(fixed.bytes).bytes,fixed.bytes);
});
