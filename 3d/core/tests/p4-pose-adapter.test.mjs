import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildLocationCatalog} from '../scripts/catalog-locations.mjs';
import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT,compileUnitAnatomy,P4PoseAdapter,bindArticulatedP4Pose} from '../dist/index.js';
const json=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const {ring}=await buildLocationCatalog();
const catalog=await json('../../lab-next/units/catalog.json');
const units=await Promise.all(Object.values(catalog.units).map(async entry=>compileUnitAnatomy(await json('../../lab-next/units/'+entry.anatomy))));
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const near=(a,b)=>assert.ok(distance(a,b)<1e-8,JSON.stringify({a,b}));
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const axis=p=>sub(p.b,p.a);
const turn=(v,yaw)=>[Math.cos(yaw)*v[0]-Math.sin(yaw)*v[2],v[1],Math.sin(yaw)*v[0]+Math.cos(yaw)*v[2]];
function assertRig(unit,result,root){
 assert.equal(result.segments.length,unit.anatomy.segments.length);
 assert.equal(result.frames.size,result.segments.length);
 const byId=new Map(result.segments.map(p=>[p.id,p]));
 for(const p of result.segments){
  const def=unit.anatomy.get(p.id),link=unit.transforms.get(p.id),joint=unit.joints.get(p.id),f=result.frames.get(p.id);
  assert.ok([...p.a,...p.b,...f.angles,...f.x,...f.y,...f.z].every(Number.isFinite));
  assert.ok(Math.abs(distance(p.a,p.b)-def.nominalLength)<1e-8,p.id);
  assert.equal(p.radius,def.radius);
  const child=p.a.map((v,i)=>v+(p.b[i]-v)*link.childT);near(child,f.pivot);
  if(link.parent===null)near(child,root);
  else{
   const parent=byId.get(link.parent),frame=result.frames.get(link.parent),off=link.offset??[0,0,0];
   near(child,parent.a.map((v,i)=>v+(parent.b[i]-v)*link.parentT+frame.x[i]*off[0]+frame.y[i]*off[1]+frame.z[i]*off[2]));
  }
  for(let i=0;i<3;i++)assert.ok(f.angles[i]>=joint.min[i]-1e-12&&f.angles[i]<=joint.max[i]+1e-12,p.id);
  assert.ok(Math.abs(dot(f.x,f.y))<1e-8&&Math.abs(dot(f.y,f.z))<1e-8&&Math.abs(dot(f.z,f.x))<1e-8);
  for(const v of [f.x,f.y,f.z])assert.ok(Math.abs(Math.hypot(...v)-1)<1e-8);
 }
}
function sourceSamples(){
 const core=new LabSimulationCore(),out=[];
 try{
  core.initialize(createAuthoredCombatConfig(7,ring,2));
  for(let i=0;i<180;i++){
   core.step(FIXED_DT,{commands:[{fighterId:0,forward:i<40?1:0,sprint:i<40,turn:0,jump:i===15,attack:[15,65,125].includes(i),attackKind:i<40?'head':i<100?'leg':'arm',player:{yawDelta:i<40?.005:0,pitch:-.25,crouch:i>=95&&i<120,strafe:0}},{fighterId:1,forward:0,turn:0,sprint:false,player:{yawDelta:0,pitch:0,crouch:false,strafe:0}}]});
   const s=core.getSnapshot();out.push({pose:s.rigSegments[0],yaw:s.roots[3],phase:s.hopPhases[0]});
  }
 }finally{core.dispose();}
 return out;
}
test('directed FK reproduces reachable no-twist axes, clamps impossible axes and rejects invalid input',()=>{
 for(const unit of units){
  const root=[.2,1.4,-.1],angles=new Map(unit.document.joints.map(j=>[j.id,[Math.min(j.max[0],.1),0,Math.max(j.min[2],-.07)]]));
  const original=unit.joints.solve(root,angles),directions=new Map(original.segments.filter(p=>Math.hypot(...axis(p))>1e-8).map(p=>[p.id,axis(p)]));
  const resolved=unit.joints.solveDirected(root,directions);
  assertRig(unit,resolved,root);
  for(const p of resolved.segments){const expected=original.segments.find(v=>v.id===p.id);near(p.a,expected.a);near(p.b,expected.b);}
  const impossible=unit.joints.solveDirected(root,new Map([[unit.transforms.rootId,[0,-1,0]]]));
  assertRig(unit,impossible,root);assert.ok(impossible.frames.get(unit.transforms.rootId).y[1]>0);
  assert.throws(()=>unit.joints.solveDirected(root,new Map([[unit.transforms.rootId,[0,0,0]]])),/direction/);
  assert.throws(()=>unit.joints.solveDirected(root,new Map([['unknown',[0,1,0]]])),/direction/);
 }
});
test('real P4 movement and airborne poses retarget to every shipped boss without stretching or broken sockets',()=>{
 const samples=sourceSamples(),root=[.3,1.5,-.4];
 assert.ok(samples.some(s=>s.phase==='flight'));
 for(const unit of units){
  const adapter=new P4PoseAdapter(unit,bindArticulatedP4Pose(unit));
  const first=adapter.sample(samples[0].pose,samples[0].yaw,root);
  let moved=false;
  for(const s of samples){
   const result=adapter.sample(s.pose,s.yaw,root);
   assertRig(unit,result,root);
   moved||=result.segments.some((p,i)=>distance(p.b,first.segments[i].b)>.02);
  }
  assert.ok(moved,unit.document.id);
  const s=samples[50],a=adapter.sample(s.pose,s.yaw,[0,0,0],0),yaw=1.1;
  const b=adapter.sample(s.pose,s.yaw,root,yaw);
  for(let i=0;i<a.segments.length;i++)for(const key of ['a','b'])near(b.segments[i][key],turn(a.segments[i][key],yaw).map((v,j)=>v+root[j]));
  const shifted=s.pose.map(p=>({...p,a:turn(p.a,.4).map(v=>v+7),b:turn(p.b,.4).map(v=>v+7)}));
  const c=adapter.sample(shifted,s.yaw+.4,[0,0,0],0);
  for(let i=0;i<a.segments.length;i++)near(a.segments[i].b,c.segments[i].b);
  assert.throws(()=>adapter.sample(s.pose.filter(p=>p.id!=='head'),s.yaw,root),/Missing/);
 }
});
test('binding is immutable and validation rejects incomplete or ambiguous mappings',()=>{
 const unit=units[0],bindings=bindArticulatedP4Pose(unit),s=sourceSamples()[0];
 assert.throws(()=>new P4PoseAdapter(unit,bindings.slice(1)),/Incomplete/);
 assert.throws(()=>new P4PoseAdapter(unit,[...bindings,bindings[0]]),/Invalid/);
 const mutable=bindings.map(b=>({...b})),adapter=new P4PoseAdapter(unit,mutable),a=adapter.sample(s.pose,s.yaw,[0,1,0]);
 mutable[0].source='unknown';assert.deepEqual(adapter.sample(s.pose,s.yaw,[0,1,0]),a);
 const bad=structuredClone(unit.document);bad.transforms.find(p=>p.id===bad.limbs[0].chain[0]).offset=[0,0,0];
 assert.throws(()=>bindArticulatedP4Pose(compileUnitAnatomy(bad)),/directional limb/);
});
