import {AUDIO_SETTINGS_KEY,DEFAULT_AUDIO_SETTINGS,readAudioSettings,updateAudioSettings} from '../core/dist/session/audio-settings.js';
import {MusicPlayer} from './music-player.js';
import {MUSIC_TRACKS} from './music-tracks.js';
function load(){try{return readAudioSettings(JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY)??'null'));}catch{return {...DEFAULT_AUDIO_SETTINGS};}}
function persist(settings){try{localStorage.setItem(AUDIO_SETTINGS_KEY,JSON.stringify(settings));}catch{}}
export function mountAudioSettings({effects=null,onOpen=()=>{},onClose=()=>{}}={}){
 const trigger=document.getElementById('audio-settings-open');
 const dialog=document.createElement('dialog');dialog.id='audio-settings';dialog.setAttribute('aria-labelledby','audio-settings-title');
 dialog.innerHTML='<h2 id="audio-settings-title">Настройки</h2><label for="sound-volume">Звуковые эффекты <output id="sound-volume-value"></output></label><input id="sound-volume" type="range" min="0" max="100" step="1"><label for="music-volume">Музыка <output id="music-volume-value"></output></label><input id="music-volume" type="range" min="0" max="100" step="1"><p id="audio-status" role="status"></p><button id="audio-settings-close" type="button">Закрыть</button>';
 document.body.append(dialog);
 let settings=load(),opened=false;
 const status=dialog.querySelector('#audio-status'),unlockButton=document.getElementById('audio-unlock');
 const player=new MusicPlayer(track=>{
  const audio=new Audio();audio.loop=true;audio.preload='none';
  try{const offset=Number(sessionStorage.getItem('eccepry:3d:music:'+track));if(offset>0)audio.addEventListener('loadedmetadata',()=>{if(Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=offset%audio.duration;},{once:true});}catch{}
  audio.src=new URL('./audio/'+MUSIC_TRACKS[track],import.meta.url).href;
  return audio;
 },(track,state)=>{
  document.body.dataset.musicTrack=track;document.body.dataset.musicState=state;
  status.textContent=state==='blocked'?'Музыка недоступна. Попробуйте включить звук.':'';
  if(unlockButton)unlockButton.hidden=state!=='blocked';
 });
 const controls=[['sounds','sound'],['music','music']].map(([channel,id])=>({channel,input:dialog.querySelector('#'+id+'-volume'),output:dialog.querySelector('#'+id+'-volume-value')}));
 function apply(){
  for(const {channel,input,output} of controls){input.value=String(settings[channel]);output.value=settings[channel]+'%';}
  effects?.setVolume(settings.sounds);
  player.setVolume(settings.music);
 }
 for(const {channel,input} of controls)input.addEventListener('input',()=>{
  settings=updateAudioSettings(settings,channel,Number(input.value));persist(settings);apply();
 });
 function unlock(){if(!document.hidden){player.unlock();if(settings.sounds>0)void effects?.unlock();}}
 function visibility(){
  if(!document.hidden){settings=load();apply();}
  else effects?.clear();
  player.setHidden(document.hidden);
 }
 trigger.disabled=false;
 trigger.addEventListener('click',()=>{
  if(dialog.open)return;
  opened=true;onOpen();dialog.showModal();dialog.querySelector('#audio-settings-close').focus();
 });
 dialog.querySelector('#audio-settings-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(opened){opened=false;onClose();trigger.focus();}});
 unlockButton?.addEventListener('click',unlock);
 addEventListener('pointerdown',unlock,{capture:true});
 addEventListener('keydown',unlock,{capture:true});
 document.addEventListener('visibilitychange',visibility);
 addEventListener('storage',event=>{if(event.key===AUDIO_SETTINGS_KEY||event.key===null){settings=load();apply();}});
 addEventListener('pagehide',()=>{
  for(const [track,audio] of player.tracks)try{sessionStorage.setItem('eccepry:3d:music:'+track,String(audio.currentTime||0));}catch{}
  player.setHidden(true);effects?.clear();
 });
 addEventListener('pageshow',visibility);
 player.hidden=document.hidden;
 if(unlockButton)unlockButton.hidden=true;
 apply();
 return {selectMusic:track=>player.select(track)};
}
