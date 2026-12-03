import test from 'node:test';
import assert from 'node:assert/strict';
import {standardUnit} from '../dist/session/standard-unit.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {physicalCapsule} from '../dist/rig/shared-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
test('explicit capsule dimensions survive FK and diagnostic handoff without moving sockets',()=>{
 const stock=standardUnit('basic'),doc=structuredClone(stock.document),id='L.upperArm';
 const part=doc.segments.find(p=>p.id===id);part.collider={radius:.15,length:.2};
 const unit=compileUnitAnatomy(doc),baseline=stock.joints.solve([0,0,0]),next=unit.joints.solve([0,0,0]);
 assert.deepEqual([...next.frames],[...baseline.frames]);
 const p=next.segments.find(p=>p.id===id),cap=physicalCapsule(p);
 assert.equal(cap.radius,.15);assert.ok(Math.abs(Math.hypot(...cap.a.map((v,i)=>v-cap.b[i]))-.2)<1e-9);
 const state=new UnitRigState(unit),rest=state.snapshot().segments;
 assert.deepEqual(rest.map(p=>[p.id,p.a,p.b]),new UnitRigState(stock).snapshot().segments.map(p=>[p.id,p.a,p.b]));
 assert.deepEqual(state.handoff().pose.find(p=>p.id===id).collider,{radius:.15,length:.2});
});
