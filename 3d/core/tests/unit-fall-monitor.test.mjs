import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {UnitFallMonitor,UNIT_FALL_POLICY} from '../dist/rig/unit-fall-monitor.js';
import {compileUnitAnatomy} from '../dist/session/unit-anatomy.js';
import {UnitRigState} from '../dist/session/unit-rig-state.js';
const root=new URL('../../lab-next/units/',import.meta.url);
const catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const sample=(tick,margin=.1,legs=4,cause=null)=>({tick,health:{cause},limbs:Array.from({length:legs},()=>({role:'leg',support:true})),support:{margin}});
test('transient and duplicate observations cannot trigger fall; actual contact is used',()=>{
 const m=new UnitFallMonitor();
 m.observe(sample(0));
 for(let tick=1;tick<=10;tick++)assert.equal(m.observe(sample(tick,-.2)).reason,null);
 for(let i=0;i<100;i++)m.observe(sample(10,-.2));
 assert.equal(m.snapshot().ticks,10);
 assert.deepEqual(m.observe(sample(11)),{reason:null,pending:null,ticks:0});
 for(let tick=12;tick<=29;tick++){
  const result=m.observe({...sample(tick,-.2),walk:{stanceMargin:1}});
  assert.equal(result.reason,tick===29?'unstable':null);
 }
 assert.equal(m.observe(sample(30)).reason,'unstable');
 m.reset();
 assert.equal(m.observe({...sample(0),walk:{stanceMargin:-9}}).pending,null);
 assert.equal(m.observe(sample(1,null)).ticks,1);
 assert.equal(m.observe(sample(50,null)).ticks,1);
 assert.throws(()=>m.observe(sample(49)),/tick/);
});
test('four-legged rig keeps standing after one lost leg; inadequate legs trigger on the exact grace tick',async()=>{
 const state=new UnitRigState(await load('boss-legs')),m=new UnitFallMonitor();
 m.observe(state.snapshot());
 state.hit('L.leg.2.upper',5);
 assert.equal(m.observe(state.snapshot()).reason,null);
 for(let i=0;i<60;i++){state.advance(1);assert.equal(m.observe(state.snapshot()).reason,null);}
 state.hit('R.leg.2.upper',5);state.hit('L.leg.1.upper',5);
 assert.equal(m.observe(state.snapshot()).ticks,0);
 for(let i=1;i<=UNIT_FALL_POLICY.missingSupportTicks;i++){
  state.advance(1);
  assert.equal(m.observe(state.snapshot()).reason,i===12?'insufficient-legs':null);
 }
 assert.equal(state.handoff().pose.length,17);
});
test('vital damage bypasses grace on the same tick; no contact is a distinct delayed cause',async()=>{
 const state=new UnitRigState(await load('boss-brute')),m=new UnitFallMonitor();
 m.observe(state.snapshot());state.hit('head',12);
 assert.equal(m.observe(state.snapshot()).reason,'incapacitated');
 assert.equal(state.snapshot().tick,0);
 m.reset();m.observe(sample(0,null));
 for(let i=1;i<=12;i++)assert.equal(m.observe(sample(i,null)).reason,i===12?'no-contact':null);
});
