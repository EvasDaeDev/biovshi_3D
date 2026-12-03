import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {createP4BossRoster} from '../../lab-next/p4-boss-roster.js';
import {towerBossPreview,applyTowerBossPreview} from '../../lab-next/tower-boss-preview.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {readMatchResult} from '../dist/session/quick-match.js';
const json=async path=>JSON.parse(await readFile(new URL('../../lab-next/'+path,import.meta.url),'utf8'));
const catalog=await buildLocationCatalog(),patientPoses=await json('patient-poses.json');
const variants=['boss-brute','boss-long','boss-legs','boss-arms','boss-long_legs','boss-long_arms'],counts=[17,20,26,26,28,28];
const resources=new Map(await Promise.all(variants.slice(1).map(async type=>[type,await json('units/'+type+'/'+(type==='boss-long'?'p4-spine-extension.json':'p4-anatomy-extension.json'))])));
const roster=createP4BossRoster(resources);
test('all six Tower previews create the true mixed four-participant native match without writing progress',()=>{
 for(const [i,type] of variants.entries()){
  const floor=(i+1)*5,{encounter,launch}=towerBossPreview(floor,catalog,7);
  assert.equal(launch.player,0);assert.equal(launch.participants,4);assert.match(launch.sessionId,/^tower-boss-preview:/);
  assert.equal(encounter.participants[1].unitType,type);
  const config=applyTowerBossPreview({...createAuthoredCombatConfig(7,catalog[launch.arenaId],4),patientPoses},encounter,roster);
  assert.equal(config.fighters[1].profile.critical,3);assert.equal(config.fighters[1].profile.movement,encounter.participants[1].stats[0]);
  assert.deepEqual(config.fighters.map(f=>f.id),[0,1,2,3]);assert.equal(config.fighters[1].segmentIds.length,counts[i]);
  const c=new LabSimulationCore();try{
   c.initialize(config);let snap=c.getSnapshot();assert.equal(snap.rigSegments[1].length,counts[i]);assert.equal(snap.health[1].baseEndurance,55);
   for(let t=0;t<120;t++){
    c.step(FIXED_DT,{commands:[{fighterId:0,forward:t<60?.3:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false}}]});snap=c.getSnapshot();
    for(const parts of snap.rigSegments)for(const p of parts)assert.ok([...p.a,...p.b].every(Number.isFinite));
    c.drainEvents();
   }
   for(const id of [1,2,3])c.incapacitate(id,'head-loss',0);
   c.step(FIXED_DT,{commands:[]});
   const result=readMatchResult(c.getSnapshot());assert.equal(result?.winnerId,0);
  }finally{c.dispose();}
 }
 assert.throws(()=>towerBossPreview(6,catalog,7));assert.throws(()=>towerBossPreview(35,catalog,7));
});
