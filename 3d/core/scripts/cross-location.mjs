import {Matrix4,Quaternion,Vector3} from 'three';
import {createHash} from 'node:crypto';
import {PolygonNavigation} from '../dist/arena/polygon-navigation.js';

// Read only the authored collision and camera meshes. No browser, image
// decoder or renderer is needed. Reject unsupported glTF layouts explicitly.
export const CROSS_FILE='eccepry_crossed_loc.glb';
const EPS=1e-5, q=n=>Math.round(n*1e6)/1e6;
const fail=message=>{throw new RangeError('Cross nav_mesh: '+message);};
const near=(a,b)=>Math.abs(a-b)<EPS;
const key=p=>p.join(',');
const area=p=>p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a.x*b.z-b.x*a.z;},0)/2;
const rect=(minX,maxX,minZ,maxZ)=>({minX,maxX,minZ,maxZ});
const polygon=r=>[{x:r.minX,z:r.minZ},{x:r.maxX,z:r.minZ},{x:r.maxX,z:r.maxZ},{x:r.minX,z:r.maxZ}];
function unpack(bytes){
 if(bytes.length<28||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)fail('invalid GLB');
 const size=bytes.readUInt32LE(12);
 if(bytes.toString('ascii',16,20)!=='JSON'||20+size+8>bytes.length)fail('missing JSON');
 const doc=JSON.parse(bytes.toString('utf8',20,20+size)),start=20+size;
 if(bytes.toString('ascii',start+4,start+8)!=='BIN\0'||start+8+bytes.readUInt32LE(start)!==bytes.length||doc.buffers?.length!==1||doc.buffers[0].uri)fail('expected one embedded BIN');
 return {doc,bin:bytes.subarray(start+8)};
}
function readAccessor(doc,bin,id,position){
 const a=doc.accessors?.[id],v=doc.bufferViews?.[a?.bufferView];
 if(!a||!v||v.buffer!==0||a.sparse||a.normalized||!Number.isInteger(a.count)||a.count<1)fail('unsupported accessor');
 const width=position?3:1;
 if(a.type!==(position?'VEC3':'SCALAR')||(position?a.componentType!==5126:![5121,5123,5125].includes(a.componentType)))fail('unexpected accessor type');
 const sizes={5121:1,5123:2,5125:4,5126:4},n=sizes[a.componentType],stride=v.byteStride??n*width;
 const base=(v.byteOffset??0)+(a.byteOffset??0),end=base+(a.count-1)*stride+n*width;
 if(base<0||stride<n*width||end>(v.byteOffset??0)+v.byteLength||end>bin.length)fail('accessor range');
 const read={5121:o=>bin.readUInt8(o),5123:o=>bin.readUInt16LE(o),5125:o=>bin.readUInt32LE(o),5126:o=>bin.readFloatLE(o)}[a.componentType];
 return Array.from({length:a.count},(_,i)=>position?[read(base+i*stride),read(base+i*stride+n),read(base+i*stride+2*n)]:read(base+i*stride));
}
export function readCrossLocation(bytes){
 const {doc,bin}=unpack(bytes),nodes=[];
 function visit(id,parent,ancestors){
  if(ancestors.includes(id))fail('cyclic node');
  const n=doc.nodes[id];if(!n)fail('missing node');
  const local=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(
   new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),new Vector3(...(n.scale??[1,1,1])));
  const matrix=parent.clone().multiply(local);
  if(n.mesh!==undefined)nodes.push({name:n.name,matrix,mesh:doc.meshes[n.mesh]});
  for(const child of n.children??[])visit(child,matrix,[...ancestors,id]);
 }
 for(const id of doc.scenes[doc.scene??0].nodes)visit(id,new Matrix4(),[]);
 function primitives(node){
  if(!node.mesh||node.matrix.determinant()<=0)fail('invalid mesh transform');
  return node.mesh.primitives.map(p=>{
   if((p.mode??4)!==4||p.extensions?.KHR_draco_mesh_compression)fail('expected static triangles');
   const vertices=readAccessor(doc,bin,p.attributes.POSITION,true).map(a=>{
    const v=new Vector3(...a).applyMatrix4(node.matrix).toArray().map(q);
    if(!v.every(Number.isFinite))fail('nonfinite position');return v;
   });
   const indices=p.indices===undefined?vertices.map((_,i)=>i):readAccessor(doc,bin,p.indices,false);
   if(indices.length%3||indices.some(i=>i<0||i>=vertices.length))fail('invalid triangle indices');
   return {vertices,indices};
  });
 }
 const navNodes=nodes.filter(n=>n.name==='nav_mesh');
 if(navNodes.length!==1)fail('requires exactly one mesh named nav_mesh');
 const floorTriangles=[],wallTriangles=[],seen=new Set();let degenerate=0,height=0;
 for(const {vertices,indices} of primitives(navNodes[0])){
  for(let i=0;i<indices.length;i+=3){
   const t=indices.slice(i,i+3).map(j=>vertices[j]),[a,b,c]=t;
   const normal=new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a)));
   if(normal.length()<EPS){degenerate++;continue;}
   const hash=t.map(key).sort().join('|');if(seen.has(hash))fail('duplicate nonzero triangle');seen.add(hash);
   if(t.every(p=>near(p[1],0))&&normal.y>0)floorTriangles.push(t.map(([x,,z])=>[x,0,z]));
   else if(Math.abs(normal.y)<EPS&&t.every(p=>p[1]>=-EPS)){
    height=Math.max(height,...t.map(p=>p[1]));wallTriangles.push({t,normal});
   }else fail('only upward flat floor and vertical walls supported');
  }
 }
 if(!floorTriangles.length||height<2.4||height>4.3||!wallTriangles.length)fail('missing floor or supported wall height');
 const edges=new Map();
 for(const t of floorTriangles)for(let i=0;i<3;i++){
  const a=t[i],b=t[(i+1)%3],k=[key(a),key(b)].sort().join('|');
  const record=edges.get(k)??[];record.push([a,b]);edges.set(k,record);
 }
 for(const e of edges.values())if(e.length>2||e.length===2&&key(e[0][0])!==key(e[1][1]))fail('invalid floor seam');
 const boundaryEdges=[...edges.values()].filter(e=>e.length===1).map(e=>e[0]);
 const next=new Map(boundaryEdges.map(([a,b])=>[key(a),b]));
 if(next.size!==boundaryEdges.length)fail('branched floor boundary');
 const first=boundaryEdges[0]?.[0];if(!first)fail('no floor boundary');
 const loop=[];let p=first;
 do{loop.push({x:p[0],z:p[2]});p=next.get(key(p));if(!p||loop.length>next.size)fail('open boundary');}while(key(p)!==key(first));
 if(loop.length!==next.size||loop.length!==12)fail('requires single 12-edge orthogonal cross');
 if(area(loop)<0)loop.reverse();
 const start=loop.reduce((best,p,i)=>p.x<loop[best].x||p.x===loop[best].x&&p.z<loop[best].z?i:best,0);
 loop.push(...loop.splice(0,start));
 // Cross is exactly a union of two rectangles. Derive excluded corners
 // from the welded floor contour, not hand-authored dimensions.
 const xs=[...new Set(loop.map(p=>p.x))].sort((a,b)=>a-b),zs=[...new Set(loop.map(p=>p.z))].sort((a,b)=>a-b);
 if(xs.length!==4||zs.length!==4||!(xs[1]<0&&xs[2]>0&&zs[1]<0&&zs[2]>0))fail('not an axis-aligned cross centered on the origin');
 const [x0,x1,x2,x3]=xs,[z0,z1,z2,z3]=zs;
 const expected=[{x:x1,z:z0},{x:x2,z:z0},{x:x2,z:z1},{x:x3,z:z1},{x:x3,z:z2},{x:x2,z:z2},{x:x2,z:z3},{x:x1,z:z3},{x:x1,z:z2},{x:x0,z:z2},{x:x0,z:z1},{x:x1,z:z1}];
 const edgesKey=p=>p.map((a,i)=>[key([a.x,a.z]),key([p[(i+1)%p.length].x,p[(i+1)%p.length].z])].sort().join('|')).sort().join(';');
 if(edgesKey(loop)!==edgesKey(expected))fail('cross perimeter mismatch');
 const width=x3-x0,depth=z3-z0;
 if(width>40||depth>40||x2-x1<2||z2-z1<2)fail('unsupported cross dimensions');
 const walkRects=[rect(x0,x3,z1,z2),rect(x1,x2,z0,z3)];
 const expectedArea=(x3-x0)*(z2-z1)+(x2-x1)*(z3-z0)-(x2-x1)*(z2-z1);
 const floorArea=floorTriangles.reduce((s,t)=>s+Math.abs(area(t.map(([x,,z])=>({x,z})))),0);
 if(!near(floorArea,expectedArea)||!near(area(loop),expectedArea))fail('floor area mismatch');
 const coverage=loop.map(()=>0);
 for(const {t,normal} of wallTriangles){
  if(t.some(p=>!near(p[1],0)&&!near(p[1],height)))fail('inconsistent wall heights');
  const i=loop.findIndex((a,i)=>{
   const b=loop[(i+1)%loop.length],dx=b.x-a.x,dz=b.z-a.z;
   return t.every(([x,,z])=>Math.abs(dx*(z-a.z)-dz*(x-a.x))<EPS&&x>=Math.min(a.x,b.x)-EPS&&x<=Math.max(a.x,b.x)+EPS&&z>=Math.min(a.z,b.z)-EPS&&z<=Math.max(a.z,b.z)+EPS);
  });
  if(i<0)fail('wall not on floor perimeter');
  const a=loop[i],b=loop[(i+1)%loop.length];
  if(normal.x*-(b.z-a.z)+normal.z*(b.x-a.x)<=0)fail('wall normal faces outward');
  coverage[i]+=normal.length()/2;
 }
 for(let i=0;i<loop.length;i++){
  const a=loop[i],b=loop[(i+1)%loop.length];
  if(!near(coverage[i],height*Math.hypot(b.x-a.x,b.z-a.z)))fail('incomplete wall coverage');
 }
 const cameraMounts=[];
 for(let i=1;i<=4;i++){
  const prefix='camera_'+String(i).padStart(2,'0')+'_',fixtures=nodes.filter(n=>n.name?.startsWith(prefix));
  if(!fixtures.length)fail('missing '+prefix+'fixture');
  const points=fixtures.flatMap(n=>primitives(n).flatMap(p=>p.vertices));
  const avg=points.reduce((s,p)=>[s[0]+p[0]/points.length,s[1]+p[2]/points.length],[0,0]);
  const alongX=Math.abs(avg[0])>Math.abs(avg[1]),axis=alongX?0:2,sign=Math.sign(avg[alongX?0:1]);
  const radial=Math.min(...points.map(p=>p[axis]*sign))-.18;
  if(radial<=0)fail('camera fixture crosses origin');
  cameraMounts.push(alongX?{x:sign*radial,z:avg[1]}:{x:avg[0],z:sign*radial});
 }
 const corners=[rect(x0,x1,z0,z1),rect(x2,x3,z0,z1),rect(x2,x3,z2,z3),rect(x0,x1,z2,z3)];
 const outer=polygon(rect(x0,x3,z0,z3));
 const cx=(x1+x2)/2,cz=(z1+z2)/2;
 const slots=[[cx,0,z1+(z0-z1)*.28],[cx,0,z2+(z3-z2)*.28],[x1+(x0-x1)*.42,0,cz],[x2+(x3-x2)*.42,0,cz],
  [cx+(x1-cx)*.48,0,cz+(z1-cz)*.48],[cx+(x2-cx)*.48,0,cz+(z2-cz)*.48],
  [cx+(x2-cx)*.48,0,cz+(z1-cz)*.48],[cx+(x1-cx)*.48,0,cz+(z2-cz)*.48]];
 const patrol=[...slots.map(([x,,z])=>({x,z})),{x:cx,z:cz},...cameraMounts.map(p=>({x:p.x*.82,z:p.z*.82}))];
 // Geometry-only revision: changing decorative assets doesn't wipe history.
 const revision=createHash('sha256').update(JSON.stringify([loop,height])).digest('hex').slice(0,24);
 const result={id:'cross',name:'Крест · '+width.toFixed(1)+' × '+depth.toFixed(1)+' м',capacity:8,width,depth,boundaryHeight:height,
  floorRevision:'nav-v1-'+revision,boundary:outer,objects:corners.map(r=>{const points=polygon(r);return {kind:'wall',height,points,convexParts:[points]};}),
  walls:[],spawns:slots.slice(0,4),spawnSlots:slots,patrol,
  navMesh:{perimeter:loop,floorTriangles,walkRects,cameraMounts,degenerateTriangles:degenerate,wallTriangles:wallTriangles.length}};
 const nav=new PolygonNavigation(result);
 for(const p of [...slots.map(([x,,z])=>({x,z})),...patrol])if(!nav.clear(p,p,.65))fail('unsafe spawn or patrol');
 for(const p of cameraMounts)if(!nav.clear(p,p,.18))fail('unsafe camera mount');
 return result;
}
