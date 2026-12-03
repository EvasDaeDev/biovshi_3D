import {mergePublishedPoses,applyPublishedDimensions} from './published-units.js';
import {P4_BOSS_TYPES,P4_BOSS_TEST_TYPES,loadP4BossRoster,bossMeshKey} from './p4-boss-roster.js';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {BattlefieldAudio} from './footstep-audio.js';
import {mountAudioSettings} from './audio-settings.js';
import {loadArenaCatalog,populatePatientCounts} from './arena-options.js';
import {loadRingModel,loadCrossModel,loadBiolabModel} from './arena-model.js';
import {MatchFlow} from './match-flow.js';
import {RoundFloorTransition,waitForSettled,boundedBake} from './round-floor-transition.js';
import {resolveMatchLaunch,matchSetupParameters} from '../core/dist/session/quick-match.js';
import {towerBossPreview,applyTowerBossPreview} from './tower-boss-preview.js';
import {applyTowerProfiles,towerFloorLabel} from '../core/dist/session/tower.js';
import {launchTowerAttempt} from '../core/dist/session/tower-run.js';
import {loadTower,completeStoredTower} from './tower-storage.js';
import {DAMAGE} from '../core/dist/combat/damage.js';
import {FrameMeter,RoundClock} from './round-telemetry.js';
import {CameraEffects,readCameraEffects,saveCameraEffects} from './camera-effects.js';
import {segmentShadow} from './gopro-shadow.js';
import {createSegmentVisual} from './segment-visual.js';
import {loadUnitModels,disposePatientVisual,paintModel} from './patient-model.js';
import {assignPatientPortraits,loadPatientPortraits} from './patient-portraits.js';
import {unitIdentity,isUnitType,isBossUnit,bossName} from '../core/dist/session/unit-visual.js';
import {UnitNameplates} from './unit-nameplates.js';
import {roundPatientPoses,bossPoseOverrides} from './pose-draft.js';
import {VISION} from '../core/dist/combat/perception.js';
import {PATIENT_SCALE} from '../core/dist/rig/patient-scale.js';
import {advanceCombatStep} from './combat-step.js';
import {SegmentTints,chestCountdownTint} from './segment-tints.js';
import {StaticRemains} from './static-remains.js';
import {RemainsCooling,COOLED_SATURATION} from './remains-cooling.js';
import {HitParticles} from './hit-particles.js';
import {PatientHud} from './patient-hud.js';
import {CombatHud} from './combat-hud.js';
import {manualInput,capturesTextInput} from './manual-control.js';
import {Playback} from './playback.js';
import {reviewInput,measureMotion} from './motion-review.js';
import {OilMarks} from './oil.js';
import {BakedOil,BAKED_OIL_SIZE,decodeBakedOil,encodeBakedOil} from './baked-oil.js';
import {loadOilAtlases} from './oil-atlas.js';
import {FLOOR_OIL_LIMIT} from '../core/dist/arena/floor-history.js';
import {loadFloorHistory,saveFloorHistory,clearFloorHistory} from './floor-storage.js';
import RAPIER from '@rapier';
import {DebrisWorld} from './debris.js';
import * as THREE from 'three';
import {LabSimulationCore,createLabConfig,createAuthoredCombatConfig,FixedClock,lowHill} from '../core/dist/index.js';
import {patientSegmentFrame} from './patient-frame.js';
import {headCameraPosition} from '../core/dist/rig/head-frame.js';
import {applySceneLighting,createSceneLighting,readSceneLighting} from './scene-lighting.js';
import {LabCamera} from './lab-camera.js';
window.labStartup.show('Инициализация Rapier / WASM…');
await RAPIER.init();
window.labStartup.show('Импорт авторских 3D арен…');
const rosterReady=loadP4BossRoster();
const [authoredLocations,portraits,unitModels,ringModel,crossModel,biolabModel,oilAtlases,bossRoster]=await Promise.all([loadArenaCatalog(),loadPatientPortraits(),rosterReady.then(roster=>loadUnitModels(roster.meshKeys())),loadRingModel(),loadCrossModel(),loadBiolabModel(),loadOilAtlases(THREE),rosterReady]);
const trialUnits=new Map(await Promise.all(['boss-brute','boss-long'].map(async type=>{
 try{const response=await fetch(new URL('./units/'+type+'/anatomy.json',import.meta.url));if(!response.ok)throw Error('Anatomy HTTP '+response.status);return [type,compileUnitAnatomy(await response.json())];}
 catch(error){console.warn('Boss trial resource',type,error);return [type,null];}
})));
let roundPortraits=new Map(),roundIdentities=new Map(),roundAnatomies=new Map(),roundPublished=new Map();
window.labStartup.show('Создание физического мира…');
const debris=new DebrisWorld(RAPIER),debrisMeshes=new Map();
const core=new LabSimulationCore(),clock=new FixedClock(),keys=new Set();
const scene=new THREE.Scene();
const staticRemains=new StaticRemains(THREE,scene),staticBodies=new Set(),staticDebris=new Set();
let moundView=null,moundDebug=false;scene.background=new THREE.Color(0x09100e);const oilMarks=new OilMarks(THREE,scene,oilAtlases),bakedOil=new BakedOil(THREE,scene,oilAtlases);
let bakedSurface=null,bakedBlob=null;
const camera=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,.05,60);
const cameraControl=new LabCamera(THREE,camera,document.getElementById('camera-mode'),document.getElementById('camera-patient'));
window.labStartup.show('Инициализация WebGL…');
let cameraEffects;
let effects=readCameraEffects();
const toggleEffects=document.getElementById('toggle-camera-effects');
const cameraPatient=document.getElementById('camera-patient');
const cameraAngle=document.getElementById('gopro-angle');
const reticle=document.getElementById('player-reticle'),damageVignette=document.getElementById('player-damage-vignette');
let damageFlash;
function updateReticle(playerActive,head){
 reticle.hidden=!(playerActive&&head&&cameraControl.mounted&&cameraPatient.value===controlPatient.value);
}
function flashPlayerDamage(){
 damageFlash?.cancel();
 damageFlash=damageVignette.animate([{opacity:.74},{opacity:0}],{duration:480,easing:'ease-out'});
}
const syncEffectsButton=()=>toggleEffects.setAttribute('aria-pressed',String(effects.enabled));
toggleEffects.onclick=()=>{effects.enabled=!effects.enabled;syncEffectsButton();saveCameraEffects(effects);};
cameraAngle.onchange=()=>cameraControl.setHeadAngle(Number(cameraAngle.value));
addEventListener('storage',()=>{effects=readCameraEffects();syncEffectsButton();});
syncEffectsButton();
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));document.body.append(renderer.domElement);
const roundClock=new RoundClock(),clockOutput=document.getElementById('round-clock');
const frameMeter=new FrameMeter(renderer.getContext(),document.getElementById('frame-meter'));
const sceneLighting=createSceneLighting(THREE,renderer,scene);
const headLamp=sceneLighting.flashlight,headLampDirection=new THREE.Vector3();
let lighting=readSceneLighting(),lampOwnerHead,hiddenHead;
addEventListener('storage',()=>{lighting=readSceneLighting();});
function updateCameraLighting(profile,state){
 applySceneLighting(sceneLighting,lighting,profile,cameraControl.mounted);
 const id=Number(cameraPatient.value),index=state.fighterIds.indexOf(id);
 const head=meshes.get(id+':head');
 const hidden=(cameraControl.mode==='gopro'||cameraControl.mode==='third-person'&&cameraControl.chaseFraction<.13)?head:undefined;
 if(hidden!==hiddenHead){
  hiddenHead?.traverse(node=>node.layers.set(0));
  hidden?.traverse(node=>node.layers.set(1));
  hiddenHead=hidden;
 }
 // The lamp is worn by the patient even when the camera is behind them.
 const nextHead=headLamp.visible&&cameraControl.mode==='gopro'?head:undefined;
 if(nextHead!==lampOwnerHead){
  if(lampOwnerHead)segmentShadow(lampOwnerHead);
  if(nextHead)segmentShadow(nextHead,false);
  lampOwnerHead=nextHead;
 }
 const frame=state.headFrames?.[index];
 if(headLamp.visible){
  if(cameraControl.mode==='third-person'&&frame){
   headLampDirection.set(...frame.forward);
   headLamp.position.set(...headCameraPosition(frame));
  }else{
   camera.getWorldDirection(headLampDirection);
   headLamp.position.copy(camera.position);
  }
  headLamp.position.addScaledVector(headLampDirection,.20);
  headLamp.target.position.copy(headLamp.position).addScaledVector(headLampDirection,4);
 }
}
const grid=new THREE.GridHelper(14,28,0x5d7265,0x34483c);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(14,14),new THREE.MeshStandardMaterial({color:0x26362e}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor,grid);
const wallMeshes=[],wallMaterial=new THREE.MeshStandardMaterial({color:0x62685e,roughness:1});
const scaleMaterial=new THREE.LineBasicMaterial({color:0x617368});
const gradedMaterial=new THREE.MeshStandardMaterial({color:0x7a8055,roughness:1,side:THREE.DoubleSide});
const routeDebug=document.getElementById('route-debug'),routeLines=[];
const visionDebug=document.getElementById('vision-debug'),visionArrows=[],visionFields=[];
const visionGeometry=new THREE.CircleGeometry(VISION.range,32,-Math.PI/2-VISION.fov/2,VISION.fov);
visionGeometry.rotateX(Math.PI/2);
const visionMaterial=new THREE.MeshBasicMaterial({color:0xffca62,transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false});
const meshes=new Map(),sphere=new THREE.SphereGeometry(1,12,8),materials=[new THREE.MeshStandardMaterial({color:0xa6efba}),new THREE.MeshStandardMaterial({color:0xa58c83})];
const patientHud=new PatientHud(document.getElementById('patient-hud'));
const combatHud=new CombatHud(document);
const nameplates=new UnitNameplates(THREE,scene);
const hitParticles=new HitParticles(THREE,scene),segmentTints=new SegmentTints(),red=new THREE.Color(1,0,0);
const cooling=new RemainsCooling(),colorSpace=THREE.SRGBColorSpace;
const baseHsl=materials.map(m=>m.color.getHSL({},colorSpace));
const cooledColors=baseHsl.map(({h,s,l})=>new THREE.Color().setHSL(h,s*COOLED_SATURATION,l,colorSpace));
function makePatientVisual(id,radius,length,fighterId,portrait,type=roundIdentities.get(fighterId)?.unitType,archive=null){
 const palette=materials[fighterId===0?0:1],liveUnit=archive?null:roundAnatomies.get(fighterId);
 const key=bossMeshKey(bossRoster,type,id,archive?{archived:true,unitId:archive.unitId}:{liveUnit});
 const standard=['head','neck','chest','abdomen','pelvis','L.upperArm','L.lowerArm','L.hand','R.upperArm','R.lowerArm','R.hand','L.upperLeg','L.lowerLeg','L.foot','R.upperLeg','R.lowerLeg','R.foot'].includes(id);
 const diagnostic=trialUnits.has(type)&&!archive&&!!liveUnit&&liveUnit!==bossRoster.get(type)?.anatomy;
 const model=diagnostic?null:key||standard?unitModels.get(type):null;
 const publication=!archive?roundPublished.get(fighterId):null,visual=publication?.unit.document.visualDimensions?.[id];
 const meshKey=publication?.unit.document.meshKeys?.[id]??key??id;
 if(visual){radius=visual.radius*publication.scale;length=visual.length*publication.scale;}
 return model&&model.has(meshKey)?model.create(id,radius,length,palette,portrait,meshKey):createSegmentVisual(id,radius,length,palette.clone(),portrait);
}
const noTint={strength:0,critical:false};
function debrisVisual(d,face,type=roundIdentities.get(d.fighterId)?.unitType,archived=false){
 const portrait=d.segmentId==='head'?portraits.get(face):undefined;
 return segmentShadow(makePatientVisual(d.segmentId,d.radius,d.length,d.fighterId,portrait,type,archived?d:null));
}
function setDebrisTransform(mesh,d){
 mesh.position.set(d.position.x,d.position.y,d.position.z);
 mesh.quaternion.set(d.rotation.x,d.rotation.y,d.rotation.z,d.rotation.w);
}
function archiveVisuals(){
 staticRemains.reset();staticBodies.clear();staticDebris.clear();
 for(const d of debris.archiveFloor?.visuals??[]){
  const mesh=debrisVisual(d,d.portrait,d.unitType??null,true);
  setDebrisTransform(mesh,d);
  paintSegment(mesh,d.fighterId,noTint,0,COOLED_SATURATION);
  staticRemains.add(mesh);
  disposePatientVisual(mesh);
 }
 staticRemains.flush();
}
function retireRemains(map,key,mesh){
 staticRemains.add(mesh);scene.remove(mesh);map.delete(key);disposePatientVisual(mesh);
}
function paintSegment(m,fighterId,tint,pulse=0,saturation=1){
 if(paintModel(m,tint,pulse,saturation,red))return;
 const index=fighterId===0?0:1,material=m.children[0].material;
 if(saturation===1)material.color.copy(materials[index].color);
 else if(saturation===COOLED_SATURATION)material.color.copy(cooledColors[index]);
 else {
  const {h,s,l}=baseHsl[index];
  material.color.setHSL(h,s*saturation,l,colorSpace);
 }
 material.emissive.setRGB(0,0,0);
 if(tint.critical)material.emissive.setRGB(tint.strength,0,0);
 const redMix=Math.max(pulse,tint.critical?0:tint.strength);
 if(redMix)material.color.lerp(red,redMix);
}
const supportDebug=document.getElementById('support-debug'),supportGroup=new THREE.Group();scene.add(supportGroup);supportGroup.visible=false;
const contactMaterial=new THREE.MeshBasicMaterial({color:0x72df9c}),massMaterial=new THREE.MeshBasicMaterial({color:0xffca62});
const contactMarkers=[],massMarker=new THREE.Mesh(sphere,massMaterial);massMarker.scale.setScalar(.055);supportGroup.add(massMarker);
const hullGeometry=new THREE.BufferGeometry(),hullPositions=new Float32Array(256*3);hullGeometry.setAttribute('position',new THREE.BufferAttribute(hullPositions,3));
const hullMaterial=new THREE.LineBasicMaterial({color:0x72df9c}),hullLine=new THREE.LineLoop(hullGeometry,hullMaterial);hullLine.frustumCulled=false;supportGroup.add(hullLine);
function drawSupport(state){supportGroup.visible=supportDebug.checked;if(!supportGroup.visible)return;
 massMarker.visible=!!state.centerOfMass;if(state.centerOfMass)massMarker.position.set(...state.centerOfMass);
 for(let i=0;i<state.contacts.length;i++){let m=contactMarkers[i];if(!m){m=new THREE.Mesh(sphere,contactMaterial);m.scale.set(.035,.018,.035);supportGroup.add(m);contactMarkers.push(m);}m.visible=true;const p=state.contacts[i].point;m.position.set(p[0],p[1]+.022,p[2]);}
 for(let i=state.contacts.length;i<contactMarkers.length;i++)contactMarkers[i].visible=false;
 const n=Math.min(256,state.hull.length);for(let i=0;i<n;i++){hullPositions[i*3]=state.hull[i][0];hullPositions[i*3+1]=.025;hullPositions[i*3+2]=state.hull[i][1];}hullGeometry.attributes.position.needsUpdate=true;hullGeometry.setDrawRange(0,n);hullLine.visible=n>1;hullMaterial.color.setHex(state.margin!==null&&state.margin<0?0xee8e65:0x72df9c);
}
const terrainDebug=document.getElementById('terrain-debug'),bodyConeMaterial=new THREE.MeshBasicMaterial({color:0xffca62,wireframe:true});
const moundMeshes=new Map(),cone=new THREE.ConeGeometry(1,1,14);
let paused=false,last=null,frameRequest=0,checkSnapshot=true,floorOperation=0;
const playback=new Playback(clock),stepButton=document.getElementById('frame-step'),rateInput=document.getElementById('playback-rate');
let motionPeak=null,motionLast=null;
let previousFrame=null,currentFrame=null,oilState=null,floorOil=[];
const battlefieldAudio=new BattlefieldAudio();
const audioForward=new THREE.Vector3(),audioUp=new THREE.Vector3();
let settingsWasPaused=false,settingsPausedRound=false;
const audioSettings=mountAudioSettings({effects:battlefieldAudio,onOpen:()=>{
 combatHud.openSettings();
 settingsWasPaused=paused;
 // The completed round must keep its physical settling and archive alive.
 settingsPausedRound=!currentFrame?.state.fight.ended;
 if(settingsPausedRound){setPaused(true);battlefieldAudio.clear();last=null;clearPlayerInput(true);}
},onClose:()=>{
 combatHud.closeSettings();
 if(settingsPausedRound){setPaused(settingsWasPaused);last=null;clearPlayerInput(true);}
}});
const captureFrame=()=>({state:core.getSnapshot(),debris:debris.roundSnapshot(staticDebris)});
function resetFrameHistory(){battlefieldAudio.clear();previousFrame=currentFrame=captureFrame();}
function tickFrame(t){
 previousFrame=currentFrame;
 const events=advanceCombatStep(core,debris,t,input(),pendingDamage);
 pendingDamage=null;
 // The hit belongs to whoever was under player control when this step started.
 if(events.length&&manualActive()&&events.some(e=>e.type==='fighter-damaged'&&e.fighterId===Number(controlPatient.value)))flashPlayerDamage();
 currentFrame=captureFrame();
 battlefieldAudio.record(previousFrame.state,currentFrame.state,events);
 if(currentFrame.state.fight.ended){roundClock.sample(currentFrame.state);clearPlayerInput(true);}
 segmentTints.record(events,previousFrame.debris,currentFrame.debris,currentFrame.state.tick);
 cooling.record(currentFrame.state,currentFrame.debris);
 hitParticles.record(events,previousFrame.state,currentFrame.state);
 if(scenario.value==='motion-review'){
  motionLast=measureMotion(previousFrame.state,currentFrame.state);
  if(!motionPeak||motionLast.max>motionPeak.max)motionPeak=motionLast;
 }
}
const query=new URLSearchParams(location.search);
const towerToken=query.get('tower');
const towerRun=towerToken!==null?loadTower(authoredLocations):null;
if(towerRun&&!/^\d+$/.test(towerToken))throw Error('Некорректная попытка Башни');
const towerLaunch=towerRun?launchTowerAttempt(towerRun,Number(towerToken)):null;
let towerCommitted=false;
const previewFloor=query.get('bossFloorTest');
if(previewFloor!==null&&(towerRun||query.get('play')!=='1'||!/^\d+$/.test(previewFloor)))throw Error('Некорректный тест этажа Башни');
const quickLaunch=query.get('play')==='1'?resolveMatchLaunch(Object.fromEntries(query),authoredLocations):null;
const towerPreview=previewFloor!==null?towerBossPreview(Number(previewFloor),authoredLocations,quickLaunch?.seed??7):null;
const launch=towerLaunch??towerPreview?.launch??quickLaunch;
const requestedBoss=query.get('boss');
const bossTest=query.get('bossTest')==='1'&&P4_BOSS_TEST_TYPES.includes(requestedBoss);
const scaledBossRoster=!!launch&&!towerRun&&!towerPreview&&(P4_BOSS_TYPES.includes(requestedBoss)||bossTest);
if(scaledBossRoster&&!bossRoster.get(requestedBoss))throw Error('Не загружена анатомия '+requestedBoss);
const match=launch?new MatchFlow(document.getElementById('match-preparation'),document.getElementById('match-result')):null;
if(launch){
 const setup=new URL(towerRun?'./tower.html':'./play.html',location.href);
 if(!towerRun)setup.search=new URLSearchParams(matchSetupParameters(launch)).toString();
 for(const link of document.querySelectorAll('#match-exit,#match-back-setup'))link.href=setup.href;
}
const matchAgain=document.getElementById('match-again');
if(towerRun){
 matchAgain.href='./tower.html';matchAgain.textContent='Продолжить Башню';
 document.getElementById('match-exit').textContent='В Башню';
 document.getElementById('match-back-setup').textContent='В Башню';
}
let matchArchive=null,navigationPending=false;
function updateReplayLink(){
 if(!match||towerRun)return;
 const replay=new URL(location.href);
 if(controlPatient.value==='')replay.searchParams.delete('player');
 else replay.searchParams.set('player',controlPatient.value);
 matchAgain.href=replay.href;
}
const requestedSession=query.get('session');
const floorSession=launch?.sessionId??(requestedSession?.trim()&&requestedSession.length<=128?requestedSession:'lab-preview');
const stats=document.getElementById('stats'),floorStatus=document.getElementById('floor-status');
function scheduleFrame(){if(!frameRequest)frameRequest=requestAnimationFrame(frame);}
function assertSnapshot(s){
 const n=s.fighterIds?.length;
 if(!n||s.roots?.length!==n*4||s.rigVersion!==2||s.rigSegments?.length!==n||s.mobilityModes?.length!==n||s.postures?.length!==n||s.bodyTerrainStates?.length!==n||s.oil?.length!==n||s.impacts?.length!==n||!Array.isArray(s.oilMarks)||s.strikes?.length!==n||!s.fight||s.health?.length!==n||s.lifeStates?.length!==n||s.balanceStates?.length!==n||s.stepCounts?.length!==n||s.footStates?.length!==n||s.hopHeights?.length!==n||s.hopPhases?.length!==n||s.supports?.length!==n||s.crawlAnchors?.length!==n||s.residualTraction?.length!==n||!s.damageStats||!s.collisionStats)throw new Error('Несогласованные файлы симуляции и рендера. Обновите страницу; сборка '+stats.dataset.build);
}
const scenario=document.getElementById('scenario'),patientCount=document.getElementById('patient-count');
const controlPatient=document.getElementById('control-patient');
let controlScenario=null;
function resetControl(s){
 const first=controlScenario===null,old=controlPatient.value,changed=controlScenario!==scenario.value;controlScenario=scenario.value;
 const auto=document.createElement('option');auto.value='';auto.textContent='Все под ИИ';controlPatient.replaceChildren(auto);
 for(const id of s.fighterIds){const o=document.createElement('option');o.value=String(id);o.textContent='Пациент № '+id;controlPatient.append(o);}
 const autonomous=scenario.value.startsWith('arena')||scenario.value.startsWith('duel')||!!selectedLocation();
 controlPatient.value=!changed&&Array.from(s.fighterIds).includes(Number(old))&&old!==''?old:!changed&&old===''?'':autonomous?'':String(s.fighterIds[0]);
 controlPatient.disabled=isReview();
 if(towerRun){for(const option of [...controlPatient.options])if(option.value!=='0')option.remove();controlPatient.value='0';}
 const replayPlayer=first&&launch?.player!=null?String(launch.player):first&&isBossTrial()?(query.get('player')??'0'):null;
 if(replayPlayer!==null&&[...controlPatient.options].some(option=>option.value===replayPlayer))
  controlPatient.value=replayPlayer;
 syncPlayerCamera();
}
function syncPlayerCamera(){
 cameraControl.allowFree(controlPatient.value==='');
 if(controlPatient.value!==''&&(match||isBossTrial()||cameraControl.mounted)){
  cameraPatient.value=controlPatient.value;
  if(!cameraControl.mounted)cameraControl.select('gopro');
 }
 updateReplayLink();
}
controlPatient.onchange=()=>{
 damageFlash?.cancel();
 clearPlayerInput(true);
 controlPatient.blur();
 if(controlPatient.value!==''&&!cameraControl.mounted)cameraControl.select('gopro');
 syncPlayerCamera();
};
// An explicit seed pins a replay. Ordinary ring resets start a fresh match.
const requestedSeed=query.get('seed');
const pinnedSeed=launch?launch.seed:requestedSeed!==null&&/^\d{1,10}$/.test(requestedSeed)&&Number(requestedSeed)<=0xffffffff?Number(requestedSeed):null;
let previousRingSeed=null;
function roundSeed(){
 if(pinnedSeed!==null)return pinnedSeed;
 const seed=crypto.getRandomValues(new Uint32Array(1))[0];
 previousRingSeed=seed===previousRingSeed?(seed+1)>>>0:seed;
 return previousRingSeed;
}
let preferredPatients=launch?.participants??(Number(query.get('patients'))||3);
const authoredOptions=Object.values(authoredLocations).map(loc=>new Option(loc.name,'location-'+loc.id));
scenario.options[0].replaceWith(...authoredOptions);
scenario.value='location-ring';
const damageControls=document.getElementById('damage-controls'),damageSegment=document.getElementById('damage-segment'),damageHP=document.getElementById('damage-hp');
let pendingDamage=null;
const queueDamage=amount=>{if(scenario.value==='damage'&&!paused)pendingDamage={fighterId:0,segmentId:damageSegment.value,amount};};
document.getElementById('damage-hit').onclick=()=>queueDamage(1);document.getElementById('damage-crit').onclick=()=>queueDamage(DAMAGE.criticalDamage);
const requestedScenario=query.get('scenario');
if(launch){
 scenario.value='location-'+launch.arenaId;
}else if(requestedScenario&&[...scenario.options].some(o=>o.value===requestedScenario))scenario.value=requestedScenario;
const isReview=()=>['motion-review','unit-preview'].includes(scenario.value);
const isBossTrial=()=>['duel-boss-brute','duel-boss-long'].includes(scenario.value);
function selectedLocation(){return isReview()||isBossTrial()?authoredLocations.ring:scenario.value.startsWith('location-')?authoredLocations[scenario.value.slice(9)]??null:null;}
function floorArenaId(){
 const location=selectedLocation();
 const ring=location??(scenario.value.startsWith('duel')?authoredLocations.ring:null);
 const revision=ring?.terrain?.revision??ring?.floorRevision;
 const scope=isReview()||isBossTrial()?scenario.value:location?.id??scenario.value;
 return revision?scope+'@'+revision+'-165':scope+'@165';
}
function scenarioConfig(){
 const mode=scenario.value,base=createLabConfig(7);
 const cfg=mode.startsWith('duel')?{...base,location:authoredLocations.ring}:base;
 if(mode==='terrain-hill')return {...cfg,labDynamicBalance:true,gradedSurface:lowHill(),fighters:[{...cfg.fighters[0],origin:[0,0,1.7],yawRad:0}]};
 if(isBossTrial()){
  const type=mode.slice(5),unit=trialUnits.get(type);
  if(!unit)throw Error('Не загружена анатомия '+type);
  const config=createAuthoredCombatConfig(roundSeed(),authoredLocations.ring,2);
  return {...config,fighters:config.fighters.map((f,i)=>({...f,origin:[0,0,i===0?1.2:-1.2],yawRad:i===0?0:Math.PI,...(i===1?{unitType:type,displayName:type==='boss-brute'?'Громила':'Длиннотелый',unitAnatomy:unit.document,segmentIds:unit.anatomy.segments.map(p=>p.id)}:{})}))};
 }
 if(mode==='unit-preview'){
  const review=createAuthoredCombatConfig(7,authoredLocations.ring,2);
  const requested=query.get('unit'),boss=query.get('boss');
  const type=isUnitType(requested)&&!isBossUnit(requested)?requested:'fast';
  const bossType=isBossUnit(boss)?boss:'boss-brute';
  const bossFloors={'boss-brute':5,'boss-long':10,'boss-legs':15,'boss-arms':20,'boss-long_legs':25,'boss-long_arms':30};
  return {...review,combatEnabled:false,expandedStrikes:false,escapeCombat:false,perceptionCombat:false,labContactFracture:false,labDynamicBalance:false,
   fighters:review.fighters.map((f,i)=>({...f,origin:[i===0?-1.2:1.2,0,1.05],yawRad:0,unitType:i===0?type:bossType,...(i===1?{displayName:'Босс · '+bossName(bossFloors[bossType])}:{})}))};
 }
 if(mode==='motion-review'){
  const review=createAuthoredCombatConfig(7,authoredLocations.ring,2);
  return {...review,combatEnabled:false,expandedStrikes:false,escapeCombat:false,perceptionCombat:false,labContactFracture:false,labDynamicBalance:false,
   fighters:review.fighters.map((f,i)=>({...f,origin:[i===0?-1.2:1.2,0,1.05],yawRad:0}))};
 }
 if(mode.startsWith('location-')){
  const location=selectedLocation();if(!location)throw Error('Неизвестная авторская 3D арена');
  const config=createAuthoredCombatConfig(roundSeed(),location,Number(patientCount.value));
  if(towerRun)return applyTowerProfiles(config,towerRun.progress,towerRun.plan.options[towerRun.selected]);
  if(towerPreview)return applyTowerBossPreview(config,towerPreview.encounter,bossRoster);
  return scaledBossRoster?{...config,fighters:config.fighters.map((f,i)=>i===config.fighters.length-1?bossRoster.fighter(f,config.patientScale??1,requestedBoss,bossTest):f)}:config;
 }
if(mode==='normal')return {...cfg,labContactFracture:true,labDynamicBalance:true};const f=cfg.fighters[0];if(mode==='duel-traits')return {...cfg,combatEnabled:true,expandedStrikes:true,fighters:[{...f,origin:[0,0,1.2],yawRad:0,profile:{movement:4,critical:2,turning:3,temperament:'impulsive'}},{...cfg.fighters[1],origin:[0,0,-1.2],yawRad:Math.PI,profile:{movement:2,critical:4,turning:3,temperament:'hesitant'}}]};if(mode==='duel-prone')return {...cfg,combatEnabled:true,expandedStrikes:true,fighters:[{...f,origin:[0,0,1.05],yawRad:0,segmentIds:f.segmentIds.filter(s=>!/\.(upperLeg|lowerLeg|foot)$/.test(s))},{...cfg.fighters[1],origin:[0,0,-1.05],yawRad:Math.PI,segmentIds:cfg.fighters[1].segmentIds.filter(s=>!/\.(upperLeg|lowerLeg|foot)$/.test(s))}]};if(mode==='duel'||mode==='duel-mixed')return {...cfg,combatEnabled:true,expandedStrikes:mode==='duel-mixed',fighters:[{...f,origin:[0,0,1.2],yawRad:0},{...cfg.fighters[1],origin:[0,0,-1.2],yawRad:Math.PI}]};if(mode==='corpse')return {...cfg,fighters:[{...f,origin:[0,0,2.4]},{...cfg.fighters[1],origin:[0,0,0],yawRad:0}],labContactFracture:false};if(mode==='fall')return {...cfg,labDynamicBalance:true,labContactFracture:false,fighters:[{...f,origin:[0,0,0],yawRad:0},{...cfg.fighters[1],origin:[.08,0,0],yawRad:0}]};let ids=mode==='walk'||mode==='damage'?f.segmentIds:mode==='one-leg'?f.segmentIds.filter(s=>!/^R\.(upperLeg|lowerLeg|foot)$/.test(s)):f.segmentIds.filter(s=>!/\.(upperLeg|lowerLeg|foot)$/.test(s));if(mode==='one-arm')ids=ids.filter(s=>!s.startsWith('R.'));if(mode==='stump')ids=ids.filter(s=>!/\.(upperArm|lowerArm|hand)$/.test(s)||s==='L.upperArm');if(mode==='head'||mode==='torso')ids=ids.filter(s=>!/\.(upperArm|lowerArm|hand)$/.test(s));if(mode==='torso')ids=ids.filter(s=>s!=='head'&&s!=='neck');return {...cfg,fighters:[{...f,segmentIds:ids}],labContactFracture:false};}
function arenaShape(points){
 const shape=new THREE.Shape();
 points.forEach((point,index)=>index?shape.lineTo(point.x,-point.z):shape.moveTo(point.x,-point.z));
 shape.closePath();
 return shape;
}
function reset(savedFloor=null,surface=null){try{if(frameRequest)cancelAnimationFrame(frameRequest);frameRequest=0;window.labStartup.show('Сброс сценария…');
 const selected=selectedLocation();
 if(selected)populatePatientCounts(patientCount,selected.capacity,isReview()||isBossTrial()?2:preferredPatients);
 const config=scenarioConfig();
 roundPortraits=assignPatientPortraits(config.fighters,portraits);
 const previousIdentities=roundIdentities;
 roundIdentities=new Map(config.fighters.map(f=>[f.id,{...unitIdentity(f),...(f.spineExtension?{unitId:f.spineExtension.id}:{})}]));
 roundAnatomies=new Map(config.fighters.flatMap(f=>f.spineExtension?[[f.id,bossRoster.get(f.unitType).anatomy]]:f.unitAnatomy&&!f.bossTactics&&trialUnits.get(f.unitType)?[[f.id,trialUnits.get(f.unitType)]]:[]));
 nameplates.reset(roundIdentities);
 for(const [key,mesh] of meshes)if(key.endsWith(':head')||previousIdentities.get(Number(key.split(':')[0]))?.unitType!==roundIdentities.get(Number(key.split(':')[0]))?.unitType){
  scene.remove(mesh);disposePatientVisual(mesh);meshes.delete(key);
 }
 const defaults=config.location?.patientPoses??authoredLocations.ring.patientPoses;
 const stockPoses=query.get('poses')==='stock',storage={getItem:key=>window.localStorage.getItem(key)};
 const native=!!config.location&&config.combatEnabled===true&&config.tacticalCombat===true&&!config.labContactFracture;
 const basic=native?bossRoster.getPublished('basic'):null,baseDefaults=mergePublishedPoses(defaults,basic);
 const patientPoses=applyPublishedDimensions(stockPoses?baseDefaults:roundPatientPoses(baseDefaults,storage),basic);
 roundPublished=new Map();
 const fighters=config.fighters.map(f=>{
  const release=native?(f.bossTactics?bossRoster.getPublished(f.unitType):!f.unitAnatomy?basic:null):null;
  const bossDefaults=mergePublishedPoses(defaults,release);
  const local=f.bossTactics&&!stockPoses?bossPoseOverrides(bossDefaults,storage,f.unitType,f.spineExtension?bossRoster.get(f.unitType)?.anatomy:null):{};
  if(!release)return {...f,...local};
  const scale=f.patientScale??PATIENT_SCALE;
  roundPublished.set(f.id,{...release,scale});roundAnatomies.set(f.id,release.unit);
  const poses=f.bossTactics?applyPublishedDimensions(local.patientPoses??bossDefaults,release):patientPoses;
  const extension=local.extensionPoses??release.extensionPoses;
  return {...f,...local,publishedAnatomy:release.unit.document,patientPoses:poses,...(f.spineExtension&&extension?{extensionPoses:extension}:{})};
 });
 debris.reset(config.walls??[],savedFloor,floorArenaId(),config.location??null,config.gradedSurface??[],roundAnatomies);oilMarks.reset();archiveVisuals();for(const m of wallMeshes){scene.remove(m);m.geometry.dispose();}wallMeshes.length=0;
 for(const tri of config.gradedSurface??[]){
  const geo=new THREE.BufferGeometry(),p=new Float32Array(tri.flatMap(v=>v));
  geo.setAttribute('position',new THREE.BufferAttribute(p,3));geo.computeVertexNormals();
  const surface=new THREE.Mesh(geo,gradedMaterial);surface.receiveShadow=true;
  scene.add(surface);wallMeshes.push(surface);
 }
 const location=config.location??null;
 patientCount.disabled=!selected||isReview()||isBossTrial();
 const arenaHint=location?location.name+' · рост пациента 1,65 м':'W/S — движение, A/D — стрейф.';
 document.getElementById('scene-hint').textContent=towerRun
  ?'Башня · этаж '+towerFloorLabel(towerRun.progress.level)+' · '+arenaHint
  :isBossTrial()?'Испытательный бой в основном ядре · реальная анатомия · временная геометрия вместо GLB':arenaHint;
 floor.visible=grid.visible=!location;
 const visual=config.gradedSurface?.length?null:location?.id==='ring'?ringModel:location?.id==='cross'?crossModel:location?.id==='biolab'?biolabModel:null;
 const fixtureRadii=visual?.userData.cameraRadii??[];
 cameraControl.setArena(location,fixtureRadii);
 stats.dataset.cameraFixtureRadii=JSON.stringify(fixtureRadii);
 for(const model of [ringModel,crossModel,biolabModel])if(model){model.visible=model===visual;if(model.visible&&model.parent!==scene)scene.add(model);}
 const outline=location?.navMesh?.perimeter??location?.boundary;
 bakedOil.configure(outline,config.gradedSurface??[]);
 bakedSurface=surface;bakedBlob=savedFloor?.oilTexture??null;
 bakedOil.show(bakedSurface);
 stats.dataset.bakedOil=bakedSurface?String(BAKED_OIL_SIZE):'0';
 stats.dataset.arenaGeometry=visual?'glb':'native';
 stats.dataset.arenaVisualMeshes=visual?String(visual.children.length):'0';
 stats.dataset.arenaVisualTriangles=visual?String(visual.userData.triangles):'0';
 stats.dataset.arenaVisualColors=String(new Set((visual?.children??[]).map(mesh=>mesh.material.color?.getHex()).filter(color=>color!==undefined)).size);
 stats.dataset.arenaVisualTextures=String(new Set((visual?.children??[]).map(mesh=>mesh.material.map).filter(Boolean)).size);
 stats.dataset.navFloorTriangles=String(location?.navMesh?.floorTriangles.length??0);
 stats.dataset.navWallSegments=String(location?.navMesh?.perimeter.length??0);
 if(!visual&&location&&location.shape!=='circle'){
  const surface=new THREE.Mesh(new THREE.ShapeGeometry(arenaShape(outline)),floor.material);
  surface.rotation.x=-Math.PI/2;surface.receiveShadow=true;scene.add(surface);wallMeshes.push(surface);
 }
 if(!visual&&location?.shape==='circle'){
  const mat=floor.material;
  const surface=new THREE.Mesh(new THREE.CircleGeometry(location.width/2,location.boundary.length),mat);
  surface.rotation.x=-Math.PI/2;surface.receiveShadow=true;scene.add(surface);wallMeshes.push(surface);
  const radius=location.width/2;
  const marks=[-radius,.003,0,radius,.003,0];
  for(let x=-radius;x<=radius;x+=1)marks.push(x,.003,-.09,x,.003,.09);
  const scaleGeometry=new THREE.BufferGeometry();
  scaleGeometry.setAttribute('position',new THREE.Float32BufferAttribute(marks,3));
  const scaleLine=new THREE.LineSegments(scaleGeometry,scaleMaterial);
  scene.add(scaleLine);wallMeshes.push(scaleLine);
 }
 if(location){
  if(!location.navMesh&&!visual)for(const object of location.objects){
   const geometry=new THREE.ExtrudeGeometry(arenaShape(object.points),{depth:object.height,bevelEnabled:false,steps:1});
   geometry.rotateX(-Math.PI/2);
   const mesh=new THREE.Mesh(geometry,wallMaterial);mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh);wallMeshes.push(mesh);
  }
  if(!visual)for(let i=0;i<outline.length;i++){
   const a=outline[i],b=outline[(i+1)%outline.length];
   const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
   const height=location.boundaryHeight??2.8,offset=location.shape==='circle'?.10:0;
   const mesh=new THREE.Mesh(new THREE.BoxGeometry(len,height,.20),wallMaterial);
   mesh.castShadow=mesh.receiveShadow=true;
   mesh.position.set((a.x+b.x)/2+dz/len*offset,height/2,(a.z+b.z)/2-dx/len*offset);
   mesh.rotation.y=-Math.atan2(dz,dx);
   scene.add(mesh);wallMeshes.push(mesh);
  }
 }else for(const w of config.walls??[]){const m=new THREE.Mesh(new THREE.BoxGeometry(w.maxX-w.minX,w.height,w.maxZ-w.minZ),wallMaterial);m.castShadow=m.receiveShadow=true;m.position.set((w.minX+w.maxX)/2,w.height/2,(w.minZ+w.maxZ)/2);scene.add(m);wallMeshes.push(m);}for(const m of debrisMeshes.values()){scene.remove(m);disposePatientVisual(m);}debrisMeshes.clear();segmentTints.reset();cooling.reset();hitParticles.reset();roundClock.reset();match?.reset();if(match)resetMatchArchive();for(const m of moundMeshes.values())scene.remove(m);moundMeshes.clear();moundView=null;core.initialize({...config,fighters,patientPoses,patientScale:PATIENT_SCALE});pendingDamage=null;damageControls.hidden=scenario.value!=='damage';damageSegment.replaceChildren();if(!damageControls.hidden){for(const part of core.getSnapshot().health[0].segments){const o=document.createElement('option');o.value=part.id;o.textContent=part.id;damageSegment.append(o);}damageSegment.value='R.upperArm';}if(scenario.value==='corpse'){core.incapacitate(1);for(const e of core.drainEvents())debris.accept(e);}playback.reset();motionPeak=motionLast=null;clearPlayerInput(true);last=null;checkSnapshot=true;resetFrameHistory();assertSnapshot(currentFrame.state);cameraControl.reset(currentFrame.state);resetControl(currentFrame.state);
  stats.dataset.graded=String(config.gradedSurface?.length??0);
  stats.dataset.patients=String(config.fighters.length);
  stats.dataset.location=location?.id??'';
  stats.dataset.seed=String(config.seed);
  stats.dataset.authoredObjects=String(location?.objects.length??0);
  floorStatus.textContent=savedFloor?'Пол сохранён: '+debris.archiveFloor.visuals.length+' сегментов, '+debris.archiveFloor.mounds.length+' конусов.':'Новый чистый пол.';
  scheduleFrame();}catch(e){window.labStartup.fail(e);}}
