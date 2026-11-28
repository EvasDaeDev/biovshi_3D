import {applyOilAtlas,oilTile,oilPoolAngle} from './oil-atlas.js';
import {poolRadius} from './body-pool.js';
import {FLOOR_OIL_LIMIT} from '../core/dist/arena/floor-history.js';

// Round the endpoints in centimetres and keep the original continuous growth.
const smallDiameter=metres=>Math.ceil(metres*125)/100;
const SMALL_START=smallDiameter(.070)*1.5,SMALL_END=smallDiameter(.105)*1.5;
export const OIL_OPACITY=.82;
export function oilRadius(mark,age){
 return mark.radius===undefined?(SMALL_START+(SMALL_END-SMALL_START)*Math.min(1,age/3))/2:poolRadius(mark.radius,age);
}
const luma=({r,g,b})=>.2126*r+.7152*g+.0722*b;

export const oilDryBrightness=THREE=>luma(new THREE.Color(0x160c09))/luma(new THREE.Color(0x380607));

/** Visual-only stains. Dry marks keep their instance data until evicted. */
export class OilMarks {
 constructor(THREE,scene,atlases){
  const geometry=new THREE.PlaneGeometry(2,2);
  this.tiles=new THREE.InstancedBufferAttribute(new Float32Array(FLOOR_OIL_LIMIT*4),4);
  geometry.setAttribute('oilTile',this.tiles);
  const material=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:OIL_OPACITY,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  applyOilAtlas(material,atlases);
  this.mesh=new THREE.InstancedMesh(geometry,material,FLOOR_OIL_LIMIT);
  this.mesh.frustumCulled=false;scene.add(this.mesh);
  this.dummy=new THREE.Object3D();this.dummy.rotation.x=-Math.PI/2;
  this.color=new THREE.Color();
  // Keep the former wet-to-dry brightness change over the painted hues.
  this.dryBrightness=oilDryBrightness(THREE);
  this.reset();
 }
 reset(){this.mesh.count=0;this.lastTick=-1;this.firstId=-1;this.lastId=-1;this.slots=[];this.growing=false;}
 draw(marks,tick){
  const first=marks[0]?.id??-1,last=marks.at(-1)?.id??-1;
  const changed=first!==this.firstId||last!==this.lastId||marks.length!==this.mesh.count;
  if(!changed&&(tick===this.lastTick||!this.growing&&Math.floor(tick/15)===Math.floor(this.lastTick/15)))return;
  this.firstId=first;this.lastId=last;this.lastTick=tick;this.mesh.count=marks.length;this.slots.length=marks.length;
  this.growing=false;
  let updateMatrix=false,updateColor=false,updateTile=false;
  marks.forEach((p,i)=>{
   const same=this.slots[i]?.id===p.id,old=same?this.slots[i]:null;
   if(old?.dry)return;
   const age=Math.max(0,(tick-p.tick)/60),fade=Math.min(1,age/18);
   const angle=old?.angle??(p.radius===undefined?0:oilPoolAngle(p));
   const radius=oilRadius(p,age);
   if(p.radius!==undefined&&age<3)this.growing=true;
   if(radius!==old?.radius){
    this.dummy.position.set(p.point[0],p.point[1]+.008,p.point[2]);this.dummy.rotation.z=angle;
    this.dummy.scale.set(radius,radius,1);this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i,this.dummy.matrix);this.mesh.instanceMatrix.addUpdateRange(i*16,16);updateMatrix=true;
   }
   if(fade!==old?.fade){
    this.color.setScalar(1+(this.dryBrightness-1)*fade);this.mesh.setColorAt(i,this.color);
    this.mesh.instanceColor.addUpdateRange(i*3,3);updateColor=true;
   }
   if(!same){
    this.tiles.setXYZW(i,...oilTile(p));this.tiles.addUpdateRange(i*4,4);updateTile=true;
   }
   this.slots[i]={id:p.id,radius,angle,fade,dry:fade===1};
  });
  if(updateMatrix)this.mesh.instanceMatrix.needsUpdate=true;
  if(updateColor)this.mesh.instanceColor.needsUpdate=true;
  if(updateTile)this.tiles.needsUpdate=true;
 }
}
