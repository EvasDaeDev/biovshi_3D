import {LabSimulationCore,createAuthoredCombatConfig,FIXED_DT} from '../dist/index.js';
import {loadP4BossRoster} from '../../lab-next/p4-boss-roster.js';
import {resolvePublishedRound} from '../../lab-next/published-units.js';
import {compilePublishedUnit,PUBLISHED_TYPES} from '../dist/session/published-unit.js';
import {cp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {UNIT_MODELS} from '../dist/session/unit-visual.js';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ASSETS} from '../../../src/assets/manifest.js';
import {buildLocationCatalog} from './catalog-locations.mjs';
import {recoverCrossColors} from './cross-materials.mjs';
import {BIOLAB_FILE,inspectBiolab} from './biolab-location.mjs';
const core=resolve(dirname(fileURLToPath(import.meta.url)),'..'),repo=resolve(core,'../..');
const site=resolve(repo,'_site'),lab=resolve(site,'3d/lab-next'),vendor=resolve(lab,'vendor');
await rm(site,{recursive:true,force:true});
await mkdir(resolve(site,'3d/core'),{recursive:true});
await cp(resolve(repo,'3d/lab-next'),lab,{recursive:true});
// Checked-in publication packages are the public source of truth. Discover
// them without a second catalog edit and validate before release hashing.
const unitDir=resolve(lab,'units'),unitCatalog=JSON.parse(await readFile(resolve(unitDir,'catalog.json'),'utf8'));
unitCatalog.published={};
for(const type of PUBLISHED_TYPES){
 const path=type+'/published.json';let raw;
 try{raw=JSON.parse(await readFile(resolve(unitDir,path),'utf8'));}catch(error){if(error.code==='ENOENT')continue;throw error;}
 const entry=unitCatalog.units[type]??{model:UNIT_MODELS[type]};
 const spec=entry.p4Extension?JSON.parse(await readFile(resolve(unitDir,entry.p4Extension),'utf8')):undefined;
 compilePublishedUnit(type,raw,spec);
 unitCatalog.published[type]=path;
 console.log('Published unit validated:',type,path);
}
await writeFile(resolve(unitDir,'catalog.json'),JSON.stringify(unitCatalog,null,2)+'\n');
// Reuse original menu skin and licensed local font files without importing v1 runtime.
const originalUi=await readFile(resolve(repo,'styles/ui-redesign.css'),'utf8');
const menuStart=originalUi.indexOf('/* Main menu is a landscape dashboard');
const menuEnd=originalUi.indexOf('/* Settings use the same material');
const paletteEnd=originalUi.indexOf('#robot-tag-hops-v22 #tower-preparation');
if(menuStart<0||menuEnd<=menuStart||paletteEnd<0)throw Error('Original menu style boundaries changed');
await writeFile(resolve(lab,'menu-original.css'),originalUi.slice(0,paletteEnd)+originalUi.slice(menuStart,menuEnd));
const typography=await readFile(resolve(repo,'styles/typography.css'),'utf8');
await writeFile(resolve(lab,'menu-typography.css'),typography.replaceAll('url(/fonts/','url(./fonts/'));
await cp(resolve(repo,'public/fonts'),resolve(lab,'fonts'),{recursive:true});
const portraitDir=resolve(lab,'portraits');
const portraitFiles=(await readdir(portraitDir,{withFileTypes:true}))
 .filter(file=>file.isFile()&&!file.name.startsWith('.')&&/\.(webp|png|jpe?g|avif)$/i.test(file.name))
 .map(file=>file.name).sort();
