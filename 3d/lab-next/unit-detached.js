import {addArenaPhysics,addRemainsCone} from './arena-physics.js';
import {unitBranchMounds} from './unit-remains-terrain.js';
import {TerrainMounds} from '../core/dist/collision/terrain.js';
import {readFloorHistory} from '../core/dist/arena/floor-history.js';
import {gradeHeight,validateGradeSurface} from '../core/dist/arena/graded-surface.js';
import {createCompound,compoundPose} from './compound.js';
import {physicalCapsule} from '../core/dist/rig/shared-anatomy.js';
import {FIXED_DT} from '../core/dist/fixed-clock.js';
import {remainsDeadline} from '../core/dist/collision/physics-lifetime.js';
import {HANDOFF_LIMITS} from '../core/dist/animation/handoff-motion.js';

const vec=([x,y,z])=>({x,y,z});
const cap=(v,max)=>{const n=Math.hypot(...v);return n>max?v.map(x=>x*max/n):v;};
/** Shared diagnostic floor and independent detached branch lifetimes.
 * Kinematic survivors have no physical colliders until ragdoll handoff. */
export class UnitDetachedWorld{
 constructor(R,options={}){
  const location=options.location??null,archive=options.previousFloor==null?null:readFloorHistory(options.previousFloor,location?.id??'lab');
  const grades=validateGradeSurface(location?.terrain?.triangles??[]);
  this.R=R;this.branches=[];this.nextId=0;this.world=null;
  this.native=!!location;this.baseHeight=(x,z)=>gradeHeight(x,z,grades);this.mounds=[];this.terrain=new TerrainMounds();this.coneBodies=[];
  this.archiveFloor=archive;
  try{
   this.world=new R.World({x:0,y:-9.81,z:0});this.world.timestep=FIXED_DT;
   if(location)addArenaPhysics(R,this.world,location.walls,location,grades);
   else{
    const floor=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0,-.2,0));
    this.world.createCollider(R.ColliderDesc.cuboid(100,.2,100).setFriction(.95),floor);
   }
   this.staticArenaColliders=this.world.colliders.len();
   if(archive)this.addMounds(archive.mounds);
  }catch(error){this.dispose();throw error;}
 }
 addMounds(mounds){
  if(!this.native||!mounds.length)return;
  for(const mound of mounds){this.coneBodies.push(addRemainsCone(this.R,this.world,mound,this.baseHeight));this.mounds.push({...mound});}
  this.terrain=new TerrainMounds(this.mounds);
 }
 groundHeight(x,z){return this.baseHeight(x,z)+this.terrain.height(x,z);}
 moundSnapshot(){return this.mounds.map(m=>({...m}));}
 add(parts,motion=[]){
  if(!this.world)throw Error('Detached world disposed');
  if(!parts.length)return null;
  const branch=createCompound(this.R,this.world,parts,{groups:0x00020005,linearDamping:.6,angularDamping:1.25,friction:.8});
  const byId=new Map(motion.map(m=>[m.id,m]));
  let total=0;const linear=[0,0,0],angular=[0,0,0];
  for(const p of parts){
   const m=byId.get(p.id);if(!m||![...m.linear,...m.angular].every(Number.isFinite))continue;
   const c=physicalCapsule(p),weight=c.radius**2*Math.hypot(...c.a.map((v,i)=>v-c.b[i]))+4*c.radius**3/3;
   total+=weight;for(let i=0;i<3;i++){linear[i]+=m.linear[i]*weight;angular[i]+=m.angular[i]*weight;}
  }
  if(total){branch.rb.setLinvel(vec(cap(linear.map(v=>v/total),HANDOFF_LIMITS.linear)),true);branch.rb.setAngvel(vec(cap(angular.map(v=>v/total),HANDOFF_LIMITS.angular)),true);}
  const record={...branch,id:this.nextId++,age:0,still:0,settled:null,reason:null};this.branches.push(record);
  return record.id;
 }
 get active(){return this.branches.some(b=>!b.settled);}
 step(ticks){
  if(!Number.isSafeInteger(ticks)||ticks<0||ticks>3600)throw Error('Invalid detached tick count');
  if(!this.world)throw Error('Detached world disposed');
  for(let i=0;i<ticks;i++){
   this.world.step();
   for(const b of this.branches){
    if(b.settled)continue;
    b.age++;
    const pose=compoundPose(b),v=b.rb.linvel(),w=b.rb.angvel();
    const near=pose.map(physicalCapsule).some(p=>[p.a,p.b].some(q=>q[1]-p.radius<=this.groundHeight(q[0],q[2])+.06));
    const speed=Math.hypot(v.x,v.y,v.z)+Math.hypot(w.x,w.y,w.z)*.4;
    b.still=near&&(b.rb.isSleeping()||speed<.16)?b.still+1:0;
    if(!remainsDeadline(b.age)&&b.still<60)continue;
    b.reason=remainsDeadline(b.age)?'deadline':'quiet';b.settled=pose;
    this.world.removeRigidBody(b.rb);b.rb=null;
    if(this.native)this.addMounds(unitBranchMounds(pose,this.baseHeight).map((m,i)=>({...m,id:'branch:'+b.id+':'+i,source:'branch'})));
   }
  }
 }
 snapshot(){
  return this.branches.map(b=>({id:b.id,age:b.age,settled:!!b.settled,reason:b.reason,parts:(b.settled??compoundPose(b)).map(p=>({...p,a:[...p.a],b:[...p.b]}))}));
 }
 dispose(){this.world?.free();this.world=null;this.branches=[];this.coneBodies=[];this.mounds=[];this.terrain=new TerrainMounds();}
}
