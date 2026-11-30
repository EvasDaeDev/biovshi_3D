import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,compileUnitCombatProfile,UnitRigState,UnitDuelState,UnitWalk} from '../dist/index.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const unit=await compileUnitAnatomy(await load(catalog.units['boss-brute'].anatomy));
const pos=p=>p.a.map((v,i)=>(v+p.b[i])/2),dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('six independent validated behavior profiles; invalid values are rejected',async()=>{
 const profiles=[];
 for(const entry of Object.values(catalog.units)){const p=compileUnitCombatProfile(await load(entry.behavior));assert.ok(Object.isFrozen(p));profiles.push(p);}
 assert.equal(new Set(profiles.map(p=>JSON.stringify(p))).size,6);
 assert.throws(()=>compileUnitCombatProfile({...profiles[0],resumeAbove:profiles[0].restBelow}),/profile/);
 assert.throws(()=>compileUnitCombatProfile({...profiles[0],decisionTicks:0}),/profile/);
});
test('sideways world heading and reverse gait retain fixed planted targets and lengths',()=>{
 const s=new UnitRigState(unit,1,[0,0],Math.PI/2).snapshot(),ids=s.segments.map(p=>p.id),walk=new UnitWalk(unit,s.segments,[1,0]);
 let previous=walk.snapshot();
 for(let i=0;i<36;i++){const parts=walk.step(ids,1),next=walk.snapshot();
  for(const t of next.targets){const old=previous.targets.find(v=>v.id===t.id);if(old&&!old.moving&&!t.moving&&i!==0)assert.deepEqual(t.point,old.point);}
  for(const p of parts)assert.ok(Math.abs(dist(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-7);
  previous=next;
 }
 assert.equal(previous.steps,1);assert.ok(previous.distance>.1);
 const before=previous.distance;walk.step(ids,0);assert.equal(walk.snapshot().distance,before);
 for(let i=0;i<36;i++)walk.step(ids,-1);
 assert.ok(walk.snapshot().distance<before-.1);
});
test('mobile duel approaches on opposite headings, stops advancing while a committed arm attack is active',()=>{
 const d=new UnitDuelState([{id:0,unit,offset:[-1.3,0],yaw:Math.PI/2},{id:1,unit,offset:[1.3,0],yaw:-Math.PI/2}]);
 const rootPos=a=>pos(a.rig.segments.find(p=>p.id===unit.transforms.rootId));
 const initial=d.snapshot(),gap=()=>dist(rootPos(d.snapshot().actors[0]),rootPos(d.snapshot().actors[1]));
 const startGap=gap();
 for(let i=0;i<72;i++)d.step(true);
 const s=d.snapshot();assert.ok(s.actors.every(a=>!a.fall&&a.walk.steps>=1));
 assert.ok(gap()<startGap-.2);assert.ok(rootPos(s.actors[0])[0]>rootPos(initial.actors[0])[0]);assert.ok(rootPos(s.actors[1])[0]<rootPos(initial.actors[1])[0]);
 // Stop accepting new steps and let any lifted foot return to the floor.
 for(let i=0;i<36;i++)d.step(false);
 const stopped=d.snapshot(),actor=stopped.actors[0],limb=unit.limbs.limbs.find(l=>l.role==='arm'),upper=actor.rig.segments.find(p=>p.id===limb.chain[0]);
 assert.ok(d.start(0,{limbId:limb.id,targetId:1,aim:[upper.a[0]+.2,upper.a[1]-.2,upper.a[2]],targetRadius:.1}));
 const distance=actor.walk.distance;
 for(let i=0;i<10;i++)d.step(true);
 assert.equal(d.snapshot().actors[0].walk.distance,distance);assert.equal(d.snapshot().actors[0].intent,'attack');
});
