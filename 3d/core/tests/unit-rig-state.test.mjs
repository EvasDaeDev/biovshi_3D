import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
test('all six rigs have the configured number of planted legs and finite support',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),s=state.snapshot();
  assert.equal(s.planted.length,unit.limbs.limbs.filter(l=>l.role==='leg').length,id);
  assert.ok(Number.isFinite(s.support.margin),id);assert.ok(s.support.centerOfMass.every(Number.isFinite));
  assert.equal(s.segments.length,unit.anatomy.segments.length);
 }
});
test('amputation preserves world pose and reduces the actual support count',async()=>{
 const unit=await load('boss-legs'),state=new UnitRigState(unit),before=state.snapshot();
 const hit=state.hit('L.leg.2.upper',5),after=state.snapshot();
 assert.deepEqual(hit.damage.detached,['L.leg.2.upper','L.leg.2.lower','L.leg.2.tip']);
 assert.deepEqual(hit.detached,before.segments.filter(p=>hit.damage.detached.includes(p.id)));
 assert.deepEqual(after.segments,before.segments.filter(p=>!hit.damage.detached.includes(p.id)));
 assert.equal(after.planted.length,3);assert.equal(after.health.lostSegments,3);
 assert.deepEqual(after.oil.wounds,['L.leg.2.upper']);assert.notDeepEqual(after.support.hull,before.support.hull);
 state.setAngles(new Map());assert.equal(state.snapshot().segments.length,23);
});
test('pose updates recompute contacts without grounding the remaining limbs',async()=>{
 const state=new UnitRigState(await load('boss-legs'));
 state.setAngles(new Map([['L.leg.2.lower',[1.2,0,0]]]));
 const s=state.snapshot();assert.equal(s.planted.length,3);assert.ok(!s.planted.includes('L.leg.2'));
 state.setAngles(new Map());assert.equal(state.snapshot().planted.length,4);
 for(const id of ['L.leg.1.upper','R.leg.1.upper','L.leg.2.upper','R.leg.2.upper'])state.hit(id,5);
 const after=state.snapshot();assert.equal(after.planted.length,0);assert.equal(after.support.margin,null);
});
test('damage cooldown, seeded leakage and delayed failure use fixed ticks',async()=>{
 const unit=await load('boss-brute'),a=new UnitRigState(unit,7),b=new UnitRigState(unit,7);
 for(const s of [a,b]){assert.equal(s.hit('L.arm.1.upper',1).damage.remainingHP,4);assert.equal(s.hit('L.arm.1.upper',5),null);s.advance(60);s.hit('L.arm.1.upper',5);s.advance(60);assert.ok(s.snapshot().emitted>0);s.hit('spine-0',5);s.advance(1);assert.ok(s.snapshot().oil.remainingTicks>=600);s.advance(900);assert.equal(s.snapshot().health.cause,'torso-failure');}
 assert.deepEqual(a.snapshot(),b.snapshot());assert.equal(a.hit('head',12),null);
 const vital=new UnitRigState(unit);vital.hit('head',12);assert.equal(vital.snapshot().health.cause,'head-loss');assert.equal(vital.snapshot().oil.wounds.length,0);
});
