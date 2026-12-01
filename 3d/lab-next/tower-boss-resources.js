import {compileAuthoredMotion} from '../core/dist/rig/authored-motion.js';
import {readPoseDocument} from '../core/dist/rig/pose-editor.js';
import {towerBossActors,towerBossSpawns} from '../core/dist/session/tower-boss-runtime.js';
import {roundPatientPoses} from './pose-draft.js';
/** The future Tower launcher uses the same released JSON and optional
 * local editor draft as P4. No replacement pose is generated here. */
export async function loadTowerBossActors(encounter,location,boss,{storage=null,stock=false,fetcher=fetch}={}){
 const response=await fetcher(new URL('./patient-poses.json',import.meta.url));
 if(!response.ok)throw Error('Patient pose resource unavailable');
 const defaults=readPoseDocument(await response.json()),document=stock||!storage?defaults:roundPatientPoses(defaults,storage);
 return towerBossActors(encounter,towerBossSpawns(encounter,location),boss,compileAuthoredMotion(document));
}
