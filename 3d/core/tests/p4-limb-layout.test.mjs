import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,createLabConfig,FIXED_DT,standardUnit,compileUnitAnatomy} from '../dist/index.js';
import {bindP4Limbs} from '../dist/rig/p4-limb-layout.js';
import {staminaCapacity} from '../dist/combat/stamina.js';
import {mobilityFor} from '../dist/rig/mobility.js';
import {usableArm,usableStrike,strikeSource} from '../dist/combat/strike.js';
const document=structuredClone(standardUnit('basic').document);
document.id='semantic-patient';
document.limbs=document.limbs.map((l,i)=>({...l,id:'chain-'+i})).reverse();
const layout=bindP4Limbs(compileUnitAnatomy(document).limbs);
const all=document.segments.map(p=>p.id),sides=['L','R'];
// Independent legacy P4 oracle, including deliberately sparse masks
// and missing anchors, rather than comparing two calls to the new helper.
function legacyCapacity(ids){
 let loss=0;for(const s of sides){
  loss+=!ids.includes(s+'.upperArm')?15:!ids.includes(s+'.lowerArm')?10:!ids.includes(s+'.hand')?5:0;
  loss+=!ids.includes(s+'.upperLeg')?25:!ids.includes(s+'.lowerLeg')?16:!ids.includes(s+'.foot')?8:0;
 }return 100-loss;
}
function legacyPrefix(ids,side,kind){
 if(!ids.includes(kind==='arm'?'chest':'pelvis'))return 0;
 const chain=kind==='arm'?['upperArm','lowerArm','hand']:['upperLeg','lowerLeg','foot'];
 let n=0;for(const part of chain){if(!ids.includes(side+'.'+part))break;n++;}return n;
}
function legacyMobility(ids){
 const support=sides.map(s=>legacyPrefix(ids,s,'leg')===3),arms=sides.map(s=>legacyPrefix(ids,s,'arm')),base={support,arms};
 if(support.every(Boolean))return {...base,mode:'biped',prone:false,speedScale:1,canSprint:true};
 if(support.some(Boolean))return {...base,mode:'single-support',prone:false,speedScale:.30,canSprint:false};
 if(arms.some(Boolean))return {...base,mode:'arm-crawl',prone:true,speedScale:arms.every(Boolean)?.24:.13,canSprint:false};
 if(['chest','neck','head'].every(id=>ids.includes(id)))return {...base,mode:'head-crawl',prone:true,speedScale:.09,canSprint:false};
 if(['pelvis','abdomen','chest'].every(id=>ids.includes(id)))return {...base,mode:'torso-crawl',prone:true,speedScale:.045,canSprint:false};
 return {...base,mode:'unsupported',prone:true,speedScale:0,canSprint:false};
}
function legacyStrike(ids,kind,side){
 if(kind==='head')return ['chest','neck','head'].every(id=>ids.includes(id));
 if(kind==='arm')return ids.includes('chest')&&ids.includes(side+'.upperArm');
 const opposite=side==='L'?'R':'L';
 return ids.includes('pelvis')&&ids.includes(side+'.upperLeg')&&['upperLeg','lowerLeg','foot'].every(p=>ids.includes(opposite+'.'+p));
}
function legacySource(ids,kind,side){
 if(kind==='head')return 'head';
 const chain=kind==='arm'?['hand','lowerArm','upperArm']:['foot','lowerLeg','upperLeg'];
 return side+'.'+(chain.find(p=>ids.includes(side+'.'+p))??chain[2]);
}
test('all P4 damage masks preserve capacity, mobility and strike eligibility with renamed functional chains',()=>{
 for(let mask=0;mask<2**all.length;mask++){
  const ids=all.filter((_,i)=>mask&(1<<i));
  assert.equal(staminaCapacity(ids,layout),legacyCapacity(ids));
  assert.deepEqual(mobilityFor(ids,layout),legacyMobility(ids));
  for(const side of sides){
   assert.equal(usableArm(ids,side,layout),legacyPrefix(ids,side,'arm')>=2);
   for(const kind of ['arm','leg','head']){
    assert.equal(usableStrike(ids,kind,side,layout),legacyStrike(ids,kind,side));
    assert.equal(strikeSource(kind,side,ids,layout),legacySource(ids,kind,side));
   }
  }
 }
});
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,4);
const player=i=>({fighterId:0,forward:i<40?1:0,turn:0,sprint:i<40,jump:i===15,attack:[15,65,125].includes(i),attackKind:i<40?'head':i<100?'leg':'arm',player:{yawDelta:i<40?.005:0,pitch:-.25,crouch:i>=95&&i<120,strafe:0}});
const withResource=(cfg,resource=document)=>({...cfg,fighters:cfg.fighters.map(f=>({...f,unitAnatomy:resource}))});
test('same live core, default vs renamed chains: identical events and snapshots',()=>{
 for(const cfg of [config,createLabConfig(19)]){
  const a=new LabSimulationCore(),b=new LabSimulationCore();
  try{
   a.initialize(cfg);b.initialize(withResource(cfg));assert.deepEqual(a.getSnapshot(),b.getSnapshot());
   for(let i=0;i<360;i++){
    const input={commands:[player(i)]};a.step(FIXED_DT,input);b.step(FIXED_DT,input);
    if(i===90){const hit={fighterId:0,segmentId:'L.hand',amount:3};assert.equal(a.applyDamage(hit),b.applyDamage(hit));}
    assert.deepEqual(a.getSnapshot(),b.getSnapshot());assert.deepEqual(a.drainEvents(),b.drainEvents());
   }
  }finally{a.dispose();b.dispose();}
 }
});
test('unsupported changed thresholds fail before replacing the live world',()=>{
 const bad=structuredClone(document);bad.limbs[0].attackMin=2;
 const c=new LabSimulationCore();try{
  c.initialize(withResource(config));const before=c.getSnapshot();
  assert.throws(()=>c.initialize(withResource(config,bad)),/Unsupported P4 limb layout/);
  assert.deepEqual(c.getSnapshot(),before);
 }finally{c.dispose();}
});
