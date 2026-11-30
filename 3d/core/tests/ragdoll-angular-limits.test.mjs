import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,angularLimitError,angularXYZ} from '../dist/index.js';
import RAPIER from '../node_modules/@dimforge/rapier3d-compat/rapier.es.js';
import {UnitRagdollWorld} from '../../lab-next/unit-ragdoll.js';
import {correctRagdollAngularLimits} from '../../lab-next/ragdoll-angular.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const identity=angularXYZ([0,0,0]);
await RAPIER.init();
test('all configured manual FK joints start inside limits, including nonzero binds and rotated root',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),angles=new Map();
  for(const p of unit.anatomy.segments){const d=unit.joints.get(p.id);angles.set(p.id,d.max.map(v=>v*.4));}
  state.setAngles(angles);const h=state.handoff();
  assert.ok(h.angularLimits.length>0,id);
  for(const l of h.angularLimits)assert.ok(Math.hypot(...angularLimitError(l,identity,identity))<1e-5,l.id);
  const w=new UnitRagdollWorld(RAPIER,unit,h);
  try{assert.equal(w.snapshot().angularLimits,h.angularLimits.length);w.step(300);assert.equal(w.snapshot().angularLimits,0);assert.ok(w.snapshot().parts.every(p=>[...p.a,...p.b].every(Number.isFinite)));}
  finally{w.dispose();}
 }
});
test('angular error ignores common world rotation and corrects only outside bounds',()=>{
 const l={id:'j',parentBind:identity,childFrame:identity,min:[-.3,-.4,-.5],max:[.3,.4,.5]};
 assert.deepEqual(angularLimitError(l,identity,angularXYZ([.2,.1,.4])),[0,0,0]);
 assert.deepEqual(angularLimitError(l,angularXYZ([.7,.3,.2]),angularXYZ([.7,.3,.2])),[0,0,0]);
 const error=angularLimitError(l,identity,angularXYZ([.8,0,0]));assert.ok(Math.abs(error[0]+.5)<1e-6);
});
test('soft stop opposes excessive relative angular velocity without setting a pose',()=>{
 const l={id:'j',parentBind:identity,childFrame:identity,min:[-.3,-.4,-.5],max:[.3,.4,.5]};
 const w=new RAPIER.World({x:0,y:0,z:0});
 try{
  const a=w.createRigidBody(RAPIER.RigidBodyDesc.fixed()),b=w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setRotation(angularXYZ([.8,0,0])));
  w.createCollider(RAPIER.ColliderDesc.ball(.2),b);
  b.setAngvel({x:2,y:0,z:0},true);const before=b.rotation();
  correctRagdollAngularLimits({joints:[{angularLimit:l,a:{rb:a},b:{rb:b}}]});
  assert.ok(b.angvel().x<2);assert.deepEqual(b.rotation(),before);
 }finally{w.free();}
});
