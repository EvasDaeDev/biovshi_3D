import * as T from 'three';
import {GLTFLoader} from './vendor/loaders/GLTFLoader.js';
import {boneFrame} from '../core/dist/rig/bone-frame.js';
import {inspectUnitModel} from './unit-model-contract.js';
const directory=new URL('./models/patients/',import.meta.url),mirror=new T.Matrix4().makeScale(1,1,-1);
const point=v=>[v[0],v[2],v[1]];
const matrix=f=>new T.Matrix4().makeBasis(new T.Vector3(...f.x),new T.Vector3(...f.y),new T.Vector3(...f.z)).setPosition(new T.Vector3(...f.center));
const cache=new Map();
async function load(file){
 if(!cache.has(file))cache.set(file,new GLTFLoader().loadAsync(new URL(file,directory).href).then(g=>g.scene).catch(e=>{cache.delete(file);throw e;}));
 return cache.get(file);
}
export function prepareRigidUnitModel(root,unit){
 root.updateMatrixWorld(true);
 const report=inspectUnitModel(root,unit.anatomy.segments.map(p=>p.id));
 if(!report.compatible)return {report,model:null};
 const templates=new Map();
 try{
  for(const [id,node] of report.nodes){
   const data=node.userData,a=point(data.bone_a_blender),b=point(data.bone_b_blender),f=boneFrame(a,b),inv=matrix(f).invert(),parts=[];
   templates.set(id,{length:data.bone_length_m,radius:data.radius_m,parts});
   node.traverse(mesh=>{
    if(!mesh.isMesh)return;
    // A nested segment owns its own geometry; do not duplicate it.
    for(let n=mesh;n!==node;n=n.parent)if(n.userData?.segment_id)return;
    if(mesh.isSkinnedMesh||Array.isArray(mesh.material))throw Error('Unsupported rigid mesh: '+id);
    const geometry=mesh.geometry.clone();
    geometry.applyMatrix4(inv.clone().multiply(mirror).multiply(mesh.matrixWorld));
    const count=geometry.getAttribute('position').count;
    if(!geometry.index)geometry.setIndex(Array.from({length:count},(_,i)=>i));
    const index=geometry.index;
    if(index.count%3){geometry.dispose();throw Error('Expected triangles: '+id);}
    for(let i=0;i<index.count;i+=3){const v=index.getX(i+1);index.setX(i+1,index.getX(i+2));index.setX(i+2,v);}
    index.needsUpdate=true;
    const tangent=geometry.getAttribute('tangent');if(tangent)for(let i=0;i<tangent.count;i++)tangent.setW(i,-tangent.getW(i));
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    parts.push({geometry,material:mesh.material});
   });
   if(!parts.length)throw Error('Missing rigid mesh: '+id);
  }
  return {report,model:{
   create(p,forward,highlight=false,parts=[],visualDimensions){
    const t=templates.get(p.id),group=new T.Group();
    for(const entry of t.parts){const material=entry.material.clone();if(highlight)material.color?.lerp(new T.Color(0xd25348),.6);const mesh=new T.Mesh(entry.geometry,material);mesh.userData.segmentId=p.id;group.add(mesh);}
    this.update(group,p,forward);return group;
   },
   update(group,p,forward){
    const t=templates.get(p.id),length=Math.hypot(...p.a.map((v,i)=>v-p.b[i])),center=p.a.map((v,i)=>(v+p.b[i])*.5),f=p.orientation?{...boneFrame([0,0,0],p.orientation.up,p.orientation.forward),center}:boneFrame(p.a,p.b,forward);
    const radial=(visualDimensions?.radius??p.radius)/t.radius,axial=t.length>1e-8?(visualDimensions?.length??length)/t.length:radial;
    group.matrix.copy(matrix(f));group.matrixAutoUpdate=false;group.matrixWorldNeedsUpdate=true;
    for(const mesh of group.children)mesh.scale.set(radial,axial,radial);
   },
   dispose(){for(const t of templates.values())for(const p of t.parts)p.geometry.dispose();}
  }};
 }catch(e){for(const t of templates.values())for(const p of t.parts)p.geometry.dispose();throw e;}
}
export async function loadRigidUnitModel(unit,file){
 const root=file?await new GLTFLoader().parseAsync(await file.arrayBuffer(),'').then(g=>g.scene):await load(unit.document.model);
 return prepareRigidUnitModel(root,unit);
}
