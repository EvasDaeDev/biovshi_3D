import {readPublishedUnit} from './published-units.js';
import {compileBossVariant} from '../core/dist/session/boss-variant.js';
import {scaledBossFighter,longBossFighter,multiArmBossFighter,multiLegBossFighter} from '../core/dist/session/scaled-boss.js';

// Product roster remains separate from explicit opt-in combat previews.
// Four-leg previews use native P4 but are not yet tower eligible.
export const P4_BOSS_TYPES=Object.freeze(['boss-brute','boss-long','boss-arms','boss-long_arms']);
export const P4_BOSS_TEST_TYPES=Object.freeze(['boss-legs','boss-long_legs']);
const resourceTypes=[...P4_BOSS_TYPES,...P4_BOSS_TEST_TYPES];
const root=new URL('./units/',import.meta.url);
const json=async path=>{const response=await fetch(new URL(path,root));if(!response.ok)throw Error('Boss resource HTTP '+response.status);return response.json();};
export function createP4BossRoster(specs=new Map(),published=new Map()){
 const entries=new Map();
 for(const type of resourceTypes){
  const spec=specs.get(type);
  if(type!=='boss-brute'&&!spec)continue;
  const release=published.get(type),anatomy=release?.unit??compileBossVariant(type,spec);
  entries.set(type,{type,spec,anatomy,published:release});
 }
 return {
  get:type=>entries.get(type),
  getPublished:type=>published.get(type),
  meshKeys:()=>[...new Set([...entries.values()].flatMap(e=>Object.values(e.anatomy.document.meshKeys??{})).concat(Object.values(published.get('basic')?.unit.document.meshKeys??{})))],
  fighter(fighter,scale,type,testMode=false){
   const entry=entries.get(type);
   if(P4_BOSS_TEST_TYPES.includes(type)&&!testMode)throw Error('Требуется тестовый режим анатомии '+type);if(!entry)throw Error('Не загружена анатомия '+type);
   return type==='boss-brute'?scaledBossFighter(fighter,scale):type==='boss-long'?longBossFighter(fighter,scale,entry.spec):P4_BOSS_TEST_TYPES.includes(type)?multiLegBossFighter(fighter,scale,type,entry.spec):multiArmBossFighter(fighter,scale,type,entry.spec);
  }
 };
}
export async function loadP4BossRoster(read=json){
 let catalog;try{catalog=await read('catalog.json');}catch(error){console.warn('P4 boss catalog unavailable',error);return createP4BossRoster();}
 const specs=new Map();
 await Promise.all(resourceTypes.filter(t=>t!=='boss-brute').map(async type=>{
  try{
   const path=catalog.units?.[type]?.p4Extension;if(!path)throw Error('Missing extension path');
   const spec=await read(path);compileBossVariant(type,spec);specs.set(type,spec);
  }catch(error){console.warn('P4 boss resource unavailable',type,error);}
 }));
 const published=new Map();
 await Promise.all(['basic',...resourceTypes].map(async type=>{
  const entry=await readPublishedUnit(type,catalog,read,specs.get(type));if(entry)published.set(type,entry);
 }));
 return createP4BossRoster(specs,published);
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
