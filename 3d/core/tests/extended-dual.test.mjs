import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {multiArmBossFighter,multiLegBossFighter} from '../dist/session/scaled-boss.js';
import {chooseSecondChannel} from '../dist/combat/dual-choice.js';
import {compatibleChannels,strikeSource,StrikeState,strikeAge,strikeChannels} from '../dist/combat/strike.js';
import {multiStrikeSupported} from '../dist/combat/multi-leg-strike.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const json=async path=>JSON.parse(await readFile(new URL('../../lab-next/'+path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,3),patientPoses=await json('patient-poses.json');
const scenarios=[['boss-arms',.55,-65,'head','L.arm.2.hand'],['boss-long_arms',.55,-40,'head','L.arm.2.hand'],['boss-legs',.70,-110,'chest','L.leg.2.foot'],['boss-long_legs',.55,-135,'chest','L.leg.2.foot']];
const commands=[0,1,2].map(fighterId=>({fighterId,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false}}));
async function fixture(row){
 const [type,r,degrees,id,expected]=row,legs=type.endsWith('legs'),boss=(legs?multiLegBossFighter:multiArmBossFighter)(config.fighters[1],config.patientScale,type,await json('units/'+type+'/p4-anatomy-extension.json'));
 const angle=degrees*Math.PI/180,c=new LabSimulationCore();
 c.initialize({...config,patientPoses,fighters:[{...config.fighters[0],origin:[0,0,-.65],yawRad:Math.PI},{...boss,origin:[0,0,0],yawRad:0},{...config.fighters[2],origin:[Math.sin(angle)*r,0,-Math.cos(angle)*r],yawRad:angle+Math.PI}]});
 c.step(FIXED_DT,{commands});c.drainEvents();
 const a=c.actors[1],pose=c.actorPose(a,true,true,true,true),victim=c.worldPose(c.actorPose(c.actors[0]),1/a.scale),other=c.worldPose(c.actorPose(c.actors[2]),1/a.scale),ground=c.gaitGround(a);
 const primary={kind:'arm',side:'L',targetId:0,aim:victim.find(p=>p.id===id).a,start:0,yaw:0,targetSegment:id};
 const second=chooseSecondChannel(pose,a.segments,primary,victim,()=>true,2,other,()=>true,a.authored,ground,false);
 assert.ok(second,type);assert.equal(strikeSource(second.kind,second.side,a.segments,a.limbs,(second.arm??second.leg)?.id),expected);
 assert.equal(!!second.rear,legs);assert.ok(compatibleChannels(primary,second));
 return {c,a,primary,second,expected,legs};
}
test('real shared pose preview and live damage from independent simultaneous sources in all four extended anatomies',async()=>{
 for(const row of scenarios){
  const {c,a,primary,second,expected,legs}=await fixture(row);try{
   assert.ok(a.strike.start(1,primary.side,0,c.scalePoint(primary.aim,a.scale),0,primary.targetSegment,'arm',false,{...second,aim:c.scalePoint(second.aim,a.scale)}));
   assert.equal(a.strike.snapshot(1).secondarySource,expected);
   assert.equal(a.stamina.snapshot().current,89);
   const contacts=[],damage=[];
   for(let i=0;i<45;i++){
    c.step(FIXED_DT,{commands});const s=c.getSnapshot(),events=c.drainEvents();
    for(const e of events){if(e.type==='strike-contact'&&e.attackerId===1)contacts.push([e.fighterId,e.sourceSegment]);if(e.type==='fighter-damaged'&&e.attackerId===1)damage.push(e.fighterId);}
    if(legs&&s.strikes[1].phase==='thrust'){assert.ok(s.footStates[1].filter(f=>!f.moving).length>=3);}
   }
   assert.deepEqual(contacts.sort((l,r)=>l[0]-r[0]),[[0,'L.hand'],[2,expected]]);
   assert.deepEqual(damage.sort(),[0,2]);
  }finally{c.dispose();}
 }
});
test('explicit dual source validation rejects duplicate, foreign or severed chains; rear channel shares main timing',async()=>{
 for(const row of scenarios){
  const {c,a,primary,second,expected}=await fixture(row);try{
   const state=new StrikeState(1,true,undefined,a.limbs);state.advance(0,true,a.segments);
   assert.equal(state.start(0,'L',0,primary.aim,0,undefined,'arm',false,{...second,targetId:0}),false);
   const bad={...second,...(second.arm?{arm:{...second.arm,id:'foreign'}}:{leg:{...second.leg,id:'foreign'}})};
   assert.equal(state.start(0,'L',0,primary.aim,0,undefined,'arm',false,bad),false);
   assert.ok(state.start(0,'L',0,primary.aim,0,undefined,'arm',false,second));
   assert.equal(state.snapshot(1).secondarySource,expected);
   for(const tick of [1,19,23,27,31])for(const channel of strikeChannels(state.punch))assert.equal(strikeAge(channel,tick),strikeAge(state.punch,tick));
   const missing=a.segments.filter(id=>!(second.arm??second.leg).chain.includes(id));state.advance(2,true,missing);
   assert.equal(state.snapshot(2).source,null);
  }finally{c.dispose();}
 }
});
