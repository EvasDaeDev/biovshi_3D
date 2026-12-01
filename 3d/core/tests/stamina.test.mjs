import test from 'node:test';
import assert from 'node:assert/strict';
import {STAMINA,StaminaState,staminaCapacity} from '../dist/combat/stamina.js';
import {CombatPressure} from '../dist/combat/combat-pressure.js';
import {StrikeState} from '../dist/combat/strike.js';
const ids=['L','R'].flatMap(s=>['upperArm','lowerArm','hand','upperLeg','lowerLeg','foot'].map(p=>s+'.'+p));
test('stamina spends once on committed attack, recovers after delay and caps anatomical loss',()=>{
 const s=new StaminaState(ids), strike=new StrikeState(1,false,s);
 assert.equal(strike.start(0,'L',1,[0,0,0],0),true);
 assert.equal(strike.start(1,'L',1,[0,0,0],0),false);
 assert.equal(s.snapshot().current,94);
 s.advance(1,false,false,false,false);assert.equal(s.snapshot().current,94);
 for(let t=42;t<160;t++)s.advance(t,false,false,false,false);
 assert.equal(s.snapshot().current,100);
 s.anatomy(ids.filter(x=>!x.startsWith('L.upperLeg')&&!x.startsWith('L.lowerLeg')&&x!=='L.foot'));
 assert.equal(s.snapshot().maximum,75);assert.equal(s.snapshot().current,75);
 assert.equal(staminaCapacity(ids),100);
});
test('pressure rises during repeated withdrawal, bounded counter and no double tick accumulation',()=>{
 const p=new CombatPressure();let counter=false;
 for(let t=0;t<240;t++){counter=p.advance(t,1,true,true)||counter;const v=p.snapshot().value;p.advance(t,1,true,true);assert.equal(p.snapshot().value,v);}
 assert.equal(counter,true);
 for(let t=240;t<600;t++)p.advance(t,null,false,false);
 assert.equal(p.snapshot().value,0);
});

test('exhausted sprint cannot flicker on while regenerating and simultaneous attack still spends running reserve',()=>{
 const s=new StaminaState(ids);s.spend(100,0);assert.equal(s.sprintScale,0);
 for(let t=42;t<80;t++)s.advance(t,false,false,true,false);assert.equal(s.sprintScale,0);
 for(let t=80;t<300;t++)s.advance(t,false,false,true,false);assert.ok(s.sprintScale>0);
 const before=s.snapshot().current;s.advance(300,true,true,true,false);assert.ok(s.snapshot().current<before);
});

test('approved recovery rates and 150ms delay are fixed-step exact',()=>{
 assert.equal(STAMINA.delay,.15);
 for(const [moving,backward,rate] of [[false,false,18],[true,false,7.5],[true,true,4.5]]){
  const s=new StaminaState(ids);s.spend(50,0);
  for(let t=1;t<9;t++)s.advance(t,false,false,moving,backward);
  assert.equal(s.snapshot().current,50);
  for(let t=9;t<69;t++)s.advance(t,false,false,moving,backward);
  assert.ok(Math.abs(s.snapshot().current-50-rate)<1e-8);
 }
 const s=new StaminaState(ids);s.spend(50,0);
 for(let t=1;t<=30;t++)s.advance(t,true,false,false,false);
 for(let t=31;t<39;t++)s.advance(t,false,false,false,false);
 assert.equal(s.snapshot().current,50);
 s.advance(39,false,false,false,false);assert.ok(s.snapshot().current>50);
});
