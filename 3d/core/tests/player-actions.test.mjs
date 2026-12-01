import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {headAimPoint,headFrame} from '../dist/rig/head-frame.js';
import {manualInput} from '../../lab-next/manual-control.js';
import {footContacts,stepDirectionTone,stepDistanceGain} from '../../lab-next/footstep-audio.js';

const {ring}=await buildLocationCatalog();
const base=createAuthoredCombatConfig(7,ring,2);
const command=(fighterId,extras={})=>({fighterId,forward:0,turn:0,sprint:false,...extras});
function setup(target=[2,0,-2],patientPoses=ring.patientPoses){
 const core=new LabSimulationCore();
 core.initialize({...base,patientPoses,fighters:[{...base.fighters[0],origin:[0,0,1.5],yawRad:0},{...base.fighters[1],origin:target,yawRad:0}]});
 return core;
}
function tick(core,values={},player={}){
 core.step(FIXED_DT,{commands:[command(0,{...values,player:{yawDelta:0,pitch:0,crouch:false,...player}}),command(1)]});
 return core.getSnapshot();
}
test('direct arm attack can start without a target and the mouse turns the view',()=>{
 const core=setup();
 try{
  const state=tick(core,{attack:true,attackKind:'arm'},{yawDelta:.25,pitch:.30});
  assert.ok(Math.abs(state.roots[3]-.25)<1e-6);
  assert.ok(Math.abs(state.headFrames[0].forward[1]-Math.sin(.30))<1e-6);
  const attack=core.drainEvents().find(e=>e.type==='combat-windup');
  assert.equal(attack.strikeKind,'arm');
  assert.equal(attack.targetId,undefined);
  assert.equal(state.strikes[0].targetId,null);
  const arm=attack.segmentId[0],windupPosition=[];
  for(let i=0;i<29;i++){
   const sample=tick(core);
   const hand=sample.rigSegments[0].find(x=>x.id===arm+'.hand');
   const upper=sample.rigSegments[0].find(x=>x.id===arm+'.upperArm');
   windupPosition.push(Math.abs(Math.cos(.25)*(hand.a[0]-upper.a[0])+Math.sin(.25)*(hand.a[2]-upper.a[2])));
  }
  assert.ok(Math.max(...windupPosition)>.25,JSON.stringify(windupPosition));
  assert.ok(core.drainEvents().every(e=>e.type!=='strike-contact'));
 }finally{core.dispose();}
});

test('the same command can keep running, begin jumping and swing the head',()=>{
 const core=setup([-2,0,-2]);
 try{
  for(let i=0;i<16;i++)tick(core,{forward:1,sprint:true});
  const before=core.getSnapshot().roots[2];
  const events=[],phases=[];
  for(let i=0;i<42;i++){
   const sample=tick(core,{forward:1,sprint:true,jump:i===0,attack:i===0,attackKind:'head'});
   events.push(...core.drainEvents());
   phases.push([sample.hopPhases[0],sample.strikes[0].phase]);
  }
  assert.ok(events.some(e=>e.type==='combat-windup'&&e.strikeKind==='head'));
  assert.ok(phases.some(([hop,strike])=>hop==='flight'&&strike!=='idle'));
  assert.ok(before-core.getSnapshot().roots[2]>1);
 }finally{core.dispose();}
});

test('crouch follows a held input, lowers the pelvis, and still allows mouse turning',()=>{
 const core=setup();
 const pelvis=s=>s.rigSegments[0].find(x=>x.id==='pelvis').a[1];
 try{
  const standing=pelvis(tick(core));
  let sample;
  for(let i=0;i<22;i++)sample=tick(core,{sprint:true,forward:.35},{crouch:true,yawDelta:.02});
  assert.ok(pelvis(sample)<standing-.20);
  assert.ok(sample.roots[3]>.1);
  for(let i=0;i<24;i++)sample=tick(core);
  assert.ok(pelvis(sample)>standing-.12);
 }finally{core.dispose();}
});

function oneLegAgainstCrawler(missing){
 const core=new LabSimulationCore();
 core.initialize({...base,fighters:[
  {...base.fighters[0],origin:[0,0,1.5],yawRad:0,
   segmentIds:base.fighters[0].segmentIds.filter(id=>!id.startsWith(missing+'.')||!/Leg$|foot$/.test(id))},
  {...base.fighters[1],origin:[0,0,.5],yawRad:Math.PI,
   segmentIds:base.fighters[1].segmentIds.filter(id=>!/Leg$|foot$/.test(id))}
 ]});
 return core;
}

