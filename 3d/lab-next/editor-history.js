export function createEditorHistory(limit=80){
 const past=[],future=[];let group=null;
 return {
  record(before,after,key=null){
   if(JSON.stringify(before)===JSON.stringify(after))return false;
   if(key===null||key!==group){past.push(structuredClone(before));if(past.length>limit)past.shift();}
   future.length=0;group=key;return true;
  },
  end(){group=null;},clear(){past.length=0;future.length=0;group=null;},
  undo(current){group=null;if(!past.length)return null;future.push(structuredClone(current));return past.pop();},
  redo(current){group=null;if(!future.length)return null;past.push(structuredClone(current));return future.pop();},
  get canUndo(){return past.length>0;},get canRedo(){return future.length>0;}
 };
}
export const oppositeSegment=id=>/^[LR]\./.test(id)?(id[0]==='L'?'R':'L')+id.slice(1):null;
export const mirrorPoint=([x,y,z])=>[-x,y,z];
export const mirrorRotation=([x,y,z])=>[x,-y,-z];
export function mirrorPoseEdits(before,after){
 const originals=new Map(before.map(p=>[p.id,p])),updates=new Map(after.map(p=>[p.id,p])),changed=new Map();
 const fields=['a','b','offset','bindOffset','rotation','length','radius','enabled','collider'];
 for(const part of after){const old=originals.get(part.id);if(!old)continue;const keys=fields.filter(k=>JSON.stringify(old[k])!==JSON.stringify(part[k]));if(keys.length)changed.set(part.id,keys);}
 for(const [id,keys] of changed){
  const target=oppositeSegment(id);if(!target||!updates.has(target)||changed.has(target))continue;
  const source=updates.get(id),copy={...updates.get(target)};
  for(const key of keys){const v=source[key];copy[key]=v===undefined?undefined:key==='rotation'?mirrorRotation(v):['a','b','offset','bindOffset'].includes(key)?mirrorPoint(v):structuredClone(v);}
  updates.set(target,copy);
 }
 return after.map(p=>updates.get(p.id));
}
export function bindEditorHistory(history,current,restore,root=document){
 const undo=root.querySelector('#undo'),redo=root.querySelector('#redo');
 function refresh(){undo.disabled=!history.canUndo;redo.disabled=!history.canRedo;}
 function move(forward){if(forward?!history.canRedo:!history.canUndo)return;const next=forward?history.redo(current()):history.undo(current());if(next!==null)restore(next);refresh();}
 undo.onclick=()=>move(false);redo.onclick=()=>move(true);
 root.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.repeat)return;
  if(e.target?.matches?.('input:not([type=checkbox]):not([type=range]),textarea,[contenteditable=true]'))return;
  const key=e.key.toLowerCase();if(key!=='z'&&key!=='y')return;
  e.preventDefault();move(key==='y'||e.shiftKey);
 });
 refresh();return refresh;
}
