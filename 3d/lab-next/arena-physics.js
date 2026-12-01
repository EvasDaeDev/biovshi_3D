/** Shared P4 static collision geometry. Native location polygons and the
 * cleaned navigation floor are authoritative; render GLB meshes are never
 * traversed. Called once per physics world, not once per fighter. */
export function addArenaPhysics(R,world,walls=[],location=null,grades=[]){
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
   const body=world.createRigidBody(R.RigidBodyDesc.fixed());
   world.createCollider(R.ColliderDesc.trimesh(vertices,new Uint32Array(indices)).setFriction(.95),body);
  }else{
  const floor=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0,-.19,0));
  world.createCollider(R.ColliderDesc.cuboid(7,.19,7).setFriction(.95),floor);
  for(const [x,z,w,d] of [[7,0,.15,7],[-7,0,.15,7],[0,7,7,.15],[0,-7,7,.15]]){
   const wall=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x,2.1,z));
   world.createCollider(R.ColliderDesc.cuboid(w,2.1,d),wall);
  }
  }
  // The exact inclined top triangles become closed, static Rapier prisms.
  // Floor/render/IK share the same triangle vertices; no fake height map.
  for(const tri of grades){
   const vertices=new Float32Array(18);
   tri.forEach((p,i)=>{vertices.set(p,i*3);vertices.set([p[0],-.06,p[2]],9+i*3);});
   const shape=R.ColliderDesc.convexHull(vertices);
   if(!shape)throw Error('Invalid P4 walkable surface hull');
   const body=world.createRigidBody(R.RigidBodyDesc.fixed());
   world.createCollider(shape.setFriction(1.1),body);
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
    const body=world.createRigidBody(R.RigidBodyDesc.fixed());
    world.createCollider(shape.setFriction(.95),body);
   }
   // The local 2D boundary is a closed, convex polygon. Preserve diagonal
   // cuts exactly for Rapier (unlike the first AABB root navigation proxy).
   const boundary=location.navMesh?.perimeter??location.boundary;
   for(let i=0;i<boundary.length;i++){
    const a=boundary[i],b=boundary[(i+1)%boundary.length];
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),yaw=-Math.atan2(dz,dx);
    const height=location.boundaryHeight??2.8,offset=(location.navMesh||location.shape==='circle')?.10:0;
    const body=world.createRigidBody(R.RigidBodyDesc.fixed()
     .setTranslation((a.x+b.x)/2+dz/len*offset,height/2,(a.z+b.z)/2-dx/len*offset)
     .setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)}));
    world.createCollider(R.ColliderDesc.cuboid(len/2,height/2,.10).setFriction(.95),body);
   }
  }else for(const w of walls){
   const body=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation((w.minX+w.maxX)/2,w.height/2,(w.minZ+w.maxZ)/2));
   world.createCollider(R.ColliderDesc.cuboid((w.maxX-w.minX)/2,w.height/2,(w.maxZ-w.minZ)/2),body);
  }
}
/** Same low walkable cone and collision groups used by P4 remains. */
export function addRemainsCone(R,world,mound,baseHeight=()=>0){
 const body=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(mound.x,baseHeight(mound.x,mound.z)+mound.height/2,mound.z));
 world.createCollider(R.ColliderDesc.cone(mound.height/2,mound.radius).setFriction(1.1).setCollisionGroups(0x00010006),body);
 return body;
}
