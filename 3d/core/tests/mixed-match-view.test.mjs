import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import * as T from 'three';
import {LabCamera} from '../../lab-next/lab-camera.js';
import {headAimPoint} from '../dist/rig/head-frame.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {standardUnit} from '../dist/session/standard-unit.js';
import {UnitDuelState} from '../dist/session/unit-duel-state.js';
import {unitAimHit,unitViewDirection} from '../dist/combat/unit-manual-aim.js';
import {mixedMatchView,mixedMove,moveMixedLook,mixedHeadFrame} from '../dist/session/mixed-match-view.js';
import {createTowerPlan,prepareTowerBossEncounter,newTowerProgress,earnedTowerStats} from '../dist/session/tower.js';
import {createRingLocation} from '../dist/arena/ring.js';
import {compileUnitCombatProfile} from '../dist/combat/unit-combat-profile.js';
import {towerBossActors,towerBossSpawns} from '../dist/session/tower-boss-runtime.js';
import {compileAuthoredMotion} from '../dist/rig/authored-motion.js';
import {readPoseDocument} from '../dist/rig/pose-editor.js';
import {UnitDuelWorld} from '../../lab-next/unit-duel-world.js';
const json=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const root='../../lab-next/units/boss-arms/';
const boss={unit:compileUnitAnatomy(await json(root+'anatomy.json')),profile:compileUnitCombatProfile(await json(root+'behavior.json'))};
const patient=standardUnit('basic');
const close=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))<1e-8;
await RAPIER.init();

test('absolute mouse gaze wraps, clamps and commands bounded physical turns',()=>{
 const look=moveMixedLook({yaw:Math.PI-.01,pitch:0},20,-9999);
 assert.ok(look.yaw<0);assert.equal(look.pitch,1.35);
 assert.deepEqual(mixedMove(0,{yaw:Math.PI,pitch:0},1,1),{direction:0,sideways:0,turn:.3});
 assert.deepEqual(mixedMove(.1,{yaw:.1,pitch:-.5},1,-1),{direction:1,sideways:-1,turn:0});
 const eye={id:'sensor',a:[1,2,3],b:[1,2.4,3],radius:.12},frame=mixedHeadFrame([eye],'sensor',look);
 assert.deepEqual(frame.center,[1,2.2,3]);assert.ok(close(frame.forward,unitViewDirection(look.yaw,look.pitch)));
 assert.ok(Math.abs(frame.forward.reduce((n,v,i)=>n+v*frame.up[i],0))<1e-8);
 assert.equal(mixedHeadFrame([eye],'head',look),null);
});

test('same camera ray selects a real mixed-anatomy target and both manual strikes can contact',()=>{
 for(const role of ['arm','leg']){
  const config=[{id:0,unit:patient,offset:[0,.65],yaw:0,manual:true},{id:1,unit:boss.unit,offset:[0,0],yaw:Math.PI}];
  const core=new UnitDuelState(config),units=new Map(config.map(c=>[c.id,c.unit])),look={yaw:-.25,pitch:-.9};
  const view=mixedMatchView(core.snapshot(),units,0,look,null),frame=view.headFrames[0];
  assert.equal(view.playerIndex,0);assert.deepEqual(view.fighterIds,[0,1]);assert.equal(view.health[1].segments.length,boss.unit.anatomy.segments.length);
  const hit=unitAimHit(frame.center,frame.forward,[{id:1,parts:view.rigSegments[1]}]);assert.equal(hit.targetId,1);
  const camera=new T.PerspectiveCamera(65,16/9,.05,60),controller=new LabCamera(T,camera,{value:'corner-1'},{value:'0'});
  controller.select('gopro');controller.update(view,view,1,new Map([['0:head',{visible:true}]]),1/60,0);
  assert.ok(close(camera.position.toArray(),frame.center));assert.ok(close(camera.getWorldDirection(new T.Vector3()).toArray(),frame.forward));
  controller.select('third-person');controller.update(view,view,1,new Map(),1/60,0);camera.updateMatrixWorld();
  const projected=new T.Vector3(...headAimPoint(frame,Math.max(.15,hit.distance))).project(camera);
  assert.ok(Math.abs(projected.x)<1e-8&&Math.abs(projected.y)<1e-8);
  assert.equal(core.aimAttack(1,{...look,role}),false);
  assert.equal(core.aimAttack(0,{...look,role}),true);
  const events=[];for(let i=0;i<80;i++)events.push(...core.step());
  assert.ok(events.some(e=>e.type==='contact'&&e.attackerId===0&&e.fighterId===1),role);
  assert.ok(events.some(e=>e.type==='damage'&&e.attackerId===0&&e.fighterId===1),role);
 }
});

test('native four-person authored roster walks, and a lost player eye switches to observer data',async()=>{
 const location=createRingLocation(),progress={...newTowerProgress(),level:20,record:19,stats:earnedTowerStats(19)},plan=createTowerPlan(20,{ring:location},1),encounter=prepareTowerBossEncounter(progress,plan,0,'mixed-diagnostic',19);
 const motion=compileAuthoredMotion(readPoseDocument(await json('../../lab-next/patient-poses.json'))),config=towerBossActors(encounter,towerBossSpawns(encounter,location),boss,motion);
 const world=new UnitDuelWorld(RAPIER,config,{location,trackResult:true});
 try{
  let raw=world.snapshot(),look={yaw:raw.actors[0].yaw,pitch:-.14},view=mixedMatchView(raw,world.config,0,look,null),initial=view.roots.slice(0,3);
  assert.equal(view.fighterIds.length,4);assert.equal(view.playerIndex,0);
  for(let i=0;i<90;i++){
   world.step(1,true,true,true,new Map([[0,mixedMove(raw.actors[0].yaw,look,1,0)]]));raw=world.snapshot();view=mixedMatchView(raw,world.config,0,look,world.matchResult());
  }
  assert.ok(Math.hypot(view.roots[0]-initial[0],view.roots[2]-initial[2])>.2);
  assert.equal(view.playerIndex,0);assert.ok(view.headFrames[0]);
  world.diagnosticDamage(0,'head',999);raw=world.snapshot();view=mixedMatchView(raw,world.config,0,look,world.matchResult());
  assert.equal(view.playerIndex,-1);assert.equal(view.headFrames[0],null);assert.equal(view.lifeStates[0],'incapacitated');
  assert.deepEqual(view.rigSegments[0],raw.actors[0].physical.parts);assert.ok(!view.rigSegments[0].some(p=>p.id==='head'));
  assert.equal(world.aimAttack(0,{...look,role:'arm'}),false);assert.equal(view.fight.ended,false,'diagnostic damage cannot complete a Tower match');
 }finally{world.dispose();}
});
