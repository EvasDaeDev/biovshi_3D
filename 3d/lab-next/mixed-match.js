import * as T from 'three';
import RAPIER from '@rapier';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {compileUnitCombatProfile} from '../core/dist/combat/unit-combat-profile.js';
import {createTowerPlan,prepareTowerBossEncounter,newTowerProgress,earnedTowerStats} from '../core/dist/session/tower.js';
import {unitIdentity} from '../core/dist/session/unit-visual.js';
import {mixedMatchView,mixedMove,moveMixedLook,MixedAttackBuffer} from '../core/dist/session/mixed-match-view.js';
import {FixedClock} from '../core/dist/fixed-clock.js';
import {loadTowerBossActors} from './tower-boss-resources.js';
import {UnitDuelWorld} from './unit-duel-world.js';
import {LabCamera} from './lab-camera.js';
import {CombatHud} from './combat-hud.js';
import {UnitNameplates} from './unit-nameplates.js';
import {loadRingModel} from './arena-model.js';
import {segmentOrientation} from './compound.js';
import {capturesTextInput} from './manual-control.js';
import {formatRoundTime,FrameMeter} from './round-telemetry.js';
const $=id=>document.getElementById(id),stats=$('stats'),playerId=0;
const json=async path=>{const r=await fetch(new URL(path,import.meta.url));if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
const clock=new FixedClock(),attackBuffer=new MixedAttackBuffer(),keys=new Set(),buttons=new Set(),meshes=new Map(),geometry=new Map(),materials=new Map(),listeners=new AbortController();
const on=(target,name,fn)=>target.addEventListener(name,fn,{signal:listeners.signal});
let world,scene,renderer,camera,cameraControl,hud,nameplates,raw,view,look,last=null,frame=0,started=false,paused=false,hadLock=false,ignoreUnlock=false,queued=null,attackRequests=0,attackStarts=0,arenaModel;
const active=()=>started&&!paused&&!document.hidden&&view?.playerIndex>=0&&!!view.headFrames[view.playerIndex]&&!view.fight.ended&&cameraControl.mounted;
function clearInput(release=false){keys.clear();buttons.clear();queued=null;attackBuffer.clear();clock.reset();last=null;if(release&&document.pointerLockElement===renderer?.domElement){ignoreUnlock=true;document.exitPointerLock();}}
let viewedRaw=null,viewedLook=null,viewedResult=null;
function refresh(){
 const result=world.matchResult();if(raw===viewedRaw&&look===viewedLook&&result===viewedResult)return;
 view=mixedMatchView(raw,world.config,playerId,look,result);viewedRaw=raw;viewedLook=look;viewedResult=result;
}
function setPaused(value){paused=value;clearInput(true);}
function openSettings(){if($('audio-settings').open)return;setPaused(true);hud.openSettings();$('audio-settings').showModal();}
function closeSettings(){if($('audio-settings').open)$('audio-settings').close();}
function focus(){renderer.domElement.focus({preventScroll:true});}
function installInput(){
 const surface=renderer.domElement,controls=new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyJ','KeyK','ShiftLeft','ShiftRight']);
 on(window,'keydown',e=>{
  if(e.code==='Escape'&&!e.repeat&&!$('audio-settings').open&&started){e.preventDefault();openSettings();return;}
  if(!active()||!controls.has(e.code)||capturesTextInput(document.activeElement)||document.activeElement?.tagName==='SELECT'||e.metaKey||e.ctrlKey)return;
  e.preventDefault();keys.add(e.code);if(!e.repeat&&e.code==='KeyJ')queued='arm';if(!e.repeat&&e.code==='KeyK')queued='leg';
 });
 on(window,'keyup',e=>keys.delete(e.code));on(window,'mouseup',e=>buttons.delete(e.button));
 on(window,'blur',()=>clearInput(true));on(document,'visibilitychange',()=>clearInput(true));
 on(document,'focusin',e=>{if(capturesTextInput(e.target)||e.target.tagName==='SELECT')clearInput();});
 on(surface,'contextmenu',e=>e.preventDefault());
 on(surface,'mousedown',e=>{
  if(!active()||![0,2].includes(e.button))return;e.preventDefault();focus();
  if(document.pointerLockElement!==surface){try{surface.requestPointerLock?.()?.catch(()=>{});}catch{}return;}
  buttons.add(e.button);queued=e.button===0?'arm':'leg';
 });
 on(document,'mousemove',e=>{if(active()&&document.pointerLockElement===surface)look=moveMixedLook(look,e.movementX,e.movementY);});
 on(document,'pointerlockchange',()=>{
  if(document.pointerLockElement===surface){if(!active()){clearInput(true);return;}hadLock=true;ignoreUnlock=false;return;}
  const menu=hadLock&&!ignoreUnlock&&active()&&document.hasFocus();hadLock=false;ignoreUnlock=false;clearInput();if(menu)openSettings();
 });
 on($('audio-settings'),'close',()=>{hud.closeSettings();setPaused(false);focus();});
 $('audio-settings-close').onclick=closeSettings;$('audio-settings-open').onclick=openSettings;
 $('camera-mode').onchange=()=>{clearInput(true);cameraControl.select($('camera-mode').value);if(!$('audio-settings').open)focus();};
 $('mixed-play').onclick=()=>{started=true;paused=false;$('mixed-start').hidden=true;clearInput();focus();};
}
const has=(...codes)=>Number(codes.some(code=>keys.has(code)));
function tick(){
 const moves=new Map();
 if(active()){
  const a=raw.actors[view.playerIndex],held=buttons.has(2)||keys.has('KeyK')?'leg':buttons.has(0)||keys.has('KeyJ')?'arm':null;
  if(queued)attackBuffer.request(queued,raw.tick);
  else if(held&&!attackBuffer.pending(raw.tick))attackBuffer.request(held,raw.tick);
  queued=null;
  const moving=!!(a.walk?.swing||a.walk?.preparing),waiting=moving&&!!attackBuffer.pending(raw.tick),role=attackBuffer.take(raw.tick,moving);
  if(role){attackRequests++;if(world.aimAttack(playerId,{...look,role}))attackStarts++;}
  // Let the existing walking solver finish the committed swing. Do not
  // schedule a fresh step until the buffered input has been attempted.
  moves.set(playerId,waiting?{direction:0,sideways:0,turn:0}:{...mixedMove(a.yaw,look,has('KeyW','ArrowUp')-has('KeyS','ArrowDown'),has('KeyD','ArrowRight')-has('KeyA','ArrowLeft')),sprint:!!has('ShiftLeft','ShiftRight')});
 }
 world.step(1,true,true,true,moves);raw=world.snapshot();refresh();
}
function drawPart(key,p,color,seen){
 seen.add(key);const length=Math.hypot(...p.a.map((v,i)=>v-p.b[i])),signature=p.radius.toFixed(6)+':'+length.toFixed(6);
 let mesh=meshes.get(key);
 if(!mesh){
  if(!geometry.has(signature))geometry.set(signature,length>1e-8?new T.CapsuleGeometry(p.radius,length,4,8):new T.SphereGeometry(p.radius,12,8));
  if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.88}));
  mesh=new T.Mesh(geometry.get(signature),materials.get(color));meshes.set(key,mesh);scene.add(mesh);
 }
 const q=segmentOrientation(p);mesh.position.set(...p.a.map((v,i)=>(v+p.b[i])*.5));mesh.quaternion.set(q.x,q.y,q.z,q.w);mesh.visible=true;
}
let identities;
function draw(now){
 const cpuStart=performance.now(),dt=last===null?0:Math.min(.1,(now-last)/1000);last=now;
 if(started&&!paused&&!document.hidden&&(!world.matchResult()||!world.isFloorSettled()))clock.advance(dt,tick);else clock.reset();
 refresh();const seen=new Set();
 for(const a of raw.actors)for(const p of a.physical?.parts??a.rig.segments)drawPart(a.id+':'+p.id,p,identities.get(a.id).color,seen);
 for(const b of raw.branches)for(const p of b.parts)drawPart('branch:'+b.id+':'+p.id,p,0x777e76,seen);
 for(const [key,mesh] of meshes)if(!seen.has(key)){scene.remove(mesh);meshes.delete(key);}
 const index=view.playerIndex,mounted=index>=0&&!!view.headFrames[index]&&!view.fight.ended;
 if(!mounted&&cameraControl.mounted){cameraControl.select('corner-1');clearInput(true);}
 cameraControl.update(view,view,1,meshes,dt,mounted?playerId:null);
 const compact=mounted&&cameraControl.mounted;
 hud.setActive(compact);if(compact)hud.draw(view,index,identities.get(playerId),cameraControl.mode,formatRoundTime(view.elapsedSeconds));
 $('player-reticle').hidden=$('player-stamina').hidden=!compact;
 nameplates.update(view,meshes,compact?playerId:null);
 if(compact&&cameraControl.mode==='gopro'){const eye=meshes.get(playerId+':head');if(eye)eye.visible=false;}
 const result=world.matchResult();if(result){$('mixed-result').hidden=false;$('mixed-result-title').textContent=result.winnerId===playerId?'Победа':result.winnerId===null?'Ничья':'Поражение';}
 const telemetry={state:result?'finished':started?'running':'ready',tick:String(raw.tick),fighters:String(view.fighterIds.length),camera:cameraControl.mode,manual:String(index>=0),attackRequests:String(attackRequests),attackStarts:String(attackStarts),yaw:String(look.yaw),pitch:String(look.pitch),x:String(view.roots[0]),z:String(view.roots[2]),contacts:String(raw.contacts),hits:String(raw.hits),paused:String(paused)};
 for(const [key,value] of Object.entries(telemetry))if(stats.dataset[key]!==value)stats.dataset[key]=value;
 const meterStart=meter.begin();renderer.render(scene,camera);meter.end(meterStart);meter.frame(now,performance.now()-cpuStart);
 frame=requestAnimationFrame(runFrame);
}
function report(e){cancelAnimationFrame(frame);clearInput(true);hud?.setActive(false);$('mixed-start').hidden=true;stats.dataset.state='error';stats.textContent=String(e.message??e);console.error(e);}
function runFrame(now){try{draw(now);}catch(e){report(e);}}
let meter;
try{
 const location=(await json('./location-catalog.json')).ring,progress={...newTowerProgress(),level:20,record:19,stats:earnedTowerStats(19)},plan=createTowerPlan(20,{ring:location},1),encounter=prepareTowerBossEncounter(progress,plan,0,'mixed-diagnostic',19);
 const id=encounter.participants.find(p=>p.unitType.startsWith('boss-')).unitType,entry=(await json('./units/catalog.json')).units[id];
 const boss={unit:compileUnitAnatomy(await json('./units/'+entry.anatomy)),profile:compileUnitCombatProfile(await json('./units/'+entry.behavior))};
 await RAPIER.init();const config=await loadTowerBossActors(encounter,location,boss,{stock:true});world=new UnitDuelWorld(RAPIER,config,{location,trackResult:true});
 raw=world.snapshot();look={yaw:raw.actors.find(a=>a.id===playerId).yaw,pitch:-.14};refresh();identities=new Map(encounter.participants.map(p=>[p.id,unitIdentity(p)]));
 renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));renderer.domElement.tabIndex=-1;document.body.append(renderer.domElement);
 scene=new T.Scene();scene.background=new T.Color(0x171c1b);camera=new T.PerspectiveCamera(65,1,.05,60);
 scene.add(new T.HemisphereLight(0xfff0d7,0x414c48,2.3));const light=new T.DirectionalLight(0xffffff,2);light.position.set(3,5,4);scene.add(light);
 arenaModel=await loadRingModel();if(arenaModel)scene.add(arenaModel);else{const floor=new T.Mesh(new T.CircleGeometry(location.width/2,64),new T.MeshStandardMaterial({color:0x40473f}));floor.rotation.x=-Math.PI/2;scene.add(floor);}
 cameraControl=new LabCamera(T,camera,$('camera-mode'),$('camera-patient'));cameraControl.setArena(location,arenaModel?.userData.cameraRadii??[]);cameraControl.select('gopro');
 hud=new CombatHud(document);nameplates=new UnitNameplates(T,scene);nameplates.reset(identities);meter=new FrameMeter(renderer.getContext(),stats);
 const resize=()=>{renderer.setSize(innerWidth,innerHeight);cameraControl.resize(innerWidth/innerHeight);};on(window,'resize',resize);resize();installInput();
 $('mixed-play').disabled=false;$('audio-settings-open').disabled=false;frame=requestAnimationFrame(runFrame);
}catch(e){report(e);}
addEventListener('pagehide',()=>{cancelAnimationFrame(frame);listeners.abort();clearInput(true);nameplates?.clear();world?.dispose();for(const g of geometry.values())g.dispose();for(const m of materials.values())m.dispose();const arenaMaterials=new Set(),textures=new Set();arenaModel?.traverse(m=>{if(!m.isMesh)return;m.geometry.dispose();arenaMaterials.add(m.material);for(const v of Object.values(m.material))if(v?.isTexture)textures.add(v);});for(const m of arenaMaterials)m.dispose();for(const t of textures)t.dispose();renderer?.dispose();},{once:true});
