const directory=new URL('./textures/oil/',import.meta.url);
const ATLAS_SIZE=768;
// The splashes in the small atlas are not aligned to equal cell boundaries.
const smallColumns=[[0,186,384,576,768],[0,179,384,572,768],[0,188,384,574,768]];
const smallRows=[0,249,501,768];
const poolColumns=[0,384,768];
function tiles(columns,rows,pool){
 return columns.flatMap((xs,row)=>xs.slice(0,-1).map((x,col)=>[
  (x+.5)/ATLAS_SIZE,(ATLAS_SIZE-rows[row+1]+.5)/ATLAS_SIZE,
  (xs[col+1]-x-1)/ATLAS_SIZE,(rows[row+1]-rows[row]-1)/ATLAS_SIZE*(pool?-1:1)
 ]));
}
const small=tiles(smallColumns,smallRows,false);
const pools=tiles([poolColumns,poolColumns],[0,384,768],true);

function stainHash(mark){
 // Coordinates, unlike canonical archive IDs, survive the round handoff.
 const [x,y,z]=mark.point.map(v=>Math.round(v*10000));
 return Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791)^Math.imul(mark.fighterId,2654435761);
}
export function oilTile(mark){
 const list=mark.radius===undefined?small:pools;
 return list[(stainHash(mark)>>>0)%list.length];
}
export function oilPoolAngle(mark){
 const hash=stainHash(mark);
 const variant=(Math.imul(hash^(hash>>>16),0x45d9f3b)>>>0)%12;
 return variant*32*Math.PI/180;
}

export async function loadOilAtlases(THREE){
 const loader=new THREE.TextureLoader();
 return Promise.all(['L_drops.png','L_drops_big.png'].map(async name=>{
  const texture=await loader.loadAsync(new URL(name,directory).href);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.generateMipmaps=false;
  texture.minFilter=THREE.LinearFilter;
  return texture;
 }));
}

export function applyOilAtlas(material,atlases){
 material.map=atlases[0];
 material.onBeforeCompile=shader=>{
  shader.uniforms.oilPoolAtlas={value:atlases[1]};
  shader.vertexShader='attribute vec4 oilTile; varying vec4 vOilTile;\n'+shader.vertexShader.replace(
   '#include <uv_vertex>','#include <uv_vertex>\nvOilTile = oilTile;'
  );
  shader.fragmentShader='uniform sampler2D oilPoolAtlas; varying vec4 vOilTile;\n'+shader.fragmentShader.replace(
   '#include <map_fragment>',`
    vec2 extent = abs(vOilTile.zw);
    vec2 localOilUv = (vMapUv - 0.5) * (max(extent.x, extent.y) / extent) + 0.5;
    if (any(lessThan(localOilUv, vec2(0.0))) || any(greaterThan(localOilUv, vec2(1.0)))) discard;
    vec2 atlasUv = vOilTile.xy + extent * localOilUv;
    diffuseColor *= vOilTile.w < 0.0 ? texture2D(oilPoolAtlas, atlasUv) : texture2D(map, atlasUv);
   `
  );
 };
}
