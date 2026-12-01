import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {scaledBossFighter} from '../dist/session/scaled-boss.js';
import {BossTactics,bossSweepTarget,BOSS_ATTACK_PAUSE_TICKS} from '../dist/combat/boss-tactics.js';
import {StrikeState,punchPose} from '../dist/combat/strike.js';
import {actorMotionResolver} from '../dist/session/actor-motion.js';
import {PatientBehavior} from '../dist/combat/patient-profile.js';
const {ring}=await buildLocationCatalog(),base=createAuthoredCombatConfig(7,ring,2);
const cmd=(id,extra={})=>({fighterId:id,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false},...extra});
const fixture=(gap=1.2,seed=7)=>({...base,seed,fighters:base.fighters.map((f,i)=>({...i===1?scaledBossFighter(f,base.patientScale):f,origin:[0,0,i===0?gap/2:-gap/2],yawRad:i===0?0:Math.PI}))});
test('scaled boss uses the ordinary 17-part skeleton, 1.5 world scale, independent HP and all three manual attack commands',()=>{
 for(const kind of ['arm','leg','head']){
  const c=new LabSimulationCore();try{
   c.initialize(fixture(.85));const s=c.getSnapshot(),head=i=>s.rigSegments[i].find(p=>p.id==='head');
   assert.deepEqual(s.segmentIds[1],s.segmentIds[0]);
   assert.equal(s.segmentIds[1].length,17);
   assert.ok(Math.abs(head(1).radius/head(0).radius-1.5)<1e-8);
   assert.equal(s.health[1].baseEndurance,55);assert.equal(s.health[0].baseEndurance,35);assert.equal(s.patientTraits[1].criticalChance,.15);
   for(const p of s.health[1].segments)assert.equal(p.maxHp,p.id==='head'?9:p.id==='chest'?6:4);
   let hits=[];for(let i=0;i<60;i++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,{attack:i===1,attackKind:kind,player:{yawDelta:0,pitch:kind==='leg'?-.6:-1,crouch:false}})]});hits.push(...c.drainEvents().filter(e=>e.type==='fighter-damaged'&&e.attackerId===1));
   }
   assert.ok(hits.length,kind);assert.equal(c.getSnapshot().bossTactics[1].cycles,0);
  }finally{c.dispose();}
 }
});
test('boss phase, alternating series and actual sweep contact use the existing core',()=>{
 const c=new LabSimulationCore();try{
  // Changed pacing changes the deterministic fight trajectory. Seed 3
  // retains a real reachable wide attack under the approved new balance.
  c.initialize(fixture(.85,3));let starts=[],sweepHits=0,old='',earliest=-Infinity;
  for(let i=0;i<1200;i++){
   c.step(FIXED_DT,{commands:[cmd(0)]});const s=c.getSnapshot(),x=s.bossTactics[1].active,key=JSON.stringify(x&&[x.index,x.kind,x.side,x.sweep]);
   if(x&&key!==old){assert.ok(s.tick>=earliest);starts.push({...x});earliest=s.patientTraits[1].nextAttack;}old=key;
   const e=c.drainEvents();if(x?.sweep)sweepHits+=e.filter(v=>v.type==='fighter-damaged'&&v.attackerId===1).length;
   if(s.fight.ended)break;
  }
  assert.ok(starts.some(x=>x.index===2));assert.ok(sweepHits);
  for(let i=1;i<starts.length;i++)if(starts[i].index===2)assert.notEqual(starts[i].kind+starts[i].side,starts[i-1].kind+starts[i-1].side);
  c.initialize(fixture(4));assert.ok(c.applyDamage({fighterId:1,segmentId:'L.upperArm',amount:4}));
  c.step(FIXED_DT,{commands:[cmd(0),cmd(1)]});assert.equal(c.getSnapshot().bossTactics[1].phase,2);
 }finally{c.dispose();}
});
test('boss charge uses real sprint and support braking, without free hits or manual takeover',()=>{
 const c=new LabSimulationCore();try{
  c.initialize(fixture(2.8));const phases=new Set();let start=null,finish=null,after=null,hits=0;
  for(let i=0;i<650;i++){
   c.step(FIXED_DT,{commands:i<360?[cmd(0),cmd(1)]:[cmd(0)]});const s=c.getSnapshot(),phase=s.bossTactics[1].charge?.phase,events=c.drainEvents();
   if(phase){phases.add(phase);assert.ok(!events.some(e=>e.type==='fighter-damaged'&&e.attackerId===1));}
   if(phase==='prepare'&&start===null)start=s.roots[6];
   if(phase==='recover'){finish??=s.roots[6];after=s.roots[6];}
   if(!phase&&i>=480)hits+=events.filter(e=>e.type==='fighter-damaged'&&e.attackerId===1).length;
  }
  assert.deepEqual([...phases],['prepare','dash','recover']);assert.ok(finish-start>.35);assert.ok(Math.abs(after-finish)<.01);assert.ok(hits>0);
 }finally{c.dispose();}
});
test('boss decisions are bounded by source loss, real outcomes, visibility and shared strike authority',()=>{
 const b=new BossTactics(100,4),health={segments:[{id:'head',hp:100,maxHp:100,attached:true}]};
 b.update(0,health,4);b.committed(1,'arm','L',false);b.finished(60,true);
 assert.equal(b.allows(1,'arm','L'),false);assert.equal(b.allows(1,'arm','R'),true);assert.equal(b.allows(1,'head','R'),false);assert.ok(b.score(1,'arm','L','head')<b.score(2,'arm','L','head'));
 b.update(211,health,4);assert.ok(b.allows(1,'arm','L'));b.update(212,{segments:[{id:'head',hp:60,maxHp:100,attached:true}]},4);assert.equal(b.snapshot().phase,2);
 const input={here:{x:0,z:0},target:{id:1,x:0,z:-2.8},yaw:0,visible:true,ready:true,stamina:1,clear:()=>true};
 assert.equal(b.chargeIntent(359,input),null);assert.equal(b.chargeIntent(360,{...input,clear:()=>false}),null);
 assert.equal(b.chargeIntent(420,input).sprint,false);assert.equal(b.chargeIntent(421,{...input,visible:false}),null);assert.equal(b.snapshot().charge,null);
 const strike=new StrikeState();assert.ok(strike.start(0,'L',1,[0,1,-1],0,'head','arm',false,undefined,false,false,false,false,true));
 assert.ok(strike.resolveTarget(1));assert.ok(!strike.resolveTarget(1));assert.ok(strike.resolveTarget(2));assert.equal(strike.snapshot(20).sweep,true);
 const start=bossSweepTarget([0,0,0],[0,1,0],[0,1,-1],0,'L',.68,'thrust',0),end=bossSweepTarget([0,0,0],[0,1,0],[0,1,-1],0,'L',.68,'thrust',1);
 assert.ok(start[0]<0&&end[0]>0);assert.ok(Math.abs(Math.hypot(start[0],start[2])-.68*.97)<1e-8);
});