test('AI can plant either surviving leg, crouch and damage a crawling opponent',()=>{
 for(const missing of ['L','R']){
  const core=oneLegAgainstCrawler(missing);
  try{
   let hit=false;
   for(let i=0;i<150&&!hit;i++){
    core.step(FIXED_DT,{commands:[command(1)]});
    const events=core.drainEvents();
    if(!events.some(e=>e.type==='strike-contact'&&e.attackerId===0&&e.fighterId===1&&e.strikeKind==='arm'&&e.crouchStrike))continue;
    const state=core.getSnapshot();
    assert.equal(state.mobilityModes[0],'single-support');
    assert.equal(state.postures[1],'prone');
    assert.equal(state.hopPhases[0],'idle');
    assert.ok(events.some(e=>e.type==='fighter-damaged'&&e.attackerId===0&&e.fighterId===1));
    hit=true;
   }
   assert.ok(hit,'low strike must land with the '+missing+' leg missing');
  }finally{core.dispose();}
 }
});

test('one-legged player can hold crouch and strike without starting a hop',()=>{
 const core=oneLegAgainstCrawler('R');
 const part=(s,id)=>s.rigSegments[0].find(p=>p.id===id).a;
 try{
  let state;
  for(let i=0;i<45;i++)state=tick(core,{}, {pitch:-.85});
  const plant=part(state,'L.foot');
  const standing=part(state,'pelvis')[1];
  let hit=false;
  for(let i=0;i<90;i++){
   state=tick(core,{forward:1,attack:i===27,attackKind:'arm'},{pitch:-.85,crouch:true});
   assert.equal(state.hopPhases[0],'idle');
   assert.ok(Math.hypot(...part(state,'L.foot').map((v,j)=>v-plant[j]))<.04);
   if(core.drainEvents().some(e=>e.type==='fighter-damaged'&&e.attackerId===0&&e.fighterId===1))hit=true;
  }
  assert.ok(part(state,'pelvis')[1]<standing-.35);
  assert.ok(hit);
  for(let i=0;i<24;i++)state=tick(core);
  assert.ok(part(state,'pelvis')[1]>standing-.10);
 }finally{core.dispose();}
});

test('step distance matches 2D and audio follows landings and planted intact feet',()=>{
 assert.deepEqual([0,1,2.5,4,5.5,7,10,11].map(stepDistanceGain),[1,1,.6,.3,.15,.1,0,0]);
 const foot=(moving,x)=>({moving,point:[x,0,1]});
 const state={tick:1,fight:{ended:false},fighterIds:[3],lifeStates:['active'],postures:['upright'],hopPhases:['idle'],
  segmentIds:[['L.foot','R.foot']],footStates:[[foot(true,0),foot(true,1)]]};
 const next={...state,tick:2,footStates:[[foot(false,0),foot(false,1)]]};
 assert.equal(footContacts(state,next).length,2);
 assert.equal(footContacts(state,{...next,segmentIds:[['L.foot']]}).length,1);
 assert.equal(footContacts(state,{...next,hopPhases:['flight']}).length,0);
 assert.deepEqual(footContacts({...state,hopPhases:['flight']},next),[{id:3,point:[.5,0,1],landed:true,side:0,tick:2}]);
});

test('A/D strafes, and the diagonal has the requested bearing with no speed bonus',()=>{
 const sample=(keys,yaw=0)=>{
  const core=setup();
  try{
   for(let i=0;i<48;i++){
    const commands=manualInput([0,1],['active','active'],'0',(...codes)=>Number(codes.some(k=>keys.includes(k))),false,{yawDelta:i===0?yaw:0,pitch:0}).commands;
    core.step(FIXED_DT,{commands:[...commands,command(1)]});
   }
   const {roots,stepCounts}=core.getSnapshot();
   assert.ok(stepCounts[0]>0);
   return [roots[0],roots[2]-1.5,roots[3]];
  }finally{core.dispose();}
 };
 const right=sample(['KeyD']),left=sample(['KeyA']),diagonal=sample(['KeyW','KeyD']);
 assert.ok(right[0]>.35&&left[0]<-.35);
 assert.ok(Math.abs(right[1])<1e-6&&Math.abs(left[1])<1e-6);
 assert.equal(right[2],0);
 assert.equal(left[2],0);
 assert.ok(diagonal[0]>.25&&Math.abs(diagonal[0]+diagonal[1])<1e-6);
 assert.ok(Math.hypot(diagonal[0],diagonal[1])<=Math.abs(right[0])*1.23);
 const rotated=sample(['KeyD'],.7);
 assert.ok(Math.abs(rotated[0]/rotated[1]-Math.cos(.7)/Math.sin(.7))<1e-5);
 assert.ok(Math.abs(rotated[2]-.7)<1e-6);
});

