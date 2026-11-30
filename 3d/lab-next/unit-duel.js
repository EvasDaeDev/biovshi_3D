import * as T from 'three';
import RAPIER from '@rapier';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {compileUnitCombatProfile} from '../core/dist/combat/unit-combat-profile.js';
import {loadRigidUnitModel} from './unit-model.js';
import {UnitDuelWorld} from './unit-duel-world.js';
const $=id=>document.getElementById(id),root=new URL('./units/',import.meta.url),state=$('duel-state'),viewport=$('viewport');
const json=async path=>{const r=await fetch(new URL(path,root));if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
const colors=[0xc9ad77,0x71a9c5],labels={'boss-brute':'Громила','boss-long':'Длинный','boss-legs':'Многоногий','boss-arms':'Многорукий','boss-long_legs':'Длинный многоногий','boss-long_arms':'Длинный многорукий'};
const cache=new Map(),meshes=new Map(),geometry=new Map(),materials=new Map(),up=new T.Vector3(0,1,0),a=new T.Vector3(),b=new T.Vector3(),axis=new T.Vector3();
let models=[],renderer,scene,camera,duel,catalog,running=false,loading=false,clock=0,carry=0,frame=0,height=2.5;
function report(e){running=false;state.dataset.state='error';state.textContent=String(e.message??e);$('run-duel').textContent='Запустить';}
function view(){
 if(!renderer)return;
 const w=Math.max(1,viewport.clientWidth),h=Math.max(1,viewport.clientHeight),aspect=w/h,span=Math.max(3.2,height*1.35,4.4/aspect),angle=Number($('view').value)*Math.PI/180;
 renderer.setSize(w,h,false);camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;
 camera.position.set(Math.sin(angle)*7,height*.65+1,Math.cos(angle)*7);camera.lookAt(0,height*.45,0);camera.updateProjectionMatrix();renderer.render(scene,camera);
}
function releaseMesh(mesh){scene.remove(mesh);if(mesh.isGroup)mesh.traverse(m=>{if(m.isMesh)m.material.dispose();});}
function meshPart(key,p,color,seen,owner){
 seen.add(key);a.set(...p.a);b.set(...p.b);axis.subVectors(b,a);const length=axis.length(),signature=p.radius.toFixed(6)+':'+length.toFixed(6);
 let mesh=meshes.get(key),model=$('duel-models').checked?models[owner]:null;
 if(mesh&&!!mesh.isGroup!==!!model){releaseMesh(mesh);meshes.delete(key);mesh=null;}
 if(model){if(!mesh){mesh=model.create(p,[0,0,-1]);meshes.set(key,mesh);scene.add(mesh);}else model.update(mesh,p,[0,0,-1]);return;}
 if(!mesh){
  if(!geometry.has(signature))geometry.set(signature,length>1e-8?new T.CapsuleGeometry(p.radius,length,4,8):new T.SphereGeometry(p.radius,12,8));
  if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.88}));
  mesh=new T.Mesh(geometry.get(signature),materials.get(color));meshes.set(key,mesh);scene.add(mesh);
 }
 mesh.position.copy(a).add(b).multiplyScalar(.5);
 if(length>1e-8)mesh.quaternion.setFromUnitVectors(up,axis.normalize());
}
function segmentOptions(s){
 const actor=s.actors.find(a=>a.id===Number($('damage-actor').value)),select=$('damage-segment'),old=select.value;
 const live=actor.rig.health.segments.filter(p=>p.attached&&p.hp>0);
 const signature=actor.id+':'+live.map(p=>p.id).join(',');
 if(select.dataset.signature!==signature){select.replaceChildren(...live.map(p=>new Option(p.id,p.id)));if(live.some(p=>p.id===old))select.value=old;select.dataset.signature=signature;}
 const disabled=!!actor.fall||!live.length;for(const id of ['damage-one','damage-cut'])$(id).disabled=disabled;
}
function redraw(){
 const s=duel.snapshot(),seen=new Set();height=2.5;
 for(const actor of s.actors){
  const suffix=actor.id===0?'a':'b',parts=actor.physical?.parts??actor.rig.segments;
  for(const p of parts){height=Math.max(height,p.a[1]+p.radius,p.b[1]+p.radius);meshPart(actor.id+':'+p.id,p,colors[actor.id],seen,actor.id);}
  const h=actor.rig.health,st=actor.stamina;
  $('health-'+suffix).textContent='Выносливость '+Math.ceil(h.endurance)+' / '+Math.ceil(h.maxEndurance)+' · потеряно '+h.lostSegments+' · '+(actor.fall?'выбыл: '+actor.fall:'активен');
  $('stamina-'+suffix).max=st.maximum;$('stamina-'+suffix).value=st.current;
  $('strike-'+suffix).textContent='Стамина '+Math.ceil(st.current)+' / '+Math.ceil(st.maximum)+' · '+({hold:'стойка',approach:'сближение',retreat:'отход',rest:'восстановление',attack:'атака',turn:'разворот',circle:'обход',recover:'восстановление конечности'}[actor.intent])+' · давление '+Math.round(actor.pressure)+(actor.countering?' · контратака':'')+' · '+(actor.strikes.map(v=>v.limbId+' '+v.phase).join(', ')||'нет атаки');
  $('attack-'+suffix).disabled=!!actor.fall||s.actors.some(v=>v.id!==actor.id&&v.fall);
 }
 for(const branch of s.branches)for(const p of branch.parts)meshPart('branch:'+branch.id+':'+p.id,p,0x777e76,seen,branch.fighterId);
 for(const [key,mesh] of meshes)if(!seen.has(key)){releaseMesh(mesh);meshes.delete(key);}
 state.dataset.state='ready';state.dataset.tick=String(s.tick);state.dataset.contacts=String(s.contacts);state.dataset.hits=String(s.hits);state.dataset.falls=String(s.actors.filter(a=>a.fall).length);state.dataset.dynamicBodies=String(s.actors.reduce((n,a)=>n+(a.physical?.dynamicBodies??0),0));state.dataset.blockedSteps=String(s.actors.reduce((n,a)=>n+a.blockedSteps,0));state.dataset.branches=String(s.branches.length);state.dataset.detachedDynamic=String(s.branches.filter(b=>!b.settled).length);
 state.textContent=(s.tick/60).toFixed(1)+' с · контакты '+s.contacts+' · попадания '+s.hits;
 segmentOptions(s);view();
}
async function load(id){
 if(!cache.has(id)){const entry=catalog.units[id],unit=compileUnitAnatomy(await json(entry.anatomy)),profile=compileUnitCombatProfile(await json(entry.behavior));if(unit.document.id!==id||unit.document.model!==entry.model)throw Error('Несоответствие каталога');cache.set(id,{unit,profile});}
 return cache.get(id);
}
function disposeVisuals(){for(const mesh of meshes.values())releaseMesh(mesh);for(const model of models)model?.dispose();models=[];meshes.clear();for(const g of geometry.values())g.dispose();geometry.clear();for(const m of materials.values())m.dispose();materials.clear();}
async function reset(){
 if(loading)return;loading=true;running=false;$('run-duel').textContent='Запустить';state.dataset.state='loading';
 for(const id of ['reset-duel','run-duel','step-duel','attack-a','attack-b','damage-one','damage-cut','unit-a','unit-b','distance'])$(id).disabled=true;
 try{
  const ids=[$('unit-a').value,$('unit-b').value],units=await Promise.all(ids.map(load)),gap=Number($('distance').value);
  duel?.dispose();disposeVisuals();
  if($('duel-models').checked){models=await Promise.all(units.map(async ({unit})=>{try{return (await loadRigidUnitModel(unit)).model;}catch{return null;}}));}
  $('duel-model-status').textContent=$('duel-models').checked?'GLB: '+models.filter(Boolean).length+' / 2 совместимы, остальные — капсулы':'Капсулы';
  duel=new UnitDuelWorld(RAPIER,units.map(({unit,profile},id)=>({id,unit,profile,offset:[(id-.5)*gap,0],yaw:id===0?Math.PI/2:-Math.PI/2})));
  $('name-a').textContent='A · '+(labels[ids[0]]??ids[0]);$('name-b').textContent='B · '+(labels[ids[1]]??ids[1]);$('duel-feedback').textContent='';
  carry=0;clock=0;redraw();for(const id of ['reset-duel','run-duel','step-duel','unit-a','unit-b','distance'])$(id).disabled=false;
 }catch(e){report(e);}finally{loading=false;}
}
function advance(ticks){try{if(!duel||loading)return;duel.step(ticks,$('auto-attack').checked,$('auto-attack').checked&&$('auto-move').checked,$('auto-maneuver').checked);redraw();}catch(e){report(e);}}
function animate(now){frame=requestAnimationFrame(animate);if(!running){clock=now;return;}if(!clock)clock=now;carry+=Math.min(.1,(now-clock)/1000);clock=now;const ticks=Math.min(6,Math.floor(carry*60));if(ticks){carry-=ticks/60;advance(ticks);}}
try{
 await RAPIER.init();catalog=await json('catalog.json');renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));viewport.append(renderer.domElement);
 scene=new T.Scene();scene.background=new T.Color(0x171c1b);camera=new T.OrthographicCamera(-2,2,2,-2,.01,50);
 scene.add(new T.HemisphereLight(0xfff0d7,0x414c48,2.3));const light=new T.DirectionalLight(0xffffff,2);light.position.set(3,5,4);scene.add(light,new T.GridHelper(8,16,0x798273,0x39463d));
 for(const suffix of ['a','b'])$('unit-'+suffix).replaceChildren(...Object.keys(catalog.units).map(id=>new Option(labels[id]??id,id)));
 $('unit-a').value='boss-arms';$('unit-b').value='boss-brute';
 $('reset-duel').onclick=reset;$('distance').oninput=()=>$('distance-value').textContent=$('distance').value;
 $('run-duel').onclick=()=>{running=!running;clock=0;carry=0;$('run-duel').textContent=running?'Пауза':'Запустить';};
 $('step-duel').onclick=()=>advance(60);for(const [id,suffix] of ['a','b'].entries())$('attack-'+suffix).onclick=()=>{try{$('duel-feedback').textContent=duel.autoAttack(id)?'Атака принята':'Нет доступной атаки';redraw();}catch(e){report(e);}};
 $('damage-actor').onchange=()=>segmentOptions(duel.snapshot());
 const damage=amount=>{try{duel.diagnosticDamage(Number($('damage-actor').value),$('damage-segment').value,amount);redraw();}catch(e){report(e);}};
 $('damage-one').onclick=()=>damage(1);$('damage-cut').onclick=()=>damage(999);
 $('view').oninput=view;addEventListener('resize',view);
 addEventListener('pagehide',()=>{cancelAnimationFrame(frame);duel?.dispose();disposeVisuals();renderer.dispose();},{once:true});
 await reset();frame=requestAnimationFrame(animate);
}catch(e){report(e);}