test('extra AI pause is one second and never alters the shared manual StrikeState cooldown',()=>{
 const profile={movement:2,turning:3,critical:3,temperament:'hesitant'};
 const ordinary=new PatientBehavior(7,1,profile),boss=new PatientBehavior(7,1,profile,BOSS_ATTACK_PAUSE_TICKS);
 ordinary.started(100,54);boss.started(100,54);
 assert.equal(boss.snapshot().nextAttack-ordinary.snapshot().nextAttack,60);
 assert.equal(boss.ready(227),false);assert.equal(boss.ready(228),true);
 assert.equal(boss.traits.criticalChance,.15);
 const strike=new StrikeState();assert.ok(strike.start(0,'L',1,[0,1,-1],0));
 strike.advance(54,true,base.fighters[0].segmentIds);
 assert.ok(strike.ready(54));
});
test('both actors regenerate stamina during actual recovery phase, not windup or thrust',()=>{
 const c=new LabSimulationCore();try{
  c.initialize(fixture(4));let previous=[100,100],recoveries=[0,0];
  for(let i=0;i<80;i++){
   c.step(FIXED_DT,{commands:[cmd(0,{attack:i===1}),cmd(1,{attack:i===1})]});
   const s=c.getSnapshot();
   for(let j=0;j<2;j++){
    const current=s.stamina[j].current,phase=s.strikes[j].phase;
    if(current>previous[j]+1e-8){assert.notEqual(phase,'windup');assert.notEqual(phase,'thrust');if(phase==='recover')recoveries[j]++;}
    previous[j]=current;
   }
   c.drainEvents();
  }
  assert.ok(recoveries.every(v=>v>0),String(recoveries));
 }finally{c.dispose();}
});

test('scaled low strikes bend the real body with fixed lengths and bounded support drift',()=>{
 const c=new LabSimulationCore(),scale=base.patientScale*1.5;let pose;
 try{c.initialize(fixture(4));pose=c.getSnapshot().rigSegments[1].map(p=>({...p,a:p.a.map(v=>v/scale),b:p.b.map(v=>v/scale),radius:p.radius/scale}));}finally{c.dispose();}
 const resolve=actorMotionResolver(base.patientScale,ring.patientPoses),motion=resolve(base.fighters[0]).authored,boss=resolve(fixture(4).fighters[1]).authored;
 assert.equal(boss.bossForwardLean,true);assert.equal(motion.bossForwardLean,undefined);assert.equal(resolve(base.fighters[0]).authored,motion);
 const part=(p,id)=>p.find(x=>x.id===id),len=p=>Math.hypot(...p.a.map((v,i)=>v-p.b[i]));
 for(const kind of ['arm','head']){
  const id=kind==='head'?'head':'L.upperArm',origin=part(pose,kind==='head'?'neck':'L.upperArm').a,p={kind,side:'L',targetId:0,aim:[origin[0],origin[1]-1,origin[2]+.8],start:0,yaw:Math.PI};
  const sample=(t,m)=>punchPose(pose,p,t,()=>0,m);
  assert.deepEqual(sample(0,boss),sample(0,motion));assert.deepEqual(sample(48,boss),sample(48,motion));
  const normal=part(sample(31,motion),id),lean=part(sample(31,boss),id);
  assert.ok((normal.a[1]-lean.a[1])*scale>.08);assert.ok(lean.a[2]>normal.a[2]);
  for(let t=1;t<48;t++){
   const n=sample(t,motion),b=sample(t,boss);
   for(const x of b){const y=part(n,x.id);assert.ok(Math.abs(len(x)-len(y))<1e-6,x.id);if(x.id.endsWith('.foot')){const drift=Math.hypot(...x.a.map((v,i)=>v-y.a[i]))*scale;assert.ok(drift<.005,String(drift));}}
  }
  for(const extra of [{kind:'arm',sweep:true},{kind:'leg'},{kind:'head',pounce:true},{kind:'arm',airborne:true},{kind:'arm',quickWindup:true},{kind:'arm',crouch:true},{kind:'arm',secondary:{kind:'arm',side:'R',targetId:2,aim:p.aim}}])assert.deepEqual(punchPose(pose,{...p,...extra},31,()=>0,boss),punchPose(pose,{...p,...extra},31,()=>0,motion));
  const damaged=pose.filter(x=>x.id!=='L.foot');assert.deepEqual(punchPose(damaged,p,31,()=>0,boss),punchPose(damaged,p,31,()=>0,motion));
 }
});
