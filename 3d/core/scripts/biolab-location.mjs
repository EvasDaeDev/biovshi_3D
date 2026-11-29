import {Box3,Matrix4,Quaternion,Vector3} from 'three';
import {createSquareLocation} from '../dist/arena/square.js';

export const BIOLAB_FILE='biolab_square_9m_v3.glb';
const fail=message=>{throw new RangeError('Biolab GLB: '+message);};
const near=(a,b,tolerance=.025)=>Number.isFinite(a)&&Math.abs(a-b)<=tolerance;

// Validate the active scene and actual world-space positions; never infer
// gameplay dimensions from Blender scene extras (they may be stale).
export function inspectBiolab(bytes){
 if(bytes.length<28||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||
    bytes.readUInt32LE(8)!==bytes.length||bytes.toString('ascii',16,20)!=='JSON')fail('invalid header');
 const size=bytes.readUInt32LE(12),end=20+size;
 if(size%4||end+8>bytes.length||bytes.toString('ascii',end+4,end+8)!=='BIN\0'||
    end+8+bytes.readUInt32LE(end)!==bytes.length)fail('invalid chunks');
 const doc=JSON.parse(bytes.toString('utf8',20,end)),bin=bytes.subarray(end+8);
 const active=doc.scenes?.[doc.scene??0];
 if(!active?.nodes?.length||doc.buffers?.length!==1||doc.buffers[0].uri)fail('expected active scene and embedded buffer');
 const nodes=new Map();
 function visit(id,parent,ancestors){
  if(ancestors.includes(id))fail('cyclic nodes');
  const n=doc.nodes?.[id];if(!n)fail('missing node');
  const matrix=parent.clone().multiply(n.matrix?new Matrix4().fromArray(n.matrix):
   new Matrix4().compose(new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),new Vector3(...(n.scale??[1,1,1]))));
  if(!matrix.elements.every(Number.isFinite)||matrix.determinant()<=0)fail('invalid transform '+n.name);
  if(n.mesh!==undefined){
   if(nodes.has(n.name))fail('duplicate mesh node '+n.name);
   nodes.set(n.name,{mesh:doc.meshes?.[n.mesh],matrix});
  }
  for(const child of n.children??[])visit(child,matrix,[...ancestors,id]);
 }
 for(const id of active.nodes)visit(id,new Matrix4(),[]);
 function bounds(name){
  const node=nodes.get(name);if(!node?.mesh?.primitives?.length)fail('missing '+name);
  const box=new Box3(),v=new Vector3();
  for(const p of node.mesh.primitives){
   const a=doc.accessors?.[p.attributes?.POSITION],bv=doc.bufferViews?.[a?.bufferView];
   if(!a||!bv||a.componentType!==5126||a.type!=='VEC3'||a.sparse||bv.buffer!==0||!Number.isInteger(a.count)||a.count<1)fail('invalid POSITION '+name);
   const stride=bv.byteStride??12,base=(bv.byteOffset??0)+(a.byteOffset??0),limit=base+(a.count-1)*stride+12;
   if(base<0||stride<12||limit>bin.length||limit>(bv.byteOffset??0)+bv.byteLength)fail('position range '+name);
   for(let i=0;i<a.count;i++){
    const o=base+i*stride;v.set(bin.readFloatLE(o),bin.readFloatLE(o+4),bin.readFloatLE(o+8)).applyMatrix4(node.matrix);
    if(![v.x,v.y,v.z].every(Number.isFinite))fail('nonfinite position '+name);
    box.expandByPoint(v);
   }
  }
  return box;
 }
 const floor=bounds('arena_floor'),column=bounds('central_column'),wall=bounds('arena_wall'),rail=bounds('perimeter_rail');
 if(!near(floor.min.x,-4.5,.04)||!near(floor.max.x,4.5,.04)||!near(floor.min.z,-4.5,.04)||!near(floor.max.z,4.5,.04)||!near(floor.max.y,0))fail('floor must be centered 9 x 9 m at Y=0');
 if(!near(column.min.x,-.25)||!near(column.max.x,.25)||!near(column.min.z,-.25)||!near(column.max.z,.25)||!near(column.min.y,0)||!near(column.max.y,3.8,.08))fail('column must be centered, diameter .5 m, full room height');
 if(wall.min.x>-4.5||wall.max.x<4.5||wall.min.z>-4.5||wall.max.z<4.5||wall.max.y<3.1)fail('room walls must enclose arena');
 if(rail.min.x>-4.48||rail.max.x<4.48||rail.min.z>-4.48||rail.max.z<4.48)fail('rail must surround combat floor');
 for(let i=1;i<=4;i++)for(const part of ['housing','lens'])bounds('camera_0'+i+'_'+part);
 // Count visible primitives, not inactive default Blender scenes or nav helper.
 let triangles=0;const images=new Set();
 for(const [name,{mesh}] of nodes){
  if(name==='nav_mesh')continue;
  if(!mesh?.primitives?.length)fail('empty '+name);
  for(const p of mesh.primitives){
   if((p.mode??4)!==4||p.extensions?.KHR_draco_mesh_compression)fail('unsupported primitive '+name);
   const count=doc.accessors?.[p.indices??p.attributes?.POSITION]?.count;
   if(!Number.isInteger(count)||count<=0||count%3)fail('invalid triangle count');
   triangles+=count/3;
   const texture=doc.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture;
   if(texture){
    if(p.attributes?.['TEXCOORD_'+(texture.texCoord??0)]===undefined)fail('missing texture UV '+name);
    const image=doc.textures?.[texture.index]?.source;
    if(image===undefined||doc.images?.[image]?.bufferView===undefined||doc.images[image].uri)fail('expected embedded base color image');
    images.add(image);
   }
  }
 }
 if(!images.size)fail('missing raster base colors');
 return {triangles,textures:images.size,railHeight:rail.max.y,columnHeight:column.max.y,hasNavMesh:nodes.has('nav_mesh')};
}

export function readBiolabLocation(bytes){
 const model=inspectBiolab(bytes),square=createSquareLocation();
 // The authored layout is the existing square + column contract. Keep its
 // tested planar guards and convex column, not arbitrary decorative meshes.
 const height=Math.round(model.columnHeight*1000)/1000;
 return {...square,id:'biolab',name:'Биолаборатория · 9 × 9 м',
  floorRevision:'9m-column50-v1',objects:square.objects.map(o=>({...o,height})),
  walls:square.walls.map(w=>({...w,height}))};
}
