import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileAuthoredMotion} from '../dist/rig/authored-motion.js';
import {readPoseDocument} from '../dist/rig/pose-editor.js';
import {fitSharedAnatomy} from '../dist/rig/shared-anatomy.js';
import {standardUnit,UnitRigState,UnitWalk,patientTraits,compileUnitAnatomy,UnitDuelState} from '../dist/index.js';
const document=readPoseDocument(JSON.parse(await readFile(new URL('../../lab-next/patient-poses.json',import.meta.url),'utf8')));
const motion=compileAuthoredMotion(document),distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),dir=p=>p.b.map((v,i)=>(v-p.a[i])/distance(p.a,p.b));
test('published T-pose dimensions and combatGuard arm and neck directions reach the mixed rig unchanged',()=>{
 const unit=standardUnit('basic',motion),rig=new UnitRigState(unit),s=rig.snapshot();
 const fitted=fitSharedAnatomy([...motion.combatGuard.values()],motion.anatomy);
 assert.equal(s.segments.length,17);assert.equal(s.planted.length,2);
 for(const p of s.segments)assert.ok(Math.abs(distance(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6,p.id);
 for(const id of ['L.upperArm','R.upperArm','L.lowerArm','R.lowerArm','neck']){
  const p=s.segments.find(p=>p.id===id),ref=fitted.find(p=>p.id===id);
  assert.ok(distance(dir(p),dir(ref))<1e-6,id);
 }
 assert.equal(unit.anatomy.get('neck').nominalLength,motion.anatomy.get('neck').length);
 assert.deepEqual(s.segments.find(p=>p.id==='head').orientation,motion.headOrientations.combatGuard);
 assert.equal(unit,standardUnit('basic',motion));assert.notEqual(unit,standardUnit('basic'));
 const world=new UnitDuelState([{id:0,unit,manual:true,offset:[-2,0]},{id:1,unit,manual:true,offset:[2,0]}]);
 for(let i=0;i<60;i++)world.step(false,false,new Map([[0,{direction:1,sideways:0,turn:0}]]));
 assert.ok(world.snapshot().actors[0].walk);assert.ok(world.snapshot().actors[0].rig.segments.every(p=>Math.abs(distance(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6));
});
test('movement and turning stats change phase duration independently with unchanged fixed clock and bone lengths',async()=>{
 const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8'))),s=new UnitRigState(unit).snapshot(),ids=s.segments.map(p=>p.id);
 const run=(movement,turning,direction,turn)=>{
  const traits=patientTraits({movement,turning,critical:3}),w=new UnitWalk(unit,s.segments,[0,-1],undefined,{movement:traits.movementMultiplier,turning:traits.turnMultiplier});
  for(let i=0;i<36;i++){const pose=w.step(ids,direction,{sideways:0,turn});for(const p of pose)assert.ok(Math.abs(distance(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6);}
  return w.snapshot();
 };
 const base=run(3,3,1,0),fast=run(9,3,1,0),turnOnly=run(3,9,1,0);
 assert.ok(fast.distance>base.distance);assert.deepEqual(turnOnly,base);
 const slowTurn=run(3,3,0,.24),fastTurn=run(3,9,0,.24),moveOnly=run(9,3,0,.24);
 assert.ok(fastTurn.turn>slowTurn.turn);assert.deepEqual(moveOnly,slowTurn);
});
