import {compileBossVariant} from '../core/dist/session/boss-variant.js';
import {scaledBossFighter,longBossFighter,multiArmBossFighter} from '../core/dist/session/scaled-boss.js';

// Only types admitted to native P4. The four-legged resources remain
// available to the anatomy editor, but cannot enter a match yet.
export const P4_BOSS_TYPES=Object.freeze(['boss-brute','boss-long','boss-arms','boss-long_arms']);
const root=new URL('./units/',import.meta.url);
const json=async path=>{const response=await fetch(new URL(path,root));if(!response.ok)throw Error('Boss resource HTTP '+response.status);return response.json();};
export function createP4BossRoster(specs=new Map()){
 const entries=new Map();
 for(const type of P4_BOSS_TYPES){
  const spec=specs.get(type);
  if(type!=='boss-brute'&&!spec)continue;
  const anatomy=compileBossVariant(type,spec);
  entries.set(type,{type,spec,anatomy});
 }
 return {
  get:type=>entries.get(type),
  meshKeys:()=>[...new Set([...entries.values()].flatMap(e=>Object.values(e.anatomy.document.meshKeys??{})))],
  fighter(fighter,scale,type){
   const entry=entries.get(type);if(!entry)throw Error('Не загружена анатомия '+type);
   return type==='boss-brute'?scaledBossFighter(fighter,scale):type==='boss-long'?longBossFighter(fighter,scale,entry.spec):multiArmBossFighter(fighter,scale,type,entry.spec);
  }
 };
}
export async function loadP4BossRoster(read=json){
 let catalog;try{catalog=await read('catalog.json');}catch(error){console.warn('P4 boss catalog unavailable',error);return createP4BossRoster();}
 const specs=new Map();
 await Promise.all(P4_BOSS_TYPES.filter(t=>t!=='boss-brute').map(async type=>{
  try{
   const path=catalog.units?.[type]?.p4Extension;if(!path)throw Error('Missing extension path');
   const spec=await read(path);compileBossVariant(type,spec);specs.set(type,spec);
  }catch(error){console.warn('P4 boss resource unavailable',type,error);}
 }));
 return createP4BossRoster(specs);
}
/** An archived visual must never look up the current fighter with the same
 * numeric ID. Its saved unitType and optional resource ID are authoritative.
 * Old archives lack a resource ID; known physical IDs still resolve. */
export function bossMeshKey(roster,type,id,{liveUnit,archived=false,unitId}={}){
 const entry=roster.get(type);if(!entry||!entry.anatomy.anatomy.get(id))return null;
 if(archived){if(unitId&&unitId!==(entry.spec?.id??entry.anatomy.document.id))return null;}
 else if(entry.spec&&liveUnit!==entry.anatomy)return null;
 return entry.anatomy.document.meshKeys?.[id]??id;
}
