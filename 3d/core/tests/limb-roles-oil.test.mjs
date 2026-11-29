import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyGraph,LimbRoles,OilRules,OilState,STANDARD_LIMB_ROLES,STANDARD_OIL_RULES,hasWorkingLimb,leakPoint} from '../dist/index.js';
import {LAB_SEGMENTS} from '../dist/rig/anatomy.js';
import {mobilityFor} from '../dist/rig/mobility.js';
const ids=LAB_SEGMENTS.map(p=>p.id);
test('standard mobility and oil capability match legacy predicates for all segment masks',()=>{
 for(let mask=0;mask<2**ids.length;mask++){
  const active=ids.filter((_,i)=>mask&(1<<i)),has=id=>active.includes(id);
  const leg=s=>has('pelvis')&&['upperLeg','lowerLeg','foot'].every(p=>has(s+'.'+p));
  const arm=s=>!has('chest')||!has(s+'.upperArm')?0:!has(s+'.lowerArm')?1:!has(s+'.hand')?2:3;
  const mobility=mobilityFor(active);
  assert.deepEqual(mobility.support,[leg('L'),leg('R')]);assert.deepEqual(mobility.arms,[arm('L'),arm('R')]);
  const legacy=['L','R'].some(s=>['Arm','Leg'].some(k=>has(s+'.upper'+k)&&has(s+'.lower'+k)));
  assert.equal(hasWorkingLimb(active),legacy);
 }
});
test('standard leak sockets preserve all P4 stump positions',()=>{
 for(const part of LAB_SEGMENTS){
  const parent=part.id==='pelvis'?'abdomen':part.parent;
  const t=part.id==='pelvis'||((parent==='pelvis'||parent==='chest')&&part.id.startsWith('L.'))?0:1;
  assert.deepEqual(STANDARD_OIL_RULES.socket(part.id),parent?{parent,t}:undefined);
 }
});
const part=(id,parent)=>({id,parent,radius:.1,nominalLength:.2,protected:false});
const graph=new AnatomyGraph([part('body',null),part('arm3','body'),part('fore3','arm3'),part('claw3','fore3'),part('arm4','body'),part('fore4','arm4')]);
const limbs=[{id:'third',role:'arm',anchor:'body',chain:['arm3','fore3','claw3'],workingMin:2,supportMin:3,attackMin:1},
 {id:'fourth',role:'arm',anchor:'body',chain:['arm4','fore4'],workingMin:2,supportMin:2,attackMin:1}];
test('extra limbs expose independent support, strike source and working capability',()=>{
 const roles=new LimbRoles(graph,limbs);
 const available=roles.availability(['body','arm3','fore3','arm4']);
 assert.deepEqual(available,[{id:'third',role:'arm',remaining:2,working:true,support:false,attack:true,source:'fore3'},
  {id:'fourth',role:'arm',remaining:1,working:false,support:false,attack:true,source:'arm4'}]);
 assert.equal(roles.hasWorkingLimb(['arm4','fore4']),true);
 assert.equal(roles.remaining('fourth',['arm4','fore4']),0);
 assert.equal(roles.hasWorkingLimb(['arm3','claw3']),false);
 assert.equal(STANDARD_LIMB_ROLES.limbs.length,4);
 // Keep all capability thresholds valid to isolate the non-adjacent link.
 assert.throws(()=>new LimbRoles(graph,[{...limbs[0],chain:['arm3','claw3'],supportMin:2}]),/Invalid or overlapping limb chain/);
 assert.throws(()=>new LimbRoles(graph,[{...limbs[0],workingMin:4}]),/threshold/);
 assert.throws(()=>new LimbRoles(graph,[...limbs,{...limbs[0],id:'duplicate-chain'}]),/overlapping/);
});
test('custom oil sockets use surviving geometry; another working limb prevents failure',()=>{
 const roles=new LimbRoles(graph,limbs),rules=new OilRules(graph,roles,{arm3:{parent:'body',t:.25},claw3:null});
 const state=new OilState(rules),random=()=>0;
 const body={id:'body',a:[0,1,0],b:[4,1,0],radius:.1};
 const active=['body','arm4','fore4'],marks=[];
 state.cut('arm3',['arm3','fore3','claw3'],active,0,random);
 assert.equal(state.advance(30,active,()=>[body],random,(id,point)=>marks.push({id,point})),false);
 assert.deepEqual(marks,[{id:'arm3',point:[1,1,0]}]);assert.equal(state.snapshot().failureTick,null);
 state.cut('arm4',['arm4','fore4'],['body'],31,random);
 assert.equal(state.advance(31,['body'],()=>[body],random,()=>{}),false);
 assert.equal(state.snapshot().failureTick,631);
 assert.equal(state.advance(631,['body'],()=>[body],random,()=>{}),true);
 assert.equal(rules.socket('claw3'),undefined);
 assert.deepEqual(leakPoint({parent:'body',t:1},body),body.b);
 assert.throws(()=>new OilRules(graph,roles,{arm3:{parent:'missing',t:.5}}),/socket/);
 assert.throws(()=>new OilRules(graph,roles,{arm3:{parent:'body',t:2}}),/socket/);
});
