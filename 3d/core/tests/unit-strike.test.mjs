import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitStrikeState,createUnitStamina,unitAttackOptions} from '../dist/index.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const setup=unit=>{
 const state=new UnitRigState(unit),pose=state.snapshot().segments,ids=pose.map(p=>p.id),stamina=createUnitStamina(unit,ids),strike=new UnitStrikeState(unit,stamina);
 const planted=unit.limbs.limbs.filter(l=>l.role==='leg').map(l=>l.id);
 const requests=unitAttackOptions(unit,pose,{target:[0,0,0],targetRadius:0,planted,staminaFraction:1}).filter(o=>o.role==='arm').map(o=>({limbId:o.limbId,targetId:1,aim:[o.origin[0],o.origin[1]-.2,o.origin[2]-.2],targetRadius:.1}));
 return {state,pose,ids,stamina,strike,planted,requests};
};
test('six rigs execute length-preserving phased attacks and charge once per accepted channel',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),{pose,stamina,strike,planted,requests}=setup(unit),r=requests[0];
  assert.equal(stamina.snapshot().current,100);
  assert.ok(strike.start(0,pose,planted,r),id);assert.equal(stamina.snapshot().current,94);
  assert.equal(strike.start(1,pose,planted,r),false);
  for(let t=0;t<47;t++){
   strike.advance(t,pose,planted);const out=strike.pose(t,pose);
   for(const p of out){const before=pose.find(v=>v.id===p.id);const length=q=>Math.hypot(...q.a.map((v,i)=>v-q.b[i]));assert.ok(Math.abs(length(p)-length(before))<1e-6,p.id);}
   assert.equal(out.length,pose.length);
  }
  strike.advance(60,pose,planted);assert.equal(strike.reserved.length,0);assert.equal(stamina.snapshot().current,94);
 }
});
test('parallel channels reserve unique limbs; loss cancels one without substituting a stump',async()=>{
 const unit=await load('boss-arms'),{state,pose,stamina,strike,planted,requests}=setup(unit);
 assert.ok(strike.start(0,pose,planted,requests[0]));assert.ok(strike.start(0,pose,planted,requests[1]));
 assert.equal(strike.start(0,pose,planted,requests[2]),false);assert.equal(stamina.snapshot().current,88);
 const source=strike.snapshot(0)[0].source;state.hit(source,5);
 const current=state.snapshot().segments;stamina.anatomy(current.map(p=>p.id));assert.ok(stamina.snapshot().maximum<100);
 strike.advance(1,current,planted);assert.equal(strike.reserved.length,1);assert.equal(strike.reserved[0],requests[1].limbId);
});
test('contact is restricted to thrust, committed target and one resolution per limb',async()=>{
 const unit=await load('boss-brute'),{pose,strike,planted,requests}=setup(unit),r=requests[0];
 assert.ok(strike.start(0,pose,planted,r));
 const prev=strike.pose(19,pose),curr=strike.pose(20,pose),source=curr.find(p=>p.id===strike.snapshot(20)[0].source);
 const victim=[{id:'target',a:source.b,b:source.b,radius:.1}];
 assert.equal(strike.contact(19,r.limbId,1,prev,curr,victim,victim),null);
 assert.equal(strike.contact(20,r.limbId,2,prev,curr,victim,victim),null);
 assert.ok(strike.contact(20,r.limbId,1,prev,curr,victim,victim));
 assert.equal(strike.contact(21,r.limbId,1,prev,curr,victim,victim),null);
});
