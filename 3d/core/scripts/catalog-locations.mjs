import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {applyLocationTerrain} from './location-terrain.mjs';
import {readPoseDocument} from '../dist/rig/pose-editor.js';
import {createSquareLocation} from '../dist/arena/square.js';
import {createRingLocation} from '../dist/arena/ring.js';
import {CROSS_FILE,readCrossLocation} from './cross-location.mjs';
import {BIOLAB_FILE,readBiolabLocation} from './biolab-location.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
export async function buildLocationCatalog(){
 const patientPoses=readPoseDocument(JSON.parse(await readFile(resolve(root,'3d/lab-next/patient-poses.json'),'utf8')));
 const result={ring:{...createRingLocation(),patientPoses},square:{...createSquareLocation(),patientPoses}};
 // Missing optional asset is fine; invalid authored collision is a build error.
 let cross;
 try{cross=await readFile(resolve(root,'3d/lab-next/models/arenas',CROSS_FILE));}
 catch(error){if(error.code!=='ENOENT')throw error;}
 if(cross)result.cross={...readCrossLocation(cross),patientPoses};
 let biolab;
 try{biolab=await readFile(resolve(root,'3d/lab-next/models/arenas',BIOLAB_FILE));}
 catch(error){if(error.code!=='ENOENT')throw error;}
 if(biolab)result.biolab={...readBiolabLocation(biolab),patientPoses};
 const terrain=JSON.parse(await readFile(resolve(root,'3d/locations/terrain.json'),'utf8'));
 return applyLocationTerrain(result,terrain);
}
