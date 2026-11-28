import {poolRadius} from './body-pool.js';
import {FLOOR_OIL_LIMIT} from '../core/dist/arena/floor-history.js';

/** Visual-only stains. Dry marks keep their instance data until evicted. */
export class OilMarks {
 constructor(THREE,scene){
  this.mesh=new THREE.InstancedMesh(new THREE.CircleGeometry(1,32),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.82,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),FLOOR_OIL_LIMIT);
  this.mesh.frustumCulled=false;scene.add(this.mesh);
  this.dummy=new THREE.Object3D();this.dummy.rotation.x=-Math.PI/2;
  this.color=new THREE.Color();this.dryColor=new THREE.Color(0x160c09);
  this.reset();
 }
 reset(){this.mesh.count=0;this.lastTick=-1;this.firstId=-1;this.lastId=-1;this.slots=[];this.growing=false;}
 draw(marks,tick){
  const first=marks[0]?.id??-1,last=marks.at(-1)?.id??-1;
  const changed=first!==this.firstId||last!==this.lastId||marks.length!==this.mesh.count;
  if(!changed&&(tick===this.lastTick||!this.growing&&Math.floor(tick/15)===Math.floor(this.lastTick/15)))return;
  this.firstId=first;this.lastId=last;this.lastTick=tick;this.mesh.count=marks.length;this.slots.length=marks.length;
  this.growing=false;
  let updateMatrix=false,updateColor=false;
  marks.forEach((p,i)=>{
   const same=this.slots[i]?.id===p.id,old=same?this.slots[i]:null;
   if(old?.dry)return;
   const age=Math.max(0,(tick-p.tick)/60),fade=Math.min(1,age/18);
   const radius=p.radius===undefined?.035*(1+.5*Math.min(1,age/3)):poolRadius(p.radius,age);
   if(p.radius!==undefined&&age<3)this.growing=true;
   if(radius!==old?.radius){
    this.dummy.position.set(p.point[0],p.point[1]+.008,p.point[2]);this.dummy.scale.set(radius,radius,1);this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i,this.dummy.matrix);this.mesh.instanceMatrix.addUpdateRange(i*16,16);updateMatrix=true;
   }
   if(fade!==old?.fade){
    this.color.setHex(0x380607).lerp(this.dryColor,fade);this.mesh.setColorAt(i,this.color);
    this.mesh.instanceColor.addUpdateRange(i*3,3);updateColor=true;
   }
   this.slots[i]={id:p.id,radius,fade,dry:fade===1};
  });
  if(updateMatrix)this.mesh.instanceMatrix.needsUpdate=true;
  if(updateColor)this.mesh.instanceColor.needsUpdate=true;
 }
}
