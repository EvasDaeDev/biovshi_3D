import {Group,Mesh,Matrix4,Vector3} from 'three';
import {GLTFLoader} from './vendor/loaders/GLTFLoader.js';
import {LAB_SEGMENTS} from '../core/dist/rig/anatomy.js';
import {boneFrame} from '../core/dist/rig/bone-frame.js';
import {UNIT_MODELS,isUnitType} from '../core/dist/session/unit-visual.js';

const directory=new URL('./models/patients/',import.meta.url);
const ids=new Set(LAB_SEGMENTS.map(p=>p.id));
const gltfPortraits=new WeakMap();
function gltfPortrait(portrait){
 let material=gltfPortraits.get(portrait);
 if(!material){
  material=portrait.clone();
  material.map=portrait.map.clone();
  // External images use TextureLoader defaults; authored GLB UVs expect
  // glTF's top-left texture origin. Keep the procedural face's map intact.
  material.map.flipY=false;
  material.map.needsUpdate=true;
  gltfPortraits.set(portrait,material);
 }
 return material;
}
// Blender Z-up/-Y-front exports glTF Y-up/+Z-front. The game faces -Z
// with the same L/R identifiers: reflect Z and reverse triangle winding.
const mirror=new Matrix4().makeScale(1,1,-1);
const point=v=>new Vector3(v[0],v[2],v[1]);
const validPoint=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
function bake(mesh,transform){
 const geometry=mesh.geometry.clone();
 geometry.applyMatrix4(transform.clone().multiply(mirror).multiply(mesh.matrixWorld));
 const count=geometry.getAttribute('position').count;
 if(!geometry.index)geometry.setIndex(Array.from({length:count},(_,i)=>i));
 const index=geometry.index;
 if(index.count%3)throw new Error('Expected triangles');
 for(let i=0;i<index.count;i+=3){
  const b=index.getX(i+1);index.setX(i+1,index.getX(i+2));index.setX(i+2,b);
 }
 index.needsUpdate=true;
 const tangent=geometry.getAttribute('tangent');
 if(tangent)for(let i=0;i<tangent.count;i++)tangent.setW(i,-tangent.getW(i));
 geometry.computeBoundingBox();geometry.computeBoundingSphere();
 return geometry;
}
export function preparePatientModel(root,meshKeys=[]){
 const requested=new Set(meshKeys);
 root.updateMatrixWorld(true);
 const nodes=new Map();
 let face;
 root.traverse(node=>{
  const id=node.userData.segment_id;
  if(typeof id==='string'&&(ids.has(id)||requested.has(id)||/^abdomen\.ext\.[A-Za-z0-9_-]+$/.test(id)||/^[LR]\.(arm|leg)\.[A-Za-z0-9_-]+\.(upperArm|lowerArm|hand|upperLeg|lowerLeg|foot)$/.test(id))){
   if(nodes.has(id))throw new Error('Duplicate segment '+id);
   nodes.set(id,node);
  }
  if(node.name==='face'){
   if(face)throw new Error('Duplicate face');
   face=node;
  }
 });
 if([...ids].some(id=>!nodes.has(id))||!face)throw new Error('Expected all 17 segment_id nodes and face');
 const refs=new Map();
 for(const [id,node] of nodes){
  const {bone_a_blender:a,bone_b_blender:b,bone_length_m:length,radius_m:radius}=node.userData;
  if(!validPoint(a)||!validPoint(b)||!Number.isFinite(length)||length<0||!Number.isFinite(radius)||radius<=0)throw new Error('Missing bind metadata: '+id);
  const pa=point(a),pb=point(b);
  if(Math.abs(pa.distanceTo(pb)-length)>.001)throw new Error('Invalid bind length: '+id);
  refs.set(id,{a:pa,b:pb,length,radius});
 }
 const entries=new Map();
 for(const [id,node] of nodes){
  const {a,b,length,radius}=refs.get(id);
  const midpoint=a.clone().lerp(b,.5);
  // Authored origin is a joint, except the pelvis uses its midpoint,
  // chest the abdomen tip, and head the neck tip. Honor edited origins.
  const pivot=id==='pelvis'?midpoint:id==='chest'?refs.get('abdomen').b:id==='head'?refs.get('neck').b:a;
  const center=node.getWorldPosition(new Vector3()).applyMatrix4(mirror).add(midpoint.clone().sub(pivot));
  const arm=id.endsWith('.hand')?refs.get(id.replace('.hand','.lowerArm')):null;
  const axis=arm?arm.b.clone().sub(arm.a):b.clone().sub(a);
  if(axis.lengthSq()<1e-10)axis.set(0,1,0);
  // Torso vertical frames in anatomicalBoneFrame use +Z; the other
  // bind frames use -Z. A horizontal T-pose arm uses the hanging-arm
  // roll convention so it faces forward in normal locomotion.
  const front=id==='abdomen'||id.startsWith('abdomen.ext.')||id==='neck'?[0,0,1]:[0,0,-1];
  const f=boneFrame([0,0,0],axis.toArray(),front);
  const bindFrame=new Matrix4().makeBasis(new Vector3(...f.x),new Vector3(...f.y),new Vector3(...f.z)).setPosition(center);
  const transform=bindFrame.clone().invert();
  const templates=[];
  const add=(parent,isFace)=>parent.traverse(mesh=>{
   if(!mesh.isMesh||(!isFace&&mesh===face))return;
   if(Array.isArray(mesh.material))throw new Error('Unsupported grouped material: '+id);
   if(isFace&&!mesh.geometry.getAttribute('uv'))throw new Error('Face requires UVs');
   templates.push({geometry:bake(mesh,transform),material:mesh.material,isFace});
  });
  add(node,false);
  if(!templates.length)throw new Error('No geometry: '+id);
  if(id==='head'){
   const before=templates.length;add(face,true);
   if(templates.length!==before+1)throw new Error('Expected one face primitive');
  }
  entries.set(id,{templates,length,radius,bindFrame});
 }
 return {
  has(id){return entries.has(id);},
  create(id,radius,length,palette,portrait,meshKey=id){
   const entry=entries.get(meshKey);
   if(!entry)throw new Error('Unknown segment '+id);
   const group=new Group(),bodyMaterials=[];
   const radial=radius/entry.radius,axial=entry.length>0?length/entry.length:radial;
   for(const t of entry.templates){
    if(t.isFace&&!portrait)continue;
    const material=t.isFace?gltfPortrait(portrait):t.material.clone();
    if(!t.isFace){
     // Preserve authored shading/materials and existing fighter distinction.
     material.color.multiply(palette.color);
     bodyMaterials.push({material,base:material.color.clone(),hsl:material.color.getHSL({})});
    }
    const mesh=new Mesh(t.geometry,material);
    mesh.name=t.isFace?'portrait':'segment';
    mesh.userData.segment=id;
    mesh.scale.set(radial,axial,radial);
    group.add(mesh);
   }
   group.userData.bodyMaterials=bodyMaterials;
   return group;
  },
  createReference(palette,portrait){
   const reference=new Group();
   for(const [id,{radius,length,bindFrame}] of entries){
    const segment=this.create(id,radius,length,palette,portrait);
    segment.matrix.copy(bindFrame);
    segment.matrixAutoUpdate=false;
    reference.add(segment);
   }
   return reference;
  }
 };
}
async function readCatalog(){
 const response=await fetch(new URL('catalog.json',directory));
 if(!response.ok)throw Error('Patient model catalog unavailable');
 return response.json();
}
async function loadFile(file,meshKeys=[]){
 const gltf=await new GLTFLoader().loadAsync(new URL(file,directory).href);
 return preparePatientModel(gltf.scene,meshKeys);
}
// Load precisely the selected unit, never silently substitute the patient.
export async function loadEditorUnitModel(unit){
 try{return await loadFile(unit.document.model,Object.values(unit.document.meshKeys??{}));}
 catch(error){console.warn('Selected editor GLB unavailable; using primitive visuals.',error);return null;}
}
// Keep the editor's existing reference model and fallback intact.
export async function loadPatientModel(){
 try{
  const {active}=await readCatalog();
  if(!active)return null;
  if(active!=='dummy02.glb')throw Error('Unknown active model');
  return await loadFile(active);
 }catch(error){console.warn('Patient model unavailable; using primitive visuals.',error);return null;}
}
/** Identical placeholder bytes share one prepared geometry/material template.
 * Future distinct GLBs are loaded once per release page, not per fighter. */
