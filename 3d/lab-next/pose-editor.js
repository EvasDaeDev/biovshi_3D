import {withPublishedSockets} from '../core/dist/session/published-unit.js';
import {loadPublishedUnit,mergePublishedPoses,applyPublishedDimensions} from './published-units.js';
import {addRangeNumber} from './editor-number.js';
import {createParentOverlay,parentRelation} from './editor-parent-link.js';
import {STANDARD_TRANSFORMS} from '../core/dist/rig/standard-transforms.js';
import {embeddedEditor,registerEditorSession} from './editor-workspace.js';
import {loadEditorBoss} from './boss-editor-preview.js';
import {compileExtensionPose,EXTENSION_POSE_SLOTS,extensionJointIds} from '../core/dist/rig/extension-pose.js';
import {createEditorHistory,bindEditorHistory,mirrorPoseEdits,oppositeSegment,mirrorRotation} from './editor-history.js';
import {createEditorViewport} from './editor-viewport.js';
import {createLightingPreview} from './lighting-preview.js';
import {LIGHTING_CONTROLS,LIGHTING_DEFAULTS,readSceneLighting,saveSceneLighting} from './scene-lighting.js';
import {CameraEffects,EFFECT_DEFAULTS,EFFECT_NUMBER_FIELDS,readCameraEffects,saveCameraEffects} from './camera-effects.js';
import {useSharedAnatomy,fitSharedAnatomy} from '../core/dist/rig/shared-anatomy.js';
import {poseJointAnchor} from '../core/dist/rig/pose-joints.js';
import {createSegmentVisual} from './segment-visual.js';
import {loadPatientPortraits} from './patient-portraits.js';
import {BOSS_POSE_TYPES,poseDraftKey,readPoseDraft,extensionPoseDraftKey} from './pose-draft.js';
import {anatomicalBoneFrame,boneFrame} from '../core/dist/rig/bone-frame.js';
import {headFrame} from '../core/dist/rig/head-frame.js';
import {patientSegmentFrame} from './patient-frame.js';
import {disposePatientVisual,loadPatientModel,loadEditorUnitModel} from './patient-model.js';
import {solveTwoBone} from '../core/dist/rig/two-bone.js';
import {TransformControls} from './vendor/TransformControls.js';
import * as THREE from 'three';
import {LAB_SEGMENTS} from '../core/dist/rig/anatomy.js';
import {compileAuthoredMotion,compileSlot,compileSharedAnatomy} from '../core/dist/rig/authored-motion.js';
import {PATIENT_SCALE} from '../core/dist/rig/patient-scale.js';
import {buildEditedPose,POSE_SLOTS,readPoseDocument,referencePose} from '../core/dist/rig/pose-editor.js';

const element=id=>document.getElementById(id);
if(embeddedEditor())document.body.classList.add('embedded-editor');
const poseSelect=element('pose'),segmentSelect=element('segment'),status=element('status');
const requestedUnit=new URLSearchParams(location.search).get('unit'),unitType=BOSS_POSE_TYPES.includes(requestedUnit)?requestedUnit:null;
const scope=element('unit-pose-scope'),unitLabels=['Громила','Длиннотелый','Многорукий','Многоногий','Длинный многорукий','Длинный многоногий'];
scope.replaceChildren(new Option('Обычный пациент',''),...BOSS_POSE_TYPES.map((id,i)=>new Option(unitLabels[i],id)));scope.value=unitType??'';
scope.onchange=()=>{const url=new URL(location.href);if(scope.value)url.searchParams.set('unit',scope.value);else url.searchParams.delete('unit');url.searchParams.set('pose',poseSelect.value);location.href=url.href;};
if(unitType){const hint=element('unit-pose-hint'),link=document.createElement('a');hint.hidden=false;hint.textContent='Полная анатомия P4: базовые позы и дополнительные суставы. Изменение структуры: ';link.href='./editor.html?tab=anatomy&unit='+encodeURIComponent(unitType);link.target='_self';if(embeddedEditor()){link.removeAttribute('href');link.textContent='вкладка «Анатомия»';}link.textContent='стенд анатомии';hint.append(link);}
const enabled=element('enabled'),lengthInput=element('length'),radius=element('radius');
const workspace=element('viewport'),referenceGeometry=element('reference-geometry');
const colliderRadius=element('collider-radius'),colliderLength=element('collider-length');
const showGeometry=element('show-geometry'),showBones=element('show-bones'),showColliders=element('show-colliders');
const labels={pelvis:'Таз',abdomen:'Живот',chest:'Грудная клетка',neck:'Шея',head:'Голова',
 upperLeg:'бедро',lowerLeg:'голень',foot:'стопа',upperArm:'плечо',lowerArm:'предплечье',hand:'кисть'};
