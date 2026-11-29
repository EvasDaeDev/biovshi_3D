import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveMatchLaunch,matchSetupParameters,readMatchResult} from '../dist/session/quick-match.js';
const catalog={ring:{id:'ring',capacity:8},square:{id:'square',capacity:4}};
test('product launch is restricted to playable catalog and bounded patient counts',()=>{
 assert.deepEqual(resolveMatchLaunch({},catalog),{arenaId:'ring',participants:3,seed:null,sessionId:'quick-match',player:null});
 const launch=resolveMatchLaunch({scenario:'location-square',patients:'99',seed:'19',session:'test-session',player:'3'},catalog);
 assert.deepEqual(launch,{arenaId:'square',participants:4,seed:19,sessionId:'test-session',player:3});
 assert.deepEqual(matchSetupParameters(launch),{scenario:'location-square',patients:'4',seed:'19',session:'test-session'});
 for(const scenario of ['damage','location-__proto__','location-missing']){
  const value=resolveMatchLaunch({scenario,patients:'2.5',seed:'4294967296',player:'-1',session:' '.repeat(129)},catalog);
  assert.deepEqual(value,{arenaId:'ring',participants:3,seed:null,sessionId:'quick-match',player:null});
 }
 assert.equal(resolveMatchLaunch({patients:'1'},catalog).participants,2);
 assert.equal(resolveMatchLaunch({player:'8'},catalog).player,null);
 assert.throws(()=>resolveMatchLaunch({},{}),/No playable/);
});
test('outcome derives from ended simulation snapshot, not an arbitrary time or UI',()=>{
 const s={fighterIds:new Uint32Array([0,1]),tick:60,elapsedSeconds:1,damageStats:{hits:3,detached:1},fight:{ended:false,winnerId:null}};
 assert.equal(readMatchResult(s),null);
 assert.equal(readMatchResult({...s,tick:7200,elapsedSeconds:120}),null);
 const win=readMatchResult({...s,fight:{ended:true,winnerId:1}});
 assert.deepEqual(win,{winnerId:1,elapsedSeconds:1,hits:3,detached:1,tick:60});
 assert.ok(Object.isFrozen(win));
 assert.equal(readMatchResult({...s,fight:{ended:true,winnerId:null}}).winnerId,null);
 assert.throws(()=>readMatchResult({...s,fight:{ended:true,winnerId:7}}),/Unknown match winner/);
});
