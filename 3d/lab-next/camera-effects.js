import {ASCII_CELL_SIZE,ASCII_GLYPH_SHADER,ASCII_SIZE_MIN,ASCII_SIZE_MAX,ASCII_COUNT_MIN,ASCII_COUNT_MAX} from './ascii-glyphs.js';
export const EFFECT_DEFAULTS=Object.freeze({
 corner:Object.freeze({darkness:.34,vignette:.56,ascii:1,asciiSize:ASCII_CELL_SIZE,asciiCount:ASCII_COUNT_MAX,haze:.48,signal:.42}),
 gopro:Object.freeze({darkness:.24,vignette:.48,ascii:1,asciiSize:ASCII_CELL_SIZE,asciiCount:ASCII_COUNT_MAX,haze:.30,signal:.55}),
});
const previousDefaults={
 corner:{darkness:.14,vignette:.30,grain:.045},
 gopro:{darkness:.08,vignette:.19,grain:.065},
};
const STORAGE_KEY='eccepry:camera-effects:v1';
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
export const EFFECT_NUMBER_FIELDS=Object.freeze({
 asciiSize:Object.freeze({min:ASCII_SIZE_MIN,max:ASCII_SIZE_MAX,unit:' px'}),
 asciiCount:Object.freeze({min:ASCII_COUNT_MIN,max:ASCII_COUNT_MAX,unit:''}),
});
function effectValue(name,value,fallback){
 if(!Number.isFinite(value))return fallback;
 const field=EFFECT_NUMBER_FIELDS[name];
 return field?clamp(Math.round(value),field.min,field.max):clamp(value,0,1);
}

export function readCameraEffects(){
 const settings={version:4,enabled:true,corner:{...EFFECT_DEFAULTS.corner},gopro:{...EFFECT_DEFAULTS.gopro}};
 try{
  const saved=JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  if(typeof saved?.enabled==='boolean')settings.enabled=saved.enabled;
  for(const mode of ['corner','gopro'])for(const name of Object.keys(EFFECT_DEFAULTS[mode])){
   const value=saved?.[mode]?.[name];
   if(!Number.isFinite(value)||(name==='ascii'&&saved.version<3)||(saved.version<2&&value===previousDefaults[mode][name]))continue;
   settings[mode][name]=effectValue(name,value,settings[mode][name]);
  }
 }catch{
  // A blocked store leaves both camera profiles usable for the current page.
 }
 return settings;
}
export function saveCameraEffects(settings){
 try{window.localStorage.setItem(STORAGE_KEY,JSON.stringify(settings));return true;}
 catch{return false;}
}

