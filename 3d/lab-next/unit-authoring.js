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