for(const [id,name] of Object.entries(POSE_SLOTS))poseSelect.add(new Option(name,id));
for(const {id} of LAB_SEGMENTS){
 const [side,part]=id.split('.');
 segmentSelect.add(new Option(part?(side==='L'?'Л / ':'П / ')+labels[part]:labels[id],id));
}
segmentSelect.value='L.upperArm';
let data={schemaVersion:1,pivotVersion:2,stature:1.65,slots:{}};
const history=createEditorHistory();
try{
 data=readPoseDraft(localStorage,unitType)??data;
 // Keep the loading status until the models, handlers and initial pose are ready.
}catch(error){status.textContent='Загрузка исходной позы. Черновик недоступен.';}
async function loadDefaults(){
 const response=await fetch(new URL('./patient-poses.json',import.meta.url));
 if(!response.ok)throw new Error('Не удалось загрузить исходные позы.');
 const document=applyPublishedDimensions(mergePublishedPoses(readPoseDocument(await response.json()),publication),publication),{slots}=document;
 if(Object.keys(POSE_SLOTS).some(slot=>slot!=='tPose'&&slot!=='combatGuard'&&!slots[slot]))
  throw new Error('Неполный набор исходных поз.');
 return {...slots,tPose:slots.tPose??referencePose('tPose'),
  combatGuard:slots.combatGuard??referencePose('combatGuard',compileAuthoredMotion(document))};
}
if(unitType&&Object.values(data.slots).some(parts=>parts.some(p=>!p.enabled)))data={schemaVersion:1,pivotVersion:2,stature:1.65,slots:{}};
const boss=await loadEditorBoss(unitType).catch(error=>{status.textContent=error.message;workspace.dataset.state='error';throw error;});
const publication=boss?.publication??(!unitType?await loadPublishedUnit('basic'):null);
if(publication&&data.slots.tPose)data=applyPublishedDimensions(data,publication);
const extraIds=boss?extensionJointIds(boss.unit):[];
for(const id of extraIds)segmentSelect.add(new Option(id,id));
let extensionDraft=boss?(publication?.extensionPoses??{schemaVersion:1,unitType,slots:{}}):null;
if(boss)try{const raw=localStorage.getItem(extensionPoseDraftKey(unitType));if(raw!==null)extensionDraft=compileExtensionPose(JSON.parse(raw),unitType,boss.unit).document;}catch(error){console.warn('Extension pose draft unavailable',error);}
const snapshot=()=>({data,extensionDraft});
const record=(before)=>history.record(before,snapshot());
const [defaults,portraits,patientModel]=await Promise.all([loadDefaults().catch(error=>{
 status.textContent=error.message;
 throw error;
}),loadPatientPortraits(),boss?loadEditorUnitModel(boss.unit):publication?loadEditorUnitModel(publication.unit):loadPatientModel()]);
const previewPortrait=portraits.values().next().value;
const source=()=>data.slots[poseSelect.value]??defaults[poseSelect.value];
const current=()=>useSharedAnatomy(source(),data.slots.tPose??defaults.tPose);