let mouseYaw=0,mousePitch=-.14,queuedAttack=null,jumpPressed=false;
let hadPointerLock=false,suppressUnlockMenu=false;
const heldButtons=new Set();
const manualActive=()=>!controlPatient.disabled&&controlPatient.value!==''&&currentFrame?.state.lifeStates[currentFrame.state.fighterIds.indexOf(Number(controlPatient.value))]==='active'&&!currentFrame.state.fight.ended;
function clearMouseInput(){
 heldButtons.clear();mouseYaw=0;queuedAttack=null;
}
function clearPlayerInput(release=false){
 keys.clear();jumpPressed=false;clearMouseInput();
 if(release){mousePitch=-.14;if(document.pointerLockElement){suppressUnlockMenu=true;document.exitPointerLock();}}
}
const controls=new Set(['KeyW','KeyS','KeyA','KeyD','ShiftLeft','ShiftRight','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyJ','KeyK','KeyL','ControlLeft','ControlRight','AltLeft','AltRight']);
addEventListener('keydown',e=>{
 if(document.getElementById('audio-settings')?.open)return;
 if(e.code==='Escape'&&combatHud.active&&!e.repeat){e.preventDefault();combatHud.trigger.click();return;}
 if(capturesTextInput(document.activeElement)||document.activeElement?.tagName==='SELECT')return;
 if((e.code.startsWith('Control')||e.code.startsWith('Alt'))&&!manualActive())return;
 if(e.metaKey)return;
 if(manualActive()&&!e.repeat){
  if(e.code==='Space')jumpPressed=true;
  if(e.code==='AltLeft'||e.code==='AltRight')queuedAttack='head';
 }
 const number=/^(?:Digit|Numpad)([1-4])$/.exec(e.code);
 if(number&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();const mode='corner-'+number[1];if(!e.repeat&&cameraControl.mode!==mode)cameraControl.select(mode);return;}
 if(controls.has(e.code)){e.preventDefault();keys.add(e.code);}
});
addEventListener('keyup',e=>keys.delete(e.code));
document.addEventListener('focusin',e=>{
 if(capturesTextInput(e.target)||e.target.tagName==='SELECT')clearPlayerInput();
});
addEventListener('blur',()=>clearPlayerInput(true));
document.addEventListener('visibilitychange',()=>{clearPlayerInput(true);playback.reset();last=null;if(currentFrame)resetFrameHistory();});
const has=(...c)=>Number(c.some(k=>keys.has(k)));
const view=renderer.domElement,freeHint=document.getElementById('free-camera-hint');
view.tabIndex=-1;
const focusView=()=>view.focus({preventScroll:true});
document.getElementById('hud').addEventListener('change',event=>{
 if(event.target.tagName==='SELECT'&&(manualActive()||cameraControl.mode==='free'))focusView();
});
document.addEventListener('fullscreenchange',()=>{
 clearPlayerInput();
 if((!document.fullscreenElement||document.fullscreenElement.contains(view))&&(manualActive()||cameraControl.mode==='free'))focusView();
});
let cameraPointer=null;
view.addEventListener('contextmenu',event=>{if(manualActive())event.preventDefault();});
view.addEventListener('mousedown',e=>{
 if(manualActive()&&(e.button===0||e.button===2)){
  e.preventDefault();
  heldButtons.add(e.button);
  queuedAttack=e.button===0?'arm':'leg';
  if(document.pointerLockElement!==view){
   try{view.requestPointerLock?.()?.catch(()=>{});}catch{}
  }
 }
});
view.addEventListener('pointerdown',e=>{
 focusView();
 if(e.button!==0||!(cameraControl.mode==='free'||cameraControl.mode==='third-person'&&!manualActive()))return;
 cameraPointer=e.pointerId;view.setPointerCapture(e.pointerId);
});
addEventListener('mouseup',event=>heldButtons.delete(event.button));
document.addEventListener('pointerlockchange',()=>{
 if(document.pointerLockElement===view){hadPointerLock=true;suppressUnlockMenu=false;return;}
 clearMouseInput();
 const open=hadPointerLock&&!suppressUnlockMenu&&combatHud.active&&manualActive()&&document.hasFocus()&&!document.hidden;
 hadPointerLock=false;suppressUnlockMenu=false;
 if(open&&!document.getElementById('audio-settings')?.open)combatHud.trigger.click();
});
view.addEventListener('pointermove',e=>{
 if(manualActive()){
  mouseYaw+=e.movementX*.0025;
  mousePitch=Math.max(-1.35,Math.min(1.35,mousePitch-e.movementY*.0025));
 }
 if(e.pointerId===cameraPointer)cameraControl.look(e.movementX,e.movementY);
});
view.addEventListener('lostpointercapture',()=>{cameraPointer=null;});
function input(){
 if(scenario.value==='unit-preview')return {commands:[]};
 if(scenario.value==='motion-review')return reviewInput(currentFrame.state.tick).input;
 const {fighterIds,lifeStates}=currentFrame.state;
 const head=has('AltLeft','AltRight');
 const attackKind=head?'head':queuedAttack??(heldButtons.has(2)?'leg':heldButtons.has(0)?'arm':null);
 const player=manualActive()?{yawDelta:mouseYaw,pitch:mousePitch,attackKind,jump:jumpPressed}:null;
 mouseYaw=0;queuedAttack=null;jumpPressed=false;
 return manualInput(fighterIds,lifeStates,controlPatient.value,has,scenario.value==='fall',player);
}
const pauseButton=document.getElementById('pause');
function setPaused(value){
 paused=value;
 playback.setPaused(value);
 stepButton.disabled=!value;
 pauseButton.textContent=value?'Продолжить':'Пауза';
}
pauseButton.onclick=()=>{
 setPaused(!paused);clearPlayerInput(true);last=null;
 if(currentFrame)resetFrameHistory();
};
 rateInput.onchange=()=>{playback.setRate(Number(rateInput.value));last=null;};
 stepButton.onclick=()=>{if(stats.dataset.state==='running'&&paused)playback.requestStep();};
 function suspendRound(message){
  damageFlash?.cancel();
  battlefieldAudio.clear();
  if(frameRequest)cancelAnimationFrame(frameRequest);
  frameRequest=0;last=null;clearPlayerInput(true);
  window.labStartup.show(message);
 }
 // Reuse v1's persisted-floor contract: load by session and arena; a plain
 // Reset is an explicit deletion, while switching scenarios reloads its scope.
 async function restoreScenario(){
  const operation=++floorOperation,arena=floorArenaId();
  suspendRound('Восстановление состояния арены…');
  let saved=null,surface=null,warning='';
  try{
   saved=await loadFloorHistory(floorSession,arena);
  }catch(error){warning='Хранилище пола недоступно ('+error.message+'). Сцена работает без восстановления.';}
  try{surface=await decodeBakedOil(saved?.oilTexture);}
  catch(error){
   saved={...saved};delete saved.oilTexture;
   warning='Не удалось загрузить текстуру пятен: '+error.message;
  }
  if(operation!==floorOperation||arena!==floorArenaId())return;
  reset(saved,surface);
  if(warning)floorStatus.textContent=warning;
 }
 document.getElementById('reset').onclick=async()=>{
  const operation=++floorOperation,arena=floorArenaId();
  suspendRound('Очистка сохранённого пола…');
  let warning='';
  try{await clearFloorHistory(floorSession,arena);}
  catch(error){warning='Сброс выполнен, но удалить сохранённый пол не удалось: '+error.message;}
  if(operation!==floorOperation||arena!==floorArenaId())return;
  reset();
  if(warning)floorStatus.textContent=warning;
 };
 scenario.onchange=()=>{scenario.blur();void restoreScenario();};
 patientCount.onchange=()=>{preferredPatients=Number(patientCount.value);if(selectedLocation()&&!isReview())void restoreScenario();};
 // Both the lab and the product use the same P4 floor capture and 2048 PNG.
 async function captureRoundFloor(arena,state){
  const saved=debris.exportSettledFloor(arena,[],roundPortraits,roundIdentities);
  const stains=[...(debris.archiveFloor?.oilMarks??[]),...state.oilMarks,...debris.bodyPoolSnapshot()];
  let surface=bakedSurface,texture=bakedBlob;
  if(stains.length){
   surface=bakedOil.compose(bakedSurface,stains);
   texture=await boundedBake(encodeBakedOil,surface);
  }
  return {surface,archive:{...saved,oilMarks:[],...(texture?{oilTexture:texture}:{})}};
 }
 const matchFloorStatus=document.getElementById('match-floor-status');
 const retryFloor=document.getElementById('match-retry-save'),skipFloor=document.getElementById('match-skip-save');
 function resetMatchArchive(){
  navigationPending=false;
  const operation=floorOperation,arena=floorArenaId();
  const current=()=>matchArchive===controller&&floorOperation===operation&&floorArenaId()===arena;
  const controller=new RoundFloorTransition(async()=>{
   await waitForSettled(()=>debris.isFloorSettled(),{current});
   const state=core.getSnapshot();
   if(!state.fight.ended||!current())throw Error('Раунд уже сменился');
   const {archive}=await captureRoundFloor(arena,state);
   if(!current())throw Error('Раунд уже сменился');
   await saveFloorHistory(floorSession,arena,archive);
  },(state,error)=>{
   if(!current())return;
   matchFloorStatus.dataset.state=state;
   matchFloorStatus.textContent=state==='saving'?'Ожидаем остановки тел и сохраняем пол…':
    state==='saved'?'Пол сохранён.':state==='skipped'?'Продолжение без сохранения этого раунда.':
    state==='failed'?'Пол не сохранён: '+(error?.message??String(error))+'. Предыдущий архив сохранён.':'';
   retryFloor.hidden=skipFloor.hidden=state!=='failed';
  });
  matchArchive=controller;
  matchFloorStatus.dataset.state='idle';matchFloorStatus.textContent='';
  retryFloor.hidden=skipFloor.hidden=true;
 }
 if(match){
  function commitTower(){
   if(!towerRun||towerCommitted)return true;
   try{
    const next=completeStoredTower(Number(towerToken),match.outcome,authoredLocations);
    towerCommitted=true;
    match.title.textContent=match.outcome.winnerId===0?'Этаж пройден · далее '+towerFloorLabel(next.progress.level):'Пациент выбыл · новый забег';
    return true;
   }catch(error){match.summary.textContent='Не удалось сохранить Башню: '+error.message+'. Повторите переход.';return false;}
  }
  match.result.addEventListener('eccepry:round-ended',()=>{commitTower();void matchArchive.run();});
  retryFloor.onclick=()=>{void matchArchive.run(true);};
  skipFloor.onclick=()=>{matchArchive.skip();};
  for(const link of document.querySelectorAll('#match-exit,#match-main-menu,#match-result nav a')){
   link.addEventListener('click',async event=>{
    // Leaving an unfinished round retains the previous archive unchanged.
    if(!match.outcome)return;
    event.preventDefault();
    if(navigationPending||!commitTower())return;
    navigationPending=true;
    const controller=matchArchive;
    const destination=link.href;
    const ok=await controller.run();
    if(controller!==matchArchive)return;
    navigationPending=false;
    if(ok)location.assign(destination);
   });
  }
 }
 const nextRound=document.getElementById('next-round');
 nextRound.onclick=async()=>{
  // A premature click must not invalidate an in-flight load or clear.
  if(stats.dataset.state!=='running'){floorStatus.textContent='Дождитесь загрузки арены.';return;}
  const arena=floorArenaId();
  try{
   const state=core.getSnapshot();
   if(!state.fight.ended)throw new Error('Сначала необходимо завершить бой.');
   // As before, an early lab click must not suspend an unfinished physical world.
   if(!debris.isFloorSettled())throw Error('Дождитесь остановки физических тел.');
   const operation=++floorOperation;
   suspendRound('Запекание пятен и сохранение пола…');
   let surface,archive;
   try{({surface,archive}=await captureRoundFloor(arena,state));}
   catch(error){
    if(operation===floorOperation&&arena===floorArenaId()){
     window.labStartup.ready();scheduleFrame();
     floorStatus.textContent=error.message;
    }
    return;
   }
   if(operation!==floorOperation||arena!==floorArenaId())return;
   let warning='';
   try{await saveFloorHistory(floorSession,arena,archive);}
   catch(error){warning='Следующий раунд запущен, но запись пола не удалась: '+error.message;}
   if(operation!==floorOperation||arena!==floorArenaId())return;
   setPaused(false);
   nextRound.blur();
   reset(archive,surface);
   if(warning)floorStatus.textContent=warning;
   else floorStatus.textContent+=' Сохранено в IndexedDB ('+floorSession+').';
  }catch(error){if(arena===floorArenaId())floorStatus.textContent=error.message;}
 };

