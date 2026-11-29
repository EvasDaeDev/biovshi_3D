import {physicalCapsule} from '../core/dist/rig/shared-anatomy.js';
import {createCompound,compoundPose,capsuleOrientation} from './compound.js';
import {bodyTerrain} from '../core/dist/collision/body-terrain.js';
import {IncapacitatedBodies} from './incapacitated.js';
import {remainsDeadline} from '../core/dist/collision/physics-lifetime.js';
import {moundDimensions,TerrainMounds,capsuleVerticalHalfExtent} from '../core/dist/collision/terrain.js';
import {boneFrame} from '../core/dist/rig/bone-frame.js';
import {createFloorHistory,readFloorHistory} from '../core/dist/arena/floor-history.js';
import {gradeHeight,validateGradeSurface} from '../core/dist/arena/graded-surface.js';
import {PolygonNavigation} from '../core/dist/arena/polygon-navigation.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
/** Physics adapter owns Rapier bodies; renderer consumes plain snapshots. */
export class DebrisWorld {
 constructor(RAPIER){this.R=RAPIER;this.reset();}
 reset(walls=[],previousFloor=null,arenaId='lab',location=null,gradedSurface=[]){
  // Validate BEFORE freeing an active physics world: a corrupt/mismatched
  // saved arena must never wipe the current round.
  const archive=previousFloor===null?null:readFloorHistory(previousFloor,arenaId);
  const grades=validateGradeSurface(gradedSurface);
  this.world?.free();
  const R=this.R;
  this.world=new R.World({x:0,y:-9.81,z:0});this.world.timestep=1/60;
  this.items=[];this.settledSingles=[];this.branches=[];this.flights=new Map();this.mounds=[];this.nextId=0;
  this.grades=grades;this.baseHeight=(x,z)=>gradeHeight(x,z,this.grades);
  this.meshNavigation=location?.navMesh?new PolygonNavigation(location):null;
  const perimeter=location?.boundary??[{x:-6.85,z:-6.85},{x:6.85,z:-6.85},{x:6.85,z:6.85},{x:-6.85,z:6.85}];
  this.throwPlanes=perimeter.map((a,i)=>{const b=perimeter[(i+1)%perimeter.length],dx=b.x-a.x,dz=b.z-a.z,n=Math.hypot(dx,dz);return {x:-dz/n,z:dx/n,c:(-dz*a.x+dx*a.z)/n};});
  this.incapacitated=new IncapacitatedBodies(R,this.world,this.baseHeight);
  this.archiveFloor=archive;this.terrainCache=null;
  if(location?.navMesh){
   // Static floor from the cleaned authored triangles. No legacy 14m slab
   // or +/-7m safety box inside the long corridors.
   const points=[],indices=[],weld=new Map();
   for(const triangle of location.navMesh.floorTriangles)for(const p of triangle){
    const key=p.join(',');
    if(!weld.has(key)){weld.set(key,points.length/3);points.push(...p);}
    indices.push(weld.get(key));
   }
   const vertices=new Float32Array(points);
   const body=this.world.createRigidBody(R.RigidBodyDesc.fixed());
   this.world.createCollider(R.ColliderDesc.trimesh(vertices,new Uint32Array(indices)).setFriction(.95),body);
  }else{
  const floor=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0,-.19,0));
  this.world.createCollider(R.ColliderDesc.cuboid(7,.19,7).setFriction(.95),floor);
  for(const [x,z,w,d] of [[7,0,.15,7],[-7,0,.15,7],[0,7,7,.15],[0,-7,7,.15]]){
   const wall=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x,2.1,z));
   this.world.createCollider(R.ColliderDesc.cuboid(w,2.1,d),wall);
  }
  }
  // The exact inclined top triangles become closed, static Rapier prisms.
  // Floor/render/IK share the same triangle vertices; no fake height map.
  for(const tri of grades){
   const vertices=new Float32Array(18);
   tri.forEach((p,i)=>{vertices.set(p,i*3);vertices.set([p[0],-.06,p[2]],9+i*3);});
   const shape=R.ColliderDesc.convexHull(vertices);
   if(!shape)throw Error('Invalid P4 walkable surface hull');
   const body=this.world.createRigidBody(R.RigidBodyDesc.fixed());
   this.world.createCollider(shape.setFriction(1.1),body);
  }
  if(location){
   // Product authored polygons: preserve the actual convex silhouettes in
   // Rapier, not the intentionally conservative AABB guards used by P3 AI.
   if(!location.navMesh)for(const object of location.objects)for(const polygon of object.convexParts){
    const h=object.height,vertices=new Float32Array(polygon.length*6);
    for(let i=0;i<polygon.length;i++){
     const p=polygon[i],offset=i*6;
     vertices.set([p.x,0,p.z,p.x,h,p.z],offset);
    }
    const shape=R.ColliderDesc.convexHull(vertices);
    if(!shape)throw Error('Invalid authored polygon collider');
    const body=this.world.createRigidBody(R.RigidBodyDesc.fixed());
    this.world.createCollider(shape.setFriction(.95),body);
   }
   // The local 2D boundary is a closed, convex polygon. Preserve diagonal
   // cuts exactly for Rapier (unlike the first AABB root navigation proxy).
   const boundary=location.navMesh?.perimeter??location.boundary;
   for(let i=0;i<boundary.length;i++){
    const a=boundary[i],b=boundary[(i+1)%boundary.length];
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),yaw=-Math.atan2(dz,dx);
    const height=location.boundaryHeight??2.8,offset=(location.navMesh||location.shape==='circle')?.10:0;
    const body=this.world.createRigidBody(R.RigidBodyDesc.fixed()
     .setTranslation((a.x+b.x)/2+dz/len*offset,height/2,(a.z+b.z)/2-dx/len*offset)
     .setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)}));
    this.world.createCollider(R.ColliderDesc.cuboid(len/2,height/2,.10).setFriction(.95),body);
   }
  }else for(const w of walls){
   const body=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation((w.minX+w.maxX)/2,w.height/2,(w.minZ+w.maxZ)/2));
   this.world.createCollider(R.ColliderDesc.cuboid((w.maxX-w.minX)/2,w.height/2,(w.maxZ-w.minZ)/2),body);
  }
  // Previous-round remains have no dynamic Rapier ownership. New bodies
  // collide with their low, walkable cones; meshes keep exact old anatomy.
  for(const mound of archive?.mounds??[]){
   const body=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(mound.x,this.baseHeight(mound.x,mound.z)+mound.height/2,mound.z));
   this.world.createCollider(R.ColliderDesc.cone(mound.height/2,mound.radius).setFriction(1.1).setCollisionGroups(0x00010006),body);
  }
 }
 accept(event,reuseId){
  if(event.type==='limb-flight'||event.type==='limb-flight-ended'){
   const f=this.flights.get(event.flightId);if(!f)return;
   if(event.type==='limb-flight'){f.parts=event.flightParts;return;}
   this.flights.delete(event.flightId);
   this.accept({type:'segment-detached',fighterId:f.fighterId,tick:event.tick,detachedParts:event.flightParts,flightVelocity:event.flightVelocity},f.id);return;
  }
  if(event.type==='fighter-incapacitated'){this.incapacitated.accept(event);return;}
  if(event.type!=='segment-detached')return;
  const poses=event.detachedParts??(event.detachedPose?[event.detachedPose]:[]);
  if(!poses.length)return;
  if(event.flightId!==undefined){this.flights.set(event.flightId,{id:this.nextId++,fighterId:event.fighterId,parts:poses,settled:false});return;}
  if(poses.length>1){
   const branch=createCompound(this.R,this.world,poses,{groups:0x00020005,linearDamping:.6,angularDamping:1.25,friction:.8});
   const id=reuseId??this.nextId++,angle=(id+event.fighterId*17+event.tick*.13)*2.399963;
   const velocity=event.flightVelocity;
   branch.rb.setLinvel(velocity?{x:velocity[0]*.3,y:Math.max(0,velocity[1]*.2),z:velocity[2]*.3}:{x:Math.cos(angle)*.46,y:.20,z:Math.sin(angle)*.46},true);
   branch.rb.setAngvel({x:Math.cos(angle),y:.4,z:Math.sin(angle)},true);
   const record={...branch,id,fighterId:event.fighterId,age:0,still:0,settled:null,thrown:!!velocity};
   if(record.thrown)this.containThrow(record,compoundPose(record));
   this.branches.push(record);return;
  }
  const p=poses[0],f=boneFrame(p.a,p.b),R=this.R;
  // Quaternion rotating +Y onto the segment axis; sphere orientation is immaterial.
  const [x,y,z]=f.y,n=Math.hypot(z,1+y,x);
  const q=n>1e-8?{x:z/n,y:0,z:-x/n,w:(1+y)/n}:{x:1,y:0,z:0,w:0};
  const length=f.length>1e-8?f.length:0;
  const rb=this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...f.center).setRotation(q).setLinearDamping(.6).setAngularDamping(1.25));
  const capsule=physicalCapsule(p),colliderLength=boneFrame(capsule.a,capsule.b).length,colliderRadius=capsule.radius;
  const shape=colliderLength>1e-8?R.ColliderDesc.capsule(colliderLength/2,colliderRadius):R.ColliderDesc.ball(colliderRadius);
  this.world.createCollider(shape.setMass(clamp(.9+colliderLength*2.1,.9,2.8)).setFriction(.8).setRestitution(0).setCollisionGroups(0x00020005),rb);
  const id=this.nextId++,angle=(id+event.fighterId*17+event.tick*.13)*2.399963;
  rb.setLinvel({x:Math.cos(angle)*.46,y:.20,z:Math.sin(angle)*.46},true);
  rb.setAngvel({x:Math.cos(angle),y:.4,z:Math.sin(angle)},true);
  this.items.push({id,rb,length,colliderLength,colliderRadius,radius:p.radius,segmentId:p.id,fighterId:event.fighterId,age:0,still:0});
 }
 /** Keep thrown capsules inside the convex footprint, including above low rails.
  * Preserve the branch geometry and remove only outward linear velocity. */
 containThrow(branch,parts){
  let dx=0,dz=0;const v=branch.rb.linvel();let vx=v.x,vz=v.z;
  const capsules=parts.map(physicalCapsule);
  if(this.meshNavigation){
   const nav=this.meshNavigation,point=q=>({x:q[0],z:q[2]});
   if(capsules.every(p=>nav.clear(point(p.a),point(p.b),p.radius)))return parts;
   // For a thrown branch outside a reflex corner, a convex half-plane
   // push would move it into the wrong arm. Fit the full capsule AABB
   // into the nearest of the two authored walk rectangles instead.
   const limits=capsules.flatMap(p=>[p.a,p.b].map(q=>({x:q[0],z:q[2],r:p.radius+.012})));
   const minX=Math.min(...limits.map(p=>p.x-p.r)),maxX=Math.max(...limits.map(p=>p.x+p.r));
   const minZ=Math.min(...limits.map(p=>p.z-p.r)),maxZ=Math.max(...limits.map(p=>p.z+p.r));
   const candidates=nav.location.navMesh.walkRects.filter(r=>maxX-minX<=r.maxX-r.minX&&maxZ-minZ<=r.maxZ-r.minZ)
    .map(r=>({x:clamp(0,r.minX-minX,r.maxX-maxX),z:clamp(0,r.minZ-minZ,r.maxZ-maxZ)}))
    .sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z));
   const correction=candidates[0];
   if(!correction)throw Error('Thrown branch exceeds cross corridor width');
   const t=branch.rb.translation();
   branch.rb.setTranslation({x:t.x+correction.x,y:t.y,z:t.z+correction.z},true);
   const length=Math.hypot(correction.x,correction.z);
   if(length>1e-8){const nx=correction.x/length,nz=correction.z/length,out=Math.min(0,vx*nx+vz*nz);vx-=nx*out;vz-=nz*out;}
   branch.rb.setLinvel({x:vx,y:v.y,z:vz},true);
   return compoundPose(branch);
  }
  for(let pass=0;pass<3;pass++)for(const p of this.throwPlanes){
   let gap=Infinity;
   for(const part of capsules)for(const q of [part.a,part.b])gap=Math.min(gap,p.x*(q[0]+dx)+p.z*(q[2]+dz)-p.c-part.radius);
   if(gap>=.005)continue;
   const shift=.005-gap;dx+=p.x*shift;dz+=p.z*shift;
   const outward=p.x*vx+p.z*vz;if(outward<0){vx-=p.x*outward;vz-=p.z*outward;}
  }
  if(Math.hypot(dx,dz)>1e-8){const t=branch.rb.translation();branch.rb.setTranslation({x:t.x+dx,y:t.y,z:t.z+dz},true);branch.rb.setLinvel({x:vx,y:v.y,z:vz},true);return compoundPose(branch);}
  return parts;
 }
 step(dt){
  if(dt!==1/60)throw new RangeError('Debris requires fixed 60 Hz');
  this.world.step();
  this.incapacitated.settle(this.terrainState().field);
  for(const b of this.branches){
   if(b.settled)continue;
   const raw=compoundPose(b),parts=b.thrown?this.containThrow(b,raw):raw,v=b.rb.linvel(),w=b.rb.angvel();
   const near=parts.map(physicalCapsule).some(p=>[p.a,p.b].some(q=>q[1]-p.radius<=this.baseHeight(q[0],q[2])+this.terrainState().field.height(q[0],q[2])+.06));
   const speed=Math.hypot(v.x,v.y,v.z)+Math.hypot(w.x,w.y,w.z)*.4;
   b.age++;b.still=near&&(b.rb.isSleeping()||speed<.16)?b.still+1:0;
   if(b.still<60&&!remainsDeadline(b.age))continue;
   b.settled=parts;this.world.removeRigidBody(b.rb);b.rb=null;
   for(const [i,m] of bodyTerrain(parts,this.baseHeight).entries()){
    const R=this.R,rb=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(m.x,this.baseHeight(m.x,m.z)+m.height/2,m.z));
    this.world.createCollider(R.ColliderDesc.cone(m.height/2,m.radius).setFriction(1.1).setCollisionGroups(0x00010006),rb);
    this.mounds.push({id:'branch:'+b.id+':'+i,source:'branch',...m});
   }
  }
  for(let i=this.items.length-1;i>=0;i--){
   const d=this.items[i],t=d.rb.translation(),q=d.rb.rotation(),v=d.rb.linvel(),w=d.rb.angvel();
   const speed=Math.hypot(v.x,v.y,v.z)+Math.hypot(w.x,w.y,w.z)*.12;
   const bottom=t.y-(capsuleVerticalHalfExtent(d.colliderLength,d.colliderRadius,q));
   const nearGround=bottom<=this.baseHeight(t.x,t.z)+this.terrainState().field.height(t.x,t.z)+.045;
   d.age++;d.still=(speed<.20&&(nearGround||d.rb.isSleeping()))?d.still+1:0;
   if(d.still>=60||remainsDeadline(d.age)){
    const m=moundDimensions(t.x,t.z,d.colliderLength,d.colliderRadius,t.y-this.baseHeight(t.x,t.z),q),R=this.R;
    // Keep the exact visible segment pose independently of its collider.
    this.settledSingles.push({id:d.id,length:d.length,radius:d.radius,segmentId:d.segmentId,fighterId:d.fighterId,settled:true,position:{...t},rotation:{...q}});
    this.world.removeRigidBody(d.rb);
    const rb=this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(m.x,this.baseHeight(m.x,m.z)+m.height/2,m.z));
    this.world.createCollider(R.ColliderDesc.cone(m.height/2,m.radius).setFriction(1.1).setCollisionGroups(0x00010006),rb);
    this.mounds.push({id:d.id,source:'segment',...m});this.items.splice(i,1);
   }
  }
 }
 bodySnapshot(){return this.incapacitated.snapshot();}
 bodyCounts(){return this.incapacitated.counts();}
 settledSingleCount(){return this.settledSingles.length;}
 branchCounts(){
  let segments=0;
  for(const b of this.branches)segments+=b.settled?.length??b.parts.length;
  for(const b of this.flights.values())segments+=b.parts.length;
  return {count:this.branches.length+this.flights.size,segments};
 }
 terrainState(){
  const bodies=this.incapacitated.terrainMounds;
  const count=this.mounds.length+bodies.length;
  if(this.terrainCache?.count!==count){
   const mounds=[...(this.archiveFloor?.mounds??[]),...this.mounds,...bodies];
   this.terrainCache={count,mounds,field:new TerrainMounds(mounds)};
  }
  return this.terrainCache;
 }
 moundSnapshot(){return this.terrainState().mounds.map(m=>({...m}));}
 syncBodies(core){this.incapacitated.sync(core);}
 bodyPoolSnapshot(){return this.incapacitated.poolSnapshot();}
 archivedOilSnapshot(){return this.archiveFloor?.oilMarks.map(o=>({...o,point:[...o.point]}))??[];}
 isFloorSettled(){
  return !this.flights.size&&!this.items.length&&!this.branches.some(b=>!b.settled)&&!this.bodySnapshot().some(b=>!b.settled);
 }
 /** Never flatten a falling ragdoll into saved scenery. Fully settled visual
  * geometry and hidden cone colliders are serialized independently. */
 exportSettledFloor(arenaId,oilMarks=[],portraits=new Map(),identities=new Map()){
  const bodies=this.bodySnapshot();
  if(this.flights.size||this.items.length||this.branches.some(b=>!b.settled)||bodies.some(b=>!b.settled))
   throw new Error('Cannot archive an arena while physics bodies are falling');
  const remains=bodies.flatMap(b=>b.parts.map(p=>{
   const frame=boneFrame(p.a,p.b);
   const rotation=capsuleOrientation(frame.y);
   return {fighterId:b.fighterId,segmentId:p.id,settled:true,length:frame.length,radius:p.radius,
    position:{x:frame.center[0],y:frame.center[1],z:frame.center[2]},rotation};
  }));
  const visuals=[...this.snapshot(),...remains].map(part=>{
   if(String(part.id).startsWith('floor:'))return part;
   const portrait=part.segmentId==='head'?portraits.get(part.fighterId):undefined;
   const unitType=identities.get(part.fighterId)?.unitType;
   return {...part,...(portrait?{portrait}:{}),...(unitType?{unitType}:{})};
  });
  return createFloorHistory(arenaId,this.moundSnapshot(),visuals,
   [...this.archivedOilSnapshot(),...oilMarks,...this.bodyPoolSnapshot()]);
 }
 branchSnapshot(){return [...this.branches.map(b=>({id:b.id,fighterId:b.fighterId,settled:!!b.settled,parts:(b.settled??compoundPose(b)).map(p=>({...p,a:[...p.a],b:[...p.b]}))})),...[...this.flights.values()].map(b=>({...b,parts:b.parts.map(p=>({...p,a:[...p.a],b:[...p.b]}))}))];}
 roundSnapshot(retired){
  const singles=this.items.map(d=>({id:d.id,length:d.length,radius:d.radius,segmentId:d.segmentId,fighterId:d.fighterId,settled:false,position:{...d.rb.translation()},rotation:{...d.rb.rotation()}}));
  for(const d of this.settledSingles)if(!retired?.has(d.id))singles.push({...d,position:{...d.position},rotation:{...d.rotation}});
  const visualParts=(id,fighterId,settled,parts)=>{
   for(const p of parts){
    const key='branch:'+id+':'+p.id;
    if(retired?.has(key))continue;
    const f=boneFrame(p.a,p.b);
    singles.push({id:key,branchId:id,segmentId:p.id,settled,length:f.length,radius:p.radius,fighterId,position:{x:f.center[0],y:f.center[1],z:f.center[2]},rotation:capsuleOrientation(f.y)});
   }
  };
  for(const b of this.branches)visualParts(b.id,b.fighterId,!!b.settled,b.settled??compoundPose(b));
  for(const b of this.flights.values())visualParts(b.id,b.fighterId,false,b.parts);
  return singles;
 }
 snapshot(){
  const archived=this.archiveFloor?.visuals.map(d=>({...d,position:{...d.position},rotation:{...d.rotation}}))??[];
  return archived.concat(this.roundSnapshot());
 }
 dispose(){this.world?.free();this.world=null;this.items=[];this.settledSingles=[];this.branches=[];this.flights.clear();this.mounds=[];this.incapacitated=null;this.archiveFloor=null;this.grades=[];this.baseHeight=()=>0;}
}
