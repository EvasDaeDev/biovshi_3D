import {oilPoolAngle,oilTile} from './oil-atlas.js';
import {OIL_OPACITY,oilRadius,oilDryBrightness} from './oil.js';

export const BAKED_OIL_SIZE=2048;
function canvas(width,height=width){
 const surface=document.createElement('canvas');
 surface.width=width;surface.height=height;
 return surface;
}

export class BakedOil {
 constructor(THREE,scene,atlases){
  this.THREE=THREE;this.scene=scene;this.atlases=atlases;this.layer=null;
 }
 configure(outline,grades){
  this.clear();
  this.outline=outline??[{x:-7,z:-7},{x:7,z:-7},{x:7,z:7},{x:-7,z:7}];
  const xs=this.outline.map(p=>p.x),zs=this.outline.map(p=>p.z);
  this.x=Math.min(...xs);this.z=Math.min(...zs);
  this.width=Math.max(...xs)-this.x;this.depth=Math.max(...zs)-this.z;
  this.grades=grades;
 }
 clear(){
  if(!this.layer)return;
  this.scene.remove(this.layer);
  this.layer.geometry.dispose();this.layer.material.map.dispose();this.layer.material.dispose();
  this.layer=null;
 }
 show(surface){
  if(!surface)return;
  const T=this.THREE;
  const shape=new T.Shape(this.outline.map(p=>new T.Vector2(p.x,-p.z)));
  const flat=new T.ShapeGeometry(shape);
  flat.rotateX(-Math.PI/2);
  const triangles=flat.toNonIndexed();
  const vertices=Array.from(triangles.getAttribute('position').array);
  triangles.dispose();
  flat.dispose();
  for(const triangle of this.grades)for(const p of triangle)vertices.push(...p);
  const uv=[];
  for(let i=0;i<vertices.length;i+=3){
   vertices[i+1]+=.007;
   uv.push((vertices[i]-this.x)/this.width,1-(vertices[i+2]-this.z)/this.depth);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const map=new T.CanvasTexture(surface);map.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2});
  this.layer=new T.Mesh(geometry,material);
  this.layer.renderOrder=-1;
  this.scene.add(this.layer);
 }
 compose(previous,marks){
  const surface=canvas(BAKED_OIL_SIZE),ctx=surface.getContext('2d');
  if(previous)ctx.drawImage(previous,0,0);
  if(!marks.length)return surface;
  this.dryAtlases??=this.atlases.map(({image})=>{
   const dry=canvas(image.width,image.height),paint=dry.getContext('2d',{willReadFrequently:true});
   paint.drawImage(image,0,0);
   const pixels=paint.getImageData(0,0,dry.width,dry.height),color=new this.THREE.Color();
   const brightness=oilDryBrightness(this.THREE);
   const palette=Uint8Array.from({length:256},(_,i)=>{
    color.setRGB(i/255,i/255,i/255,this.THREE.SRGBColorSpace);
    return Math.round(color.multiplyScalar(brightness).convertLinearToSRGB().r*255);
   });
   for(let i=0;i<pixels.data.length;i+=4)for(let c=0;c<3;c++)pixels.data[i+c]=palette[pixels.data[i+c]];
   paint.putImageData(pixels,0,0);
   return dry;
  });
  ctx.scale(BAKED_OIL_SIZE/this.width,BAKED_OIL_SIZE/this.depth);
  ctx.globalAlpha=OIL_OPACITY;
  for(const mark of marks){
   const pool=mark.radius!==undefined,atlas=this.dryAtlases[Number(pool)];
   const [u,v,w,h]=oilTile(mark),height=Math.abs(h),extent=Math.max(w,height);
   const diameter=2*oilRadius(mark,18);
   const dw=diameter*w/extent,dh=diameter*height/extent;
   ctx.save();
   ctx.translate(mark.point[0]-this.x,mark.point[2]-this.z);
   if(pool)ctx.rotate(-oilPoolAngle(mark));
   ctx.drawImage(atlas,u*atlas.width,(1-v-height)*atlas.height,w*atlas.width,height*atlas.height,-dw/2,-dh/2,dw,dh);
   ctx.restore();
  }
  return surface;
 }
}

export async function decodeBakedOil(blob){
 if(!blob)return null;
 const image=await createImageBitmap(blob);
 try{
  if(image.width!==BAKED_OIL_SIZE||image.height!==BAKED_OIL_SIZE)throw Error('Ожидается текстура пола 2048 × 2048');
  const surface=canvas(BAKED_OIL_SIZE);surface.getContext('2d').drawImage(image,0,0);
  return surface;
 }finally{image.close();}
}

export function encodeBakedOil(surface){
 return new Promise((resolve,reject)=>surface.toBlob(blob=>blob?resolve(blob):reject(Error('Не удалось запечь пятна пола')),'image/png'));
}