addEventListener('resize',()=>{cameraControl.resize(innerWidth/innerHeight);renderer.setSize(innerWidth,innerHeight);});
const v=a=>new THREE.Vector3(...a),basis=new THREE.Matrix4(),priorRotation=new THREE.Quaternion();
function frameRotation(f,out){return out.setFromRotationMatrix(basis.makeBasis(v(f.x),v(f.y),v(f.z)));}
function frame(now){frameRequest=0;const cpuStart=performance.now();try{const dt=last===null?0:(now-last)/1000;last=now;playback.advance(match?match.advance(dt,document.hidden||paused):dt,tickFrame,document.hidden);const s=currentFrame.state,prior=previousFrame.state,alpha=playback.alpha;const time=roundClock.sample(s);match?.showResult(s,time);audioSettings.selectMusic(match&&!s.fight.ended&&match.remaining<=0?'music':'menuMusic');if(time!==clockOutput.textContent)clockOutput.textContent=time;if(checkSnapshot){assertSnapshot(s);checkSnapshot=false;}
 for(const mesh of meshes.values())mesh.visible=false;
 const tinted=[],renderTick=prior.tick+(s.tick-prior.tick)*alpha;
 s.rigSegments.forEach((parts,i)=>{
  const fighterId=s.fighterIds[i];
  if(staticBodies.has(fighterId))return;
  const j=prior.fighterIds.indexOf(fighterId),oldParts=j>=0?prior.rigSegments[j]:null;
  const saturation=s.bodyTerrainStates[i]?cooling.body(fighterId,renderTick):1;
  const freeze=s.bodyTerrainStates[i]&&saturation===COOLED_SATURATION;
  // Never resurrect severed anatomy or interpolate across an ownership handoff.
  const compatible=oldParts&&oldParts.length===parts.length&&prior.lifeStates[j]===s.lifeStates[i]&&parts.every(p=>oldParts.some(q=>q.id===p.id));
  for(const p of parts){
   const id=fighterId,key=id+':'+p.id,f=patientSegmentFrame(p,parts,s.roots[i*4+3],s.headFrames?.[i]);
   let m=meshes.get(key);
   if(!m){
    const portrait=p.id==='head'?portraits.get(roundPortraits.get(id)):undefined;
    m=segmentShadow(makePatientVisual(p.id,p.radius,f.length,id,portrait));
    meshes.set(key,m);scene.add(m);
   }
   m.visible=true;m.position.copy(v(f.center));frameRotation(f,m.quaternion);
   const tint=segmentTints.sample(id,p.id,s.tick);
   const pulse=p.id==='chest'?chestCountdownTint(s.oil[i],s.lifeStates[i],s.fight,renderTick):0;
   paintSegment(m,id,tint,pulse,saturation);if(tint.strength)tinted.push(key);
   const old=compatible&&alpha<1?oldParts.find(q=>q.id===p.id):null;
   if(old){
    const o=patientSegmentFrame(old,oldParts,prior.roots[j*4+3],prior.headFrames?.[j]);
    m.position.copy(v(o.center)).lerp(v(f.center),alpha);
    frameRotation(o,priorRotation);m.quaternion.slerp(priorRotation,1-alpha);
   }
   if(freeze)retireRemains(meshes,key,m);
  }
  if(freeze)staticBodies.add(fighterId);
 });
 cameraControl.move(has('KeyW')-has('KeyS'),has('KeyD')-has('KeyA'),dt);
 const playerActive=manualActive();
 const listenerId=playerActive?Number(controlPatient.value):null;
 cameraControl.update(s,prior,alpha,meshes,dt,listenerId);
 const compact=(!!match||isBossTrial())&&playerActive&&cameraControl.mounted&&cameraPatient.value===controlPatient.value;
 combatHud.setActive(compact);
 if(compact)combatHud.draw(s,s.fighterIds.indexOf(listenerId),roundIdentities.get(listenerId),cameraControl.mode,time);
 else patientHud.draw(s,roundIdentities);
 nameplates.update(s,meshes,compact?listenerId:null);
 stats.dataset.nameplates=String(nameplates.visibleCount);
 const listener=listenerId===null?null:s.headFrames[s.fighterIds.indexOf(listenerId)];
 updateReticle(playerActive,listener);
 if(listener&&cameraControl.mode!=='gopro')battlefieldAudio.update(listener.center,listener.forward,listener.up,listenerId,
  cameraControl.navigation?.sightClear.bind(cameraControl.navigation),paused||document.hidden);
 else{
  camera.getWorldDirection(audioForward);
  audioUp.set(0,1,0).applyQuaternion(camera.quaternion);
  battlefieldAudio.update(camera.position.toArray(),audioForward.toArray(),audioUp.toArray(),listenerId,
   cameraControl.navigation?.sightClear.bind(cameraControl.navigation),paused||document.hidden);
 }
 freeHint.hidden=cameraControl.mode!=='free';
 document.getElementById('manual-controls-hint').hidden=!playerActive;
 if(!playerActive&&document.pointerLockElement===view)clearPlayerInput(true);
 cameraAngle.disabled=cameraControl.mode!=='gopro';
 const effectsProfile=effects.enabled&&cameraControl.mode!=='free'?(cameraControl.mounted?'gopro':'corner'):null;
 updateCameraLighting(effectsProfile,s);
 stats.dataset.cameraEffects=effectsProfile??'off';
 stats.dataset.cameraFov=String(camera.fov);
 stats.dataset.camera=cameraControl.mode;stats.dataset.cameraHeight=String(camera.position.y);
 stats.dataset.cameraX=String(camera.position.x);stats.dataset.cameraZ=String(camera.position.z);
 const falling=currentFrame.debris,oldDebris=new Map(previousFrame.debris.map(d=>[d.id,d])),active=new Set(falling.map(d=>d.id));
 for(const [id,m] of debrisMeshes)if(!active.has(id)){scene.remove(m);disposePatientVisual(m);debrisMeshes.delete(id);}
 for(const d of falling){
  if(staticDebris.has(d.id))continue;
  let m=debrisMeshes.get(d.id);
  if(!m){m=debrisVisual(d,roundPortraits.get(d.fighterId));debrisMeshes.set(d.id,m);scene.add(m);}
  const tint=segmentTints.sample(d.id,d.segmentId,s.tick,true);
  const saturation=d.settled?cooling.part(d.id,renderTick):1;
  paintSegment(m,d.fighterId,tint,0,saturation);if(tint.strength)tinted.push('debris:'+d.id);
  setDebrisTransform(m,d);
  const old=oldDebris.get(d.id);
  if(old&&old.settled===d.settled&&alpha<1){
   m.position.lerp(v([old.position.x,old.position.y,old.position.z]),1-alpha);
   priorRotation.set(old.rotation.x,old.rotation.y,old.rotation.z,old.rotation.w);m.quaternion.slerp(priorRotation,1-alpha);
  }
  if(d.settled&&saturation===COOLED_SATURATION){retireRemains(debrisMeshes,d.id,m);staticDebris.add(d.id);}
 }
 staticRemains.flush();
 const terrain=debris.terrainState();
 if(moundView!==terrain||moundDebug!==terrainDebug.checked){
  moundView=terrain;moundDebug=terrainDebug.checked;
  if(moundDebug)for(const d of terrain.mounds){
   if(moundMeshes.has(d.id))continue;
   const mesh=new THREE.Mesh(cone,bodyConeMaterial);
   mesh.position.set(d.x,debris.baseHeight(d.x,d.z)+d.height/2,d.z);
   mesh.scale.set(d.radius,d.height,d.radius);scene.add(mesh);moundMeshes.set(d.id,mesh);
  }
  for(const mesh of moundMeshes.values())mesh.visible=moundDebug;
  stats.dataset.visibleCones=String(moundDebug?moundMeshes.size:0);
  stats.dataset.bodyCones=String(terrain.mounds.filter(m=>m.source==='body').length);
 }
 stats.dataset.staticRemains=String(staticRemains.count);
 stats.dataset.hitParticles=String(hitParticles.draw(s.tick));stats.dataset.hitTint=tinted.join(',');stats.dataset.segmentGeometry=isBossTrial()?'mixed-fallback':unitModels.fallback?'glb':'ellipsoid';const bossIndex=isBossTrial()?1:s.bossTactics?.findIndex(Boolean)??-1;stats.dataset.bossSegments=bossIndex>=0?String(s.health[bossIndex].segments.length):'';stats.dataset.bossEndurance=bossIndex>=0?String(s.health[bossIndex].baseEndurance):'';stats.dataset.bossPhase=bossIndex>=0?String(s.bossTactics?.[bossIndex]?.phase??''):'';
 stats.dataset.bossGlbSegments=bossIndex<0?'':String(s.rigSegments[bossIndex].filter(p=>meshes.get(s.fighterIds[bossIndex]+':'+p.id)?.userData.bodyMaterials).length);
 stats.dataset.unitModels=String(unitModels.count);
 if(oilState!==s){
  oilState=s;
  const pools=debris.bodyPoolSnapshot();stats.dataset.bodyPools=String(pools.length);
  floorOil=[...(debris.archiveFloor?.oilMarks??[]),...s.oilMarks,...pools].slice(-FLOOR_OIL_LIMIT);
 }
  oilMarks.draw(floorOil,s.tick);stats.dataset.oil=String(floorOil.length);
  stats.dataset.floorVisuals=String(debris.archiveFloor?.visuals.length??0);
  stats.dataset.floorMounds=String(debris.archiveFloor?.mounds.length??0);stats.dataset.wounds=String(s.oil[0].wounds.length);stats.dataset.impact=String(s.impacts[0].active);const health=s.health[0],selected=health.segments.find(p=>p.id===damageSegment.value);damageHP.textContent=selected?selected.hp+'/'+selected.maxHp+(selected.attached?'':' — отделён'):'';stats.dataset.health=String(selected?.hp??0);stats.dataset.trauma=String(health.trauma);stats.dataset.endurance=String(health.endurance);stats.dataset.maxEndurance=String(health.maxEndurance);stats.dataset.cause=health.cause??'';
 for(let i=0;i<visionArrows.length;i++)visionArrows[i].visible=false;
 for(const field of visionFields)if(field)field.visible=false;
 if(visionDebug.checked&&selectedLocation())s.rigSegments.forEach((parts,i)=>{
  const h=parts.find(p=>p.id==='head');if(!h||s.lifeStates[i]!=='active')return;
  let arrow=visionArrows[i];if(!arrow){arrow=new THREE.ArrowHelper(new THREE.Vector3(0,0,-1),new THREE.Vector3(),.72,0xffca62,.16,.10);visionArrows[i]=arrow;scene.add(arrow);}
  const yaw=s.perception[i].gazeYaw,dir=new THREE.Vector3(Math.sin(yaw),0,-Math.cos(yaw));
  let field=visionFields[i];
  if(!field){field=new THREE.Mesh(visionGeometry,visionMaterial);visionFields[i]=field;scene.add(field);}
  field.position.set(h.a[0],.013+i*.001,h.a[2]);field.rotation.y=-yaw;field.visible=true;
  arrow.position.set(...h.a);arrow.position.addScaledVector(dir,h.radius);arrow.setDirection(dir);arrow.visible=true;
 });
 for(const l of routeLines)if(l)l.visible=false;
 if(routeDebug.checked&&selectedLocation())s.routes.forEach((points,i)=>{
  if(!points.length||s.lifeStates[i]!=='active')return;
  let l=routeLines[i];if(!l){l=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xffca62}));routeLines[i]=l;scene.add(l);}
  const path=[new THREE.Vector3(s.roots[i*4],.06,s.roots[i*4+2]),...points.map(p=>new THREE.Vector3(p.x,.06,p.z))];
  if(l.geometry.getAttribute('position')?.count!==path.length){l.geometry.dispose();l.geometry=new THREE.BufferGeometry();}
  l.geometry.setFromPoints(path);
  l.geometry.computeBoundingSphere();l.visible=true;
 });
 stats.dataset.drawnRoutes=String(routeLines.filter(l=>l?.visible).length);
 stats.dataset.drawnVision=String(visionFields.filter(f=>f?.visible).length);
 stats.dataset.routes=String(s.routes.filter(r=>r.length).length);stats.dataset.visible=s.perception.map(p=>p.visibleIds.length).join('/');stats.dataset.active=String(s.lifeStates.filter(v=>v==='active').length);stats.dataset.targets=s.tactics.map(t=>t.targetId===null?'-':t.targetId).join('/');stats.dataset.tactics=s.tactics.map(t=>t.mode).join('/');stats.dataset.escapes=String(s.escapes.filter(e=>e.plan).length);
 const controlled=controlPatient.value===''?-1:s.fighterIds.indexOf(Number(controlPatient.value));
 const stamina=s.stamina?.[controlled],staminaBar=document.getElementById('player-stamina');
 staminaBar.hidden=!stamina||!selectedLocation()||s.fight.ended||s.lifeStates[controlled]!=='active';
 if(!staminaBar.hidden&&!compact){document.getElementById('player-stamina-capacity').style.width=stamina.maximum+'%';document.getElementById('player-stamina-fill').style.width=stamina.current+'%';staminaBar.setAttribute('aria-valuenow',String(Math.round(stamina.current)));}
 stats.dataset.stamina=(s.stamina??[]).map(v=>Math.round(v.current)+'/'+v.maximum).join('/');
 stats.dataset.controlled=controlled>=0?String(s.fighterIds[controlled]):'';
 stats.dataset.controlledX=controlled>=0?String(s.roots[4*controlled]):'';
 stats.dataset.controlledZ=controlled>=0?String(s.roots[4*controlled+2]):'';
 stats.dataset.hunts=(s.hunts??[]).map(h=>h.phase).join('/');
 stats.dataset.raids=(s.raids??[]).map(h=>h.phase).join('/');stats.dataset.tracked=s.perception.map(p=>p.tracked.map(t=>t.id).join('+')).join('/');
 const raidStatus=document.getElementById('raid-status');raidStatus.hidden=scenario.value!=='location-ring';
 if(!raidStatus.hidden){const labels={search:'поиск',observe:'наблюдение',flank:'обход',rush:'рывок',attack:'атака',withdraw:'отход',reassess:'оценка'};raidStatus.textContent=(s.raids??[]).map((r,i)=>'№'+s.fighterIds[i]+' '+(s.lifeStates[i]!=='active'?'выбыл':controlPatient.value===String(s.fighterIds[i])?'ручное':labels[r.phase]??r.phase)+(r.targetId===null?'':' → №'+r.targetId)+(s.perception[i]?.tracked.length>1?' · наблюдает '+s.perception[i].tracked.map(t=>'№'+t.id+(t.visible?'':'?')).join('+'):'')+(r.attempts?' · серия '+r.hits+'/'+r.attempts+' · азарт '+Math.round(r.rush*100)+'%':'')).join(' | ');}
  stats.dataset.playback=String(playback.rate);stats.dataset.reviewPhase=scenario.value==='motion-review'?reviewInput(s.tick).phase:'';
  stats.dataset.motionPeak=motionPeak?motionPeak.max.toFixed(4):'';
  const motionStatus=document.getElementById('motion-status');motionStatus.hidden=scenario.value!=='motion-review';
  if(!motionStatus.hidden){
   const torso=s.rigSegments[0],abdomen=torso.find(part=>part.id==='abdomen'),chest=torso.find(part=>part.id==='chest');
   if(abdomen&&chest){
    const yaw=s.roots[3],center=chest.a.map((n,i)=>(n+chest.b[i])*.5);
    const pitch=(a,b)=>Math.atan2(Math.sin(yaw)*(b[0]-a[0])-Math.cos(yaw)*(b[2]-a[2]),b[1]-a[1])*180/Math.PI;
    stats.dataset.spinePitch=String(pitch(abdomen.a,abdomen.b));
    stats.dataset.thoraxPitch=String(pitch(abdomen.b,center));
   }
  }
  if(!motionStatus.hidden)motionStatus.textContent='Фаза: '+stats.dataset.reviewPhase+' | Δ/тик: '+((motionLast?.max??0)*100).toFixed(2)+' см | пик: '+((motionPeak?.max??0)*100).toFixed(2)+' см'+(motionPeak?.segment?' (№'+motionPeak.fighterId+' '+motionPeak.segment+', тик '+motionPeak.tick+')':'');
  stats.dataset.traits=s.patientTraits.map(t=>t.temperament+':'+Math.round(t.criticalChance*100)+'%').join('/');stats.dataset.strike=s.strikes.map(v=>v.phase==='idle'?'idle':(v.prone?'prone:':'')+v.kind+':'+v.phase).join('/');stats.dataset.hits=String(s.damageStats.hits);stats.dataset.fight=s.fight.ended?'ended':'running';stats.dataset.winner=s.fight.winnerId===null?'':String(s.fight.winnerId);
 const bodies=debris.bodyCounts(),branches=debris.branchCounts();
 stats.dataset.settledSingles=String((debris.archiveFloor?.visuals.length??0)+debris.settledSingleCount());
 stats.dataset.ragdollBodies=String(bodies.dynamicBodies);stats.dataset.ragdollJoints=String(bodies.joints);
 stats.dataset.detachedBranches=String(branches.count);stats.dataset.branchSegments=String(branches.segments);
 stats.dataset.settled=String(s.bodyTerrainStates.filter(Boolean).length);stats.dataset.incapacitated=String(s.lifeStates.filter(v=>v==='incapacitated').length);stats.dataset.fallReasons=s.health.map(h=>h.cause??'-').join('/');stats.dataset.lyingBodies=String(bodies.lying);stats.dataset.bodySegments=String(bodies.segments);stats.dataset.balance=s.balanceStates[0];stats.dataset.steps=String(s.stepCounts[0]);const support=s.supports[0],anchors=s.crawlAnchors[0],traction=s.residualTraction[0];stats.dataset.traction=String(traction?.scale??0);stats.dataset.tractionContacts=String(traction?.contacts.length??0);stats.dataset.planted=String(anchors.filter(a=>a.valid).length);drawSupport(support);stats.dataset.supportCount=String(support.contacts.length);
 document.getElementById('stats').textContent=`Build ${stats.dataset.build} | Tick ${s.tick} | ${s.rigSegments.flat().length} segments | ${paused?'PAUSED':'RUNNING'} | contacts ${s.collisionStats.contacts} | tests ${s.collisionStats.tests} | hits ${s.damageStats.hits} | ${scenario.value==='duel-traits'?'traits '+stats.dataset.traits+' | ':''}strike ${stats.dataset.strike} | ${(scenario.value.startsWith('arena')||scenario.value.startsWith('duel'))?(s.fight.ended?'winner '+(s.fight.winnerId??'draw'):'duel')+' | ':''} ${scenario.value.startsWith('arena')?'active '+stats.dataset.active+' | targets '+stats.dataset.targets+' | tactics '+stats.dataset.tactics+(scenario.value==='arena-vision'?' | seen '+stats.dataset.visible:'')+' | ':''}trauma ${health.trauma}/${health.traumaThreshold} | wounds ${stats.dataset.wounds} | oil ${stats.dataset.oil} | impact ${stats.dataset.impact} | detached ${s.damageStats.detached} | branches ${stats.dataset.detachedBranches} | incapacitated ${stats.dataset.incapacitated} (${stats.dataset.fallReasons}) | lying ${stats.dataset.lyingBodies} | ragdoll ${stats.dataset.ragdollBodies}/${stats.dataset.ragdollJoints} | body cones ${stats.dataset.bodyCones} | debris ${debrisMeshes.size} | mounds ${moundMeshes.size} | player ${s.mobilityModes[0]} / ${s.postures[0]} | balance ${stats.dataset.balance} | steps ${stats.dataset.steps} | hop ${s.hopPhases[0]} | support ${support.contacts.length} | planted ${stats.dataset.planted} | drive ${traction?traction.mode+'/'+traction.phase+' '+traction.scale.toFixed(2):'-'} | margin ${support.margin===null?'air':support.margin.toFixed(3)+' m'}`;const gpuQuery=frameMeter.begin();try{
 if(effectsProfile)(cameraEffects??=new CameraEffects(THREE,renderer)).draw(scene,camera,effects[effectsProfile],now,effectsProfile);
 else renderer.render(scene,camera);
 }finally{frameMeter.end(gpuQuery);}
 frameMeter.frame(now,performance.now()-cpuStart);document.getElementById('stats').dataset.tick=String(s.tick);document.getElementById('stats').dataset.posture=s.postures[0];document.getElementById('stats').dataset.mode=s.mobilityModes[0];document.getElementById('stats').dataset.z=String(s.roots[2]);stats.dataset.y=String(s.roots[1]);stats.dataset.hop=String(s.hopHeights[0]);if(document.getElementById('stats').dataset.state!=='running')window.labStartup.ready();scheduleFrame();}catch(e){window.labStartup.fail(e);}}
window.labStartup.show('Восстановление пола арены…');void restoreScenario().catch(window.labStartup.fail);