export class CameraEffects {
 constructor(T,renderer){
  this.renderer=renderer;
  this.size=new T.Vector2();this.logicalSize=new T.Vector2();
  this.target=new T.WebGLRenderTarget(1,1,{depthTexture:new T.DepthTexture(1,1)});
  this.scene=new T.Scene();
  this.camera=new T.Camera();
  this.material=new T.ShaderMaterial({
   depthTest:true,depthWrite:true,depthFunc:T.AlwaysDepth,toneMapped:false,
   uniforms:{
    image:{value:this.target.texture},sceneDepth:{value:this.target.depthTexture},
    amounts:{value:new T.Vector3()},atmosphere:{value:new T.Vector3()},
    depthRange:{value:new T.Vector3()},pixelSize:{value:new T.Vector2()},screenRatio:{value:new T.Vector2(1,1)},asciiParams:{value:new T.Vector2(ASCII_CELL_SIZE,ASCII_COUNT_MAX)},
   },
   vertexShader:`
    varying vec2 uvAtPixel;
    void main(){
     uvAtPixel=uv;
     gl_Position=vec4(position.xy,0.0,1.0);
    }
   `,
   fragmentShader:`
    uniform sampler2D image;
    uniform sampler2D sceneDepth;
    uniform vec3 amounts;
    uniform vec3 atmosphere;
    uniform vec3 depthRange;
    uniform vec2 pixelSize;
    uniform vec2 screenRatio;
    uniform vec2 asciiParams;
    varying vec2 uvAtPixel;
    float cameraLuma(vec3 color){return dot(color,vec3(.2126,.7152,.0722));}
    ${ASCII_GLYPH_SHADER}
    void main(){
     // Sample the centre of each fixed-size character cell. The partial
     // cell at the viewport edge is clamped to the last valid texel.
     vec2 pixel=gl_FragCoord.xy/screenRatio;
     float size=asciiParams.x;
     vec2 samplePixel=min((floor(pixel/size)+.5)*size*screenRatio,1.0/pixelSize-.5);
     vec2 uv=amounts.z>0.0?samplePixel*pixelSize:uvAtPixel,offset=2.0*uv-1.0;
     float radius=length(offset);
     float head=atmosphere.z,signal=atmosphere.y;
     vec3 raw=texture2D(image,uv).rgb;
     vec2 fringe=offset*pixelSize*(1.0+4.0*radius)*signal;
     vec3 red=texture2D(image,uv+fringe).rgb;
     vec3 blue=texture2D(image,uv-fringe).rgb;
     raw=mix(raw,vec3(red.r,raw.g,blue.b),head*smoothstep(.35,1.25,radius));
     float level=cameraLuma(raw);
     float depth=texture2D(sceneDepth,uv).r;
     float near=depthRange.x,far=depthRange.y;
     float distanceToSurface=mix(near+depth*(far-near),near*far/(far-depth*(far-near)),depthRange.z);
     float haze=smoothstep(1.4,9.5,distanceToSurface)*atmosphere.x;
     if(depth>=.99999)haze*=.45;

     // Independent shadow and highlight tints. Hold back blacks while
     // allowing a brighter edge on the lit side of a patient's silhouette.
     vec3 shadows=mix(vec3(.20,.68,.64),vec3(.20,.43,.56),head);
     vec3 highlights=mix(vec3(.67,1.10,.91),vec3(1.25,.89,.59),head);
     float tone=level/(.70+level);
     vec3 grade=mix(shadows,highlights,smoothstep(.045,.69,level));
     vec3 details=raw/(.20+level)-vec3(level/(.20+level));
     vec3 color=grade*tone+details*.25;
     float beam=1.0-smoothstep(.25,1.33,length(offset*vec2(.87,1.08)));
     color*=1.0-amounts.x*mix(.96,.38,beam*head);
     vec3 mist=mix(vec3(.035,.085,.070),vec3(.050,.061,.065),head);
     color=mix(color,mist,.75*haze);
     color*=1.0-amounts.y*smoothstep(.34,1.30,radius)*.96;

     float spill=max(0.0,(cameraLuma(red)+cameraLuma(blue))*.50-.46);
     color+=spill*signal*mix(vec3(.21,.32,.22),vec3(.49,.26,.10),head);
     float line=.5+.5*cos((amounts.z>0.0?samplePixel.y:gl_FragCoord.y)*2.094395);
     color*=1.0-(1.0-head)*signal*(.12+.16*(1.0-level))*line;
     if(amounts.z>0.0){
      // Preserve more source hue and compensate the low ink coverage.
      // Density follows a brighter perceptual level, independent of tint.
      vec3 glyphColor=mix(max(color,0.0),max(raw,0.0)*.62,.38);
      float brightness=pow(clamp(cameraLuma(glyphColor)*1.8,0.0,1.0),.48);
      float ink=asciiInk(brightness,pixel,size,asciiParams.y);
      color=mix(color,glyphColor*ink*2.65,amounts.z);
     }
     // Restore unpixelated world depth for the nameplate pass.
     gl_FragDepth=texture2D(sceneDepth,uvAtPixel).r;
     gl_FragColor=vec4(max(color,0.0),1.0);
     #include <colorspace_fragment>
    }
   `,
  });
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),this.material);
  quad.frustumCulled=false;
  this.scene.add(quad);
 }
 draw(scene,camera,settings,time,profile){
  const {renderer,target,material}=this;
  renderer.getDrawingBufferSize(this.size);renderer.getSize(this.logicalSize);
  material.uniforms.screenRatio.value.set(this.size.x/Math.max(1,this.logicalSize.x),this.size.y/Math.max(1,this.logicalSize.y));
  if(target.width!==this.size.x||target.height!==this.size.y)target.setSize(this.size.x,this.size.y);
  material.uniforms.amounts.value.set(settings.darkness,settings.vignette,settings.ascii);
  material.uniforms.asciiParams.value.set(effectValue('asciiSize',settings.asciiSize,ASCII_CELL_SIZE),effectValue('asciiCount',settings.asciiCount,ASCII_COUNT_MAX));
  material.uniforms.atmosphere.value.set(settings.haze,settings.signal,profile==='gopro'?1:0);
  material.uniforms.depthRange.value.set(camera.near,camera.far,camera.isPerspectiveCamera?1:0);
  material.uniforms.pixelSize.value.set(1/this.size.x,1/this.size.y);
  renderer.setRenderTarget(target);
  try{renderer.render(scene,camera);}
  finally{renderer.setRenderTarget(null);}
  renderer.render(this.scene,this.camera);
 }
}

/** Draw world-space UI after postprocessing, retaining occlusion from the
 * original unpixelated depth buffer. Also used when effects are disabled. */
export function renderWorldOverlay(renderer,scene,camera){
 const autoClear=renderer.autoClear;
 renderer.autoClear=false;
 try{renderer.render(scene,camera);}finally{renderer.autoClear=autoClear;}
}
