import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
const {ring}=await buildLocationCatalog(),base=createAuthoredCombatConfig(7,ring,2);
const command=(id,extra={})=>({fighterId:id,forward:0,turn:0,sprint:false,...extra});
const player=(i)=>command(0,{forward:i<40?1:0,sprint:i<40,jump:i===15,attack:[15,65,125].includes(i),attackKind:i<40?'head':i<100?'leg':'arm',player:{yawDelta:i<40?.005:0,pitch:-.25,crouch:i>=95&&i<120,strafe:0}});
const mixed=(sa=.65,sb=.9,close=false)=>({...base,fighters:base.fighters.map((f,i)=>({...f,origin:i===0?[0,0,close?.6:1.5]:[0,0,close?0:-1.5],yawRad:i===0||close?0:Math.PI,patientScale:i===0?sa:sb}))});
const part=(s,i,id)=>s.rigSegments[i].find(p=>p.id===id);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('explicit identical actor motion resources preserve legacy P4 events and snapshots',()=>{
 const a=new LabSimulationCore(),b=new LabSimulationCore();
 try{
  a.initialize(base);b.initialize({...base,fighters:base.fighters.map(f=>({...f,patientScale:base.patientScale,patientPoses:structuredClone(ring.patientPoses)}))});
  assert.deepEqual(a.getSnapshot(),b.getSnapshot());
  for(let i=0;i<180;i++){
   const input={commands:[player(i)]};a.step(FIXED_DT,input);b.step(FIXED_DT,input);
   assert.deepEqual(a.getSnapshot(),b.getSnapshot());assert.deepEqual(a.drainEvents(),b.drainEvents());
  }
 }finally{a.dispose();b.dispose();}
});
test('actor-specific scale and authored capsule geometry are independent; invalid overrides leave the world intact',()=>{
 const config=mixed(),poses=structuredClone(ring.patientPoses),hand=poses.slots.tPose.find(p=>p.id==='L.hand');
 hand.radius=.10;hand.collider={radius:.11};
 config.fighters[0].patientPoses=poses;
 const c=new LabSimulationCore();
 try{
  c.initialize(config);const initial=c.getSnapshot();
  near(part(initial,0,'head').radius/part(initial,1,'head').radius,.65/.9);
  near(part(initial,0,'L.hand').radius,.10*.65/base.patientScale);
  near(part(initial,0,'L.hand').collider.radius,.11*.65/base.patientScale);
  hand.radius=.15;
  near(part(c.getSnapshot(),0,'L.hand').radius,.10*.65/base.patientScale);
  for(const value of [0,Infinity,1.4]){
   assert.throws(()=>c.initialize({...config,fighters:[{...config.fighters[0],patientScale:value},config.fighters[1]]}),/Unsupported actor scale/);
   assert.deepEqual(c.getSnapshot(),initial);
  }
  assert.throws(()=>c.initialize({...config,fighters:[{...config.fighters[0],patientPoses:{schemaVersion:1,slots:{}}},config.fighters[1]]}),/Incompatible actor motion mode/);
  assert.deepEqual(c.getSnapshot(),initial);
  let flight=false;
  for(let i=0;i<180;i++){
   c.step(FIXED_DT,{commands:[player(i),command(1)]});const s=c.getSnapshot();flight||=s.hopPhases[0]==='flight';
   for(const p of s.rigSegments.flat())assert.ok([...p.a,...p.b,p.radius].every(Number.isFinite));
  }
  assert.ok(flight);
 }finally{c.dispose();}
});
test('manual kicks between different scale actors use real swept contact and damage',()=>{
 for(const [sa,sb] of [[.65,.9],[.9,.65]]){
  const c=new LabSimulationCore();
  try{
   c.initialize(mixed(sa,sb,true));const events=[];
   for(let i=0;i<48;i++){
    c.step(FIXED_DT,{commands:[command(0,{attack:i===1,attackKind:'leg',player:{yawDelta:0,pitch:-.9,crouch:false}}),command(1)]});events.push(...c.drainEvents());
   }
   assert.ok(events.some(e=>e.type==='strike-contact'&&e.attackerId===0&&e.fighterId===1));
   assert.ok(events.some(e=>e.type==='fighter-damaged'&&e.attackerId===0&&e.fighterId===1));
  }finally{c.dispose();}
 }
});
