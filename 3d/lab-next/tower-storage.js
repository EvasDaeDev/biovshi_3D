import {newTowerRun,readTowerRun,finishTowerAttempt} from '../core/dist/session/tower-run.js';
export const TOWER_KEY='eccepry:3d:tower:v1';
export const randomTowerSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
export function loadTower(catalog){
 const raw=localStorage.getItem(TOWER_KEY);
 return raw===null?newTowerRun(catalog,randomTowerSeed()):readTowerRun(JSON.parse(raw),catalog);
}
export function saveTower(run){localStorage.setItem(TOWER_KEY,JSON.stringify(run));return run;}
export function completeStoredTower(token,result,catalog){
 const current=loadTower(catalog);
 return saveTower(finishTowerAttempt(current,token,result,catalog));
}
