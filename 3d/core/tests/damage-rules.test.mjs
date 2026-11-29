import test from 'node:test';
import assert from 'node:assert/strict';
import {AnatomyGraph,DamageRules,DamageState,STANDARD_DAMAGE_RULES,FIXED_DT} from '../dist/index.js';
import {LAB_SEGMENTS,severingChain} from '../dist/rig/anatomy.js';

const segment=(id,parent,protectedSegment=false)=>({id,parent,radius:.1,nominalLength:.2,protected:protectedSegment});
const graph=new AnatomyGraph([segment('core',null,true),segment('sensor','core'),segment('arm-3','core'),segment('claw-3','arm-3'),segment('drive','core',true)]);
const policy={defaultHP:5,hp:{sensor:12,core:8},traumaWeights:{sensor:2},vitalSegments:['sensor'],failureSegments:['drive'],traumaThreshold:80,lostCapacityFraction:.4,invulnerabilitySeconds:.28,criticalDamage:4};

test('standard damage policy preserves every P4 branch, HP, trauma weight and failure role',()=>{
 for(const part of LAB_SEGMENTS){
  const rule=STANDARD_DAMAGE_RULES.get(part.id);
  assert.equal(rule.maxHp,part.id==='head'?8:part.id==='pelvis'?5:4);
  assert.equal(rule.traumaWeight,part.id==='head'?1.5:1);
  assert.deepEqual(rule.sever,part.id==='pelvis'||part.id==='abdomen'?['pelvis',...severingChain('L.upperLeg'),...severingChain('R.upperLeg')]:severingChain(part.id));
  assert.equal(STANDARD_DAMAGE_RULES.isVital(part.id),part.id==='head');
  assert.equal(STANDARD_DAMAGE_RULES.isFailure(part.id),part.id==='chest');
 }
 assert.equal(STANDARD_DAMAGE_RULES.cooldownTicks,Math.ceil(.28/FIXED_DT));
});
test('custom anatomy uses its own HP, branch loss, vital ID and capacity',()=>{
 const rules=new DamageRules(graph,policy),state=new DamageState(graph.segments.map(s=>s.id),rules);
 assert.equal(state.snapshot().baseEndurance,80);
 assert.equal(state.apply('sensor',4,0).critical,true);
 assert.equal(state.snapshot().trauma,8);
 assert.equal(state.apply('sensor',1,16),null);
 assert.ok(state.apply('sensor',1,17));
 assert.deepEqual(state.apply('arm-3',99,17).detached,['arm-3','claw-3']);
 assert.equal(state.snapshot().lostSegments,2);
 assert.equal(state.snapshot().maxEndurance,80*(1-.4*2/5));
 assert.equal(state.apply('sensor',99,34).cause,'head-loss');
 assert.equal(state.endurance,0);
 const independent=new DamageState(['core','sensor','drive'],rules);
 assert.equal(independent.snapshot().lostSegments,2);
 assert.equal(independent.apply('drive',5,0).detached.length,0);
 assert.equal(independent.chestDestroyed,true);
 assert.equal(independent.snapshot().cause,null);
 assert.equal(new DamageState(['head']).snapshot().segments[0].maxHp,8);
});
test('explicit sever override and immutable compiled rules do not alter original graph',()=>{
 const custom={...policy,severOverrides:{core:['arm-3','claw-3']},hp:{...policy.hp}};
 const rules=new DamageRules(graph,custom);
 custom.hp.core=100;
 custom.severOverrides.core.push('sensor');
 const s=new DamageState(graph.segments.map(p=>p.id),rules);
 assert.equal(rules.get('core').maxHp,8);
 assert.deepEqual(s.apply('core',8,0).detached,['arm-3','claw-3']);
 assert.equal(s.snapshot().segments.find(p=>p.id==='core').attached,true);
 assert.equal(s.snapshot().cause,null);
 assert.deepEqual(graph.severingChain('core'),[]);
});
test('invalid damage policy references and dimensions are rejected before creating state',()=>{
 for(const override of [{defaultHP:0},{hp:{sensor:NaN}},{hp:{missing:3}},{traumaWeights:{sensor:-1}},{vitalSegments:['missing']},{failureSegments:['drive','drive']},{severOverrides:{core:['missing']}},{lostCapacityFraction:1.1},{invulnerabilitySeconds:Infinity}]){
  assert.throws(()=>new DamageRules(graph,{...policy,...override}));
 }
});