test('manual attack aim follows the centre ray of the roll-stabilised head camera',()=>{
 const raw=[{id:'head',a:[0,1.6,0],b:[0,1.6,0],radius:.15}];
 for(const pitch of [-.55,0,.55]){
  const frame=headFrame(raw,.4,pitch);
  const from=headAimPoint(frame,0),aim=headAimPoint(frame,1);
  for(let i=0;i<3;i++)assert.ok(Math.abs(aim[i]-from[i]-frame.forward[i])<1e-12);
  assert.ok(Math.abs(aim[1]-from[1]-Math.sin(pitch))<1e-12);
 }
});

test('playing the same swing at different crosshair heights changes physical contact',()=>{
 const strikeAt=(pitch,patientPoses)=>{
  const core=setup([0,0,.8],patientPoses);
  try{
   const hits=[];
   for(let i=0;i<48;i++){
    tick(core,{attack:i===0,attackKind:'arm'},{pitch});
    for(const event of core.drainEvents())
     if(event.type==='strike-contact'&&event.attackerId===0)hits.push(event.segmentId);
   }
   return hits;
  }finally{core.dispose();}
 };
 // The camera mount and swept fist depend on the actual standing geometry.
 // Retain the original precise head-contact regression for old pose files.
 const {combatGuard,...legacySlots}=ring.patientPoses.slots;
 assert.equal(combatGuard.length,17);
 const legacy={...ring.patientPoses,slots:legacySlots};
 assert.deepEqual(strikeAt(-.55,legacy),['abdomen']);
 assert.deepEqual(strikeAt(-.18,legacy),['head']);
 assert.deepEqual(strikeAt(.5,legacy),[]);
 // The authored guard changes the physical contact at the same gaze angle.
 assert.deepEqual(strikeAt(-.55),['abdomen']);
 assert.deepEqual(strikeAt(-.18),['chest']);
 assert.deepEqual(strikeAt(.5),[]);
});

test('manual kicks follow reachable gaze, use physical contact and miss when deliberately aimed too high',()=>{
 const run=pitch=>{
  const core=setup([0,0,.95]);
  try{
   const hits=[];
   let aimError=Infinity;
   for(let i=0;i<48;i++){
    const s=tick(core,{attack:i===1,attackKind:'leg'},{pitch});
    for(const event of core.drainEvents()){
     if(event.type==='strike-contact'&&event.attackerId===0){
      assert.match(event.sourceSegment,/^[LR]\.foot$/);
      hits.push(event.segmentId);
     }
    }
    if(s.strikes[0].phase!=='thrust')continue;
    const foot=s.rigSegments[0].find(p=>p.id===s.strikes[0].source).a;
    const eye=headAimPoint(s.headFrames[0],0);
    aimError=Math.abs(foot[1]-eye[1]-(eye[2]-foot[2])*Math.tan(pitch));
   }
   return {hits,aimError};
  }finally{core.dispose();}
 };
 assert.deepEqual(run(-1.2).hits,['pelvis']);
 // The foot reaches the pelvis first, before the gaze-aligned abdomen.
 // Physical contact, not a second view-ray filter, now decides the hit.
 assert.deepEqual(run(-.8).hits,['pelvis']);
 const tooHigh=run(.4);
 assert.deepEqual(tooHigh.hits,[]);
 assert.ok(tooHigh.aimError<.06,tooHigh.aimError);
});