await writeFile(resolve(portraitDir,'catalog.json'),JSON.stringify(portraitFiles));
await cp(resolve(core,'dist'),resolve(site,'3d/core/dist'),{recursive:true});
// v1 authored polygons, vetted spawns and patrols become a static native JSON
// asset before computing the content-addressed release. Never ship v1 runtime.
const catalog=await buildLocationCatalog();
await writeFile(resolve(lab,'location-catalog.json'),JSON.stringify(catalog));
// Validate the actual native round path, not only the JSON shape. No local
// browser data, no synthetic alternate combat controller. Stock releases
// without authored packages do not incur the additional simulation.
if(Object.keys(unitCatalog.published).length){
 const roster=await loadP4BossRoster(async path=>JSON.parse(await readFile(resolve(unitDir,path),'utf8')));
 for(const type of Object.keys(unitCatalog.published)){
  const cfg=createAuthoredCombatConfig(7,catalog.ring,2),fighters=type==='basic'?cfg.fighters:[cfg.fighters[0],roster.fighter(cfg.fighters[1],cfg.patientScale,type,true)];
  const resolved=resolvePublishedRound({...cfg,fighters},catalog.ring.patientPoses,roster,{getItem:()=>null},'stock',cfg.patientScale);
  const c=new LabSimulationCore();
  try{
   c.initialize({...cfg,fighters:resolved.fighters,patientPoses:resolved.patientPoses});
   for(let i=0;i<120;i++){
    c.step(FIXED_DT,{commands:[]});c.drainEvents();
    if(i%30===0||i===119){
     const snapshot=c.getSnapshot();
     for(const parts of snapshot.rigSegments)for(const p of parts)if(![...p.a,...p.b,p.radius].every(Number.isFinite))throw Error('Non-finite published rig: '+type+' / '+p.id);
    }
   }
   console.log('Published native round validated:',type);
  }catch(error){throw new Error('Published unit combat check failed: '+type,{cause:error});}
  finally{c.dispose();}
 }
}
const modelDir=resolve(lab,'models/patients');
await mkdir(modelDir,{recursive:true});
const modelFiles=await readdir(modelDir,{withFileTypes:true});
const presentModels=new Set(modelFiles.filter(f=>f.isFile()).map(f=>f.name));
const active=presentModels.has('dummy02.glb')?'dummy02.glb':null;
const units=Object.fromEntries(Object.entries(UNIT_MODELS).filter(([,file])=>presentModels.has(file)));
const hashes=Object.fromEntries(await Promise.all([...new Set([active,...Object.values(units)].filter(Boolean))].map(async file=>[file,createHash('sha256').update(await readFile(resolve(modelDir,file))).digest('hex')])));
await writeFile(resolve(modelDir,'catalog.json'),JSON.stringify({active,units,hashes}));
const arenaDir=resolve(lab,'models/arenas');
await mkdir(arenaDir,{recursive:true});
const arenaFiles=await readdir(arenaDir,{withFileTypes:true});
await writeFile(resolve(arenaDir,'catalog.json'),JSON.stringify({ring:arenaFiles.some(f=>f.isFile()&&f.name==='eccepry_ring_9m.glb')?'eccepry_ring_9m.glb':null,cross:catalog.cross?'eccepry_crossed_loc.glb':null,biolab:catalog.biolab?BIOLAB_FILE:null}));
if(catalog.biolab)console.log('BIOLAB_GLTF',JSON.stringify(inspectBiolab(await readFile(resolve(arenaDir,BIOLAB_FILE)))));
// Restore missing procedural preview base colors in the staged copy only.
if(catalog.cross){
 const path=resolve(arenaDir,'eccepry_crossed_loc.glb'),source=await readFile(path);
 const {bytes,restored}=recoverCrossColors(source);
 if(restored.length){
  await writeFile(path,bytes);
  console.log('Restored cross base colors:',restored.length,restored.join(', '));
 }
}
await mkdir(vendor,{recursive:true});
for(const [folder,file] of [['loaders','GLTFLoader.js'],['utils','BufferGeometryUtils.js']]){
 await mkdir(resolve(vendor,folder),{recursive:true});
 await cp(resolve(core,'node_modules/three/examples/jsm',folder,file),resolve(vendor,folder,file));
}
await mkdir(resolve(lab,'audio'),{recursive:true});
const sounds=Object.entries(ASSETS.sounds).filter(([key])=>key!=='music'&&key!=='menuMusic');
const music=Object.entries(ASSETS.sounds).filter(([key])=>key==='music'||key==='menuMusic');
if(music.length!==2)throw Error('Original music tracks missing');
await Promise.all(music.map(([,file])=>cp(resolve(repo,'public',file),resolve(lab,'audio',basename(file)))));
await writeFile(resolve(lab,'music-tracks.js'),'export const MUSIC_TRACKS='+JSON.stringify(Object.fromEntries(music.map(([key,file])=>[key,basename(file)])))+';\n');
await Promise.all([...new Set(sounds.map(([,file])=>file))].map(file=>cp(resolve(repo,'public',file),resolve(lab,'audio',basename(file)))));
await writeFile(resolve(lab,'audio/catalog.json'),JSON.stringify(Object.fromEntries(sounds.map(([key,file])=>[key,basename(file)]))));
for(const file of ['three.module.js','three.core.js'])await cp(resolve(core,'node_modules/three/build',file),resolve(vendor,file));
await cp(resolve(core,'node_modules/@dimforge/rapier3d-compat/rapier.es.js'),resolve(vendor,'rapier.es.js'));
await cp(resolve(core,'node_modules/three/examples/jsm/controls/TransformControls.js'),resolve(vendor,'TransformControls.js'));
await cp(resolve(core,'node_modules/three/LICENSE'),resolve(vendor,'three-LICENSE.txt'));
// All browser module URLs belong to a single content-addressed release.
// Keep stable HTML entry points; copy the complete import graph together.
const hash=createHash('sha256');
async function hashTree(dir,prefix=''){
 for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  const path=resolve(dir,entry.name),name=prefix+entry.name;
  if(entry.isDirectory())await hashTree(path,name+'/');
  else if(entry.isFile()){hash.update(name+'\0');hash.update(await readFile(path));hash.update('\0');}
 }
}
await hashTree(lab,'lab-next/');await hashTree(resolve(site,'3d/core/dist'),'core/dist/');
const release=hash.digest('hex').slice(0,20),releaseDir=resolve(site,'releases',release,'3d');
await mkdir(resolve(releaseDir,'core'),{recursive:true});
await cp(lab,resolve(releaseDir,'lab-next'),{recursive:true});
await cp(resolve(site,'3d/core/dist'),resolve(releaseDir,'core/dist'),{recursive:true});
const prefix='../../releases/'+release+'/3d/lab-next/';
const rig=await readFile(resolve(lab,'rig.html'),'utf8');
const editor=await readFile(resolve(lab,'pose-editor.html'),'utf8');
const shell=await readFile(resolve(lab,'editor.html'),'utf8');
const unitRig=await readFile(resolve(lab,'unit-rig.html'),'utf8');
const unitDuel=await readFile(resolve(lab,'unit-duel.html'),'utf8');
const mixedMatch=await readFile(resolve(lab,'mixed-match.html'),'utf8');
const play=await readFile(resolve(lab,'play.html'),'utf8');
const tower=await readFile(resolve(lab,'tower.html'),'utf8');
const map=await readFile(resolve(lab,'index.html'),'utf8');
await writeFile(resolve(lab,'rig.html'),rig.replaceAll('./vendor/',prefix+'vendor/').replace('href="./audio-settings.css"','href="'+prefix+'audio-settings.css"').replace('href="./combat-hud.css"','href="'+prefix+'combat-hud.css"').replace("import('./rig.js')","import('"+prefix+"rig.js')").replace('data-build="dev"','data-build="'+release+'"'));
await writeFile(resolve(lab,'editor.html'),shell.replace('src="./editor-shell.js"','src="'+prefix+'editor-shell.js"'));
await writeFile(resolve(lab,'pose-editor.html'),editor.replaceAll('./vendor/',prefix+'vendor/').replace('src="./pose-editor.js"','src="'+prefix+'pose-editor.js"'));
await writeFile(resolve(lab,'unit-rig.html'),unitRig.replaceAll('./vendor/',prefix+'vendor/').replace('src="./unit-rig.js"','src="'+prefix+'unit-rig.js"'));
await writeFile(resolve(lab,'unit-duel.html'),unitDuel.replaceAll('./vendor/',prefix+'vendor/').replace('src="./unit-duel.js"','src="'+prefix+'unit-duel.js"'));
await writeFile(resolve(lab,'mixed-match.html'),mixedMatch.replaceAll('./vendor/',prefix+'vendor/').replace('href="./combat-hud.css"','href="'+prefix+'combat-hud.css"').replace('src="./mixed-match.js"','src="'+prefix+'mixed-match.js"'));
await writeFile(resolve(lab,'play.html'),play.replace('src="./play.js"','src="'+prefix+'play.js"').replace('src="./menu-audio.js"','src="'+prefix+'menu-audio.js"').replace('href="./audio-settings.css"','href="'+prefix+'audio-settings.css"').replaceAll('href="./menu-','href="'+prefix+'menu-').replace('href="./menu.css"','href="'+prefix+'menu.css"'));
await writeFile(resolve(lab,'tower.html'),tower.replace('src="./tower.js"','src="'+prefix+'tower.js"').replace('src="./menu-audio.js"','src="'+prefix+'menu-audio.js"').replaceAll('href="./menu-','href="'+prefix+'menu-').replace('href="./menu.css"','href="'+prefix+'menu.css"').replace('href="./audio-settings.css"','href="'+prefix+'audio-settings.css"'));
await writeFile(resolve(lab,'index.html'),map.replace('src="./main.js"','src="'+prefix+'main.js"'));
await writeFile(resolve(site,'release.json'),JSON.stringify({release}));
console.log('Lab Next content release:',release);
const html=await readFile(resolve(repo,'3d/index.html'),'utf8');
const versionMenu=(markup,base)=>markup.replaceAll('href="./lab-next/menu-', 'href="'+base+'menu-').replace('href="./lab-next/menu.css"','href="'+base+'menu.css"').replace('href="./lab-next/audio-settings.css"','href="'+base+'audio-settings.css"').replace('src="./lab-next/menu-audio.js"','src="'+base+'menu-audio.js"');
await writeFile(resolve(site,'3d/index.html'),versionMenu(html,'../releases/'+release+'/3d/lab-next/'));
await writeFile(resolve(site,'index.html'),versionMenu(html,'./releases/'+release+'/3d/lab-next/').replaceAll('href="./lab-next/','href="./3d/lab-next/'));
await writeFile(resolve(site,'.nojekyll'),'');
console.log('Staged offline Lab Next:',lab);
