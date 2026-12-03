import {relocateLimbAnchor} from '../core/dist/session/limb-attachment.js';
import {compileUnitAnatomy} from '../core/dist/session/unit-anatomy.js';
import {compileUnitCombatProfile} from '../core/dist/combat/unit-combat-profile.js';
/** No persistence or mutation of the loaded catalog: validate a copy before
 * the caller replaces the currently displayed diagnostic rig. */
export function compileUnitDraft(anatomy,behavior){
 const unit=compileUnitAnatomy(anatomy),profile=compileUnitCombatProfile(behavior);
 return {unit,profile};
}
export function editUnitSegment(document,id,patch){
 const next=structuredClone(document),part=next.segments.find(p=>p.id===id),link=next.transforms.find(p=>p.id===id),joint=next.joints.find(p=>p.id===id);
 if(!part||!link||!joint)throw Error('Неизвестный сегмент');
 if(![patch.radius,patch.nominalLength,patch.hp,...patch.offset,...patch.bind,...patch.min,...patch.max].every(Number.isFinite))throw Error('Некорректное числовое значение');
 Object.assign(part,{radius:patch.radius,nominalLength:patch.nominalLength,protected:patch.protected});
 Object.assign(link,{offset:[...patch.offset]});
 Object.assign(joint,{bind:[...patch.bind],min:[...patch.min],max:[...patch.max]});
 next.damage.hp={...next.damage.hp,[id]:patch.hp};
 if(patch.meshKey!==undefined){const key=String(patch.meshKey).trim();if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(key))throw Error('Некорректный ключ меша');if(next.meshKeys||key!==id){next.meshKeys={...next.meshKeys};if(key===id)delete next.meshKeys[id];else next.meshKeys[id]=key;}}
 return next;
}
/** Clone a complete limb with new IDs; remap both graphs and leak sockets.
 * Damage policies of the source remain intact, per-segment overrides copy
 * only when their references are internal to the new chain. */
export function cloneUnitLimb(document,sourceId,newId,offset){
 const next=structuredClone(document),source=next.limbs.find(l=>l.id===sourceId);
 if(!source||!(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,59}$/).test(newId)||next.limbs.some(l=>l.id===newId)||!Array.isArray(offset)||offset.length!==3||!offset.every(Number.isFinite))throw Error('Некорректный ID или смещение конечности');
 const ids=new Map(source.chain.map((id,i)=>[id,newId+'.'+(i+1)]));
 if([...ids.values()].some(id=>next.segments.some(p=>p.id===id)))throw Error('ID сегмента уже существует');
 const remap=id=>ids.get(id)??id;
 for(const [old,id] of ids){
  const part=next.segments.find(p=>p.id===old),link=next.transforms.find(p=>p.id===old),joint=next.joints.find(p=>p.id===old);
  if(!part||!link||!joint)throw Error('Неполная цепь');
  next.segments.push({...part,id,parent:remap(part.parent)});
  next.transforms.push({...link,id,parent:remap(link.parent),offset:old===source.chain[0]?[...(link.offset??[0,0,0])].map((v,i)=>v+offset[i]):link.offset??[0,0,0]});
  next.joints.push({...joint,id});
  if(next.meshKeys)next.meshKeys[id]=next.meshKeys[old]??old;
  if(next.visualDimensions?.[old])next.visualDimensions[id]={...next.visualDimensions[old]};
  for(const key of ['hp','traumaWeights'])if(Object.hasOwn(next.damage[key]??{},old))next.damage[key][id]=next.damage[key][old];
  const sever=next.damage.severOverrides?.[old];if(sever&&sever.every(v=>ids.has(v)))next.damage.severOverrides[id]=sever.map(remap);
  if(Object.hasOwn(next.leaks,old)){const leak=next.leaks[old];next.leaks[id]=leak?{...leak,parent:remap(leak.parent)}:null;}
 }
 next.limbs.push({...source,id:newId,chain:source.chain.map(remap)});
 return next;
}
export function exportUnitDraft(anatomy,behavior){
 const {unit,profile}=compileUnitDraft(anatomy,behavior);
 return {schemaVersion:1,anatomy:unit.document,behavior:profile};
}

