import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
test('six boss rigs advance with fixed segment lengths and world-space stance targets',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),initial=state.snapshot();
  state.walk(1);
  let prev=state.snapshot();
  for(let t=1;t<120;t++){
   state.walk(1);const s=state.snapshot();
   for(const p of s.segments)close(Math.hypot(...p.b.map((v,i)=>v-p.a[i])),unit.anatomy.get(p.id).nominalLength);
   for(const target of s.walk.targets){
    const old=prev.walk.targets.find(p=>p.id===target.id);
    if(old&&!old.moving&&!target.moving)assert.deepEqual(target.point,old.point);
    const limb=unit.limbs.get(target.id),tip=s.segments.find(p=>p.id===limb.chain.at(-1));
    if(!target.moving){close(tip.a[0],target.point[0]);close(tip.a[1],target.point[1]);close(tip.a[2],target.point[2]);}
   }
   assert.ok(s.planted.length>=initial.planted.length-1,id);
   prev=s;
  }
  assert.equal(prev.walk.steps,3);assert.ok(prev.walk.distance>.2);assert.equal(prev.tick,120);
 }
});
test('four-legged gait excludes a severed swing chain and stops below two legs',async()=>{
 const unit=await load('boss-legs'),s=new UnitRigState(unit);
 s.walk(18);const cut=s.snapshot().walk.swing;assert.ok(cut);
 s.hit(unit.limbs.get(cut).chain[0],5);
 s.walk(48);
 const after=s.snapshot();assert.equal(after.walk.targets.length,3);assert.ok(!after.walk.targets.some(t=>t.id===cut));
 const remaining=after.walk.targets.map(t=>t.id);
 for(const id of remaining.slice(0,2))s.hit(unit.limbs.get(id).chain[0],5);
 const before=s.snapshot().walk.distance;s.walk(60);
 assert.equal(s.snapshot().walk.stopped,true);close(s.snapshot().walk.distance,before);
 assert.equal(s.snapshot().walk.targets.length,1);
});
test('fixed-tick walk is deterministic; manual posing resets locomotion but not damage',async()=>{
 const unit=await load('boss-long_legs'),a=new UnitRigState(unit,7),b=new UnitRigState(unit,7);
 a.walk(120);for(let i=0;i<20;i++)b.walk(6);
 assert.deepEqual(a.snapshot(),b.snapshot());
 a.hit('L.leg.2.upper',5);a.setAngles(new Map());
 assert.equal(a.snapshot().walk,null);assert.equal(a.snapshot().health.lostSegments,3);
 assert.throws(()=>a.walk(0),/tick/);
});