test('manual kick has practical reach near horizontal aim, including moving input',()=>{
 const run=(gap,pitch,forward=0,strafe=0)=>{
  const core=setup([0,0,1.5-gap]);
  try{
   const contacts=[],damage=[];
   for(let i=0;i<48;i++){
    tick(core,{attack:i===1,attackKind:'leg',forward},{pitch,strafe});
    for(const e of core.drainEvents()){
     if(e.attackerId!==0)continue;
     if(e.type==='strike-contact')contacts.push(e);
     if(e.type==='fighter-damaged')damage.push(e);
    }
   }
   assert.equal(damage.length,contacts.length);
   for(const e of contacts){assert.equal(e.fighterId,1);assert.equal(e.strikeKind,'leg');assert.match(e.sourceSegment,/^[LR]\.foot$/);}
   return contacts.length;
  }finally{core.dispose();}
 };
 for(const pitch of [-.25,-.14,0])for(const gap of [.45,.55,.65,.75,.85])assert.equal(run(gap,pitch),1,JSON.stringify({gap,pitch}));
 assert.equal(run(.65,-.14,.3),1);
 assert.equal(run(.65,-.14,0,.2),1);
 for(const gap of [1.2,1.5,2])assert.equal(run(gap,-.14),0);
 assert.equal(run(.55,.4),0);
});

test('footsteps have contrasting front and rear timbre at the same stereo bearing',()=>{
 const eye=[0,1.65,0],forward=[0,0,-1];
 const front=stepDirectionTone(eye,forward,[-1,0,-2]);
 const rear=stepDirectionTone(eye,forward,[-1,0,2]);
 assert.ok(front.edge>2&&rear.edge<-7);
 assert.ok(front.body<0&&rear.body>3);
 assert.deepEqual(stepDirectionTone(eye,[0,.99,-.1],[-1,0,2]),rear);
 assert.deepEqual(stepDirectionTone(eye,[0,0,1],[-1,0,-2]),rear);
 assert.deepEqual(stepDirectionTone(eye,forward,[-1,0,0]),{body:0,edge:0});
});

test('a run-up carries through preparation and flight independently of looking sideways',()=>{
 const core=setup([-2,0,-2]);
 try{
  let previous;
  for(let i=0;i<16;i++)previous=tick(core,{forward:1,sprint:true});
  const preparation=[],flight=[];
  for(let i=0;i<51;i++){
   const steer=previous.hopPhases[0]==='flight'&&flight.length===0;
   const state=tick(core,{forward:1,sprint:true,jump:i===0},steer?{yawDelta:.65}:{});
   const dz=previous.roots[2]-state.roots[2];
   if(state.hopPhases[0]==='prepare')preparation.push(dz);
   if(previous.hopPhases[0]==='flight'&&state.hopPhases[0]==='flight'){
    flight.push(dz);
    assert.ok(Math.abs(state.roots[0]-previous.roots[0])<1e-5);
   }
   previous=state;
  }
  assert.ok(preparation.some(distance=>distance>.025),JSON.stringify(preparation));
  assert.ok(flight.length>15&&Math.min(...flight)>.025,JSON.stringify(flight));
  assert.ok(Math.max(...flight)-Math.min(...flight)<1e-5,JSON.stringify(flight));
 }finally{core.dispose();}
});

for(const kind of ['arm','leg','head'])test(`a direct ${kind} strike pressed during flight can deal damage before landing`,()=>{
 const core=setup([0,0,-.7]);
 try{
  let flight=0,started=false;
  let state=core.getSnapshot();
  for(let i=0;i<55;i++){
   if(state.hopPhases[0]==='flight')flight++;
   state=tick(core,{forward:1,sprint:true,jump:i===14,attack:flight===4,attackKind:kind},{pitch:-.5});
   const events=core.drainEvents();
   if(events.some(e=>e.fighterId===0&&e.type==='combat-windup'&&e.strikeKind===kind)){
    assert.equal(state.hopPhases[0],'flight');
    started=true;
   }
   if(events.some(e=>e.attackerId===0&&e.type==='strike-contact'&&e.strikeKind===kind)){
    assert.ok(started);
    assert.equal(state.hopPhases[0],'flight');
    assert.ok(state.hopHeights[0]>.05);
    assert.ok(events.some(e=>e.type==='fighter-damaged'&&e.fighterId===1));
    return;
   }
  }
  assert.fail('the airborne strike must contact its target');
 }finally{core.dispose();}
});
