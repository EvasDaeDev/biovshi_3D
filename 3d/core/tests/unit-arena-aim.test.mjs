import test from 'node:test';
import assert from 'node:assert/strict';
import {UnitArena,unitViewDirection,unitAimHit,standardUnit,UnitDuelState,towerBossSpawns} from '../dist/index.js';
import {createSquareLocation} from '../dist/arena/square.js';
import {createRingLocation} from '../dist/arena/ring.js';
import {createTowerPlan,prepareTowerBossEncounter,newTowerProgress} from '../dist/session/tower.js';
const sphere=(id,x,y,z,radius=.1)=>({id,a:[x,y,z],b:[x,y,z],radius});
test('native square column and perimeter reject capsule poses and swept steps',()=>{
 const arena=new UnitArena(createSquareLocation()),a=[sphere('p',-.6,1,0)],b=[sphere('p',.6,1,0)];
 assert.ok(arena.allowsPose(a)&&arena.allowsPose(b));assert.equal(arena.allowsStep(a,b),false);
 assert.equal(arena.allowsPose([sphere('p',4.49,1,0)]),false);assert.equal(arena.sight(a[0].a,b[0].a),false);
 const waypoint=arena.waypoint(a[0].a,b[0].a,.15);assert.ok(Math.abs(waypoint[2])>.1);
 assert.ok(arena.allowsStep(a,[sphere('p',-.7,1,.1)]));
});
test('manual view ray finds closest actual capsule, ignores behind and respects wall visibility',()=>{
 const origin=[0,1,0],dir=unitViewDirection(0,0),targets=[{id:2,parts:[sphere('far',0,1,-2)]},{id:1,parts:[sphere('near',0,1,-1)]},{id:3,parts:[sphere('behind',0,1,1)]}];
 const hit=unitAimHit(origin,dir,targets);assert.equal(hit.targetId,1);assert.equal(hit.segmentId,'near');assert.ok(hit.distance>.8&&hit.distance<1);
 assert.equal(unitAimHit(origin,dir,targets,()=>false),null);
 assert.equal(unitAimHit(origin,unitViewDirection(Math.PI/2,0),targets),null);
});
test('native Tower spawn slots are preserved, invalid arena rejected, and manual commands stay separate',()=>{
 const location=createRingLocation(),progress={...newTowerProgress(),level:5,record:4},plan=createTowerPlan(5,{ring:location},1),encounter=prepareTowerBossEncounter(progress,plan,0,'local',1),spawns=towerBossSpawns(encounter,location);
 assert.deepEqual(spawns.map(s=>s.offset),location.spawnSlots.slice(0,4).map(p=>[p[0],p[2]]));
 assert.throws(()=>towerBossSpawns(encounter,createSquareLocation()),/arena/);
 const u=standardUnit('basic'),d=new UnitDuelState([{id:0,unit:u,offset:[-2,0],yaw:Math.PI/2,manual:true},{id:1,unit:u,offset:[2,0],yaw:-Math.PI/2}],{location,trackResult:true});
 assert.equal(d.aimAttack(0,{yaw:Math.PI/2,pitch:0,role:'arm'}),false);assert.equal(d.aimAttack(1,{yaw:-Math.PI/2,pitch:0,role:'arm'}),false);
 assert.equal(d.matchResult(),null);d.diagnosticDamage(1,'head',999);d.step();assert.equal(d.matchResult(),null);
 assert.throws(()=>new UnitDuelState([{id:0,unit:u,offset:[5,0]},{id:1,unit:u}],{location}),/spawn/);
});