const editorView=createEditorViewport(THREE,workspace),{scene,renderer}=editorView;
let camera=editorView.camera();
const effects=readCameraEffects(),effectsProfile=element('effects-profile');
let previewEffects=false,cameraEffects,previewLighting=false,lightingPreview;
let lighting=readSceneLighting();
const actor=new THREE.Group();scene.add(actor);
const parentOverlay=createParentOverlay(THREE,scene,workspace,element('parent-summary'),element('show-parent'));
const colliderMaterial=new THREE.LineBasicMaterial({color:0x63d6ef,transparent:true,opacity:.38,depthTest:false});
const selectedCollider=new THREE.LineBasicMaterial({color:0x79edff,transparent:true,opacity:.94,depthTest:false});
const bones=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xffbc72,depthTest:false}));
const bonePoints=new Float32Array((LAB_SEGMENTS.length-1)*6);
bones.geometry.setAttribute('position',new THREE.BufferAttribute(bonePoints,3));
bones.frustumCulled=false;bones.renderOrder=3;scene.add(bones);
const outlines=[],extraBones=[],extraNodes=new Map();
const primary=new THREE.MeshStandardMaterial({color:0xb1c6bd,roughness:.55});
const selected=new THREE.MeshStandardMaterial({color:0xb5eda0,roughness:.6,emissive:0x193211});
const referenceVisual=!boss?patientModel?.createReference(primary,previewPortrait):null;
const patientVisuals=[],floorBounds=new THREE.Box3(),partBounds=new THREE.Box3();
if(referenceVisual){
 scene.add(referenceVisual);
 referenceVisual.position.y=-floorBounds.setFromObject(referenceVisual,true).min.y;
 referenceVisual.updateMatrixWorld(true);
 element('reference-geometry-layer').hidden=false;
}
const basis=new THREE.Matrix4();
const raycaster=new THREE.Raycaster();
raycaster.params.Line.threshold=.018;
function draw(){
 camera=editorView.camera();
 controls.camera=camera;
 const aspect=workspace.clientWidth/Math.max(workspace.clientHeight,1)||1;
 if(previewLighting){
  lightingPreview??=createLightingPreview(renderer,defaults,patientModel,previewPortrait);
  lightingPreview(aspect,lighting,effects.gopro);
  return;
 }
 const getPart=id=>{const node=nodes.get(id)??extraNodes.get(id);if(!node?.userData.endpoints)return null;return {a:node.localToWorld(node.userData.endpoints[0].clone()).toArray(),b:node.localToWorld(node.userData.endpoints[1].clone()).toArray(),radius:node.userData.radius,pivot:worldPosition(node).toArray()};};
 parentOverlay.update(segmentSelect.value,parentRelation(segmentSelect.value,boss?.unit.transforms??STANDARD_TRANSFORMS,getPart),!referenceGeometry.checked,segmentSelect.value===(boss?.unit.transforms??STANDARD_TRANSFORMS).rootId);
 bones.visible=showBones.checked;for(const line of extraBones)line.visible=showBones.checked;
 if(bones.visible){
  let vertex=0;
  for(const node of nodes.values()){
   if(!node.parent.userData.id)continue;
   bonePoints.set(worldPosition(node.parent).toArray(),vertex++*3);
   bonePoints.set(worldPosition(node).toArray(),vertex++*3);
  }
  bones.geometry.attributes.position.needsUpdate=true;
  bones.geometry.setDrawRange(0,vertex);
 }
 if(previewEffects&&effects.enabled)
  (cameraEffects??=new CameraEffects(THREE,renderer)).draw(scene,camera,effects[effectsProfile.value],0,effectsProfile.value);
 else renderer.render(scene,camera);
}
const controls=new TransformControls(camera,renderer.domElement),pickable=[],nodes=new Map();
const ikTarget=new THREE.Object3D();scene.add(ikTarget);
let mode='translate',chain=null,dragPose=null;
const worldPosition=node=>node.getWorldPosition(new THREE.Vector3());
function place(node,position){
 node.position.copy(node.parent.worldToLocal(position.clone()));
 node.updateWorldMatrix(true,true);
}
function orient(node,startDirection,startRotation,newDirection){
 const swing=new THREE.Quaternion().setFromUnitVectors(startDirection,newDirection.normalize());
 const worldRotation=swing.multiply(startRotation);
 node.quaternion.copy(node.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldRotation));
 node.updateWorldMatrix(true,true);
}
function attachControl(){
 chain=null;
 const id=segmentSelect.value,node=nodes.get(id);
 if(extraNodes.has(id)){if(EXTENSION_POSE_SLOTS.includes(poseSelect.value)){controls.setSpace('local');controls.setMode('rotate');controls.attach(extraNodes.get(id));}return;}
 controls.setSpace('world');
 if(mode!=='ik'){if(node)controls.attach(node);return;}
 if(!node||!/[.](hand|foot)$/.test(id))return;
 const lower=node.parent,upper=lower.parent;
 const upperEnd=upper.localToWorld(upper.userData.tip.clone());
 const lowerEnd=lower.localToWorld(lower.userData.tip.clone());
 chain={upper,lower,tip:node,upperEnd,lowerEnd};
 ikTarget.position.copy(worldPosition(node));controls.attach(ikTarget);
}
controls.addEventListener('mouseDown',()=>{
 if(!chain)return;
 const {upper,lower,tip,upperEnd,lowerEnd}=chain;
 const origin=worldPosition(upper),joint=worldPosition(lower);
 dragPose={
  origin,pole:joint.clone().sub(origin),
  upperDirection:upperEnd.clone().sub(origin).normalize(),
  lowerDirection:lowerEnd.clone().sub(joint).normalize(),
  upperRotation:upper.getWorldQuaternion(new THREE.Quaternion()),
  lowerRotation:lower.getWorldQuaternion(new THREE.Quaternion()),
  tipRotation:tip.getWorldQuaternion(new THREE.Quaternion()),
  tipOffset:worldPosition(tip).sub(lowerEnd),
 };
});
controls.addEventListener('objectChange',()=>{
 if(!chain||!dragPose)return;
 const {upper,lower,tip}=chain,d=dragPose;
 const goal=ikTarget.position.clone().sub(d.tipOffset);
 const result=solveTwoBone(d.origin.toArray(),goal.toArray(),upper.userData.length,lower.userData.length,d.pole.toArray());
 const joint=new THREE.Vector3(...result.joint),end=new THREE.Vector3(...result.end);
 orient(upper,d.upperDirection,d.upperRotation,joint.clone().sub(d.origin));
 place(lower,joint);
 orient(lower,d.lowerDirection,d.lowerRotation,end.clone().sub(joint));
 place(tip,end.add(d.tipOffset));
 tip.quaternion.copy(lower.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(d.tipRotation));
 draw();
});
controls.setSize(.72);scene.add(controls.getHelper());
controls.addEventListener('change',draw);
controls.addEventListener('mouseUp',()=>{
 const extra=extraNodes.get(segmentSelect.value);
 if(extra&&controls.object===extra){const {x,y,z}=extra.rotation;queueMicrotask(()=>editExtra([x,y,z]));return;}
 if(!controls.object)return;
 const affected=chain?[chain.upper,chain.lower,chain.tip]:[controls.object];
 const patches=new Map(affected.map(node=>{
  const offset=node.position.clone().sub(node.userData.origin).toArray();
  const {x,y,z}=node.rotation;
  return [node.userData.id,{offset,rotation:[x,y,z]}];
 }));
 dragPose=null;
 queueMicrotask(()=>editParts(parts=>parts.map(p=>({...p,...patches.get(p.id)}))));
});
for(const id of ['translate','rotate','ik'])element(id).onclick=()=>{
 mode=id;controls.detach();controls.setMode(id==='ik'?'translate':id);attachControl();
 for(const button of ['translate','rotate','ik'])element(button).setAttribute('aria-pressed',String(button===id));
 if(id==='ik')status.textContent='Выберите кисть или стопу и потяните стрелку.';
 draw();
};
function renderPose(){
 controls.detach();
 for(const outline of outlines)outline.geometry.dispose();
 outlines.length=0;for(const line of extraBones){line.geometry.dispose();line.material.dispose();}extraBones.length=0;extraNodes.clear();
 if(patientModel)for(const visual of patientVisuals)disposePatientVisual(visual);
 patientVisuals.length=0;
 actor.clear();actor.position.y=0;pickable.length=0;
 const reference=!!referenceVisual&&referenceGeometry.checked;
 if(referenceVisual)referenceVisual.visible=reference&&showGeometry.checked;
 if(referenceVisual?.visible)for(const group of referenceVisual.children)pickable.push(...group.children);
 const parts=current(),settings=new Map(parts.map(p=>[p.id,p]));
 nodes.clear();
 const anchors=new Map();
 const pose=buildEditedPose(parts),byId=new Map(pose.map(part=>[part.id,part]));
 const head=patientModel?headFrame(pose,0):null;
 for(const part of pose){
  const a=new THREE.Vector3(...part.a),b=new THREE.Vector3(...part.b),axis=b.clone().sub(a);
  const anchor=new THREE.Vector3(...poseJointAnchor(part,byId));
  const parent=LAB_SEGMENTS.find(def=>def.id===part.id).parent;
  const joint=new THREE.Group(),params=settings.get(part.id);
  joint.position.copy(anchor);
  if(parent)joint.position.sub(anchors.get(parent)).add(nodes.get(parent).userData.bind);
  const bind=new THREE.Vector3(...(params.bindOffset??[0,0,0]));
  joint.userData.bind=bind;
  joint.userData.origin=joint.position.clone();
  joint.userData.id=part.id;
  joint.userData.tip=b.clone().sub(anchor).add(bind);
  joint.userData.length=axis.length();
  joint.userData.endpoints=[a.clone().sub(anchor).add(bind),b.clone().sub(anchor).add(bind)];joint.userData.radius=part.radius;
  joint.position.add(new THREE.Vector3(...(params.offset??[0,0,0])));
  joint.rotation.set(...(params.rotation??[0,0,0]));
  (nodes.get(parent)??actor).add(joint);nodes.set(part.id,joint);anchors.set(part.id,anchor);
  const frame=anatomicalBoneFrame(part,pose,0);
  const vector=values=>new THREE.Vector3(...values);
  const orientation=f=>basis.makeBasis(vector(f.x),vector(f.y),vector(f.z));
  if(!reference){
   const modelFrame=patientModel?patientSegmentFrame(part,pose,0,head):frame;
   const palette=part.id===segmentSelect.value?selected:primary;
   const vd=publication?.unit.document.visualDimensions?.[part.id],key=publication?.unit.document.meshKeys?.[part.id]??part.id;
   const vr=vd?vd.radius*PATIENT_SCALE:part.radius,vl=vd?vd.length*PATIENT_SCALE:modelFrame.length;
   const visual=patientModel?.has(key)?patientModel.create(part.id,vr,vl,palette,previewPortrait,key)
    :createSegmentVisual(part.id,vr,vd?vl:frame.length,patientModel?palette.clone():palette,previewPortrait);
   patientVisuals.push(visual);
   visual.position.copy(vector(modelFrame.center)).sub(anchor).add(bind);
   visual.quaternion.setFromRotationMatrix(orientation(modelFrame));
   visual.visible=showGeometry.checked;
   joint.add(visual);pickable.push(...visual.children);
  }
  const dimensions=params.collider;
  const r=dimensions?.radius??part.radius,l=dimensions?.length??frame.length;
  const shape=l>0?new THREE.CapsuleGeometry(r,l,5,12):new THREE.SphereGeometry(r,12,10);
  const outline=new THREE.LineSegments(new THREE.WireframeGeometry(shape),part.id===segmentSelect.value?selectedCollider:colliderMaterial);
  shape.dispose();
  outline.position.copy(vector(frame.center)).sub(anchor).add(bind);
  outline.quaternion.setFromRotationMatrix(orientation(frame));
  outline.visible=showColliders.checked;outline.renderOrder=part.id===segmentSelect.value?2:1;
  outline.userData.segment=part.id;joint.add(outline);outlines.push(outline);
  pickable.push(outline);
 }
 actor.updateMatrixWorld(true);
 // The same T-pose mounts used by the game apply once to every non-T slot.
 // Keep this translation out of serialized pose offsets and gizmo edits.
 if(!reference&&(poseSelect.value!=='tPose'||publication)){
  const canonical=compileSlot(parts).pose;
  let dimensions=compileSharedAnatomy(data.slots.tPose??defaults.tPose);
  if(poseSelect.value==='tPose')dimensions=new Map([...dimensions].map(([id,{offset,...spec}])=>[id,spec]));
  if(publication)dimensions=withPublishedSockets(dimensions,publication.unit,publication.stock)??dimensions;
  const fit=fitSharedAnatomy([...canonical.values()],dimensions);
  const shifts=new Map(fit.map(p=>[p.id,new THREE.Vector3(...p.a).sub(new THREE.Vector3(...canonical.get(p.id).a)).multiplyScalar(PATIENT_SCALE)]));
  for(const [id,node] of nodes){
   const delta=shifts.get(id)?.clone()??new THREE.Vector3();
   const parentShift=shifts.get(node.parent.userData.id);if(parentShift)delta.sub(parentShift);
   delta.applyQuaternion(node.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
   node.position.add(delta);node.userData.origin.add(delta);
  }
  actor.updateMatrixWorld(true);
 }
 // Extend the current edited base pose using the same P4 mount functions.
 // Extra joints have their own rotation hierarchy. The chest's intermediary
 // mount preserves the original 17-slot editor coordinates and serialization.
 if(boss&&nodes.size===LAB_SEGMENTS.length&&!reference){
  const source=[...nodes].map(([id,node])=>({id,a:node.localToWorld(node.userData.endpoints[0].clone()).divideScalar(PATIENT_SCALE).toArray(),b:node.localToWorld(node.userData.endpoints[1].clone()).divideScalar(PATIENT_SCALE).toArray(),radius:node.userData.radius/PATIENT_SCALE}));
  const expanded=boss.expand(source),chest=nodes.get('chest'),before=source.find(p=>p.id==='chest'),after=expanded.find(p=>p.id==='chest');
  const shift=new THREE.Vector3(...after.a).sub(new THREE.Vector3(...before.a)).multiplyScalar(PATIENT_SCALE).applyQuaternion(chest.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
  chest.position.add(shift);chest.userData.origin.add(shift);
  const scaled=expanded.map(p=>({...p,a:p.a.map(v=>v*PATIENT_SCALE),b:p.b.map(v=>v*PATIENT_SCALE),radius:p.radius*PATIENT_SCALE})),byId=new Map(scaled.map(p=>[p.id,p]));
  const vector=v=>new THREE.Vector3(...v),orient=f=>basis.makeBasis(vector(f.x),vector(f.y),vector(f.z));
  for(const id of extraIds){
   const part=byId.get(id),link=boss.unit.transforms.get(id),parent=extraNodes.get(link.parent)??nodes.get(link.parent);
   let frame=anatomicalBoneFrame(part,scaled,0);const jointFrame=boneFrame(part.a,part.b,[0,0,1]);
   if(id.endsWith('.hand')){const lower=byId.get(id.replace('.hand','.lowerArm'));if(lower)frame={...anatomicalBoneFrame(lower,scaled,0),center:frame.center,length:0};}
   const mount=new THREE.Group(),joint=new THREE.Group();
   mount.position.copy(vector(part.a).lerp(vector(part.b),link.childT));mount.quaternion.setFromRotationMatrix(orient(jointFrame));
   actor.add(mount);parent.attach(mount);mount.add(joint);joint.userData.id=id;joint.userData.radius=part.radius;
   joint.userData.endpoints=[joint.worldToLocal(vector(part.a)),joint.worldToLocal(vector(part.b))];extraNodes.set(id,joint);
   const key=boss.unit.document.meshKeys?.[id]??id,palette=id===segmentSelect.value?selected:primary;
   const vd=publication?.unit.document.visualDimensions?.[id],vr=vd?vd.radius*PATIENT_SCALE:part.radius,vl=vd?vd.length*PATIENT_SCALE:frame.length;
   const visual=patientModel?.has(key)?patientModel.create(id,vr,vl,palette,previewPortrait,key):createSegmentVisual(id,vr,vl,patientModel?palette.clone():palette,previewPortrait);
   visual.position.set(...frame.center);visual.quaternion.setFromRotationMatrix(orient(frame));visual.visible=showGeometry.checked;actor.add(visual);joint.attach(visual);patientVisuals.push(visual);pickable.push(...visual.children);
   const cap=publication?.unit.anatomy.get(id)?.collider,cr=cap?cap.radius*PATIENT_SCALE:part.radius,cl=cap?cap.length*PATIENT_SCALE:frame.length;
   const shape=cl>1e-8?new THREE.CapsuleGeometry(cr,cl,5,12):new THREE.SphereGeometry(cr,12,10);
   const outline=new THREE.LineSegments(new THREE.WireframeGeometry(shape),id===segmentSelect.value?selectedCollider:colliderMaterial);shape.dispose();
   outline.position.set(...frame.center);outline.quaternion.setFromRotationMatrix(orient(frame));outline.visible=showColliders.checked;outline.renderOrder=2;outline.userData.segment=id;actor.add(outline);joint.attach(outline);outlines.push(outline);pickable.push(outline);
   const line=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([vector(part.a),vector(part.b)]),new THREE.LineBasicMaterial({color:0xffbc72,depthTest:false}));
   line.visible=showBones.checked;line.renderOrder=3;actor.add(line);joint.attach(line);extraBones.push(line);
  }
  const chestParent=boss.unit.transforms.get('chest').parent;
  if(extraNodes.has(chestParent)){
   const old=chest.parent,mount=new THREE.Group();mount.position.copy(worldPosition(old));mount.quaternion.copy(old.getWorldQuaternion(new THREE.Quaternion()));
   actor.add(mount);extraNodes.get(chestParent).attach(mount);mount.add(chest);
  }
  // Apply independently saved local corrections after the full neutral hierarchy exists.
  for(const [id,node] of extraNodes)node.rotation.set(...(extensionDraft.slots[poseSelect.value]?.[id]??[0,0,0]));
  actor.updateMatrixWorld(true);workspace.dataset.anatomy=boss.unit.document.id;
 }else if(boss)workspace.dataset.anatomy='incomplete';
 if(reference)actor.position.y=referenceVisual.position.y;
 else{
  floorBounds.makeEmpty();
  for(const visual of patientVisuals)floorBounds.union(partBounds.setFromObject(visual,true));
  if(!floorBounds.isEmpty())actor.position.y=-floorBounds.min.y;
 }
 actor.updateMatrixWorld(true);attachControl();
 workspace.dataset.segments=String(nodes.size+extraNodes.size);
 if(boss&&!floorBounds.isEmpty())editorView.frame(Math.max(1,floorBounds.max.y-floorBounds.min.y));
 workspace.dataset.geometry=showGeometry.checked?(reference?'glb-reference':patientModel?'glb':'ellipsoid'):'hidden';
 draw();
}
function refresh(){
 const extra=extraIds.includes(segmentSelect.value),extraPanel=element('extra-pose-fields'),valid=EXTENSION_POSE_SLOTS.includes(poseSelect.value);
 extraPanel.hidden=!extra;element('coords').hidden=extra;
 for(const id of ['translate','ik'])element(id).disabled=extra;
 element('rotate').disabled=extra&&!valid;
 if(extra){
  for(const field of [enabled,lengthInput,radius,colliderRadius,colliderLength,element('reset-collider')])field.disabled=true;
  mode='rotate';controls.setMode('rotate');for(const id of ['translate','rotate','ik'])element(id).setAttribute('aria-pressed',String(id==='rotate'));
  const box=element('extra-pose-angles'),id=segmentSelect.value,def=boss.unit.joints.get(id),angles=extensionDraft.slots[poseSelect.value]?.[id]??[0,0,0];box.replaceChildren();
  for(const [i,axis] of ['X','Y','Z'].entries()){
   const label=document.createElement('label'),input=document.createElement('input');label.textContent=axis;input.type='number';input.step='.1';input.min=String(def.min[i]*180/Math.PI);input.max=String(def.max[i]*180/Math.PI);input.value=String(Number((angles[i]*180/Math.PI).toFixed(3)));input.disabled=!valid||def.min[i]===def.max[i];label.append(input);box.append(label);
   input.onchange=()=>{if(!Number.isFinite(input.valueAsNumber))return refresh();const next=[...angles];next[i]=input.valueAsNumber*Math.PI/180;editExtra(next);};
  }
  element('coord-hint').textContent='Дополнительные суставы используют собственные локальные углы.';renderPose();return;
 }
 const part=current().find(p=>p.id===segmentSelect.value);
 const {protected:mandatory,nominalLength}=LAB_SEGMENTS.find(p=>p.id===part.id);
 enabled.checked=part.enabled;enabled.disabled=mandatory||!!boss;
 const anatomyView=poseSelect.value==='tPose';
 lengthInput.value=part.length;lengthInput.disabled=!anatomyView||nominalLength===0;
 radius.value=part.radius;radius.disabled=!anatomyView;
 const r=part.collider?.radius??part.radius,l=part.collider?.length??part.length;
 colliderRadius.value=Number(r.toFixed(4));colliderLength.value=Number(l.toFixed(4));
 colliderRadius.disabled=!anatomyView;
 colliderLength.disabled=!anatomyView||nominalLength===0;
 element('reset-collider').disabled=!anatomyView||!part.collider;
 element('anatomy-hint').hidden=anatomyView;
 element('collider-span').value=(l+2*r).toLocaleString('ru-RU',{maximumFractionDigits:3})+' м';
 for(const {field,index,input} of coordinates){
  input.value=String(Number(part[field][index].toFixed(4)));
  input.disabled=part.id==='abdomen'||part.id==='neck'||(field==='b'&&nominalLength===0);
 }
 element('coord-hint').textContent=part.id==='abdomen'?'Ось живота задают таз и грудная клетка.':
  part.id==='neck'?'Ось шеи задают грудная клетка и голова.':
  'Координаты в метрах. Направление задаёт ось капсулы, соединения восстанавливаются по скелету.';
 renderPose();
}
const refreshHistory=bindEditorHistory(history,snapshot,next=>{data=next.data;extensionDraft=next.extensionDraft;save('История правок восстановлена.');refresh();});
function save(message){refreshHistory();
 try{localStorage.setItem(poseDraftKey(unitType),JSON.stringify(data));if(boss)localStorage.setItem(extensionPoseDraftKey(unitType),JSON.stringify(extensionDraft));status.textContent=message;}
 catch(error){status.textContent='Черновик недоступен. Экспортируйте JSON, чтобы сохранить правки.';}
}
function edit(patch){
 editParts(parts=>parts.map(p=>p.id===segmentSelect.value?{...p,...patch}:p));
}
function editParts(update){
 const slot=poseSelect.value;
 try{
  const before=source(),edited=update(before),parts=element('mirror-edit').checked?mirrorPoseEdits(before,edited):edited;
  const old=snapshot();data=readPoseDocument({...data,slots:{...data.slots,[slot]:parts}});record(old);
  save('Черновик сохранён. Правки применятся при новом раунде или перезапуске стенда.');
 }catch(error){status.textContent=error.message;}
 refresh();
}
function editExtra(angle){
 const slot=poseSelect.value,id=segmentSelect.value;if(!boss||!extraIds.includes(id)||!EXTENSION_POSE_SLOTS.includes(slot))return;
 try{const before=snapshot(),edits={...extensionDraft.slots[slot],[id]:boss.unit.joints.clamp(id,angle)},other=oppositeSegment(id);
  if(element('mirror-edit').checked&&extraIds.includes(other))edits[other]=boss.unit.joints.clamp(other,mirrorRotation(edits[id]));
  extensionDraft=compileExtensionPose({...extensionDraft,slots:{...extensionDraft.slots,[slot]:edits}},unitType,boss.unit).document;record(before);save('Дополнительная поза сохранена.');
 }catch(error){status.textContent=error.message;}refresh();
}
element('extra-export').onclick=()=>{
 if(!boss)return;const url=URL.createObjectURL(new Blob([JSON.stringify(extensionDraft,null,2)+'\n'],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=unitType+'-extension-poses.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
element('extra-import').onchange=async e=>{try{const file=e.target.files[0];if(!file||!boss)return;if(file.size>512*1024)throw Error('Файл превышает 512 КБ');const old=snapshot();extensionDraft=compileExtensionPose(JSON.parse(await file.text()),unitType,boss.unit).document;record(old);save('Дополнительные позы импортированы.');refresh();}catch(error){status.textContent=error.message;}finally{e.target.value='';}};
const coordinates=[];
for(const field of ['a','b']){
 const group=document.createElement('div');group.className='coord';
 for(const [index,axis] of ['X','Y','Z'].entries()){
  const label=document.createElement('label');label.textContent=field.toUpperCase()+' '+axis;
  const input=document.createElement('input');input.type='number';input.min=-8;input.max=8;input.step=.01;
  label.append(input);group.append(label);coordinates.push({field,index,input});
  input.onchange=()=>{
   const part=current().find(p=>p.id===segmentSelect.value),point=[...part[field]];
   point[index]=input.valueAsNumber;edit({[field]:point});
  };
 }
 element('coords').append(group);
}
poseSelect.onchange=()=>{
 status.textContent=data.slots[poseSelect.value]?'Поза из черновика.':'Загружена исходная поза.';
 refresh();
};
segmentSelect.onchange=refresh;
enabled.onchange=()=>edit({enabled:enabled.checked});
lengthInput.onchange=()=>edit({length:lengthInput.valueAsNumber});
radius.onchange=()=>edit({radius:radius.valueAsNumber});
const editCollider=(name,value)=>{
 const part=current().find(p=>p.id===segmentSelect.value);
 edit({collider:{...part.collider,[name]:value}});
};
colliderRadius.onchange=()=>editCollider('radius',colliderRadius.valueAsNumber);
colliderLength.onchange=()=>editCollider('length',colliderLength.valueAsNumber);
element('reset-collider').onclick=()=>edit({collider:undefined});
for(const layer of [showBones,showGeometry,showColliders,referenceGeometry])layer.onchange=renderPose;
element('show-parent').onchange=draw;
element('reset-pose').onclick=()=>{
 const old=snapshot(),slots={...data.slots};delete slots[poseSelect.value];data={...data,slots};
 if(extensionDraft){const slots={...extensionDraft.slots};delete slots[poseSelect.value];extensionDraft={...extensionDraft,slots};}record(old);
 save('Выбранная поза сброшена.');refresh();
};
element('export').onclick=()=>{
 const slots={...data.slots,[poseSelect.value]:current()};
 const url=URL.createObjectURL(new Blob([JSON.stringify({...data,slots},null,2)+'\n'],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=unitType?unitType+'-poses.json':'eccepry-poses.json';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
};
element('import').onchange=async event=>{
 const input=event.target,file=input.files[0];if(!file)return;
 try{
  if(file.size>1_000_000)throw new RangeError('Файл редактора превышает 1 МБ.');
  const imported=readPoseDocument(JSON.parse(await file.text()));
  if(boss&&Object.values(imported.slots).some(parts=>parts.some(p=>!p.enabled)))throw Error('Для босса требуется полный набор базовых сегментов.');
  const old=snapshot();data={...data,slots:{...data.slots,...imported.slots}};record(old);
  const first=Object.keys(imported.slots)[0];if(first)poseSelect.value=first;
  save('Позы импортированы.');refresh();
 }catch(error){status.textContent=error.message;}
 finally{input.value='';}
};
const views=[...document.querySelectorAll('[data-view]')];
editorView.bind({draw,blocked:()=>previewLighting||controls.dragging,pick:e=>{
 const rect=workspace.getBoundingClientRect();
 raycaster.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);
 const [hit]=raycaster.intersectObjects(pickable.filter(item=>item.visible&&item.parent.visible),false);
 if(hit&&(nodes.has(hit.object.userData.segment)||extraNodes.has(hit.object.userData.segment))){segmentSelect.value=hit.object.userData.segment;refresh();}
}});
const anatomyTab=element('tab-anatomy'),effectsTab=element('tab-effects'),effectsEnabled=element('effects-enabled');
const sliders=Object.keys(EFFECT_DEFAULTS.corner).map(name=>{const input=element('effect-'+name),value=element(name+'-value'),field=EFFECT_NUMBER_FIELDS[name],scale=field?1:100,suffix=field?field.unit:'%';if(field){input.min=String(field.min);input.max=String(field.max);}const pair=addRangeNumber(input,input.parentElement.textContent.trim()+' '+suffix,v=>{effects[effectsProfile.value][name]=v/scale;applyEffects();});return {name,input,value,pair,scale,suffix};});
const showEffectValues=()=>{
 effectsEnabled.checked=effects.enabled;
 for(const {name,input,value,pair,scale,suffix} of sliders){
  pair.set(effects[effectsProfile.value][name]*scale);
  value.value=Number(input.value).toLocaleString('ru-RU')+suffix;
 }
};
const applyEffects=()=>{
 element('effects-status').textContent=saveCameraEffects(effects)?'Настройки сохранены.':'Настройки действуют до закрытия страницы.';
 showEffectValues();
 draw();
};
const lightingTab=element('tab-lighting'),tabs=[anatomyTab,effectsTab,lightingTab];
const lightingFields={...LIGHTING_CONTROLS,darkness:{label:'Затемнение, %',min:0,max:100,step:.5}};
const lightingSliders=Object.entries(lightingFields).map(([name,field])=>{
 const label=document.createElement('label'),caption=document.createElement('span');
 const input=document.createElement('input'),value=document.createElement('output');
 input.type='range';input.id='light-'+name;
 for(const key of ['min','max','step'])input[key]=field[key];
 caption.append(field.label,value);label.append(caption,input);
 element('lighting-sliders').append(label);
 const pair=addRangeNumber(input,field.label,v=>{if(name==='darkness')effects.gopro.darkness=v/100;else lighting[name]=v;applyLighting();});
 return {name,input,value,pair};
});
const colors=[['flashlightColor',element('flashlight-color')],['ambientColor',element('ambient-color')]];
function showLighting(){
 for(const {name,input,value,pair} of lightingSliders){
  pair.set(name==='darkness'?effects.gopro.darkness*100:lighting[name]);
  value.value=Number(input.value).toLocaleString('ru-RU')+(name==='darkness'?'%':'');
 }
 for(const [name,input] of colors)input.value=lighting[name];
}
function applyLighting(){
 element('lighting-status').textContent=saveSceneLighting(lighting)&&saveCameraEffects(effects)
  ?'Настройки сохранены.':'Настройки действуют до закрытия страницы.';
 showLighting();showEffectValues();draw();
}
for(const [name,input] of colors)input.oninput=()=>{lighting[name]=input.value;applyLighting();};
element('reset-lighting').onclick=()=>{
 lighting={...LIGHTING_DEFAULTS};effects.gopro.darkness=EFFECT_DEFAULTS.gopro.darkness;
 applyLighting();
};
const selectTab=tab=>{
 previewEffects=tab===effectsTab;
 previewLighting=tab===lightingTab;
 controls.enabled=!previewLighting;
 for(const el of document.querySelectorAll('.viewport .toolbar,.viewport .layers,.viewport .editor-history,.viewport > .hint'))el.hidden=previewLighting;
 workspace.dataset.preview=previewLighting?'lighting':'patient';
 for(const item of tabs){
  item.setAttribute('aria-selected',String(item===tab));
  item.tabIndex=item===tab?0:-1;
  element(item.getAttribute('aria-controls')).hidden=item!==tab;
 }
 if(previewLighting)showLighting();
 draw();
};
for(const [index,tab] of tabs.entries()){
 tab.onclick=()=>selectTab(tab);
 tab.onkeydown=event=>{
  const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):
   event.key==='ArrowLeft'?tabs[(index+tabs.length-1)%tabs.length]:
   event.key==='ArrowRight'?tabs[(index+1)%tabs.length]:null;
  if(next){event.preventDefault();selectTab(next);next.focus();}
 };
}
effectsProfile.onchange=()=>{showEffectValues();draw();};
effectsEnabled.onchange=()=>{effects.enabled=effectsEnabled.checked;applyEffects();};
element('reset-effects').onclick=()=>{
 effects[effectsProfile.value]={...EFFECT_DEFAULTS[effectsProfile.value]};
 applyEffects();
};
showEffectValues();
const initialPose=new URLSearchParams(location.search).get('pose');
if(initialPose&&Object.hasOwn(POSE_SLOTS,initialPose))poseSelect.value=initialPose;
if(initialPose==='tPose')views.find(view=>view.dataset.view==='front').click();
refresh();
// Module evaluation awaits asset loading. A visible tab is not ready until
// its click handler and the initial pose are installed. Never lose a click
// or a pose selection during a cold load or reload.
for(const tab of tabs)tab.disabled=false;
poseSelect.disabled=false;scope.disabled=false;
workspace.dataset.state='ready';
registerEditorSession({exportPublished:()=>({poses:readPoseDocument({...data,slots:{...defaults,...data.slots}}),extensionPoses:extensionDraft}),unit:()=>unitType??'basic',camera:editorView.getState,restoreCamera:value=>{editorView.setState(value);draw();},segment:()=>segmentSelect.value,selectSegment:id=>{if([...segmentSelect.options].some(o=>o.value===id)){segmentSelect.value=id;refresh();}},mirror:()=>element('mirror-edit').checked,setMirror:value=>{element('mirror-edit').checked=!!value;},parentVisible:()=>element('show-parent').checked,setParentVisible:value=>{element('show-parent').checked=!!value;draw();}});
if(status.textContent==='Загрузка редактора…')status.textContent='Правки сохраняются в этом браузере.';
else if(status.textContent==='Загрузка исходной позы. Черновик недоступен.')status.textContent='Исходная поза загружена. Черновик недоступен.';
