import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {longBossFighter} from '../dist/session/scaled-boss.js';
import {compileBossVariant} from '../dist/session/boss-variant.js';
import {compileMultiSupport,mountMultiLegs,MultiFootPlan,solveMultiSupport,availableSupports,availableLegSources} from '../dist/rig/multi-support.js';
import {bindP4Limbs,legChoices,legById} from '../dist/rig/p4-limb-layout.js';
import {attachmentPoint} from '../dist/rig/transform-graph.js';
import {staminaCapacity} from '../dist/combat/stamina.js';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
const json=async path=>JSON.parse(await readFile(new URL('../../lab-next/'+path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog(),config=createAuthoredCombatConfig(7,ring,2),patientPoses=await json('patient-poses.json');
const types=['boss-legs','boss-long_legs'];
const yaw=Math.PI,distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const fixtures=await Promise.all(types.map(async type=>{
 const spec=await json('units/'+type+'/p4-anatomy-extension.json'),unit=compileBossVariant(type,spec),layout=compileMultiSupport(unit),ids=unit.anatomy.segments.map(p=>p.id);
 const boss=longBossFighter(config.fighters[1],config.patientScale,{id:'boss-long-p4',model:'boss-long.glb',segments:spec.segments});
 const core=new LabSimulationCore();try{
  core.initialize({...config,patientPoses,fighters:[config.fighters[0],boss].map((f,i)=>({...f,origin:[0,0,i===0?2:-2],yawRad:i===0?0:yaw}))});
  const scale=boss.patientScale,base=core.getSnapshot().rigSegments[1].map(p=>({...p,a:p.a.map(v=>v/scale),b:p.b.map(v=>v/scale),radius:p.radius/scale}));
  return {type,unit,layout,ids,base};
 }finally{core.dispose();}
}));
const translated=(pose,x,z)=>pose.map(p=>({...p,a:[p.a[0]+x,p.a[1],p.a[2]+z],b:[p.b[0]+x,p.b[1],p.b[2]+z]}));
const activeWithout=(f,limbs)=>f.ids.filter(id=>!f.layout.legs.some(l=>limbs.includes(l.limb.id)&&l.ids.includes(id)));
const mount=(f,active,shift=0)=>mountMultiLegs(translated(f.base,0,shift),f.layout,active,yaw).filter(p=>active.includes(p.id));
const ground=()=>0;
const checkLengths=(pose,source)=>{for(const p of pose){const q=source.find(s=>s.id===p.id);assert.ok(q,p.id);near(distance(p.a,p.b),distance(q.a,q.b));}};
test('four physical legs are opt-in, independently identified and share only the existing stamina budget',()=>{
 for(const f of fixtures){const {unit,layout,ids}=f;assert.throws(()=>bindP4Limbs(unit.limbs),/Unsupported P4 limb layout/);assert.throws(()=>bindP4Limbs(unit.limbs,true),/Unsupported P4 limb layout/);
  assert.deepEqual(legChoices(layout.limbs,'L').map(l=>l.id),['L.leg','L.leg.2']);assert.equal(legById(layout.limbs,'R','L.leg.2'),undefined);
  assert.equal(availableSupports(layout,ids).length,4);assert.equal(availableLegSources(layout,ids).length,4);
  for(const leg of layout.legs){const active=activeWithout(f,[leg.limb.id]);assert.equal(availableSupports(layout,active).length,3);assert.equal(availableLegSources(layout,active).length,3);near(staminaCapacity(active,layout.limbs),87.5);}
  near(staminaCapacity(ids,layout.limbs),100);near(staminaCapacity(activeWithout(f,['L.leg','R.leg']),layout.limbs),75);near(staminaCapacity(activeWithout(f,layout.legs.map(l=>l.limb.id)),layout.limbs),50);near(staminaCapacity([],layout.limbs),20);
  const extra=layout.legs.find(l=>l.limb.id==='L.leg.2'),partial=ids.filter(id=>!extra.ids.slice(1).includes(id));
  assert.ok(!availableSupports(layout,partial).includes(extra.limb.id));assert.equal(availableLegSources(layout,partial).find(l=>l.limbId===extra.limb.id).source,extra.ids[0]);
 }
});
test('all four feet use common fixed-length IK and independent world anchors on actual P4 geometry',t=>{
 for(const f of fixtures){const plan=new MultiFootPlan(f.layout),moving=new Set();let previous=[],min=4,reach=0;const start=performance.now();
  for(let tick=0;tick<240;tick++){
   const pose=mount(f,f.ids,tick*.0015),targets=plan.advance(pose,f.ids,yaw,FIXED_DT,ground),result=solveMultiSupport(pose,f.layout,f.ids,targets,yaw,ground);
   assert.equal(result.pose.length,f.ids.length);assert.ok(targets.filter(s=>s.moving).length<=1);min=Math.min(min,result.planted.length);reach=Math.max(reach,result.reachError);checkLengths(result.pose,pose);
   for(const target of targets){const leg=f.layout.legs.find(l=>l.limb.id===target.limbId),old=previous.find(p=>p.limbId===target.limbId),foot=result.pose.find(p=>p.id===leg.ids[2]);near(distance(foot.a,target.point),0);
    if(target.moving)moving.add(target.limbId);if(old&&!old.moving&&!target.moving){assert.equal(target.point[0],old.point[0]);assert.equal(target.point[2],old.point[2]);}
    if(!target.moving)near(foot.a[1]-foot.radius,0);
    if(leg.extra){const anchor=result.pose.find(p=>p.id===leg.limb.anchor),upper=result.pose.find(p=>p.id===leg.ids[0]);near(distance(upper.a,attachmentPoint(anchor,f.unit.transforms.get(upper.id),[-Math.sin(yaw),0,Math.cos(yaw)])),0);}
   }
   if(tick===0)assert.equal(result.planted.length,4);previous=targets;
  }
  assert.equal(min,3);assert.equal(moving.size,4);assert.ok(reach<1e-6);t.diagnostic(f.type+' 240 support samples: '+((performance.now()-start)/240).toFixed(3)+' ms/sample including assertions');
 }
});
test('loss of supports and slope never fabricate contacts, severed legs, or unsupported attacks',()=>{
 const slope=(x,z)=>.035*x+.015*z;
 for(const f of fixtures){
  for(const lost of [['L.leg'],['L.leg','R.leg'],['L.leg','R.leg','R.leg.2']]){
   const active=activeWithout(f,lost),count=availableSupports(f.layout,active).length,plan=new MultiFootPlan(f.layout);let moved=false;
   for(let tick=0;tick<120;tick++){
    const pose=mount(f,active,count===1?0:tick*.0015),targets=plan.advance(pose,active,yaw,FIXED_DT,slope),result=solveMultiSupport(pose,f.layout,active,targets,yaw,slope);
    assert.equal(targets.length,count);assert.ok(targets.every(t=>!lost.includes(t.limbId)));assert.ok(result.pose.every(p=>active.includes(p.id)));assert.ok(result.reachError<1e-6);assert.ok(result.planted.length>=Math.max(1,count-1));
    if(targets.some(t=>t.moving))moved=true;if(count===1)assert.ok(targets.every(t=>!t.moving));
    for(const id of result.planted){const foot=result.pose.find(p=>p.id===id);near(foot.a[1]-foot.radius,slope(foot.a[0],foot.a[2]));}
   }
   if(count===3)assert.ok(moved,'three remaining supports can step in this geometric scenario');
   if(count===1)assert.equal(availableLegSources(f.layout,active).length,0);
  }
  const plan=new MultiFootPlan(f.layout),pose=mount(f,f.ids);plan.advance(pose,f.ids,yaw,FIXED_DT,ground);
  const targets=plan.advance(pose,f.ids,yaw,FIXED_DT,ground,'L.leg.2');assert.equal(targets.length,3);assert.ok(!targets.some(t=>t.limbId==='L.leg.2'));
  const result=solveMultiSupport(pose,f.layout,f.ids,targets,yaw,ground);assert.ok(!result.planted.includes('L.leg.2.foot'));
  const partial=f.ids.filter(id=>id!=='L.leg.2.lowerLeg'&&id!=='L.leg.2.foot');const stump=mount(f,partial);assert.ok(stump.some(p=>p.id==='L.leg.2.upperLeg'));assert.ok(!stump.some(p=>p.id==='L.leg.2.foot'));
 }
});
test('unsafe root proposal rolls back the plan; unreachable IK targets are not supports',()=>{
 for(const f of fixtures){const plan=new MultiFootPlan(f.layout),pose=mount(f,f.ids),initial=plan.tryAdvance(pose,f.ids,yaw,FIXED_DT,ground);assert.ok(initial.accepted);const before=plan.snapshot();
  const bad=plan.tryAdvance(translated(pose,4,0),f.ids,yaw,FIXED_DT,ground);assert.equal(bad.accepted,false);assert.ok(bad.result.reachError>1);assert.deepEqual(plan.snapshot(),before);
  const targets=before.map(t=>t.limbId==='L.leg.2'?{...t,point:[t.point[0]+4,t.point[1],t.point[2]]}:t);
  const badFoot=solveMultiSupport(pose,f.layout,f.ids,targets,yaw,ground);assert.ok(badFoot.reachError>1);assert.ok(!badFoot.planted.includes('L.leg.2.foot'));checkLengths(badFoot.pose,pose);
  assert.throws(()=>solveMultiSupport(pose.filter(p=>p.id!=='L.leg.2.foot'),f.layout,f.ids,before,yaw,ground),/mounted physical chain/);
  plan.reset();assert.deepEqual(plan.snapshot(),[]);
 }
});
