import {oppositeSegment,mirrorRotation} from './editor-history.js';
import {EXTENSION_POSE_SLOTS,extensionJointIds,compileExtensionPose} from '../core/dist/rig/extension-pose.js';
import {POSE_SLOTS} from '../core/dist/rig/pose-editor.js';
import {extensionPoseDraftKey} from './pose-draft.js';
const $=id=>document.getElementById(id);
const degrees=180/Math.PI;
const blank=type=>({schemaVersion:1,unitType:type,slots:{}});
/** Existing anatomy stand, with independently stored named corrections.
 * The preview intentionally uses a fixed neutral root, not fake combat. */
export function createExtensionPoseEditor({onPreview,onExit,onExport,onEdit=()=>{},onEnd=()=>{}}){
 let unit=null,type=null,draft=null,stock=false,active=false;
 const panel=$('extension-pose-editor'),slot=$('extension-slot'),joint=$('extension-joint'),box=$('extension-angles'),status=$('extension-status');
 slot.replaceChildren(...EXTENSION_POSE_SLOTS.map(id=>new Option(POSE_SLOTS[id],id)));
 function compile(){return compileExtensionPose(draft,type,unit);}
 function preview(){if(!unit)return;active=true;onPreview(compile(),slot.value);}
 function snapshot(){return draft?{draft,active,stock,slot:slot.value,joint:joint.value}:null;}
 function controls(){
  box.replaceChildren();if(!unit||!joint.value)return;
  const id=joint.value,def=unit.joints.get(id),value=draft.slots[slot.value]?.[id]??[0,0,0];
  for(const [i,name] of ['X','Y','Z'].entries()){
   const label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input');
   label.textContent=name+' ';input.type='range';input.min=String(def.min[i]*degrees);input.max=String(def.max[i]*degrees);input.step='any';input.value=String(value[i]*degrees);input.disabled=def.min[i]===def.max[i];input.setAttribute('aria-label','Доп. сустав '+name);out.textContent=Number(input.value).toFixed(1)+'°';label.append(out,input);box.append(label);
   input.oninput=()=>{
    try{
     const before=snapshot(),angle=[...(draft.slots[slot.value]?.[id]??[0,0,0])];angle[i]=Number(input.value)/degrees;
     const edits={...draft.slots[slot.value],[id]:angle},other=oppositeSegment(id);
     if($('mirror-edit')?.checked&&other&&extensionJointIds(unit).includes(other))edits[other]=unit.joints.clamp(other,mirrorRotation(angle));
     const next={...draft,slots:{...draft.slots,[slot.value]:edits}};
     draft=compileExtensionPose(next,type,unit).document;preview();onEdit(before,'extension:'+slot.value+':'+id+':'+i);out.textContent=Number(input.value).toFixed(1)+'°';status.textContent='Изменено. Сохраните поправки перед сменой существа.';
    }catch(error){status.textContent=String(error.message??error);}
   };
   input.onchange=onEnd;input.onblur=onEnd;
  }
 }
 slot.onchange=()=>{controls();preview();};
 joint.onchange=()=>{controls();preview();};
 $('extension-preview').onclick=()=>{try{preview();status.textContent='Предпросмотр поправки на нейтральном риге.';}catch(error){status.textContent=String(error.message??error);}};
 $('extension-exit').onclick=()=>{active=false;onExit();status.textContent='Обычная диагностика.';};
 $('extension-reset-slot').onclick=()=>{try{const before=snapshot(),slots={...draft.slots};delete slots[slot.value];draft={...draft,slots};controls();preview();onEdit(before);status.textContent='Поправки выбранной позы сброшены.';}catch(error){status.textContent=String(error.message??error);}};
 $('extension-save').onclick=()=>{try{if(!stock)throw Error('Сначала верните исходную анатомию каталога или экспортируйте поправки.');localStorage.setItem(extensionPoseDraftKey(type),JSON.stringify(compile().document));status.textContent='Сохранено для этого типа. Новый раунд загрузит поправки.';}catch(error){status.textContent='Не сохранено: '+String(error.message??error);}};
 $('extension-export').onclick=()=>{try{onExport(type+'-extension-poses.json',compile().document);}catch(error){status.textContent=String(error.message??error);}};
 $('extension-import').onchange=async e=>{try{const file=e.target.files?.[0];if(!file)return;if(file.size>512*1024)throw Error('Файл превышает 512 КБ');const raw=JSON.parse(await file.text()),before=snapshot();draft=compileExtensionPose(raw,type,unit).document;controls();preview();onEdit(before);status.textContent='Импортировано. Сохраните для применения в бою.';}catch(error){status.textContent='Ошибка импорта: '+String(error.message??error);}finally{e.target.value='';}};
 return {
  setUnit(next,typeId,isStock){
   unit=next;type=typeId;stock=isStock;active=false;
   const ids=extensionJointIds(unit);panel.hidden=!ids.length;
   $('base-pose-link').href='./pose-editor.html?unit='+encodeURIComponent(typeId);
   $('extension-save').disabled=!stock;draft=blank(typeId);
   if(ids.length&&stock)try{const raw=localStorage.getItem(extensionPoseDraftKey(typeId));if(raw!==null)draft=compileExtensionPose(JSON.parse(raw),typeId,unit).document;}catch{}
   joint.replaceChildren(...ids.map(id=>new Option(id,id)));controls();
   status.textContent=stock?'Независимые поправки для '+typeId+'.':'Изменённая анатомия: только экспорт, пока ресурс не обновлён.';
  },
  snapshot,
  restore(saved){
   if(!saved||!unit)return;
   draft=compileExtensionPose(saved.draft,type,unit).document;stock=saved.stock;
   $('extension-save').disabled=!stock;
   if([...slot.options].some(o=>o.value===saved.slot))slot.value=saved.slot;
   if([...joint.options].some(o=>o.value===saved.joint))joint.value=saved.joint;
   controls();active=false;if(saved.active)preview();
   status.textContent='История восстановлена. Сохраните поправки для игры.';
  },
  leavePreview(){active=false;},
  get active(){return active;}
 };
}
