import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,UnitRigState,UnitDuelState,UnitStrikeState,createUnitStamina} from '../dist/index.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const tick=(duel,n)=>Array.from({length:n},()=>duel.step()).flat();
const fixture=async()=>{
 const attacker=await load('boss-arms'),victim=await load('boss-brute'),s=new UnitRigState(attacker).snapshot(),limb=attacker.limbs.get('L.arm.2'),u=s.segments.find(p=>p.id===limb.chain[0]);
 const request={limbId:limb.id,targetId:1,aim:[u.a[0],u.a[1]-.2,u.a[2]-.55],targetRadius:.1};
 // Place a real second rig at the previewed strike end. No synthetic
 // collision target or artificial damage is inserted into the encounter.
 const probe=new UnitStrikeState(attacker,createUnitStamina(attacker,s.segments.map(p=>p.id)));
 assert.ok(probe.start(0,s.segments,s.planted,request));
 const tip=probe.pose(31,s.segments).find(p=>p.id===limb.chain.at(-1)).b;
 const parts=new UnitRigState(victim).snapshot().segments;
 const point=p=>p.a.map((v,i)=>(v+p.b[i])*.5);
 const target=[...parts].sort((a,b)=>Math.abs(point(a)[1]-tip[1])-Math.abs(point(b)[1]-tip[1]))[0];
 const mid=point(target),offset=[tip[0]-mid[0],tip[2]-mid[2]];
 const config=[{id:0,unit:attacker},{id:1,unit:victim,offset}];
 return {config,request,limb};
};
test('two different complete rigs exchange real swept geometry and accepted damage only once',async()=>{
 const {config,request}=await fixture(),a=new UnitDuelState(config),b=new UnitDuelState([...config].reverse());
 for(const duel of [a,b]){assert.ok(duel.start(0,request));assert.equal(duel.snapshot().actors[0].stamina.current,94);}
 const first=tick(a,60),second=tick(b,60);assert.deepEqual(first,second);
 const contacts=first.filter(e=>e.type==='contact'),damage=first.filter(e=>e.type==='damage');
 assert.equal(contacts.length,1);assert.equal(damage.length,1);
 assert.equal(contacts[0].contact.id,damage[0].hit.damage.detached[0]??contacts[0].contact.id);
 assert.equal(damage[0].hit.damage.amount,1);assert.equal(damage[0].tick,contacts[0].tick);
 assert.ok(a.snapshot().actors[1].rig.health.trauma>0);
 assert.ok(a.snapshot().actors[0].stamina.current<100);tick(a,240);assert.equal(a.snapshot().actors[0].stamina.current,100);
});
test('a committed attack misses distant anatomy; no damage or extra stamina charge',async()=>{
 const {config,request}=await fixture(),duel=new UnitDuelState([config[0],{...config[1],offset:[8,8]}]);
 assert.ok(duel.start(0,request));assert.equal(duel.start(0,request),false);
 const events=tick(duel,60);assert.ok(!events.some(e=>e.type==='contact'||e.type==='damage'));
 assert.equal(duel.snapshot().actors[1].rig.health.trauma,0);
});
test('diagnostic cut cancels committed limb, then vital damage emits a single surviving handoff',async()=>{
 const {config,request,limb}=await fixture(),duel=new UnitDuelState(config);
 assert.ok(duel.start(0,request));tick(duel,5);
 const cut=duel.diagnosticDamage(0,limb.chain[0],99).find(e=>e.type==='damage');
 assert.deepEqual(cut.hit.damage.detached,limb.chain);
 const a=duel.snapshot().actors[0];assert.equal(a.strikes.length,0);assert.ok(a.stamina.maximum<100);
 const events=duel.diagnosticDamage(0,'head',99),fall=events.find(e=>e.type==='fall');
 assert.equal(fall.reason,'incapacitated');assert.ok(fall.handoff.pose.every(p=>p.id!=='head'&&!limb.chain.includes(p.id)));
 assert.equal(duel.start(0,request),false);assert.ok(!tick(duel,120).some(e=>e.type==='fall'||e.type==='contact'));
});

test('automatic selection cannot commit a strike against distant anatomy',async()=>{
 const {config}=await fixture(),duel=new UnitDuelState([config[0],{...config[1],offset:[8,8]}]);
 assert.equal(duel.autoAttack(0),false);assert.equal(duel.snapshot().actors[0].stamina.current,100);
});
