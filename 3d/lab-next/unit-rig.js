import {readAnatomyDraft,saveAnatomyDraft,clearAnatomyDraft} from './anatomy-draft.js';
import {loadPublishedUnit} from './published-units.js';
import {physicalCapsule} from '../core/dist/rig/shared-anatomy.js';
import {pairNumber,anglePair} from './editor-number.js';
import {editDimension} from './segment-dimensions.js';
import {createParentOverlay,parentRelation} from './editor-parent-link.js';
import {embeddedEditor,registerEditorSession,notifyEditorModified} from './editor-workspace.js';
import {movedAttachment} from './anatomy-gizmo.js';
import {standardUnit} from '../core/dist/session/standard-unit.js';
import {DEFAULT_UNIT_COMBAT_PROFILE} from '../core/dist/combat/unit-combat-profile.js';
import {createEditorHistory,bindEditorHistory,oppositeSegment,mirrorPoint,mirrorRotation} from './editor-history.js';
import {createEditorViewport} from './editor-viewport.js';
import * as T from 'three';
import {TransformControls} from './vendor/TransformControls.js';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {compileBossVariant} from '../core/dist/session/boss-variant.js';
import {createExtensionPoseEditor} from './extension-pose-editor.js';
import {loadP4AnatomyModel} from './p4-anatomy-model.js';
import {unitCapabilities} from '../core/dist/session/unit-capabilities.js';
import {loadRigidUnitModel} from './unit-model.js';
import {compileUnitDraft,editUnitSegment,cloneUnitLimb,exportUnitDraft,reparentUnitSegment,addUnitSegment,removeUnitParts} from './unit-authoring.js';
import {UnitRigState} from '../core/dist/session/unit-rig-state.js';
import RAPIER from '@rapier';
import {UnitRagdollWorld} from './unit-ragdoll.js';
import {UnitDetachedWorld} from './unit-detached.js';
import {UnitFallMonitor} from '../core/dist/rig/unit-fall-monitor.js';
const $=id=>document.getElementById(id);
const root=new URL('./units/',import.meta.url);
const query=new URLSearchParams(location.search),p4=query.get('p4')==='1';
if(embeddedEditor()){document.body.classList.add('embedded-editor');$('rig-diagnostics').open=false;$('authoring').open=true;}
if(p4)$('anatomy-mode').textContent='Анатомии на базе P4 · номинальные размеры (в бою масштаб ×1,5 от пациента) · предварительные позы · не продуктовая боевая симуляция';
const state=$('rig-state'),select=$('unit'),joint=$('joint'),viewport=$('viewport'),angles=new Map(),cache=new Map();
const labels={'boss-brute':'Громила','boss-long':'Длинный','boss-legs':'Многоногий','boss-arms':'Многорукий','boss-long_legs':'Длинный многоногий','boss-long_arms':'Длинный многорукий'};
const json=async path=>{const response=await fetch(new URL(path,root));if(!response.ok)throw Error('HTTP '+response.status);return response.json();};
let unit=null,profile=null,simulation=null,renderer,scene,camera,group,height=2.5,fall=null,detached=null,editorView;
const history=createEditorHistory(),dimensionControls=new Map();
let gizmo,gizmoAnchor,gizmoTarget,gizmoMode='translate',gizmoStart=null,gizmoPreview=null,stockAnatomy=null,stockBehavior=null,draftConflict=false,parentOverlay;
const monitor=new UnitFallMonitor();
const extensionEditor=createExtensionPoseEditor({onPreview:(profile,slot)=>{clearFall();simulation=new UnitRigState(unit);simulation.setExtensionPose(profile,slot);monitor.reset();redraw();},onExit:()=>{clearFall();simulation=new UnitRigState(unit);angles.clear();controls();resetMonitor();redraw();},onExport:download,onEdit:(before,key)=>recordEdit({...editSnapshot(),extension:before},key),onEnd:()=>history.end()});
$('base-pose-nav').hidden=!p4;
let capabilities=null,rigidModel=null,modelRevision=0;
function clearVisualModel(){modelRevision++;rigidModel?.dispose();rigidModel=null;$('model-preview').checked=false;$('model-preview').disabled=true;$('model-status').textContent='Капсулы: GLB не проверен';}
async function checkVisualModel(file){
 const current=unit,revision=++modelRevision;$('model-status').textContent='Проверка GLB…';
 try{const result=await (p4?loadP4AnatomyModel(current,file):loadRigidUnitModel(current,file));if(revision!==modelRevision||unit!==current){result.model?.dispose();return;}
  rigidModel?.dispose();rigidModel=result.model;const r=result.report;
  $('model-preview').disabled=!rigidModel;$('model-preview').checked=!!rigidModel;
  $('model-status').textContent=rigidModel?'GLB совместим: '+r.nodes.size+' сегм.':'GLB несовместим: отсутствуют '+r.missing.length+', лишние '+r.extra.length+', дубликаты '+r.duplicates.length+', метаданные '+r.invalid.length;
  redraw();
 }catch(e){if(revision!==modelRevision)return;$('model-status').textContent='GLB: '+String(e.message??e);}
}
let fallReason='';
const fallLabels={'manual':'ручной запуск','incapacitated':'потеря сознания','insufficient-legs':'недостаточно рабочих ног','no-contact':'нет контакта с полом','unstable':'потеря равновесия'};
function clearFall(){fall?.dispose();fall=null;detached?.dispose();detached=null;fallReason='';monitor.reset();$('fall-status').textContent='';}
function startFall(reason){
 if(fall||!simulation)return;
 const handoff=simulation.handoff();
 if(!handoff.pose.length)return;
 detached??=new UnitDetachedWorld(RAPIER);
 fall=new UnitRagdollWorld(RAPIER,unit,handoff,detached);fallReason=reason;
}
function checkFall(){
 if(!fall&&simulation&&$('auto-fall').checked){
  const next=monitor.observe(simulation.snapshot());
  if(next.reason)startFall(next.reason);
 }
}
function resetMonitor(){monitor.reset();checkFall();}
function advanceDiagnostic(ticks,walking){
 if(!simulation||fall)return;
 if(!$('auto-fall').checked){
  if(walking)simulation.walk(ticks);else simulation.advance(ticks);
  if(detached?.active)detached.step(ticks);
  return;
 }
 checkFall();
 for(let i=0;i<ticks;i++){
  // The transition occurs on the precise triggering tick; the remaining
  // requested time belongs to Rapier, not to the old kinematic pose.
  if(fall){fall.step(ticks-i);break;}
  if(walking)simulation.walk(1);else simulation.advance(1);
  if(detached?.active)detached.step(1);
  checkFall();
 }
}
function report(error){state.dataset.state='error';state.textContent=String(error.message??error);}
function cameraView(){
 if(!renderer||!unit)return;
 const parts=fall?.snapshot().parts;
 const z=parts?.length?parts.reduce((sum,p)=>sum+(p.a[2]+p.b[2])*.5,0)/parts.length:-(simulation?.snapshot().walk?.distance??0);
 const x=parts?.length?parts.reduce((sum,p)=>sum+(p.a[0]+p.b[0])*.5,0)/parts.length:0;
 if(!gizmoStart)editorView.frame(height,x,z);camera=editorView.camera();if(gizmo)gizmo.camera=camera;renderer.render(scene,camera);
}
function redraw(){
 if(!unit)return;
 const pose=(gizmoPreview?.simulation??simulation).snapshot(),physical=fall?.snapshot();
 const parts=physical?.parts??pose.segments;
 const byId=new Map(parts.map(p=>[p.id,p]));
 parentOverlay.update(joint.value,parentRelation(joint.value,unit.transforms,id=>byId.get(id)),!fall,joint.value===unit.transforms.rootId);
 for(const child of [...group.children]){group.remove(child);if(child.isGroup){child.traverse(m=>{if(m.isMesh)m.material.dispose();});}else{child.geometry.dispose();child.material.dispose();}}
 height=Math.max(1,...parts.map(p=>Math.max(p.a[1],p.b[1])+p.radius));
 const extra=new Set(unit.limbs.limbs.filter(l=>l.id.endsWith('.2')).flatMap(l=>l.chain));
 const remains=detached?.snapshot()??[];
 const detachedIds=new Set(remains.flatMap(b=>b.parts.map(p=>p.id)));
 for(const p of [...parts,...remains.flatMap(b=>b.parts)]){
  const all=[...parts,...remains.flatMap(b=>b.parts)],useModel=rigidModel&&$('model-preview').checked;
  if(useModel&&$('show-geometry').checked)group.add(rigidModel.create(p,[0,0,-1],p.id===joint.value,all,unit.document.visualDimensions?.[p.id]));
  const a=new T.Vector3(...p.a),b=new T.Vector3(...p.b),axis=b.clone().sub(a),length=axis.length();
  const visual=unit.document.visualDimensions?.[p.id],vr=visual?.radius??p.radius,vl=visual?.length??length;
  const geometry=vl>1e-8?new T.CapsuleGeometry(vr,vl,6,12):new T.SphereGeometry(vr,16,12);
  const material=new T.MeshStandardMaterial({color:detachedIds.has(p.id)?0x777e76:p.id===joint.value?0xb5eda0:0xb1c6bd,roughness:.55});
  const mesh=new T.Mesh(geometry,material);mesh.position.copy(a).add(b).multiplyScalar(.5);
  if(length>1e-8)mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
  mesh.userData.segmentId=p.id;if(!useModel&&$('show-geometry').checked)group.add(mesh);
  if($('show-colliders').checked){
   const cap=physicalCapsule(p),ca=new T.Vector3(...cap.a),cb=new T.Vector3(...cap.b),axis=cb.clone().sub(ca),length=axis.length();
   const shape=length>1e-8?new T.CapsuleGeometry(cap.radius,length,6,12):new T.SphereGeometry(cap.radius,16,12);
   const outline=new T.LineSegments(new T.WireframeGeometry(shape),new T.LineBasicMaterial({color:0x63d6ef,transparent:true,opacity:p.id===joint.value ? .94 : .38,depthTest:false}));shape.dispose();
   outline.position.copy(ca).lerp(cb,.5);if(length>1e-8)outline.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());outline.userData.segmentId=p.id;outline.renderOrder=2;group.add(outline);
  }
  if(!mesh.parent){geometry.dispose();material.dispose();}
  if($('show-bones').checked&&length>1e-8){const bone=new T.Line(new T.BufferGeometry().setFromPoints([a,b]),new T.LineBasicMaterial({color:0xffbc72,depthTest:false}));bone.renderOrder=3;bone.userData.segmentId=p.id;group.add(bone);}
 }
 const support=pose.support;
 if(!fall&&$('show-support').checked){
  const line=points=>{const geometry=new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p)));group.add(new T.Line(geometry,new T.LineBasicMaterial({color:0x79c6dc})));};
  if(support.hull.length){const hull=support.hull.map(([x,z])=>[x,.012,z]);line([...hull,hull[0]]);}
  if(support.centerOfMass){const [x,y,z]=support.centerOfMass;line([[x,.015,z],[x,y,z]]);const marker=new T.Mesh(new T.SphereGeometry(.045,12,8),new T.MeshBasicMaterial({color:0x79c6dc}));marker.position.set(x,y,z);group.add(marker);}
 }
 const health=pose.health,part=health.segments.find(p=>p.id===joint.value);
 state.dataset.state='ready';state.dataset.unit=unit.document.id;state.dataset.segments=String(pose.segments.length);
 state.dataset.planted=String(pose.planted.length);state.dataset.tick=String(pose.tick);state.dataset.lost=String(health.lostSegments);
 $('support-summary').textContent=fall?'Физический режим: опоры ходьбы отключены':'Опоры: '+pose.planted.length+' · запас: '+(support.margin===null?'нет контакта':(support.margin*100).toFixed(1)+' см');
 $('unit-health').textContent='Выносливость '+Math.ceil(health.endurance)+' / '+Math.ceil(health.maxEndurance)+' · '+(health.cause?'выбыл ('+health.cause+')':'активен')+' · '+(pose.tick/60).toFixed(1)+' с · повреждения '+pose.oil.wounds.length+' / капли '+pose.emitted;
 $('segment-health').textContent=part?part.id+' · '+part.hp+' / '+part.maxHp+' HP'+(part.attached?'':' · отделён'):'';
 for(const id of ['hit-one','hit-five'])$(id).disabled=!!fall||!part?.attached||part.hp===0||health.cause!==null;
 $('advance-time').disabled=!!fall;$('restore-unit').disabled=false;
 $('fall-unit').disabled=!!fall||!parts.length;$('fall-step').disabled=!fall||!!physical?.settled&&!detached?.active;
 $('reset-pose').disabled=!!fall;
 for(const slider of $('angles').querySelectorAll('input'))if(fall)slider.disabled=true;
 state.dataset.detachedBranches=String(remains.length);state.dataset.detachedSegments=String(detachedIds.size);state.dataset.detachedDynamic=String(remains.filter(b=>!b.settled).length);
 $('detached-status').textContent='Отделённые ветви: '+remains.length+' · сегментов '+detachedIds.size+' · динамических '+remains.filter(b=>!b.settled).length;
 state.dataset.fall=physical?(physical.settled?'settled':'dynamic'):'idle';
 state.dataset.fallBodies=String(physical?.dynamicBodies??0);state.dataset.fallJoints=String(physical?.joints??0);state.dataset.fallHinges=String(physical?.hinges??0);state.dataset.fallAngularLimits=String(physical?.angularLimits??0);state.dataset.fallTicks=String(physical?.age??0);
 const warning=monitor.snapshot();
 state.dataset.fallSettleReason=physical?.settleReason??'';state.dataset.fallReason=fallReason;state.dataset.fallPending=warning.pending??'';state.dataset.fallPendingTicks=String(warning.ticks);
 $('auto-fall').disabled=!!fall;
 $('fall-status').textContent=physical?(fallLabels[fallReason]+' · '+(physical.settled?(physical.settleReason==='deadline'?'Статика · лимит 5 с':'Покой · геометрия сохранена'):'Падение · '+(physical.age/60).toFixed(1)+' с · тел '+physical.dynamicBodies+' · суставов '+physical.joints+' · шарниров '+physical.hinges+' · многоосевых '+physical.angularLimits)):warning.pending?'Риск: '+fallLabels[warning.pending]+' · '+warning.ticks+' тиков':'';
 const walk=pose.walk;
 state.dataset.walkDistance=String(walk?.distance??0);state.dataset.walkSteps=String(walk?.steps??0);
 state.dataset.walkSwing=walk?.swing??'';state.dataset.walkStopped=String(walk?.stopped??false);
 state.dataset.walkPreparing=walk?.preparing??'';state.dataset.preparationTicks=String(walk?.preparationTicks??0);
 state.dataset.liftMargin=walk?.liftMargin==null?'':String(walk.liftMargin);
 state.dataset.stanceMargin=walk?.stanceMargin==null?'':String(walk.stanceMargin);
 state.dataset.reachError=String(walk?.reachError??0);
 $('walk-status').textContent=walk?'Путь '+walk.distance.toFixed(2)+' м · шаги '+walk.steps+' · '+(walk.stopped?'недостаточно опор':walk.preparing?'перенос веса перед '+walk.preparing:walk.swing?'перенос '+walk.swing:'все стопы опущены')+' · смещение '+(Math.hypot(...walk.balanceOffset)*100).toFixed(1)+' см · '+(walk.preparing?'прогноз запаса опоры ':'запас опорных стоп ')+(walk.stanceMargin===null?'нет опоры':(walk.stanceMargin*100).toFixed(1)+' см')+(walk.liftMargin!==null?' · запас перед подъёмом '+(walk.liftMargin*100).toFixed(1)+' см':'')+' · ошибка IK '+(walk.reachError*100).toFixed(3)+' см':'Ручная поза';
 for(const id of ['walk-step','walk-second'])$(id).disabled=!!fall||health.cause!==null||capabilities?.walking===false;
 const arms=pose.limbs.filter(l=>l.role==='arm'&&l.attack).length,legs=pose.limbs.filter(l=>l.role==='leg'&&l.support).length;
 $('rig-summary').textContent=pose.segments.length+' сегм. · '+arms+' атакующих рук · '+legs+' опорных ног · '+height.toFixed(2)+' м';
 syncGizmo();cameraView();
}
function controls(){
 const def=unit.joints.get(joint.value),value=angles.get(joint.value)??[0,0,0],box=$('angles');
 box.replaceChildren();
 for(const [i,name] of ['X','Y','Z'].entries()){
  anglePair(box,'Угол '+name,def.min[i]*180/Math.PI,def.max[i]*180/Math.PI,value[i]*180/Math.PI,!!fall||def.min[i]===def.max[i],v=>{
   const before=editSnapshot();extensionEditor.leavePreview();const next=[...(angles.get(joint.value)??[0,0,0])];next[i]=v*Math.PI/180;setJointAngle(joint.value,next);simulation.setAngles(angles);resetMonitor();recordEdit(before,'angle:'+joint.value+':'+i);redraw();
  },()=>history.end());
 }
}
function showDraft(){
 $('anatomy-json').value=JSON.stringify(unit.document,null,2);$('behavior-json').value=JSON.stringify(profile,null,2);
 const source=$('clone-source');source.replaceChildren(...unit.limbs.limbs.map(l=>new Option(l.id,l.id)));$('author-status').textContent='Конфигурация загружена; изменения действуют только на стенде.';
 capabilities=unitCapabilities(unit);$('capability-status').textContent=(capabilities.walking?'Ходьба: поддерживается':'Ходьба: '+capabilities.walkIssue)+' · атакующие цепи '+capabilities.attackChains.length+' · неподдерживаемые '+(capabilities.unsupportedChains.join(', ')||'нет');
 segmentDraft();
}
function syncDimensions(skip=null){
 if(!unit)return;
 const id=joint.value,p=unit.anatomy.get(id),visual=unit.document.visualDimensions?.[id];
 if(!p)return;
 const values={'author-radius':p.collider?.radius??p.radius,'collider-axis':p.collider?.length??p.nominalLength,'author-length':p.nominalLength,'author-hp':unit.damage.get(id).maxHp,'visual-radius':visual?.radius??p.radius,'visual-length':visual?.length??p.nominalLength};
 for(const [id,value] of Object.entries(values))if(id!==skip)dimensionControls.get(id)?.set(value);
 $('visual-length').disabled=$('visual-length-range').disabled=p.nominalLength===0;
 $('collider-axis').disabled=$('collider-axis-range').disabled=p.nominalLength===0;
 $('author-hp-range').max=String(Math.max(100,values['author-hp']));
 $('reset-visual-size').disabled=!visual;
 $('visual-size-hint').textContent=visual?'Независимые размеры GLB. Физические размеры не изменяются.':'GLB использует базовые размеры кости, а не размеры физического коллайдера.';
}
function applyDimensionDocument(doc,key,skip=null){
 const before=editSnapshot(),next=compileUnitDraft(doc,profile);
 if(JSON.stringify(next.unit.document)===JSON.stringify(unit.document))return true;
 const state=new UnitRigState(next.unit);
 for(const [id,value] of angles)angles.set(id,next.unit.joints.clamp(id,value));
 if(angles.size)state.setAngles(angles);
 clearFall();extensionEditor.leavePreview();unit=next.unit;simulation=state;
 // Do not rebuild controls or erase pending advanced fields on every keystroke.
 if(p4){extensionEditor.setUnit(unit,select.value,JSON.stringify(unit.document)===stockAnatomy);if(before.extension)try{extensionEditor.restore({...before.extension,active:false,stock:JSON.stringify(unit.document)===stockAnatomy});}catch{}}
 $('anatomy-json').value=JSON.stringify(unit.document,null,2);syncDimensions(skip);
 resetMonitor();redraw();recordEdit(before,key);
 $('dimension-status').textContent='Применено к выбранному сегменту.';
 return true;
}
function setupDimensions(){
 for(const [id,field] of Object.entries({'author-radius':'colliderRadius','collider-axis':'colliderLength','author-length':'nominalLength','author-hp':'hp','visual-radius':'visualRadius','visual-length':'visualLength'})){
  const number=$(id),range=$(id+'-range');
  dimensionControls.set(id,pairNumber(number,range,{onValue:value=>{
   if(!unit)return false;
   if(id==='author-hp')range.max=String(Math.max(100,value));
   try{const selected=joint.value,other=oppositeSegment(selected),peer=$('mirror-edit').checked&&other&&unit.anatomy.get(other)?other:null;
    return applyDimensionDocument(editDimension(unit.document,selected,field,value,peer),'dimension:'+selected+':'+field,id);
   }catch(e){$('dimension-status').textContent='Ошибка: '+String(e.message??e);return false;}
  },onEnd:()=>history.end()}));
 }
 $('reset-visual-size').onclick=()=>authorAction(()=>{
  const doc=structuredClone(unit.document),id=joint.value,other=oppositeSegment(id);
  if(!doc.visualDimensions)return;delete doc.visualDimensions[id];
  if($('mirror-edit').checked&&other)delete doc.visualDimensions[other];
  if(!Object.keys(doc.visualDimensions).length)delete doc.visualDimensions;
  applyDimensionDocument(doc,null);
 });
}
function segmentDraft(){
 if(!unit)return;const id=joint.value,p=unit.anatomy.get(id),j=unit.joints.get(id),link=unit.transforms.get(id);if(!p||!j||!link)return;
 $('author-mesh-key').value=unit.document.meshKeys?.[id]??id;
 syncDimensions();$('author-protected').checked=p.protected;
 $('author-offset').value=(link.offset??[0,0,0]).join(', ');
 for(const [field,parent] of [['damage-parent',p.parent],['transform-parent',link.parent]]){const el=$(field);el.replaceChildren(...unit.anatomy.segments.filter(v=>v.id!==id).map(v=>new Option(v.id,v.id)));el.disabled=parent===null;if(parent!==null)el.value=parent;}
 $('parent-t').value=String(link.parentT);$('child-t').value=String(link.childT);$('apply-parent').disabled=p.parent===null||link.parent===null;
 $('remove-part').disabled=p.parent===null||link.parent===null||unit.document.eyes===id;
 for(const field of ['bind','min','max'])$('author-'+field).value=j[field].map(v=>+(v*180/Math.PI).toFixed(6)).join(', ');
}
const vector=(id,scale=1)=>{const raw=$(id).value.split(',').map(v=>v.trim());if(raw.length!==3||raw.some(v=>!v||!Number.isFinite(Number(v))))throw Error('Введите три числа через запятую');return raw.map(v=>Number(v)*scale);};
function readDraft(){return {anatomy:JSON.parse($('anatomy-json').value),behavior:JSON.parse($('behavior-json').value)};}
function editSnapshot(){return {anatomy:unit.document,behavior:profile,angles:[...angles],extension:extensionEditor.snapshot()};}
function persistDraft(){if(!p4||!embeddedEditor()||draftConflict)return;try{if(JSON.stringify(unit.document)===stockAnatomy&&JSON.stringify(profile)===stockBehavior)clearAnatomyDraft(localStorage,select.value);else saveAnatomyDraft(localStorage,select.value,stockAnatomy,unit.document,profile);$('draft-status').textContent='Локальный черновик сохранён.';}catch(e){$('draft-status').textContent='Не удалось сохранить: '+e.message;}}
function recordEdit(before,key=null){history.record(before,editSnapshot(),key);refreshHistory();persistDraft();notifyEditorModified();}
function setJointAngle(id,next){angles.set(id,unit.joints.clamp(id,next));const other=oppositeSegment(id);if($('mirror-edit').checked&&other&&unit.joints.get(other))angles.set(other,unit.joints.clamp(other,mirrorRotation(next)));}
const refreshHistory=bindEditorHistory(history,()=>unit?editSnapshot():null,next=>{
 const now=editSnapshot();
 if(JSON.stringify(now.anatomy)!==JSON.stringify(next.anatomy)||JSON.stringify(now.behavior)!==JSON.stringify(next.behavior))installDraft(next.anatomy,next.behavior,false);
 extensionEditor.leavePreview();clearFall();angles.clear();for(const [id,value] of next.angles)angles.set(id,value);
 simulation=new UnitRigState(unit);simulation.setAngles(angles);resetMonitor();controls();if(p4)extensionEditor.restore(next.extension);redraw();$('author-status').textContent='История правок восстановлена; диагностика сброшена.';persistDraft();notifyEditorModified();
});
function installDraft(anatomy,behavior,record=true,keepModel=false){const before=editSnapshot();
 const next=compileUnitDraft(anatomy,behavior),nextState=new UnitRigState(next.unit),old=joint.value;
 const compatible=unit.document.model===next.unit.document.model&&JSON.stringify(unit.document.meshKeys??{})===JSON.stringify(next.unit.document.meshKeys??{})&&JSON.stringify(unit.transforms.links.map(l=>[l.id,l.parent]))===JSON.stringify(next.unit.transforms.links.map(l=>[l.id,l.parent]));
 clearFall();if(!compatible)clearVisualModel();unit=next.unit;profile=next.profile;simulation=nextState;angles.clear();
 if(keepModel){for(const [id,value] of before.angles)if(unit.joints.get(id))angles.set(id,unit.joints.clamp(id,value));if(angles.size)simulation.setAngles(angles);}
 joint.replaceChildren(...unit.anatomy.segments.map(p=>new Option(p.id,p.id)));joint.value=unit.anatomy.get(old)?old:unit.anatomy.rootId;
 if(p4){extensionEditor.setUnit(unit,select.value,JSON.stringify(unit.document)===stockAnatomy);if(compatible&&before.extension)try{extensionEditor.restore({...before.extension,active:false,stock:JSON.stringify(unit.document)===stockAnatomy});}catch{}}
 resetMonitor();controls();showDraft();redraw();if(record)recordEdit(before);$('author-status').textContent='Проверено и применено к стенду (исходный каталог не изменён).';
}
function syncGizmo(){
 if(!gizmo||gizmo.dragging||gizmoStart)return;
 const pose=simulation?.snapshot(),id=joint.value,link=unit?.transforms.get(id);
 const allowed=!!pose&&!fall&&!pose.walk&&!pose.health.lostSegments&&!extensionEditor.active&&pose.segments.some(p=>p.id===id);
 $('translate').disabled=!allowed||!link?.parent;$('rotate').disabled=!allowed;
 $('gizmo-status').textContent=!allowed?'Выйдите из диагностики кнопкой восстановления, чтобы редактировать кости.':!link?.parent?'Корневая кость задаёт начало координат. Выберите дочернюю кость для перемещения.':'Стрелки и плоскости перемещают крепление; кольца меняют Bind. Изменения видны сразу.';
 gizmo.detach();
 if(!allowed||gizmoMode==='translate'&&!link.parent)return;
 const frame=unit.joints.solve([0,0,0],angles).frames.get(id),part=pose.segments.find(p=>p.id===id);
 const v=a=>new T.Vector3(...a),basis=new T.Matrix4().makeBasis(v(frame.x),v(frame.y),v(frame.z));
 gizmoAnchor.position.copy(v(part.a).lerp(v(part.b),link.childT));
 const current=angles.get(id)??[0,0,0],local=new T.Quaternion().setFromEuler(new T.Euler(...current,'XYZ'));
 gizmoAnchor.quaternion.setFromRotationMatrix(basis).multiply(local.clone().invert());
 gizmoTarget.position.set(0,0,0);gizmoTarget.quaternion.copy(local);
 gizmoAnchor.updateMatrixWorld(true);
 gizmo.setMode(gizmoMode);gizmo.setSpace(gizmoMode==='rotate'?'local':'world');gizmo.attach(gizmoTarget);
 const def=unit.joints.get(id);
 gizmo.showX=gizmo.showY=gizmo.showZ=true;
}
function setupGizmo(){
 gizmoAnchor=new T.Group();gizmoTarget=new T.Object3D();gizmoAnchor.add(gizmoTarget);scene.add(gizmoAnchor);
 gizmo=new TransformControls(camera,renderer.domElement);gizmo.setSize(.72);scene.add(gizmo.getHelper());
 for(const mode of ['translate','rotate'])$(mode).onclick=()=>{gizmoMode=mode;for(const name of ['translate','rotate'])$(name).setAttribute('aria-pressed',String(name===mode));syncGizmo();cameraView();};
 gizmo.addEventListener('change',cameraView);
 gizmo.addEventListener('mouseDown',()=>{
  gizmoPreview=null;
  gizmoStart={before:editSnapshot(),id:joint.value,position:gizmoTarget.getWorldPosition(new T.Vector3()),rotation:gizmoTarget.getWorldQuaternion(new T.Quaternion()),frames:unit.joints.solve([0,0,0],angles).frames,mode:gizmoMode};
 });
 function updateDrag(){
  if(!gizmoStart)return;
  const start=gizmoStart,delta=gizmoTarget.getWorldPosition(new T.Vector3()).sub(start.position);
  try{
   const other=$('mirror-edit').checked?oppositeSegment(start.id):null,peer=other&&unit.transforms.get(other)?other:null;
   let doc;
   if(start.mode==='translate'){
    doc=movedAttachment(start.before.anatomy,start.frames,start.id,delta.toArray(),peer);
   }else{
    // Change the anatomical bind, not a temporary diagnostic angle.
    doc=structuredClone(start.before.anatomy);
    const vector=v=>new T.Vector3(...v),quaternion=frame=>frame?new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(vector(frame.x),vector(frame.y),vector(frame.z))):new T.Quaternion();
    const world=gizmoTarget.getWorldQuaternion(new T.Quaternion()),turn=world.clone().multiply(start.rotation.clone().invert());
    const apply=(id,desired)=>{
     const link=unit.transforms.get(id),parent=quaternion(start.frames.get(link.parent));
     const manual=new T.Quaternion().setFromEuler(new T.Euler(...(angles.get(id)??[0,0,0]),'XYZ'));
     const local=parent.invert().multiply(desired).multiply(manual.invert());
     const e=new T.Euler().setFromQuaternion(local,'XYZ');
     doc.joints.find(j=>j.id===id).bind=[e.x,e.y,e.z];
    };
    apply(start.id,world);
    if(peer){const mirrored=new T.Quaternion(turn.x,-turn.y,-turn.z,turn.w);apply(peer,mirrored.multiply(quaternion(start.frames.get(peer))));}
   }
   const preview=compileUnitDraft(doc,profile),previewState=new UnitRigState(preview.unit);
   if(angles.size)previewState.setAngles(angles);
   gizmoPreview={doc,simulation:previewState};redraw();
  }catch(e){$('gizmo-status').textContent=String(e.message??e);}
 }
 gizmo.addEventListener('objectChange',updateDrag);
 gizmo.addEventListener('mouseUp',()=>{
  if(!gizmoStart)return;
  const start=gizmoStart,preview=gizmoPreview;gizmoStart=null;gizmoPreview=null;
  queueMicrotask(()=>authorAction(()=>{
   if(!preview||JSON.stringify(preview.doc)===JSON.stringify(start.before.anatomy)){redraw();return;}
   installDraft(preview.doc,profile,true,true);
  }));
 });
}
function authorAction(fn){try{fn();}catch(e){$('author-status').textContent='Ошибка: '+String(e.message??e);$('dimension-status').textContent=$('author-status').textContent;}}
function download(name,value){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\\n'],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function load(id,entry){
 select.disabled=true;state.dataset.state='loading';
 try{
  if(p4&&!cache.has(id)){const publication=await loadPublishedUnit(id);if(publication)cache.set(id,{unit:publication.unit,profile:publication.behavior});}
  if(!cache.has(id)&&id==='basic'){const unit=standardUnit('basic');cache.set(id,{unit,profile:DEFAULT_UNIT_COMBAT_PROFILE});}
  if(!cache.has(id)){const anatomy=p4?compileBossVariant(id,entry.p4Extension?await json(entry.p4Extension):undefined).document:await json(entry.anatomy);const value=compileUnitDraft(anatomy,await json(entry.behavior));if(value.unit.document.id!==id||value.unit.document.model!==entry.model)throw Error('Несоответствие каталога');cache.set(id,value);}
  clearFall();clearVisualModel();history.clear();refreshHistory();({unit,profile}=cache.get(id));stockAnatomy=JSON.stringify(unit.document);stockBehavior=JSON.stringify(profile);draftConflict=false;let restored=false;if(p4&&embeddedEditor())try{const draft=readAnatomyDraft(localStorage,id,stockAnatomy);if(draft){const next=compileUnitDraft(draft.anatomy,draft.behavior);if(next.unit.document.id!==id)throw Error('ID черновика не совпадает');unit=next.unit;profile=next.profile;restored=true;}}catch(e){draftConflict=true;$('draft-status').textContent=e.message;}if(!draftConflict)$('draft-status').textContent=restored?'Локальный черновик восстановлен.':'Опубликованная анатомия.';simulation=new UnitRigState(unit);angles.clear();$('damage-feedback').textContent='';joint.replaceChildren(...unit.anatomy.segments.map(p=>new Option(p.id,p.id)));joint.value=p4&&unit.anatomy.get('L.upperArm')?'L.upperArm':unit.anatomy.rootId;resetMonitor();controls();showDraft();if(p4)extensionEditor.setUnit(unit,id,!restored);redraw();if(p4)await checkVisualModel();notifyEditorModified();
 }catch(error){report(error);}finally{select.disabled=false;}
}
try{
 await RAPIER.init();
 editorView=createEditorViewport(T,viewport);({renderer,scene}=editorView);camera=editorView.camera();group=new T.Group();scene.add(group);parentOverlay=createParentOverlay(T,scene,viewport,$('parent-summary'),$('show-parent'));setupGizmo();setupDimensions();
 const catalog=await json('catalog.json');
 select.replaceChildren(...Object.keys(catalog.units).map(id=>new Option(labels[id]??id,id)));if(p4&&embeddedEditor()&&!Object.hasOwn(catalog.units,'basic')){catalog.units.basic={};select.add(new Option('Обычный пациент','basic'));}
 select.onchange=()=>{void load(select.value,catalog.units[select.value]);};
 if(p4&&Object.hasOwn(catalog.units,query.get('unit')))select.value=query.get('unit');
 joint.onchange=()=>{controls();redraw();segmentDraft();};$('view').oninput=()=>{editorView.setAzimuth(Number($('view').value)*Math.PI/180);$('view-value').textContent=$('view').value+'°';cameraView();};
 $('reset-pose').onclick=()=>{const before=editSnapshot();extensionEditor.leavePreview();angles.clear();simulation.setAngles(angles);resetMonitor();controls();recordEdit(before);redraw();};
 $('auto-fall').onchange=()=>{try{resetMonitor();redraw();}catch(error){report(error);}};
 const walk=ticks=>{try{advanceDiagnostic(ticks,true);redraw();}catch(error){report(error);}};
 $('walk-step').onclick=()=>walk(6);$('walk-second').onclick=()=>walk(60);
 for(const id of ['show-support','show-geometry','show-bones','show-colliders','show-parent'])$(id).onchange=redraw;
 const hit=amount=>{try{if(!simulation||fall)return;const result=simulation.hit(joint.value,amount);if(result?.detached.length){detached??=new UnitDetachedWorld(RAPIER);detached.add(result.detached,result.detachedMotion);}$('damage-feedback').textContent=result?'Урон '+result.damage.amount+' · отделено '+result.detached.length:'Удар отклонён (HP, состояние или интервал)';checkFall();redraw();}catch(error){report(error);}};
 $('hit-one').onclick=()=>hit(1);$('hit-five').onclick=()=>hit(5);
 $('advance-time').onclick=()=>{try{advanceDiagnostic(60,false);$('damage-feedback').textContent='';redraw();}catch(error){report(error);}};
 $('fall-unit').onclick=()=>{try{startFall('manual');redraw();}catch(error){report(error);}};
 $('fall-step').onclick=()=>{try{fall.step(60);redraw();}catch(error){report(error);}};
 $('restore-unit').onclick=()=>{extensionEditor.leavePreview();clearFall();simulation=new UnitRigState(unit);angles.clear();$('damage-feedback').textContent='';resetMonitor();controls();redraw();};
 $('apply-anatomy').onclick=()=>authorAction(()=>{const d=readDraft();installDraft(d.anatomy,d.behavior);});
 $('apply-segment').onclick=()=>authorAction(()=>{
 const d=readDraft(),id=joint.value,num=id=>{const v=$(id).value.trim();if(!v)throw Error('Пустое числовое поле');return Number(v);};
 const patch={radius:unit.anatomy.get(id).radius,nominalLength:unit.anatomy.get(id).nominalLength,hp:num('author-hp'),meshKey:$('author-mesh-key').value,protected:$('author-protected').checked,offset:vector('author-offset'),bind:vector('author-bind',Math.PI/180),min:vector('author-min',Math.PI/180),max:vector('author-max',Math.PI/180)};
 let next=editUnitSegment(d.anatomy,id,patch);const other=oppositeSegment(id);
 if($('mirror-edit').checked&&other&&unit.anatomy.get(other)){
  const old=d.anatomy.segments.find(p=>p.id===id),peer=d.anatomy.segments.find(p=>p.id===other),oldLink=d.anatomy.transforms.find(p=>p.id===id),peerLink=d.anatomy.transforms.find(p=>p.id===other),oldJoint=d.anatomy.joints.find(p=>p.id===id),peerJoint=d.anatomy.joints.find(p=>p.id===other);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),a=mirrorRotation(patch.min),b=mirrorRotation(patch.max);
  const hp=part=>d.anatomy.damage.hp?.[part]??d.anatomy.damage.defaultHP;
  next=editUnitSegment(next,other,{
   radius:patch.radius===old.radius?peer.radius:patch.radius,nominalLength:patch.nominalLength===old.nominalLength?peer.nominalLength:patch.nominalLength,
   hp:patch.hp===hp(id)?hp(other):patch.hp,protected:patch.protected===old.protected?peer.protected:patch.protected,
   offset:same(patch.offset,oldLink.offset??[0,0,0])?peerLink.offset??[0,0,0]:mirrorPoint(patch.offset),
   bind:patch.bind.every((v,i)=>Math.abs(v-oldJoint.bind[i])<1e-6)?peerJoint.bind:mirrorRotation(patch.bind),
   min:patch.min.every((v,i)=>Math.abs(v-oldJoint.min[i])<1e-6)&&patch.max.every((v,i)=>Math.abs(v-oldJoint.max[i])<1e-6)?peerJoint.min:a.map((v,i)=>Math.min(v,b[i])),
   max:patch.min.every((v,i)=>Math.abs(v-oldJoint.min[i])<1e-6)&&patch.max.every((v,i)=>Math.abs(v-oldJoint.max[i])<1e-6)?peerJoint.max:a.map((v,i)=>Math.max(v,b[i]))
  });
 }
 installDraft(next,d.behavior);
 });
 $('apply-parent').onclick=()=>authorAction(()=>{const d=readDraft();installDraft(reparentUnitSegment(d.anatomy,joint.value,$('damage-parent').value,$('transform-parent').value,Number($('parent-t').value),Number($('child-t').value)),d.behavior);});
 $('add-part').onclick=()=>authorAction(()=>{const d=readDraft(),id=$('new-part-id').value.trim();installDraft(addUnitSegment(d.anatomy,id,joint.value),d.behavior);joint.value=id;controls();segmentDraft();redraw();});
 $('remove-part').onclick=()=>authorAction(()=>{const d=readDraft();installDraft(removeUnitParts(d.anatomy,joint.value),d.behavior);});
 $('remove-limb').onclick=()=>authorAction(()=>{const d=readDraft();installDraft(removeUnitParts(d.anatomy,$('clone-source').value,true),d.behavior);});
 $('reset-anatomy-draft').onclick=()=>authorAction(()=>{if(!confirm('Сбросить локальную анатомию и поведение?'))return;clearAnatomyDraft(localStorage,select.value);draftConflict=false;const original=cache.get(select.value);installDraft(original.unit.document,original.profile);persistDraft();});
 $('check-model').onclick=()=>{if(unit)void checkVisualModel();};$('model-preview').onchange=redraw;
 $('import-model').onchange=async e=>{const file=e.target.files?.[0];if(file&&unit){if(file.size>64*1024*1024)$('model-status').textContent='GLB превышает 64 МБ';else await checkVisualModel(file);}e.target.value='';};
 editorView.bind({draw:cameraView,blocked:()=>gizmo.dragging,pick:e=>{if(!unit)return;const rect=renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.params.Line.threshold=.03;ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);const hit=ray.intersectObjects(group.children,true).find(h=>h.object.userData.segmentId);if(hit){joint.value=hit.object.userData.segmentId;controls();segmentDraft();redraw();}}});
 $('clone-limb').onclick=()=>authorAction(()=>{const d=readDraft();installDraft(cloneUnitLimb(d.anatomy,$('clone-source').value,$('clone-id').value.trim(),vector('clone-offset')),d.behavior);});
 for(const kind of ['anatomy','behavior','bundle'])$('export-'+kind).onclick=()=>authorAction(()=>{const d=readDraft(),bundle=exportUnitDraft(d.anatomy,d.behavior);download(kind==='bundle'?bundle.anatomy.id+'-unit.json':kind+'.json',kind==='bundle'?bundle:bundle[kind]);});
 $('import-unit').onchange=async e=>{try{const file=e.target.files?.[0];if(!file)return;if(file.size>512*1024)throw Error('Файл превышает 512 КБ');const raw=JSON.parse(await file.text());if(raw.anatomy&&raw.behavior){if(raw.schemaVersion!==1)throw Error('Неизвестная версия пакета');installDraft(raw.anatomy,raw.behavior);}else installDraft(raw,JSON.parse($('behavior-json').value));}catch(error){$('author-status').textContent='Ошибка импорта: '+String(error.message??error);}finally{e.target.value='';}};
 addEventListener('pagehide',()=>{clearFall();clearVisualModel();});
 await load(select.value,catalog.units[select.value]);
 registerEditorSession({exportPublished:()=>{const d=readDraft();return exportUnitDraft(d.anatomy,d.behavior);},unit:()=>select.value,camera:editorView.getState,restoreCamera:value=>{editorView.setState(value);cameraView();},segment:()=>joint.value,selectSegment:id=>{if(unit?.anatomy.get(id)){joint.value=id;controls();segmentDraft();redraw();}},mirror:()=>$('mirror-edit').checked,setMirror:value=>{$('mirror-edit').checked=!!value;},parentVisible:()=>$('show-parent').checked,setParentVisible:value=>{$('show-parent').checked=!!value;redraw();},modified:()=>!!unit&&(JSON.stringify(unit.document)!==stockAnatomy||JSON.stringify(profile)!==stockBehavior),draftSaved:()=>!draftConflict&&$('draft-status').textContent==='Локальный черновик сохранён.'||$('draft-status').textContent==='Локальный черновик восстановлен.',selectionProjection:()=>{if(!gizmo?.object)return null;const center=gizmoTarget.getWorldPosition(new T.Vector3()),factor=camera.isOrthographicCamera?(camera.top-camera.bottom)/camera.zoom:center.distanceTo(camera.position)*Math.min(1.9*Math.tan(Math.PI*camera.fov/360)/camera.zoom,7);const point=center.clone().add(new T.Vector3(factor*gizmo.size/4*.35,0,0)).project(camera);return {x:(point.x+1)*viewport.clientWidth/2,y:(1-point.y)*viewport.clientHeight/2};},selectionPose:()=>{const p=(gizmoPreview?.simulation??simulation)?.snapshot().segments.find(p=>p.id===joint.value);return p?{a:p.a,b:p.b,collider:physicalCapsule(p),preview:!!gizmoPreview}:null;}});
}catch(error){report(error);}
