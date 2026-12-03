// Presentation-only relation overlay. The actual transform graph is supplied
// by the editor; damage parents are deliberately not used.
export function parentRelation(id,graph,partFor){
 const link=graph.get(id);
 if(!link||link.parent===null)return null;
 const parent=partFor(link.parent),child=partFor(id);
 if(!parent||!child)return null;
 const point=(p,t)=>p.a.map((v,i)=>v+(p.b[i]-v)*t);
 return {parentId:link.parent,parent,anchor:point(parent,link.parentT),pivot:child.pivot??point(child,link.childT)};
}
export function createParentOverlay(T,scene,viewport,label,toggle){
 const group=new T.Group();scene.add(group);group.visible=false;
 const parentColor=0xd4a0ff,socketColor=0xffac55;
 const material=color=>new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false});
 const parentMaterial=material(parentColor),socketMaterial=material(socketColor);
 const sphere=new T.SphereGeometry(1,12,8),cylinder=new T.CylinderGeometry(1,1,1,10);
 const axis=new T.Mesh(cylinder,parentMaterial),start=new T.Mesh(sphere,parentMaterial),end=new T.Mesh(sphere,parentMaterial);
 const socket=new T.Mesh(sphere,socketMaterial),pivot=new T.Mesh(sphere,socketMaterial);
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(6),3));
 geometry.setAttribute('lineDistance',new T.BufferAttribute(new Float32Array(2),1));
 const line=new T.Line(geometry,new T.LineDashedMaterial({color:socketColor,dashSize:.035,gapSize:.018,depthTest:false,depthWrite:false}));
 line.frustumCulled=false;group.add(axis,start,end,socket,pivot,line);
 for(const object of group.children){object.renderOrder=8;object.raycast=()=>{};}
 const up=new T.Vector3(0,1,0),a=new T.Vector3(),b=new T.Vector3(),delta=new T.Vector3();
 function update(id,relation,active=true,isRoot=id==='pelvis'){
  const show=!!relation&&active&&toggle.checked;
  group.visible=show;
  viewport.dataset.parentId=relation?.parentId??'';
  viewport.dataset.parentHighlight=String(show);
  label.textContent=relation?'Родитель: '+relation.parentId:isRoot?'Корневой сегмент — без родителя':'Родитель не отображается';
  if(!show)return;
  a.fromArray(relation.parent.a);b.fromArray(relation.parent.b);delta.subVectors(b,a);
  const length=delta.length(),r=Math.max(.009,Math.min(.025,relation.parent.radius*.15));
  axis.visible=length>1e-8;axis.position.copy(a).lerp(b,.5);
  if(axis.visible)axis.quaternion.setFromUnitVectors(up,delta.normalize());
  axis.scale.set(r,length,r);
  start.position.copy(a);end.position.copy(b);start.scale.setScalar(r*1.35);end.scale.setScalar(r*1.35);
  socket.position.fromArray(relation.anchor);socket.scale.setScalar(r*1.8);
  pivot.position.fromArray(relation.pivot);pivot.scale.setScalar(r*1.15);
  const separate=socket.position.distanceToSquared(pivot.position)>r*r*.25;
  pivot.visible=line.visible=separate;
  if(separate){const position=geometry.attributes.position;position.setXYZ(0,...relation.anchor);position.setXYZ(1,...relation.pivot);position.needsUpdate=true;const distances=geometry.attributes.lineDistance;distances.setX(1,socket.position.distanceTo(pivot.position));distances.needsUpdate=true;}
 }
 return {update};
}