/** Change the two parent graphs explicitly. A functional limb's continuity
 * is enforced by compileUnitAnatomy, not silently rewritten. */
export function reparentUnitSegment(document,id,damageParent,transformParent,parentT,childT){
 const limb=document.limbs.find(l=>l.chain[0]===id);
 if(limb&&damageParent!==transformParent)throw Error('Корень конечности требует общего родителя в обоих графах');
 const next=structuredClone(limb&&limb.anchor!==transformParent?relocateLimbAnchor(document,limb.id,transformParent):document),part=next.segments.find(p=>p.id===id),link=next.transforms.find(p=>p.id===id);
 if(!part||!link||part.parent===null||link.parent===null||!next.segments.some(p=>p.id===damageParent)||!next.segments.some(p=>p.id===transformParent)||![parentT,childT].every(Number.isFinite))throw Error('Недопустимое крепление');
 part.parent=damageParent;Object.assign(link,{parent:transformParent,parentT,childT});
 return next;
}
export function addUnitSegment(document,id,parent){
 const next=structuredClone(document);
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(id)||next.segments.some(p=>p.id===id)||!next.segments.some(p=>p.id===parent))throw Error('Недопустимый ID или родитель');
 next.segments.push({id,parent,radius:.06,nominalLength:.15,protected:false});
 next.transforms.push({id,parent,parentT:1,childT:0,offset:[0,0,0]});
 next.joints.push({id,bind:[0,0,0],min:[-.4,-.4,-.4],max:[.4,.4,.4]});
 return next;
}
/** Remove a single leaf or a whole functional limb (not an arbitrary
 * dependent subtree). Reject dangling external policy references. */
export function removeUnitParts(document,id,wholeLimb=false){
 const next=structuredClone(document),limb=next.limbs.find(l=>l.id===id);
 if(wholeLimb&&!limb)throw Error('Неизвестная конечность');
 if(!wholeLimb&&!next.segments.some(p=>p.id===id))throw Error('Неизвестный сегмент');
 const ids=new Set(wholeLimb?limb.chain:[id]);
 if(ids.has(next.eyes)||next.segments.some(p=>ids.has(p.id)&&p.parent===null)||next.transforms.some(p=>ids.has(p.id)&&p.parent===null))throw Error('Нельзя удалить корень или глаза');
 if(next.segments.some(p=>!ids.has(p.id)&&ids.has(p.parent))||next.transforms.some(p=>!ids.has(p.id)&&ids.has(p.parent)))throw Error('Сначала удалите зависимые сегменты');
 if(next.limbs.some(l=>(!wholeLimb||l.id!==id)&&(ids.has(l.anchor)||l.chain.some(p=>ids.has(p)))))throw Error('Удалите конечность целиком или измените её цепь');
 if((next.damage.vitalSegments??[]).some(p=>ids.has(p))||(next.damage.failureSegments??[]).some(p=>ids.has(p)))throw Error('Сегмент участвует в правилах выбывания');
 for(const [key,value] of Object.entries(next.damage.severOverrides??{}))if(!ids.has(key)&&value.some(p=>ids.has(p)))throw Error('Сегмент используется внешним правилом отрыва');
 for(const [key,value] of Object.entries(next.leaks))if(!ids.has(key)&&value&&ids.has(value.parent))throw Error('Сегмент используется внешней точкой утечки');
 for(const key of ['segments','transforms','joints'])next[key]=next[key].filter(p=>!ids.has(p.id));
 if(wholeLimb)next.limbs=next.limbs.filter(l=>l.id!==id);
 for(const key of ['hp','traumaWeights','severOverrides'])for(const part of ids)if(next.damage[key])delete next.damage[key][part];
 for(const part of ids){delete next.leaks[part];if(next.meshKeys)delete next.meshKeys[part];if(next.visualDimensions)delete next.visualDimensions[part];}
 return next;
}
