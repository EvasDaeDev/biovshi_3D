import test from 'node:test';
import assert from 'node:assert/strict';
import {ASCII_CELL_SIZE,ASCII_GLYPHS,ASCII_GLYPH_SHADER} from '../../lab-next/ascii-glyphs.js';
import {readCameraEffects,EFFECT_DEFAULTS,saveCameraEffects} from '../../lab-next/camera-effects.js';
test('10px ASCII glyphs have exact monotonic ink density and fit 5x7',()=>{
 assert.equal(ASCII_CELL_SIZE,10);assert.ok(ASCII_GLYPH_SHADER.includes('mod(pixel,size)'));assert.ok(ASCII_GLYPHS.length>=20);
 let ink=-1;
 for(const g of ASCII_GLYPHS){
  assert.ok(g.hi>=0&&g.hi<2**20&&g.lo>=0&&g.lo<2**15);
  assert.equal((g.hi.toString(2)+g.lo.toString(2)).replaceAll('0','').length,g.ink);
  assert.ok(g.ink>=ink);ink=g.ink;
 }
 assert.equal(ASCII_GLYPHS[0].ink,0);assert.ok(ink>15);
});
test('migrate legacy noise without disabling ASCII or losing other camera settings',()=>{
 const key='eccepry:camera-effects:v1';
 let value=JSON.stringify({version:2,enabled:false,corner:{grain:0,darkness:.25},gopro:{grain:.9,signal:.6}});
 globalThis.window={localStorage:{getItem:k=>{assert.equal(k,key);return value;},setItem:(k,v)=>{assert.equal(k,key);value=v;}}};
 try{
  const s=readCameraEffects();assert.equal(s.version,4);assert.equal(s.enabled,false);assert.equal(s.corner.ascii,1);assert.equal(s.gopro.ascii,1);assert.equal(s.corner.darkness,.25);assert.equal(s.gopro.signal,.6);assert.equal(s.corner.grain,undefined);
  assert.equal(s.gopro.asciiSize,10);assert.equal(s.gopro.asciiCount,24);
  s.gopro.asciiSize=16;s.gopro.asciiCount=7;s.gopro.ascii=.35;assert.equal(saveCameraEffects(s),true);assert.equal(readCameraEffects().gopro.ascii,.35);assert.equal(readCameraEffects().gopro.asciiSize,16);assert.equal(readCameraEffects().gopro.asciiCount,7);
  value=JSON.stringify({version:3,corner:{ascii:.6},gopro:{ascii:.2}});assert.equal(readCameraEffects().corner.ascii,.6);assert.equal(readCameraEffects().gopro.asciiSize,10);
  value=JSON.stringify({version:4,corner:{asciiSize:100,asciiCount:1},gopro:{asciiSize:3,asciiCount:99}});assert.equal(readCameraEffects().corner.asciiSize,32);assert.equal(readCameraEffects().corner.asciiCount,2);assert.equal(readCameraEffects().gopro.asciiSize,6);assert.equal(readCameraEffects().gopro.asciiCount,24);
  value=JSON.stringify({version:1,corner:{darkness:.14},gopro:{vignette:.19}});
  assert.equal(readCameraEffects().corner.darkness,EFFECT_DEFAULTS.corner.darkness);
  assert.equal(readCameraEffects().gopro.vignette,EFFECT_DEFAULTS.gopro.vignette);
 }finally{delete globalThis.window;}
});
