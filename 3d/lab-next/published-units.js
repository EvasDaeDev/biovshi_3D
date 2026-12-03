import {compilePublishedUnit,withPublishedDimensions,PUBLISHED_TYPES} from '../core/dist/session/published-unit.js';
const root=new URL('./units/',import.meta.url);
export async function readUnitResource(path){const response=await fetch(new URL(path,root));if(!response.ok)throw Error('Unit resource HTTP '+response.status+': '+path);return response.json();}
export async function readPublishedUnit(type,catalog,read=readUnitResource,spec){
 if(!PUBLISHED_TYPES.includes(type))throw Error('Unknown published unit '+type);
 const entry=catalog.units?.[type];if(!entry?.published)return null;
 if(spec===undefined&&entry.p4Extension)spec=await read(entry.p4Extension);
 return compilePublishedUnit(type,await read(entry.published),spec);
}
export async function loadPublishedUnit(type,read=readUnitResource){
 return readPublishedUnit(type,await read('catalog.json'),read);
}
export function mergePublishedPoses(defaults,published){
 return published?{...defaults,slots:{...defaults.slots,...published.poses.slots}}:defaults;
}
export function applyPublishedDimensions(poses,published){
 return published?withPublishedDimensions(poses,published.unit,published.stock):poses;
}
