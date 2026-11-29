/** World-space camera-facing labels. THREE.Sprite faces the active camera
 * automatically, including camera roll. No per-frame canvas redraw. */
export class UnitNameplates{
 constructor(THREE,scene){this.T=THREE;this.scene=scene;this.labels=new Map();}
 reset(identities){
  this.clear();
  for(const [id,identity] of identities){
   const T=this.T,canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   ctx.font='bold 48px system-ui, sans-serif';
   canvas.width=Math.max(96,Math.ceil(ctx.measureText(identity.label).width)+32);
   canvas.height=76;
   ctx.font='bold 48px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.lineJoin='round';ctx.lineWidth=7;ctx.strokeStyle='#26312b';ctx.fillStyle=identity.color;
   ctx.strokeText(identity.label,canvas.width/2,canvas.height/2);
   ctx.fillText(identity.label,canvas.width/2,canvas.height/2);
   const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
   const material=new T.SpriteMaterial({map:texture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false});
   const sprite=new T.Sprite(material);
   sprite.name='unit-name:'+id;sprite.scale.set(.20*canvas.width/canvas.height,.20,1);
   sprite.visible=false;
   this.scene.add(sprite);this.labels.set(id,{sprite,texture,material,identity});
  }
 }
 clear(){
  for(const {sprite,texture,material} of this.labels.values()){
   this.scene.remove(sprite);texture.dispose();material.dispose();
  }
  this.labels.clear();
 }
 update(snapshot,meshes){
  // Incapacitated, missing and archived units must not retain a label.
  for(const [id,entry] of this.labels){
   const i=snapshot.fighterIds.indexOf(id);
   if(i<0||snapshot.lifeStates[i]!=='active'){entry.sprite.visible=false;continue;}
   const parts=snapshot.rigSegments[i];
   const head=parts.find(p=>p.id==='head');
   const anchor=head??parts.reduce((top,p)=>!top||Math.max(...[p.a[1],p.b[1]])+p.radius>Math.max(top.a[1],top.b[1])+top.radius?p:top,null);
   const mesh=anchor&&meshes.get(id+':'+anchor.id);
   if(!mesh?.visible){entry.sprite.visible=false;continue;}
   const y=head?head.radius:Math.hypot(anchor.b[0]-anchor.a[0],anchor.b[1]-anchor.a[1],anchor.b[2]-anchor.a[2])/2+anchor.radius;
   entry.sprite.position.copy(mesh.position);entry.sprite.position.y+=y+.20;
   entry.sprite.visible=true;
  }
 }
 get visibleCount(){let count=0;for(const {sprite} of this.labels.values())if(sprite.visible)count++;return count;}
}
