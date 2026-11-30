import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,planUnitKick,unitKickBase,unitKickSupported,UnitStrikeState,createUnitStamina,KICK_PREP_TICKS,compileUnitCombatProfile,DEFAULT_UNIT_COMBAT_PROFILE} from '../dist/index.js';
const unit=compileUnitAnatomy(JSON.parse(await readFile(new URL('../../lab-next/units/boss-legs/anatomy.json',import.meta.url),'utf8')));
const d=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('four-legged rig can transfer weight without moving its planted feet; inadequate support is rejected',()=>{
 const s=new UnitRigState(unit).snapshot(),limb=s.planted[0];
 const plan=planUnitKick(unit,s.segments,s.planted,limb,[0,0,-1]);
 assert.ok(plan);assert.equal(plan.supports.length,3);
 for(let i=0;i<=KICK_PREP_TICKS;i++){
  const pose=unitKickBase(unit,s.segments,plan,i/KICK_PREP_TICKS);assert.ok(pose);
  for(const id of s.planted){const tip=unit.limbs.get(id).chain.at(-1),a=pose.find(p=>p.id===tip),b=s.segments.find(p=>p.id===tip);assert.ok(d(a.a,b.a)<1e-8);}
  for(const p of pose)assert.ok(Math.abs(d(p.a,p.b)-unit.anatomy.get(p.id).nominalLength)<1e-6);
 }
 assert.ok(unitKickSupported(unitKickBase(unit,s.segments,plan,1),plan));
 assert.equal(planUnitKick(unit,s.segments,[limb],limb,[0,0,-1]),null);
});
test('rejected unsupported kick does not spend stamina; profile bounds remain explicit',()=>{
 const s=new UnitRigState(unit).snapshot(),stamina=createUnitStamina(unit,s.segments.map(p=>p.id)),strike=new UnitStrikeState(unit,stamina);
 const limbId=s.planted[0],upper=s.segments.find(p=>p.id===unit.limbs.get(limbId).chain[0]);
 assert.equal(strike.start(0,s.segments,[limbId],{limbId,targetId:1,aim:upper.b,targetRadius:.1}),false);
 assert.equal(stamina.snapshot().current,100);
 assert.throws(()=>compileUnitCombatProfile({...DEFAULT_UNIT_COMBAT_PROFILE,kickBias:1}),/profile/);
 assert.throws(()=>compileUnitCombatProfile({...DEFAULT_UNIT_COMBAT_PROFILE,injuryBias:-1}),/profile/);
});
