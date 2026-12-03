import * as T from 'three';
import {GLTFLoader} from './vendor/loaders/GLTFLoader.js';
import {preparePatientModel} from './patient-model.js';
import {anatomicalBoneFrame,boneFrame} from '../core/dist/rig/bone-frame.js';
const directory=new URL('./models/patients/',import.meta.url),cache=new Map();
const loader=new GLTFLoader();
/** Use the product's rigid GLB templates, not a second model format.
 * Mesh keys belong to the editable resource; physics IDs stay unique. */
export async function loadP4AnatomyModel(unit,file){
 const keys=unit.anatomy.segments.map(p=>unit.document.meshKeys?.[p.id]??p.id);
 const cacheKey=unit.document.model+':'+[...new Set(keys)].sort().join(',');
 if(!file&&!cache.has(cacheKey))cache.set(cacheKey,loader.loadAsync(new URL(unit.document.model,directory).href).then(g=>preparePatientModel(g.scene,keys)).catch(e=>{cache.delete(cacheKey);throw e;}));
 const model=file?preparePatientModel((await loader.parseAsync(await file.arrayBuffer(),'')).scene,keys):await cache.get(cacheKey);
 const missing=unit.anatomy.segments.filter(p=>!model.has(unit.document.meshKeys?.[p.id]??p.id)).map(p=>p.id);
 const report={nodes:new Map(unit.anatomy.segments.filter(p=>!missing.includes(p.id)).map(p=>[p.id,true])),missing,extra:[],duplicates:[],invalid:[]};
 if(missing.length)return {report,model:null};
 return {report,model:{
  create(p,forward,highlight=false,parts=[],visualDimensions){
   const f=anatomicalBoneFrame(p,parts,0);
   let frame=f;
   if(f.length<1e-8){
    const parent=parts.find(v=>v.id===unit.transforms.get(p.id)?.parent);
    if(p.id.endsWith('.hand')&&parent)frame={...anatomicalBoneFrame(parent,parts,0),center:f.center};
    else if(p.orientation)frame={...boneFrame([0,0,0],p.orientation.up,p.orientation.forward),center:f.center};
   }
   const palette={color:new T.Color(highlight?0xb5eda0:0xb1c6bd)};
   const group=model.create(p.id,visualDimensions?.radius??p.radius,visualDimensions?.length??f.length,palette,undefined,unit.document.meshKeys?.[p.id]??p.id);
   group.matrix.makeBasis(new T.Vector3(...frame.x),new T.Vector3(...frame.y),new T.Vector3(...frame.z)).setPosition(new T.Vector3(...f.center));
   group.matrixAutoUpdate=false;group.matrixWorldNeedsUpdate=true;
   group.traverse(mesh=>{if(mesh.isMesh)mesh.userData.segmentId=p.id;});
   return group;
  },
  dispose(){/* Geometry templates are shared by the page; instance materials are disposed by redraw. */}
 }};
}
