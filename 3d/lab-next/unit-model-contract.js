const point=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
/** Existing Blender metadata convention; no guessing from mesh names.
 * Exact segment coverage is required before switching from capsules. */
export function inspectUnitModel(root,expected){
 const nodes=new Map(),duplicates=[],invalid=[],extra=[];
 const ids=new Set(expected);
 root.traverse(node=>{
  const id=node.userData?.segment_id;
  if(typeof id!=='string')return;
  if(!ids.has(id)){extra.push(id);return;}
  if(nodes.has(id)){duplicates.push(id);return;}
  nodes.set(id,node);
  const {bone_a_blender:a,bone_b_blender:b,bone_length_m:length,radius_m:radius}=node.userData;
  if(!point(a)||!point(b)||!Number.isFinite(length)||length<0||!Number.isFinite(radius)||radius<=0||Math.abs(Math.hypot(...a.map((v,i)=>v-b[i]))-length)>.001)invalid.push(id);
 });
 const missing=expected.filter(id=>!nodes.has(id));
 return {nodes,missing,extra,duplicates,invalid,compatible:!missing.length&&!extra.length&&!duplicates.length&&!invalid.length};
}
