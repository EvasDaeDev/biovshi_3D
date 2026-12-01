import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitWalk,planUnitKick,unitKickSupported,unitKickBase} from '../dist/index.js';
import {TerrainMounds} from '../dist/collision/terrain.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const len=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
test('walking on a cone uses the indexed height, retains bone lengths and fixed horizontal stance anchors',()=>{
 const s=new UnitRigState(unit).snapshot(),feet=s.planted.map(id=>s.segments.find(p=>p.id===unit.limbs.get(id).chain.at(-1))),first=feet[0];
 const terrain=new TerrainMounds([{x:first.a[0],z:first.a[2]-.30,radius:.65,height:.12}]),ground=(x,z)=>terrain.height(x,z);
 const walk=new UnitWalk(unit,s.segments,[0,-1],ground),ids=s.segments.map(p=>p.id);
 let last=null,highest=0;
 for(let i=0;i<144;i++){
  const pose=walk.stepChecked(ids,1,{sideways:0,turn:0},()=>true);assert.ok(pose,'reachable low cone');
  const w=walk.snapshot();
  for(const p of pose)assert.ok(Math.abs(len(p)-unit.anatomy.get(p.id).nominalLength)<1e-6);
  for(const t of w.targets){
   const foot=pose.find(p=>p.id===unit.limbs.get(t.id).chain.at(-1)),before=last?.targets.find(p=>p.id===t.id);
   assert.ok(Math.hypot(...foot.a.map((v,j)=>v-t.point[j]))<1e-6);
   if(before&&!before.moving&&!t.moving){assert.equal(t.point[0],before.point[0]);assert.equal(t.point[2],before.point[2]);}
   highest=Math.max(highest,t.point[1]-feet.find(f=>f.id===foot.id).a[1]);
  }
  last=w;
 }
 assert.ok(last.steps>0);assert.ok(highest>.04);
});
test('support monitoring and kick planning accept a raised uniform support surface',()=>{
 const s=new UnitRigState(unit),base=s.snapshot(),ground=()=>.15;
 const elevated=base.segments.map(p=>({...p,a:[p.a[0],p.a[1]+.15,p.a[2]],b:[p.b[0],p.b[1]+.15,p.b[2]]}));
 const rig=new UnitRigState(unit,1,[0,0],0,ground);rig.stepCombatPose(elevated);
 const snap=rig.snapshot();assert.deepEqual(snap.planted,base.planted);
 const plan=planUnitKick(unit,elevated,snap.planted,snap.planted[0],[0,0,-1],ground);
 assert.ok(plan);assert.ok(unitKickSupported(unitKickBase(unit,elevated,plan,1),plan,ground));
 assert.equal(planUnitKick(unit,elevated,snap.planted,snap.planted[0],[0,0,-1]),null);
});
