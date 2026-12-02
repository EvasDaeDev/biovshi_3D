import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {compileUnitAnatomy,groundedUnitPose} from '../dist/session/unit-anatomy.js';
import {bossBaseAnatomy,compileBossVariant} from '../dist/session/boss-variant.js';
import {compileSpineExtension,extendSpinePose} from '../dist/session/spine-extension.js';
import {multiArmBossFighter} from '../dist/session/scaled-boss.js';
import {compileAdditionalArmMounts,mountAdditionalArms} from '../dist/rig/additional-arm-mounts.js';
import {bindP4Limbs,armChoices,armById} from '../dist/rig/p4-limb-layout.js';
import {attachmentPoint} from '../dist/rig/transform-graph.js';
import {StrikeState,punchPose,usableStrike,strikeOrigin,strikeSource} from '../dist/combat/strike.js';
import {choosePunch} from '../dist/combat/punch-choice.js';
import {coordinatedStrikeBody} from '../dist/combat/coordinated-strike.js';
import {firstStrikeContactDetail} from '../dist/combat/swept-contact.js';
import {staminaCapacity} from '../dist/combat/stamina.js';
import {hasAttackSource} from '../dist/combat/disarmed.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const types=['boss-arms','boss-long_arms'];
const fixtures=await Promise.all(types.map(async type=>{
 const spec=JSON.parse(await readFile(new URL('../../lab-next/units/'+type+'/p4-anatomy-extension.json',import.meta.url),'utf8'));
 const unit=compileBossVariant(type,spec),mounts=compileAdditionalArmMounts(unit),spine=compileSpineExtension(bossBaseAnatomy(),spec);
 return {type,spec,unit,mounts,spine,layout:mounts.layout,ids:unit.anatomy.segments.map(p=>p.id)};
}));
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-7,message??(a+' != '+b));
const ball=(id,a,radius=.08)=>({id,a,b:a,radius});
const base=groundedUnitPose(compileUnitAnatomy(bossBaseAnatomy())).segments;
test('explicit arm identity retains the legacy gate and independently selects/cancels a physical source',()=>{
 for(const {unit,layout,ids} of fixtures){
  assert.throws(()=>bindP4Limbs(unit.limbs),/Unsupported P4 limb layout/);
  assert.deepEqual(armChoices(layout,'L').map(l=>l.id),['L.arm','L.arm.2']);
  assert.equal(armById(layout,'R','L.arm.2'),undefined);
  const arm=armById(layout,'L','L.arm.2');
  assert.equal(strikeOrigin('arm','L',layout,arm.id),arm.chain[0]);
  assert.equal(strikeSource('arm','L',ids,layout,arm.id),arm.chain[2]);
  assert.ok(!usableStrike(ids,'arm','R',layout,arm.id));
  const noPrimary=ids.filter(id=>!layout.L.arm.chain.includes(id)&&!layout.R.arm.chain.includes(id));
  assert.ok(!usableStrike(noPrimary,'arm','L',layout));assert.ok(usableStrike(noPrimary,'arm','L',layout,arm.id));
  assert.ok(hasAttackSource(noPrimary,false,layout));
  const state=new StrikeState(1,true,undefined,layout);state.advance(0,true,ids);
  assert.equal(state.start(0,'R',0,[0,1,-.4],0,undefined,'arm',false,undefined,false,false,false,false,false,arm.id),false);
  assert.ok(state.start(0,'L',0,[0,1,-.4],0,undefined,'arm',false,undefined,false,false,false,false,false,arm.id));
  assert.equal(state.snapshot(1).source,arm.chain[2]);
  state.advance(2,true,ids.filter(id=>id!==arm.chain[1]));
  assert.equal(state.snapshot(2).source,arm.chain[0],'contiguous stump, not the disconnected hand');
  state.advance(3,true,ids.filter(id=>id!==arm.chain[0]),true);
  assert.equal(state.snapshot(3).source,null);assert.equal(state.visual(3),null);
  near(staminaCapacity(ids,layout),100);
  near(staminaCapacity(ids.filter(id=>!arm.chain.includes(id)),layout),92.5);
  near(staminaCapacity(ids.filter(id=>!unit.limbs.limbs.filter(l=>l.role==='arm').some(l=>l.chain.includes(id))),layout),70);
  near(staminaCapacity([],layout),20);
 }
});
test('additional-arm mount inherits its own articulated spine joint and preserves every bone length',()=>{
 for(const {unit,spine,mounts,layout,ids} of fixtures){
  const extended=extendSpinePose(base,spine,1),pose=mountAdditionalArms(extended,mounts,0,ids);
  assert.deepEqual(pose.slice(0,extended.length),extended);assert.equal(pose.length,ids.length);
  const get=(parts,id)=>parts.find(p=>p.id===id);
  for(const {limb} of layout.additionalArms){
   const parent=get(pose,limb.anchor),upper=get(pose,limb.chain[0]);
   near(distance(upper.a,attachmentPoint(parent,unit.transforms.get(upper.id),[0,0,1])),0);
  }
  const motion={spine,armMounts:mounts,stalk:new Map(),bossForwardLean:true},arm=armById(layout,'L','L.arm.2');
  const upper=get(pose,arm.chain[0]),punch={side:'L',kind:'arm',arm,start:0,targetId:0,yaw:0,aim:[upper.a[0],upper.a[1]-.65,upper.a[2]-.5]};
  const bent=coordinatedStrikeBody(pose,punch,.8,motion,0);
  for(const {limb} of layout.additionalArms){
   const prev=get(pose,limb.anchor),next=get(bent,limb.anchor),a=get(pose,limb.chain[0]),b=get(bent,limb.chain[0]);
   near(distance(prev.a,a.a),distance(next.a,b.a),'branch lower socket');
   near(distance(prev.b,a.a),distance(next.b,b.a),'branch upper socket');
  }
  for(const tick of [1,19,23,27,31,40]){
   const parts=punchPose(pose,punch,tick,()=>0,motion);
   for(const {limb} of layout.additionalArms)for(const id of limb.chain){
    const p=get(parts,id),old=get(pose,id);near(distance(p.a,p.b),distance(old.a,old.b),id);
   }
   for(const {limb} of layout.additionalArms){
    const [u,l,h]=limb.chain.map(id=>get(parts,id));near(distance(u.b,l.a),0);near(distance(l.b,h.a),0);
   }
  }
  const cut=mountAdditionalArms(extended,mounts,0,ids.filter(id=>id!==arm.chain[1]));
  assert.ok(cut.some(p=>p.id===arm.chain[0]));assert.ok(!cut.some(p=>p.id===arm.chain[2]));
 }
});
test('preview and swept contacts use the chosen extra arm and its own lengths, never the main arm',()=>{
 const {layout}=fixtures[0],arm=armById(layout,'L','L.arm.2'),[u,l,h]=arm.chain;
 const pose=[ball(arm.anchor,[0,1,0]),{id:u,a:[0,1,0],b:[0,.58,0],radius:.10},{id:l,a:[0,.58,0],b:[0,.31,0],radius:.083},ball(h,[0,.31,0])];
 const ids=pose.map(p=>p.id),victim=[ball('head',[0,.95,-.40],.10)];
 const choice=choosePunch(pose,ids,victim,0,()=>true,0,undefined,()=>0,undefined,false,false,{layout});
 assert.equal(choice?.armId,arm.id);assert.equal(choice.contactId,'head');
 const punch={side:'L',kind:'arm',arm,targetId:0,aim:choice.aim,start:0,yaw:0};
 for(let tick=0;tick<48;tick++){
  const result=punchPose(pose,punch,tick),upper=result.find(p=>p.id===u),lower=result.find(p=>p.id===l);
  near(distance(upper.a,upper.b),.42);near(distance(lower.a,lower.b),.27);near(distance(upper.b,lower.a),0);
 }
 const target=[ball('head',[0,0,0])],fixed=[ball(arm.anchor,[0,3,0]),ball(u,[0,3,0]),ball(l,[0,3,0])];
 const prev=[...fixed,ball('L.hand',[-1,0,0]),ball(h,[-1,3,0])],next=[...fixed,ball('L.hand',[1,0,0]),ball(h,[1,3,0])];
 assert.equal(firstStrikeContactDetail(prev,next,target,target,'L','arm',undefined,layout,arm.id),null);
 const a=[...fixed,ball('L.hand',[-1,3,0]),ball(h,[-1,0,0])],b=[...fixed,ball('L.hand',[1,3,0]),ball(h,[1,0,0])];
 assert.equal(firstStrikeContactDetail(a,b,target,target,'L','arm',undefined,layout,arm.id)?.source,h);
 assert.equal(firstStrikeContactDetail(a,b.filter(p=>p.id!==u),target,target,'L','arm',undefined,layout,arm.id),null);
});
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2);
const cmd=(id,attack=false)=>({fighterId:id,forward:0,turn:0,sprint:false,attack,attackKind:'arm',player:{yawDelta:0,pitch:-.8,crouch:false}});
test('native P4 admits internal four-arm configurations, rotates physical manual sources and cancels a severed arm',t=>{
 for(const {type,spec,unit,ids} of fixtures){
  const c=new LabSimulationCore(),boss=multiArmBossFighter(config.fighters[1],config.patientScale,type,spec);
  try{
   c.initialize({...config,fighters:[config.fighters[0],boss].map((f,i)=>({...f,origin:[0,0,i===0?1.5:-1.5],yawRad:i===0?0:Math.PI}))});
   assert.deepEqual(c.getSnapshot().segmentIds[1],ids);
   assert.equal(c.getSnapshot().rigSegments[1].length,ids.length);
   const started=performance.now(),windups=[];let ticks=0;
   for(;ticks<420&&windups.length<4;ticks++){
    c.step(FIXED_DT,{commands:[cmd(0),cmd(1,true)]});
    const snapshot=c.getSnapshot(),pose=snapshot.rigSegments[1];
    assert.equal(pose.length,ids.length);
    assert.ok(pose.every(p=>[...p.a,...p.b].every(Number.isFinite)));
    for(const limb of unit.limbs.limbs.filter(l=>l.id.endsWith('.2')))for(const id of limb.chain){
     const p=pose.find(p=>p.id===id);near(distance(p.a,p.b),unit.anatomy.get(id).nominalLength*boss.patientScale,id);
    }
    for(const e of c.drainEvents()){
     if(e.type==='combat-windup'&&e.fighterId===1)windups.push(e.segmentId);
     if(e.type==='strike-contact'&&e.attackerId===1)assert.equal(e.sourceSegment,windups.at(-1));
    }
   }
   t.diagnostic(type+' manual 2-actor core+snapshot '+ticks+' ticks: '+((performance.now()-started)/Math.max(1,ticks)).toFixed(3)+' ms/tick (includes assertions)');
   assert.deepEqual(windups,['R.hand','L.hand','R.arm.2.hand','L.arm.2.hand']);
   assert.ok(c.applyDamage({fighterId:1,segmentId:'L.arm.2.upperArm',amount:4}));
   c.step(FIXED_DT,{commands:[cmd(0),cmd(1)]});
   const snapshot=c.getSnapshot();assert.equal(snapshot.strikes[1].source,null);assert.equal(snapshot.rigSegments[1].length,ids.length-3);
   assert.equal(snapshot.stamina[1].maximum,92.5);
   assert.ok(snapshot.rigSegments[1].some(p=>p.id==='L.hand'));
   assert.ok(!snapshot.rigSegments[1].some(p=>p.id.startsWith('L.arm.2.')));
   c.incapacitate(1);
   const handoff=c.drainEvents().find(e=>e.type==='fighter-incapacitated'&&e.fighterId===1);
   assert.equal(handoff?.bodyPose?.length,ids.length-3);
  }finally{c.dispose();}
 }
});
