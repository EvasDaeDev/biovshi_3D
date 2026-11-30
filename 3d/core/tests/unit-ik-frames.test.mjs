import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileUnitAnatomy,groundedUnitPose,UnitRigState,captureUnitIKFrames,angularLimitError,angularXYZ} from '../dist/index.js';
const root=new URL('../../lab-next/units/',import.meta.url),catalog=JSON.parse(await readFile(new URL('catalog.json',root),'utf8'));
const load=async id=>compileUnitAnatomy(JSON.parse(await readFile(new URL(catalog.units[id].anatomy,root),'utf8')));
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const identity=angularXYZ([0,0,0]);
test('walking handoff reconstructs orthonormal leg frames and captures hip and foot limits on six rigs',async()=>{
 for(const id of Object.keys(catalog.units)){
  const unit=await load(id),state=new UnitRigState(unit),neutral=groundedUnitPose(unit).frames;
  for(const ticks of [1,11,6,18,36]){
   state.walk(ticks);const h=state.handoff(),frames=captureUnitIKFrames(unit,h.pose,neutral);
   for(const limb of unit.limbs.limbs.filter(l=>l.role==='leg')){
    const [u,l,f]=limb.chain;
    for(const key of [u,l,f]){
     const frame=frames.get(key);assert.ok(frame,key);
     for(const axis of [frame.x,frame.y,frame.z])assert.ok(Math.abs(Math.hypot(...axis)-1)<1e-6);
     assert.ok(Math.abs(dot(frame.x,frame.y))<1e-6);assert.ok(dot(cross(frame.x,frame.y),frame.z)>.999999);
     const p=h.pose.find(v=>v.id===key),d=p.b.map((v,i)=>v-p.a[i]),n=Math.hypot(...d);
     if(n>1e-8)assert.ok(dot(d,frame.y)/n>.999999);
    }
    assert.ok(h.hinges.some(j=>j.id===l),l);
    assert.ok(h.angularLimits.some(j=>j.id===u),u);
    const foot=h.angularLimits.find(j=>j.id===f);assert.ok(foot,f);
    assert.ok(Math.hypot(...angularLimitError(foot,identity,identity))<1e-6,f);
   }
  }
 }
});
test('severed branches do not reappear in reconstructed limits; stationary advance preserves frames',async()=>{
 const unit=await load('boss-legs'),s=new UnitRigState(unit);s.walk(18);
 const hit=s.hit('L.leg.2.upper',5),before=s.handoff();
 assert.ok(before.angularLimits.every(j=>!hit.damage.detached.includes(j.id)));
 assert.ok(before.hinges.every(j=>!hit.damage.detached.includes(j.id)));
 s.advance(1);const after=s.handoff();assert.deepEqual(after.angularLimits,before.angularLimits);assert.deepEqual(after.motion,[]);
});
