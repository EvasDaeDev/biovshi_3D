import test from 'node:test';
import assert from 'node:assert/strict';
import {combatPresentation,resourceFraction,bodyPartState} from '../../lab-next/combat-hud.js';
test('endurance and stamina are distinct; alert is strictly below 11 percent of current capacity',()=>{
 const health={endurance:3,maxEndurance:32.5,segments:[{id:'a',hp:3,maxHp:3,attached:true},{id:'b',hp:0,maxHp:3,attached:false}]};
 const p=combatPresentation(health,{current:5.49,maximum:50,base:100},{wounds:[]});
 assert.equal(p.endurance,3);assert.equal(p.maxEndurance,33);assert.equal(p.attached,1);assert.equal(p.total,2);assert.equal(p.damaged,true);
 assert.equal(p.critical,true);assert.equal(p.staminaCapacity,.5);assert.ok(Math.abs(p.staminaFill-.0549)<1e-12);assert.equal(p.enduranceCritical,true);
 assert.equal(combatPresentation(health,{current:5.5,maximum:50,base:100}).critical,false);
 assert.equal(resourceFraction(28,35),.8);assert.equal(resourceFraction(0,0),0);
});
test('body states distinguish missing and attached zero HP',()=>{
 assert.equal(bodyPartState({attached:false,hp:3,maxHp:3}),'missing');
 assert.equal(bodyPartState({attached:true,hp:0,maxHp:3}),'critical');
 assert.equal(bodyPartState({attached:true,hp:2,maxHp:3}),'damaged');
 assert.equal(bodyPartState({attached:true,hp:3,maxHp:3}),'healthy');
});