export async function loadUnitModels(meshKeys=[]){
 const models=new Map();
 let fallback=null;
 try{
  const catalog=await readCatalog(),cache=new Map();
  function load(file){
   const key=catalog.hashes?.[file]??file;
   if(!cache.has(key))cache.set(key,loadFile(file,meshKeys).catch(error=>{console.warn('Unit model unavailable: '+file,error);return null;}));
   return cache.get(key);
  }
  if(catalog.active==='dummy02.glb')fallback=await load(catalog.active);
  await Promise.all(Object.entries(UNIT_MODELS).map(async([type,file])=>{
   if(catalog.units?.[type]===file)models.set(type,await load(file));
  }));
 }catch(error){console.warn('Unit model catalog unavailable',error);}
 return {get(type){return (isUnitType(type)?models.get(type):null)??fallback;},fallback,
  count:new Set([fallback,...models.values()].filter(Boolean)).size};
}
export function disposePatientVisual(group){
 const materials=group.userData.bodyMaterials;
 if(materials)for(const {material} of materials)material.dispose();
 else group.children[0]?.material.dispose();
}
export function paintModel(group,tint,pulse,saturation,red){
 const materials=group.userData.bodyMaterials;
 if(!materials)return false;
 const mix=Math.max(pulse,tint.critical?0:tint.strength);
 for(const {material,base,hsl} of materials){
  if(saturation===1)material.color.copy(base);
  else material.color.setHSL(hsl.h,hsl.s*saturation,hsl.l);
  material.emissive?.setRGB(tint.critical?tint.strength:0,0,0);
  if(mix)material.color.lerp(red,mix);
 }
 return true;
}
