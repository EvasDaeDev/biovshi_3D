import test from 'node:test';
import assert from 'node:assert/strict';
import {createTowerPlan,towerFloorLabel,towerCycleWins,earnedTowerStats,bossStats,bossVariant,newTowerProgress,completeTowerProgress,resetTowerProgress,towerMatchLaunch,towerFloorSession,applyTowerProfiles,TOWER_PROFILES} from '../dist/session/tower.js';

const catalog={ring:{id:'ring',capacity:8},square:{id:'square',capacity:8},small:{id:'small',capacity:2}};
test('Tower plan is reproducible and both normal offers use the same fitting arena',()=>{
 const seen=new Set();
 for(let seed=0;seed<100;seed++)for(const floor of [1,2,4,8,19,29]){
  const p=createTowerPlan(floor,catalog,seed*1234567);
  assert.deepEqual(p,createTowerPlan(floor,catalog,seed*1234567));
  const [a,b]=p.options;
  assert.equal(a.kind,'standard');assert.equal(b.kind,'danger');assert.equal(a.arenaId,b.arenaId);
  assert.ok(a.profiles.length<=catalog[a.arenaId].capacity-1);
  assert.ok(b.profiles.length>=a.profiles.length&&b.profiles.length<=catalog[b.arenaId].capacity-1);
  assert.ok(b.profiles.some(x=>x!=='basic'));
  if(b.style==='crowd')assert.equal(b.profiles.length,a.profiles.length+1);
  seen.add(b.style);
 }
 assert.equal(seen.size,3);
});
test('original boss schedule launches four participants in the first cycle only',()=>{
 for(const [index,variant] of ['brute','long','legs','arms','long_legs','long_arms','brute'].entries()){
  const level=(index+1)*5,p=createTowerPlan(level,catalog,index);
  assert.deepEqual(p.options[0].profiles,['boss','basic','basic']);
  assert.equal(p.options[0].bossVariant,variant);assert.equal(bossVariant(level),variant);
  assert.deepEqual(bossStats(level),[3+2*index,3+2*index,3+2*index]);
  if(level<=30){const launch=towerMatchLaunch({...newTowerProgress(),level},p,0,'local',1);assert.equal(launch.participants,4);assert.equal(launch.player,0);assert.equal(launch.sessionId,'tower:local:0');}
  else assert.throws(()=>towerMatchLaunch({...newTowerProgress(),level},p,0,'local',1),/factions/);
 }
 assert.throws(()=>createTowerPlan(5,{small:catalog.small},0),/boss arena/);
});
test('cycle-local stats, record and floor generations follow legacy Tower rules',()=>{
 assert.deepEqual([1,30,31,60,61,781,811].map(towerFloorLabel),['1','30','A-01','A-30','B-01','Z-01','AA-01']);
 assert.deepEqual(earnedTowerStats(1),[3,4,3]);
 let progress=newTowerProgress();
 const result={winnerId:0,elapsedSeconds:1,tick:60,hits:1,detached:0};
 const attempt=()=>({floor:progress.level,generation:progress.floorHistoryGeneration,arenaId:'ring',option:0,seed:1});
 for(let i=0;i<30;i++)progress=completeTowerProgress(progress,attempt(),result);
 assert.deepEqual(progress,{level:31,record:30,floorHistoryGeneration:1,stats:[3,3,3]});
 assert.equal(towerCycleWins(31),0);
 assert.throws(()=>completeTowerProgress(progress,{...attempt(),floor:30},result),/Stale/);
 progress=completeTowerProgress(progress,attempt(),{...result,winnerId:null});
 assert.deepEqual(progress,{level:1,record:30,floorHistoryGeneration:1,stats:[3,3,3]});
 assert.equal(resetTowerProgress(progress).floorHistoryGeneration,2);
 assert.notEqual(towerFloorSession('local',0),towerFloorSession('local',1));
});
test('ordinary floor launch and fighter profiles share the native simulation contract',()=>{
 const progress=newTowerProgress(),plan=createTowerPlan(1,{ring:catalog.ring},19);
 const launch=towerMatchLaunch(progress,plan,1,'local',19);
 assert.equal(launch.player,0);assert.equal(launch.sessionId,'tower:local:0');
 const offer=plan.options[1];
 const config={location:{id:'ring'},fighters:Array.from({length:launch.participants},(_,id)=>({id,origin:[0,0,0],yawRad:0,segmentIds:[]})),seed:19};
 const actual=applyTowerProfiles(config,progress,offer);
 assert.deepEqual(actual.fighters[0].profile,{movement:3,critical:3,turning:3});
 for(let i=1;i<actual.fighters.length;i++){
  const [movement,critical,turning]=TOWER_PROFILES[offer.profiles[i-1]];
  assert.deepEqual(actual.fighters[i].profile,{movement,critical,turning});
 }
 assert.throws(()=>applyTowerProfiles({...config,fighters:[]},progress,offer),/match offer/);
});
