import {roundPatientPoses,bossPoseOverrides} from './pose-draft.js';
import {compilePublishedUnit,withPublishedDimensions,PUBLISHED_TYPES} from '../core/dist/session/published-unit.js';
const root=new URL('./units/',import.meta.url);
export async function readUnitResource(path){const response=await fetch(new URL(path,root));if(!response.ok)throw Error('Unit resource HTTP '+response.status+': '+path);return response.json();}
export async function readPublishedUnit(type,catalog,read=readUnitResource,spec){
 if(!PUBLISHED_TYPES.includes(type))throw Error('Unknown published unit '+type);
 const entry=catalog.units?.[type],path=catalog.published?.[type]??entry?.published;if(!path)return null;
 if(spec===undefined&&entry?.p4Extension)spec=await read(entry.p4Extension);
 if(path!==type+'/published.json')throw Error('Unexpected published unit path: '+type);
 return compilePublishedUnit(type,await read(path),spec);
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

/** Resolve resources once per round, with published files authoritative.
 * Preserve old draft behavior for units with no published package.
 * Explicit poses=local tests local poses against the released anatomy. */
export function resolvePublishedRound(config,defaults,roster,storage,mode,defaultScale){
 const stock=mode==='stock',localMode=mode==='local';
 const native=!!config.location&&config.combatEnabled===true&&config.tacticalCombat===true&&!config.labContactFracture;
 const basic=native?roster.getPublished('basic'):null,baseDefaults=mergePublishedPoses(defaults,basic);
 const patientPoses=applyPublishedDimensions(stock||basic&&!localMode?baseDefaults:roundPatientPoses(baseDefaults,storage),basic);
 const publications=new Map();
 const fighters=config.fighters.map(f=>{
  const release=native?(f.bossTactics?roster.getPublished(f.unitType):!f.unitAnatomy?basic:null):null;
  const bossDefaults=mergePublishedPoses(defaults,release);
  const local=f.bossTactics&&!stock&&(!release||localMode)?bossPoseOverrides(bossDefaults,storage,f.unitType,f.spineExtension?roster.get(f.unitType)?.anatomy:null):{};
  if(!release)return {...f,...local};
  publications.set(f.id,{...release,scale:f.patientScale??defaultScale});
  const poses=f.bossTactics?applyPublishedDimensions(local.patientPoses??bossDefaults,release):patientPoses;
  const extension=local.extensionPoses??release.extensionPoses;
  return {...f,...local,publishedAnatomy:release.unit.document,publishedBehavior:release.behavior,patientPoses:poses,...(f.spineExtension&&extension?{extensionPoses:extension}:{})};
 });
 return {fighters,patientPoses,publications};
}
