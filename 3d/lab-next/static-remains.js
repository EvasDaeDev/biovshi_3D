// Settled anatomy uses the same geometry, materials and shadow flags as the
// moving mesh. Each small spatial batch can be culled by cameras and lights.
const CELL_SIZE=6;
export class StaticRemains {
 constructor(THREE,scene){
  this.THREE=THREE;this.scene=scene;this.groups=new Map();this.dirty=new Set();this.count=0;
 }
 add(group){
  group.updateMatrixWorld(true);
  const cell=Math.floor(group.position.x/CELL_SIZE)+':'+Math.floor(group.position.z/CELL_SIZE);
  for(const mesh of group.children){
   const material=mesh.material;
   const portrait=mesh.name==='portrait';
   const key=[cell,mesh.geometry.uuid,portrait?material.uuid:'body',mesh.castShadow,mesh.receiveShadow].join(':');
   let batch=this.groups.get(key);
   if(!batch){
    const shared=material.clone();
    if(!portrait)shared.color.set(0xffffff);
    batch={geometry:mesh.geometry,material:shared,castShadow:mesh.castShadow,receiveShadow:mesh.receiveShadow,instances:[],mesh:null};
    this.groups.set(key,batch);
   }
   batch.instances.push({matrix:mesh.matrixWorld.clone(),color:portrait?null:material.color.clone()});
   this.dirty.add(batch);
  }
  this.count++;
 }
 flush(){
  for(const batch of this.dirty){
   if(!batch.mesh||batch.mesh.instanceMatrix.count<batch.instances.length){
    if(batch.mesh){this.scene.remove(batch.mesh);batch.mesh.dispose();}
    const capacity=Math.max(2,batch.instances.length*2);
    batch.mesh=new this.THREE.InstancedMesh(batch.geometry,batch.material,capacity);
    batch.mesh.castShadow=batch.castShadow;batch.mesh.receiveShadow=batch.receiveShadow;
    batch.mesh.matrixAutoUpdate=false;
    this.scene.add(batch.mesh);
   }
   const mesh=batch.mesh;
   mesh.count=batch.instances.length;
   batch.instances.forEach(({matrix,color},i)=>{
    mesh.setMatrixAt(i,matrix);
    if(color)mesh.setColorAt(i,color);
   });
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   mesh.computeBoundingSphere();
   mesh.instanceMatrix.needsUpdate=true;
  }
  this.dirty.clear();
 }
 reset(){
  for(const {mesh,material} of this.groups.values()){
   if(mesh){this.scene.remove(mesh);mesh.dispose();}
   material.dispose();
  }
  this.groups.clear();this.dirty.clear();this.count=0;
 }
}
