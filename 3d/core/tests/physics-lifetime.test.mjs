import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {DebrisWorld} from '../../lab-next/debris.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
import {LabSimulationCore,createLabConfig,FIXED_DT,REMAINS_MAX_DYNAMIC_SECONDS,REMAINS_MAX_DYNAMIC_TICKS,remainsDeadline,compileUnitAnatomy,UnitRigState} from '../dist/index.js';
await RAPIER.init();
const limit=REMAINS_MAX_DYNAMIC_TICKS;
const freezeInAir=rb=>{rb.setGravityScale(0,true);rb.setLinvel({x:0,y:0,z:0},true);rb.setAngvel({x:0,y:0,z:0},true);};
const elevate=(p,x=0)=>({...p,a:[p.a[0]+x,p.a[1]+4,p.a[2]],b:[p.b[0]+x,p.b[1]+4,p.b[2]]});
test('five seconds is exactly 300 fixed ticks',()=>{
 assert.equal(REMAINS_MAX_DYNAMIC_SECONDS,5);assert.equal(limit,300);assert.equal(limit*FIXED_DT,5);
 assert.equal(remainsDeadline(299),false);assert.equal(remainsDeadline(300),true);
});
test('P4 body, compound branch and single bake at tick 300 even without floor contact; later items get their own budget',()=>{
 const c=new LabSimulationCore(),w=new DebrisWorld(RAPIER);
 try{
  c.initialize({seed:7,fighters:[{...createLabConfig(7).fighters[0],origin:[0,0,0]}]});
  const pose=c.getSnapshot().rigSegments[0];
  w.accept({type:'fighter-incapacitated',fighterId:0,tick:0,bodyPose:pose.map(p=>elevate(p)),fallDirection:[0,0,1]});
  for(const n of w.incapacitated.bodies.get(0).rag.nodes)freezeInAir(n.rb);
  const single={id:'L.hand',a:[-3,5,0],b:[-3,5,0],radius:.083};
  w.accept({type:'segment-detached',fighterId:1,tick:0,detachedPose:single});
  freezeInAir(w.items[0].rb);
  const branch=pose.filter(p=>/^R\.(upperLeg|lowerLeg|foot)$/.test(p.id)).map(p=>elevate(p,3));
  w.accept({type:'segment-detached',fighterId:2,tick:0,detachedParts:branch});
  freezeInAir(w.branches[0].rb);
  // A motionless single can naturally sleep even in mid-air. Keep
  // singles spinning above the early-settle speed threshold to exercise
  // the hard deadline rather than the independent quiet/sleep path.
  const step=()=>{
   for(const d of w.items)d.rb.setAngvel({x:0,y:3,z:0},true);
   w.step(FIXED_DT);
  };
  for(let i=0;i<120;i++)step();
  w.accept({type:'segment-detached',fighterId:3,tick:120,detachedPose:{...single,a:[-3,5,3],b:[-3,5,3]}});
  freezeInAir(w.items.find(d=>d.fighterId===3).rb);
  for(let i=120;i<limit-1;i++)step();
  assert.equal(w.bodySnapshot()[0].settled,false);
  assert.equal(w.branchSnapshot()[0].settled,false);
  assert.equal(w.snapshot().find(p=>p.fighterId===1).settled,false);
  step();
  const body=w.bodySnapshot()[0];
  assert.ok(body.settled);assert.equal(body.motion.age,limit);assert.equal(body.motion.settleReason,'deadline');
  assert.equal(body.dynamicBodies,0);assert.equal(body.joints,0);
  assert.equal(body.parts.length,pose.length);assert.equal(w.branchSnapshot()[0].settled,true);
  assert.ok(w.snapshot().filter(p=>p.fighterId!==3).every(p=>p.settled));
  assert.equal(w.snapshot().find(p=>p.fighterId===3).settled,false);
  assert.equal(w.isFloorSettled(),false);
  assert.throws(()=>w.exportSettledFloor('ward'),/while physics bodies are falling/);
  const first=w.snapshot().filter(p=>p.fighterId!==3);
  for(let i=0;i<119;i++)step();
  assert.equal(w.snapshot().find(p=>p.fighterId===3).settled,false);
  step();
  assert.equal(w.isFloorSettled(),true);
  assert.deepEqual(w.snapshot().filter(p=>p.fighterId!==3),first);
  assert.deepEqual(w.bodySnapshot()[0].parts,body.parts);
  assert.ok(w.exportSettledFloor('ward').visuals.length>=pose.length+branch.length+2);
  const moundCount=w.moundSnapshot().length;
  w.step(FIXED_DT);assert.equal(w.moundSnapshot().length,moundCount);
 }finally{w.dispose();c.dispose();}
});
test('complex ragdoll has the same hard deadline and retains exact frozen pose',async()=>{
 const doc=JSON.parse(await readFile(new URL('../../lab-next/units/boss-long_arms/anatomy.json',import.meta.url),'utf8'));
 const unit=compileUnitAnatomy(doc),state=new UnitRigState(unit),h=state.handoff();
 const w=new UnitRagdollWorld(RAPIER,unit,{...h,pose:h.pose.map(p=>elevate(p))});
 try{
  for(const n of w.rag.nodes)freezeInAir(n.rb);
  w.step(limit-1);assert.equal(w.snapshot().settled,false);
  w.step(1);const settled=w.snapshot();
  assert.equal(settled.age,limit);assert.equal(settled.settled,true);assert.equal(settled.settleReason,'deadline');
  assert.equal(settled.dynamicBodies,0);assert.equal(settled.joints,0);
  assert.equal(settled.parts.length,h.pose.length);
  w.step(120);assert.deepEqual(w.snapshot(),settled);
 }finally{w.dispose();}
});
