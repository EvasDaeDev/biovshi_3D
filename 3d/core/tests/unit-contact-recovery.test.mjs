import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitWalk,unitBodyIds,unitBodyPenetration,planUnitKick,unitKickBase,planUnitKickRecovery} from '../dist/index.js';
import {prepareTowerBossEncounter,createTowerPlan} from '../dist/session/tower.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const d=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('rejected locomotion sample restores entire gait transaction',()=>{
 const s=new UnitRigState(unit).snapshot(),walk=new UnitWalk(unit,s.segments),ids=s.segments.map(p=>p.id),before=walk.snapshot();
 assert.equal(walk.stepChecked(ids,1,{sideways:0,turn:0},()=>false),null);assert.deepEqual(walk.snapshot(),before);
 assert.ok(walk.stepChecked(ids,1,{sideways:0,turn:0},()=>true));assert.ok(walk.snapshot().preparing);
 const body=unitBodyIds(unit);assert.ok(unitBodyPenetration(s.segments,s.segments,body,body)>0);
 const far=new UnitRigState(unit,1,[10,0]).snapshot();assert.equal(unitBodyPenetration(s.segments,far.segments,body,body),0);
});
test('cancelled kick recovery retains exact support tips, lengths and removed IDs',()=>{
 const s=new UnitRigState(unit).snapshot(),plan=planUnitKick(unit,s.segments,s.planted,s.planted[0],[0,0,-1]);assert.ok(plan);
 const shifted=unitKickBase(unit,s.segments,plan,1),removed=new Set(unit.limbs.get(plan.supports[0]).chain),keep=p=>!removed.has(p.id),base=s.segments.filter(keep),from=shifted.filter(keep);
 const recovery=planUnitKickRecovery(unit,from,base,[0,0,-1]);assert.ok(recovery);assert.equal(recovery.length,13);
 for(const pose of recovery){assert.equal(pose.length,base.length);for(const p of pose){assert.ok(!removed.has(p.id));assert.ok(Math.abs(d(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6);}
  for(const id of plan.supportTips.filter(id=>!removed.has(id)))assert.ok(d(pose.find(p=>p.id===id).a,base.find(p=>p.id===id).a)<1e-6);}
 assert.deepEqual(recovery[0],from);assert.deepEqual(recovery.at(-1),base);
});
test('Tower boss manifest preserves four fighters, real boss variant, stats and archive scope',()=>{
 const progress={level:20,record:19,floorHistoryGeneration:2,stats:[9,10,9]},plan=createTowerPlan(20,{ring:{id:'ring',capacity:8}},13),r=prepareTowerBossEncounter(progress,plan,0,'local',17);
 assert.equal(r.participants.length,4);assert.deepEqual(r.participants.map(p=>p.unitType),['basic','boss-arms','basic','basic']);assert.equal(r.participants[0].player,true);assert.deepEqual(r.participants[0].stats,progress.stats);assert.equal(r.sessionId,'tower:local:2');assert.equal(r.seed,17);
 assert.throws(()=>prepareTowerBossEncounter({...progress,level:19},plan,0,'local',17));
});
