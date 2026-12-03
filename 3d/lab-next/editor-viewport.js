export function createEditorViewport(T,element){
 const scene=new T.Scene();scene.background=new T.Color(0x101715);
 scene.add(new T.HemisphereLight(0xd7f4df,0x334d53,2.8));
 const light=new T.DirectionalLight(0xffffff,2.6);light.position.set(-3,5,2);scene.add(light);
 scene.add(new T.GridHelper(7,28,0x55776b,0x283b35));
 const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));element.append(renderer.domElement);
 const perspective=new T.PerspectiveCamera(39,1,.03,100),orthographic=new T.OrthographicCamera(-1,1,1,-1,.03,100);
 const target=new T.Vector3(0,.825,0),pan=new T.Vector3();
 let azimuth=.95,elevation=.15,distance=4.6,flat=false,scale=1,pointer=null;
 const views=[...document.querySelectorAll('[data-view]')];
 function setView(name){
  flat=name!=='perspective';azimuth={front:Math.PI,side:Math.PI/2,perspective:.95}[name];elevation=flat?0:.15;
  for(const button of views)button.setAttribute('aria-pressed',String(button.dataset.view===name));
 }
 function camera(){
  const aspect=element.clientWidth/Math.max(element.clientHeight,1)||1,cam=flat?orthographic:perspective;
  if(flat){const half=Math.max(1,1.02/aspect)*distance/4.6;Object.assign(cam,{top:half,bottom:-half,left:-half*aspect,right:half*aspect});}else perspective.aspect=aspect;
  cam.updateProjectionMatrix();const center=target.clone().add(pan);
  cam.position.set(center.x+distance*Math.cos(elevation)*Math.sin(azimuth),center.y+distance*Math.sin(elevation),center.z+distance*Math.cos(elevation)*Math.cos(azimuth));
  cam.lookAt(center);cam.updateMatrixWorld(true);return cam;
 }
 function frame(height,x=0,z=0){
  const next=Math.max(1,height/1.65);if(next!==scale)distance*=next/scale;
  scale=next;target.set(x,height*.5,z);
 }
 function bind({draw,pick,blocked=()=>false}){
  for(const button of views)button.onclick=()=>{setView(button.dataset.view);draw();};
  element.addEventListener('contextmenu',e=>e.preventDefault());
  element.onpointerdown=e=>{
   if(blocked()||pointer||![0,1,2].includes(e.button))return;
   pointer={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0,pan:e.button!==0||e.shiftKey};element.setPointerCapture(e.pointerId);
  };
  element.onpointermove=e=>{
   if(pointer?.id!==e.pointerId)return;
   const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;pointer.travel+=Math.hypot(dx,dy);pointer.x=e.clientX;pointer.y=e.clientY;
   if(pointer.travel<4)return;
   if(pointer.pan){const cam=camera(),step=distance*.0018;pan.addScaledVector(new T.Vector3().setFromMatrixColumn(cam.matrixWorld,0),-dx*step);pan.addScaledVector(new T.Vector3().setFromMatrixColumn(cam.matrixWorld,1),dy*step);}
   else{flat=false;azimuth-=dx*.008;elevation=Math.max(-1.3,Math.min(1.3,elevation+dy*.008));for(const button of views)button.setAttribute('aria-pressed','false');}draw();
  };
  element.onpointerup=e=>{if(pointer?.id!==e.pointerId)return;const click=pointer.travel<4&&!pointer.pan;pointer=null;if(click&&!blocked())pick(e);};
  element.onpointercancel=element.onlostpointercapture=()=>{pointer=null;};
  element.addEventListener('wheel',e=>{e.preventDefault();if(blocked())return;distance=Math.max(1.5*scale,Math.min(10*scale,distance*Math.exp(e.deltaY*.001)));draw();},{passive:false});
  new ResizeObserver(()=>{renderer.setSize(Math.max(1,element.clientWidth),Math.max(1,element.clientHeight),false);draw();}).observe(element);
 }
 function getState(){return {azimuth,elevation,zoom:distance/scale,flat,pan:pan.toArray().map(v=>v/scale),view:views.find(b=>b.getAttribute('aria-pressed')==='true')?.dataset.view??null};}
 function setState(value){
  if(!value||![value.azimuth,value.elevation,value.zoom,...(value.pan??[])].every(Number.isFinite)||value.pan?.length!==3)return;
  azimuth=value.azimuth;elevation=Math.max(-1.3,Math.min(1.3,value.elevation));distance=Math.max(1.5,Math.min(10,value.zoom))*scale;flat=!!value.flat;
  pan.set(...value.pan.map(v=>v*scale));for(const b of views)b.setAttribute('aria-pressed',String(b.dataset.view===value.view));
 }
 return {scene,renderer,camera,frame,bind,setView,getState,setState,setAzimuth(value){azimuth=value;flat=false;for(const button of views)button.setAttribute('aria-pressed','false');}};
}
