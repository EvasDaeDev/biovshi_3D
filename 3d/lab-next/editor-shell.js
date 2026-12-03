import {compilePublishedUnit} from '../core/dist/session/published-unit.js';
import {readUnitResource} from './published-units.js';
// Retain the working documents while switching modes; only one panel is visible.
// The existing isolated controllers can keep their independent histories.
const $=id=>document.getElementById(id),select=$('editor-unit'),notice=$('editor-notice');
const modes=['anatomy','poses'],frames=Object.fromEntries(modes.map(m=>[m,$('editor-'+m)]));
const query=new URLSearchParams(location.search);
const initialUnit=query.get('unit')??(query.get('tab')==='anatomy'?'boss-brute':'basic');
if([...select.options].some(o=>o.value===initialUnit))select.value=initialUnit;
let mode=query.get('tab')==='anatomy'?'anatomy':'poses',camera=null,selection=null,mirror=false,parentVisible=true;
function session(frame){try{return frame.contentWindow?.editorSession??null;}catch{return null;}}
function remember(){
 const s=session(frames[mode]);if(!s)return;
 camera=s.camera();selection=s.segment();mirror=s.mirror();parentVisible=s.parentVisible();
}
function updateNotice(){
 const a=session(frames.anatomy);
 notice.textContent=mode==='poses'&&a?.modified?.()?'Анатомия изменена в стенде: боевые позы используют анатомию каталога, пока ресурс не обновлён.':'';
}
function sync(frame){
 const s=session(frame);if(!s||frame.hidden||s.unit()!==frame.dataset.unit||frame.dataset.synced===frame.dataset.unit)return;
 if(camera)s.restoreCamera(camera);
 if(selection)s.selectSegment(selection);
 s.setMirror(mirror);s.setParentVisible(parentVisible);frame.dataset.synced=frame.dataset.unit;updateNotice();
}
function open(next,{rememberCurrent=true}={}){
 if(rememberCurrent)remember();
 mode=next;
 for(const m of modes){
  const button=$('workspace-'+m),active=m===mode;
  button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;frames[m].hidden=!active;
 }
 const frame=frames[mode],unit=select.value;delete frame.dataset.synced;
 if(frame.dataset.unit!==unit){
  frame.dataset.unit=unit;
  const url=new URL(mode==='anatomy'?'./unit-rig.html':'./pose-editor.html',location.href);
  url.searchParams.set('embedded','1');
  if(mode==='anatomy'){url.searchParams.set('p4','1');url.searchParams.set('unit',unit);}
  else{if(unit!=='basic')url.searchParams.set('unit',unit);if(query.has('pose'))url.searchParams.set('pose',query.get('pose'));}
  frame.src=url.href;
 }else sync(frame);
 const url=new URL(location.href);url.searchParams.set('tab',mode);url.searchParams.set('unit',unit);history.replaceState(null,'',url);
 updateNotice();
}
for(const m of modes){
 const frame=frames[m],button=$('workspace-'+m);
 frame.addEventListener('load',()=>sync(frame));
 button.onclick=()=>open(m);
 button.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
  const next=e.key==='Home'?'anatomy':e.key==='End'?'poses':m==='anatomy'?'poses':'anatomy';
  open(next);$('workspace-'+next).focus();
 };
}
select.onchange=()=>{
 const a=session(frames.anatomy);
 if(a?.modified?.()&&frames.anatomy.dataset.unit!==select.value&&!confirm('Изменения анатомии ещё не опубликованы. При смене существа черновик стенда будет сброшен. Продолжить?')){
  select.value=frames.anatomy.dataset.unit;return;
 }
 remember();selection=null;
 // Unload the previous entity in both modes, not the current entity on tab switches.
 for(const frame of Object.values(frames))if(frame.dataset.unit!==select.value){frame.removeAttribute('src');delete frame.dataset.unit;delete frame.dataset.synced;}
 open(mode,{rememberCurrent:false});
};
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||!Object.values(frames).some(frame=>frame.contentWindow===e.source))return;
 if(e.data?.type==='editor-ready'){const frame=Object.values(frames).find(f=>f.contentWindow===e.source);sync(frame);}
 if(e.data?.type==='editor-modified')updateNotice();
});
open(mode,{rememberCurrent:false});

$('export-published').onclick=async()=>{
 try{
  const type=select.value,a=session(frames.anatomy),b=session(frames.poses);
  if(a?.unit()!==type||b?.unit()!==type||!a.exportPublished||!b.exportPublished)throw Error('Откройте обе вкладки выбранного существа перед экспортом.');
  const packet={...a.exportPublished(),...b.exportPublished(),schemaVersion:1,unitType:type};
  const catalog=await readUnitResource('catalog.json'),entry=catalog.units[type],spec=entry?.p4Extension?await readUnitResource(entry.p4Extension):undefined;
  compilePublishedUnit(type,packet,spec);
  const url=URL.createObjectURL(new Blob([JSON.stringify(packet,null,2)+'\n'],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download=type+'-published.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  notice.textContent='Пакет проверен. Сохраните в репозитории: 3d/lab-next/units/'+type+'/published.json';
 }catch(error){notice.textContent=String(error.message??error);}
};
