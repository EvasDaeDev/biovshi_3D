import * as T from 'three';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {UnitRigState} from '../core/dist/session/unit-rig-state.js';
const $=id=>document.getElementById(id);
const root=new URL('./units/',import.meta.url);
const state=$('rig-state'),select=$('unit'),joint=$('joint'),viewport=$('viewport'),angles=new Map(),cache=new Map();
const labels={'boss-brute':'Громила','boss-long':'Длинный','boss-legs':'Многоногий','boss-arms':'Многорукий','boss-long_legs':'Длинный многоногий','boss-long_arms':'Длинный многорукий'};
const json=async path=>{const response=await fetch(new URL(path,root));if(!response.ok)throw Error('HTTP '+response.status);return response.json();};
let unit=null,simulation=null,renderer,scene,camera,group,height=2.5;
function report(error){state.dataset.state='error';state.textContent=String(error.message??error);}
function cameraView(){
 if(!renderer||!unit)return;
 const w=Math.max(1,viewport.clientWidth),h=Math.max(1,viewport.clientHeight),aspect=w/h;
 renderer.setSize(w,h,false);
 const span=Math.max(height*1.25,2.2/Math.min(1,aspect)),angle=Number($('view').value)*Math.PI/180;
 camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;
 const z=-(simulation?.snapshot().walk?.distance??0);
 camera.position.set(Math.sin(angle)*7,height*.63,z+Math.cos(angle)*7);camera.lookAt(0,height*.50,z);camera.updateProjectionMatrix();
 $('view-value').textContent=$('view').value+'°';
 renderer.render(scene,camera);
}
function redraw(){
 if(!unit)return;
 const pose=simulation.snapshot();
 for(const child of [...group.children]){group.remove(child);child.geometry.dispose();child.material.dispose();}
 height=Math.max(1,...pose.segments.map(p=>Math.max(p.a[1],p.b[1])+p.radius));
 const extra=new Set(unit.limbs.limbs.filter(l=>l.id.endsWith('.2')).flatMap(l=>l.chain));
 for(const p of pose.segments){
  const a=new T.Vector3(...p.a),b=new T.Vector3(...p.b),axis=b.clone().sub(a),length=axis.length();
  const geometry=length>1e-8?new T.CapsuleGeometry(p.radius,length,6,12):new T.SphereGeometry(p.radius,16,12);
  const material=new T.MeshStandardMaterial({color:p.id===joint.value?0xd25348:extra.has(p.id)?0x63a48c:0xc2b18a,roughness:.86});
  const mesh=new T.Mesh(geometry,material);mesh.position.copy(a).add(b).multiplyScalar(.5);
  if(length>1e-8)mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
  group.add(mesh);
 }
 const support=pose.support;
 if($('show-support').checked){
  const line=points=>{const geometry=new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p)));group.add(new T.Line(geometry,new T.LineBasicMaterial({color:0x79c6dc})));};
  if(support.hull.length){const hull=support.hull.map(([x,z])=>[x,.012,z]);line([...hull,hull[0]]);}
  if(support.centerOfMass){const [x,y,z]=support.centerOfMass;line([[x,.015,z],[x,y,z]]);const marker=new T.Mesh(new T.SphereGeometry(.045,12,8),new T.MeshBasicMaterial({color:0x79c6dc}));marker.position.set(x,y,z);group.add(marker);}
 }
 const health=pose.health,part=health.segments.find(p=>p.id===joint.value);
 state.dataset.state='ready';state.dataset.unit=unit.document.id;state.dataset.segments=String(pose.segments.length);
 state.dataset.planted=String(pose.planted.length);state.dataset.tick=String(pose.tick);state.dataset.lost=String(health.lostSegments);
 $('support-summary').textContent='Опоры: '+pose.planted.length+' · запас: '+(support.margin===null?'нет контакта':(support.margin*100).toFixed(1)+' см');
 $('unit-health').textContent='Выносливость '+Math.ceil(health.endurance)+' / '+Math.ceil(health.maxEndurance)+' · '+(health.cause?'выбыл ('+health.cause+')':'активен')+' · '+(pose.tick/60).toFixed(1)+' с · утечки '+pose.oil.wounds.length+' / капли '+pose.emitted;
 $('segment-health').textContent=part?part.id+' · '+part.hp+' / '+part.maxHp+' HP'+(part.attached?'':' · отделён'):'';
 for(const id of ['hit-one','hit-five'])$(id).disabled=!part?.attached||part.hp===0||health.cause!==null;
 $('advance-time').disabled=false;$('restore-unit').disabled=false;
 const walk=pose.walk;
 state.dataset.walkDistance=String(walk?.distance??0);state.dataset.walkSteps=String(walk?.steps??0);
 state.dataset.walkSwing=walk?.swing??'';state.dataset.walkStopped=String(walk?.stopped??false);
 state.dataset.walkPreparing=walk?.preparing??'';state.dataset.preparationTicks=String(walk?.preparationTicks??0);
 state.dataset.liftMargin=walk?.liftMargin==null?'':String(walk.liftMargin);
 state.dataset.stanceMargin=walk?.stanceMargin==null?'':String(walk.stanceMargin);
 state.dataset.reachError=String(walk?.reachError??0);
 $('walk-status').textContent=walk?'Путь '+walk.distance.toFixed(2)+' м · шаги '+walk.steps+' · '+(walk.stopped?'недостаточно опор':walk.preparing?'перенос веса перед '+walk.preparing:walk.swing?'перенос '+walk.swing:'все стопы опущены')+' · смещение '+(Math.hypot(...walk.balanceOffset)*100).toFixed(1)+' см · '+(walk.preparing?'прогноз запаса опоры ':'запас опорных стоп ')+(walk.stanceMargin===null?'нет опоры':(walk.stanceMargin*100).toFixed(1)+' см')+(walk.liftMargin!==null?' · запас перед подъёмом '+(walk.liftMargin*100).toFixed(1)+' см':'')+' · ошибка IK '+(walk.reachError*100).toFixed(3)+' см':'Ручная поза';
 for(const id of ['walk-step','walk-second'])$(id).disabled=health.cause!==null;
 const arms=pose.limbs.filter(l=>l.role==='arm'&&l.attack).length,legs=pose.limbs.filter(l=>l.role==='leg'&&l.support).length;
 $('rig-summary').textContent=pose.segments.length+' сегм. · '+arms+' атакующих рук · '+legs+' опорных ног · '+height.toFixed(2)+' м';
 cameraView();
}
function controls(){
 const def=unit.joints.get(joint.value),value=angles.get(joint.value)??[0,0,0],box=$('angles');
 box.replaceChildren();
 for(const [i,name] of ['X','Y','Z'].entries()){
  const label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input');
  label.textContent=name+' ';input.type='range';input.min=String(def.min[i]*180/Math.PI);input.max=String(def.max[i]*180/Math.PI);input.step='any';
  input.value=String(value[i]*180/Math.PI);input.disabled=def.min[i]===def.max[i];input.setAttribute('aria-label','Угол '+name);
  out.textContent=Number(input.value).toFixed(1)+'°';label.append(out,input);box.append(label);
  input.oninput=()=>{const next=[...(angles.get(joint.value)??[0,0,0])];next[i]=Number(input.value)*Math.PI/180;angles.set(joint.value,next);simulation.setAngles(angles);out.textContent=Number(input.value).toFixed(1)+'°';redraw();};
 }
}
async function load(id,entry){
 select.disabled=true;state.dataset.state='loading';
 try{
  if(!cache.has(id)){const value=compileUnitAnatomy(await json(entry.anatomy));if(value.document.id!==id||value.document.model!==entry.model)throw Error('Несоответствие каталога');cache.set(id,value);}
  unit=cache.get(id);simulation=new UnitRigState(unit);angles.clear();$('damage-feedback').textContent='';joint.replaceChildren(...unit.anatomy.segments.map(p=>new Option(p.id,p.id)));joint.value=unit.anatomy.rootId;controls();redraw();$('reset-pose').disabled=false;
 }catch(error){report(error);}finally{select.disabled=false;}
}
try{
 renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(2,devicePixelRatio));viewport.append(renderer.domElement);
 scene=new T.Scene();scene.background=new T.Color(0x171c1b);camera=new T.OrthographicCamera(-2,2,2,-2,.01,50);
 scene.add(new T.HemisphereLight(0xfff0d7,0x414c48,2.3));const light=new T.DirectionalLight(0xffffff,2);light.position.set(3,5,4);scene.add(light);
 scene.add(new T.GridHelper(8,16,0x798273,0x39463d));group=new T.Group();scene.add(group);
 const catalog=await json('catalog.json');
 select.replaceChildren(...Object.keys(catalog.units).map(id=>new Option(labels[id]??id,id)));
 select.onchange=()=>{void load(select.value,catalog.units[select.value]);};
 joint.onchange=()=>{controls();redraw();};$('view').oninput=cameraView;
 $('reset-pose').onclick=()=>{angles.clear();simulation.setAngles(angles);controls();redraw();};
 const walk=ticks=>{try{simulation.walk(ticks);redraw();}catch(error){report(error);}};
 $('walk-step').onclick=()=>walk(6);$('walk-second').onclick=()=>walk(60);
 $('show-support').onchange=redraw;
 const hit=amount=>{if(!simulation)return;const result=simulation.hit(joint.value,amount);$('damage-feedback').textContent=result?'Урон '+result.damage.amount+' · отделено '+result.detached.length:'Удар отклонён (HP, состояние или интервал)';redraw();};
 $('hit-one').onclick=()=>hit(1);$('hit-five').onclick=()=>hit(5);
 $('advance-time').onclick=()=>{simulation.advance(60);$('damage-feedback').textContent='';redraw();};
 $('restore-unit').onclick=()=>{simulation=new UnitRigState(unit);angles.clear();$('damage-feedback').textContent='';controls();redraw();};
 addEventListener('resize',cameraView);
 await load(select.value,catalog.units[select.value]);
}catch(error){report(error);}
