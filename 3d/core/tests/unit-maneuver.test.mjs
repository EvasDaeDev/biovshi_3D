import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitWalk,UnitDuelState,unitManeuverCommand,angleDelta,unitRootClearance} from '../dist/index.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const d=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('turn and sidestep use world-space support targets and preserve bone lengths',()=>{
 const state=new UnitRigState(unit),s=state.snapshot(),ids=s.segments.map(p=>p.id),walk=new UnitWalk(unit,s.segments);
 let previous=walk.snapshot();
 for(let i=0;i<144;i++){
  const pose=walk.step(ids,0,i<72?{sideways:0,turn:.24}:{sideways:1,turn:0}),next=walk.snapshot();
  for(const target of next.targets){
   const old=previous.targets.find(t=>t.id===target.id);
   if(old&&!old.moving&&!target.moving)assert.deepEqual(target.point,old.point);
   const p=pose.find(p=>p.id===unit.limbs.get(target.id).chain.at(-1));
   assert.ok(d(p.a,target.point)<1e-6);
  }
  for(const p of pose)assert.ok(Math.abs(d(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6);
  previous=next;
 }
 assert.ok(previous.turn>0);assert.ok(Math.hypot(...previous.translation)>.02);
});
test('maneuver decisions turn toward target, protect root spacing and respect boundary',()=>{
 const decide=(origin,target,yaw,resting=false,orbit=false)=>unitManeuverCommand(origin,target,yaw,.65,.85,.55,resting,false,orbit,1);
 assert.equal(decide([0,0,0],[2,0,0],0).intent,'turn');
 assert.equal(decide([0,0,0],[0,0,-2],0).intent,'approach');
 assert.equal(decide([0,0,0],[0,0,-.7],0).direction,0);
 assert.equal(decide([0,0,0],[0,0,-.5],0,true).intent,'retreat');
 assert.equal(decide([0,0,0],[0,0,-1],0,false,true).intent,'circle');
 assert.equal(decide([3.45,0,0],[5,0,0],Math.PI/2).direction,0);
 assert.ok(Math.abs(angleDelta(-Math.PI+.1,Math.PI-.1)-.2)<1e-10);
 assert.ok(unitRootClearance({id:'root',a:[-.2,0,0],b:[.2,0,0],radius:.1})>.29);
});
test('duel updates facing from actual stepping rather than snapping yaw',()=>{
 const duel=new UnitDuelState([{id:0,unit,offset:[-1,0],yaw:0},{id:1,unit,offset:[1,0],yaw:0}]);
 for(let i=0;i<36;i++)duel.step(true,true);
 const s=duel.snapshot();assert.ok(s.actors.every(a=>a.walk&&!a.fall));
 assert.ok(s.actors[0].yaw>0&&s.actors[0].yaw<Math.PI/2);
 assert.ok(s.actors[1].yaw<0&&s.actors[1].yaw>-Math.PI/2);
});
