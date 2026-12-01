import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {standardUnit} from '../dist/session/standard-unit.js';
import {UnitDuelState} from '../dist/session/unit-duel-state.js';
import {MixedAttackBuffer} from '../dist/session/mixed-match-view.js';
import {compileAuthoredMotion} from '../dist/rig/authored-motion.js';
import {readPoseDocument} from '../dist/rig/pose-editor.js';
import {STAMINA} from '../dist/combat/stamina.js';
const json=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const boss=compileUnitAnatomy(await json('../../lab-next/units/boss-arms/anatomy.json'));
const patient=standardUnit('basic'),authored=standardUnit('basic',compileAuthoredMotion(readPoseDocument(await json('../../lab-next/patient-poses.json'))));
const move=(direction=0,sprint=false)=>new Map([[0,{direction,sideways:0,turn:0,sprint}]]);
function walk(sprint,direction=1){
 const d=new UnitDuelState([{id:0,unit:authored,manual:true},{id:1,unit:boss,offset:[4,0]}]);
 let spent=0,recovered=0,previous=d.snapshot().actors[0].stamina.current,lastSpend=-Infinity,previousDistance=0;
 for(let i=0;i<360;i++){
  d.step(false,false,move(direction,sprint));
  const a=d.snapshot().actors[0];assert.equal(a.fall,null);assert.ok(a.walk.reachError<1e-6);
  for(const p of a.rig.segments)assert.ok(Math.abs(Math.hypot(...p.a.map((v,j)=>v-p.b[j]))-authored.anatomy.get(p.id).nominalLength)<1e-6,p.id);
  // Measure actual locomotion expenditure independently of the shorter
  // recovery delay between sequential support steps.
  const travel=a.walk.distance-previousDistance,delta=a.stamina.current-previous;
  if(sprint&&direction===1&&travel>1e-8){
   assert.ok(Math.abs(delta+STAMINA.run/60)<1e-8);spent-=delta;lastSpend=d.currentTick;
  }else if(d.currentTick-lastSpend>=Math.ceil(STAMINA.delay*60)&&Math.abs(travel)<1e-8){
   assert.ok(Math.abs(delta-Math.min(100-previous,STAMINA.rest/60))<1e-8);recovered+=delta;
  }else assert.ok(Math.abs(delta)<1e-8);
  previous=a.stamina.current;previousDistance=a.walk.distance;
 }
 return {d,spent,recovered};
}
test('accelerated manual steps preserve IK and consume stamina only for forward travel',()=>{
 const normal=walk(false),fast=walk(true),a=normal.d.snapshot().actors[0],b=fast.d.snapshot().actors[0];
 assert.ok(b.walk.distance>a.walk.distance*1.2);assert.ok(fast.spent>15);assert.ok(fast.recovered>0);assert.ok(b.stamina.current<a.stamina.current);
 assert.ok(Math.abs(b.stamina.current-(100-fast.spent+fast.recovered))<1e-8);
 assert.equal(a.stamina.current,100);
 assert.deepEqual(walk(true,-1).d.snapshot(),walk(false,-1).d.snapshot(),'backward movement does not sprint');
 const before=b.stamina.current;for(let i=0;i<240;i++)fast.d.step(false,false,move());
 const rested=fast.d.snapshot().actors[0];assert.ok(rested.stamina.current>before);assert.equal(rested.fall,null);assert.equal(rested.walk.swing,null);
 assert.throws(()=>fast.d.step(false,false,new Map([[0,{direction:1,sideways:0,turn:0,sprint:'yes'}]])),/manual move/);
});
test('tap during a committed step waits for planted feet and produces one real contact',()=>{
 for(const role of ['arm','leg']){
  const d=new UnitDuelState([{id:0,unit:patient,offset:[0,.75],manual:true},{id:1,unit:boss,offset:[0,0],yaw:Math.PI}]);
  for(let i=0;i<20;i++)d.step(false,false,move(1));
  assert.ok(d.snapshot().actors[0].walk.swing);const aim={yaw:0,pitch:-.4,role};assert.equal(d.aimAttack(0,aim),false);
  const buffer=new MixedAttackBuffer();buffer.request(role,d.currentTick);let starts=0,contacts=0,damage=0;
  for(let i=0;i<100;i++){
   const a=d.snapshot().actors[0],moving=!!(a.walk?.swing||a.walk?.preparing),request=buffer.take(d.currentTick,moving);
   if(request){assert.equal(moving,false);assert.equal(d.aimAttack(0,{...aim,role:request}),true);starts++;}
   for(const e of d.step(false,false,move()))if(e.attackerId===0){if(e.type==='contact')contacts++;if(e.type==='damage')damage++;}
  }
  assert.equal(starts,1);assert.equal(contacts,1);assert.equal(damage,1);
 }
});
test('attack buffer is bounded, replaces old input and can be cleared on pause',()=>{
 const buffer=new MixedAttackBuffer();buffer.request('arm',0);assert.equal(buffer.take(20,true),null);assert.equal(buffer.pending(59),'arm');assert.equal(buffer.take(60,false),null);
 buffer.request('arm',80);buffer.request('leg',81);assert.equal(buffer.take(82,false),'leg');assert.equal(buffer.take(83,false),null);
 buffer.request('arm',90);buffer.clear();assert.equal(buffer.pending(91),null);
});
