import {loadArenaCatalog,populatePatientCounts} from './arena-options.js';
import {resolveMatchLaunch,matchSetupParameters} from '../core/dist/session/quick-match.js';

const arena=document.getElementById('arena'),patients=document.getElementById('participants');
const start=document.getElementById('start-match'),status=document.getElementById('setup-status');

try{
 const catalog=await loadArenaCatalog();
 const query=new URLSearchParams(location.search);
 const launch=resolveMatchLaunch(Object.fromEntries(query),catalog);
 const byScenario=new Map(Object.values(catalog).map(location=>['location-'+location.id,location]));
 arena.replaceChildren(...Array.from(byScenario,([key,location])=>new Option(location.name,key)));
 arena.value='location-'+launch.arenaId;
 populatePatientCounts(patients,byScenario.get(arena.value).capacity,launch.participants);
 function updateCounts(){populatePatientCounts(patients,byScenario.get(arena.value).capacity,patients.value);}
 arena.addEventListener('change',updateCounts);
 const form=start.form,params=matchSetupParameters(launch);
 for(const name of ['seed','session'])if(Object.hasOwn(params,name)){
  const field=document.createElement('input');field.type='hidden';field.name=name;field.value=params[name];form.append(field);
 }
 arena.disabled=patients.disabled=start.disabled=false;
 status.hidden=true;
}catch(error){
 status.textContent='Не удалось загрузить арены. '+error.message;
}
