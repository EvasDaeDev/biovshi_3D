import test from 'node:test';
import assert from 'node:assert/strict';
import {newTowerRun,readTowerRun,chooseTowerOffer,beginTowerAttempt,launchTowerAttempt,finishTowerAttempt,abandonTowerAttempt,restartTowerRun} from '../dist/session/tower-run.js';
const catalog={ring:{id:'ring',capacity:8},square:{id:'square',capacity:8}};
const win={winnerId:0,elapsedSeconds:1,hits:1,detached:0,tick:60};
test('all thirty floors persist plans and advance once per actual attempt, then gate factions',()=>{
 let r=newTowerRun(catalog,19);
 for(let i=1;i<=30;i++){
  r=readTowerRun(JSON.parse(JSON.stringify(r)),catalog);
  r=chooseTowerOffer(r,i%5===0?0:1);r=beginTowerAttempt(r,19+i);
  const token=r.attempt.token;
  assert.equal(launchTowerAttempt(r,token).player,0);
  assert.throws(()=>chooseTowerOffer(r,0),/Cannot/);
  assert.throws(()=>beginTowerAttempt(r,2),/already/);
  r=finishTowerAttempt(r,token,win,catalog);
  assert.equal(r.progress.level,i+1);assert.equal(r.progress.record,i);
  assert.throws(()=>finishTowerAttempt(r,token,win,catalog),/Stale/);
 }
 assert.equal(r.progress.floorHistoryGeneration,1);assert.throws(()=>beginTowerAttempt(r,1),/factions/);
});
test('unfinished attempt does not advance, loss resets but preserves archive generation',()=>{
 let r=beginTowerAttempt(newTowerRun(catalog,1),2);
 const old=r.attempt.token;
 r=abandonTowerAttempt(r);assert.equal(r.progress.level,1);
 r=beginTowerAttempt(r,3);assert.notEqual(r.attempt.token,old);
 assert.throws(()=>finishTowerAttempt(r,old,win,catalog),/Stale/);
 r=finishTowerAttempt(r,r.attempt.token,{...win,winnerId:null},catalog);
 assert.equal(r.progress.level,1);assert.equal(r.progress.floorHistoryGeneration,0);
 r=restartTowerRun(r,catalog,4);assert.equal(r.progress.floorHistoryGeneration,1);
 assert.throws(()=>readTowerRun({...r,planSeed:NaN},catalog),/Invalid/);
});
