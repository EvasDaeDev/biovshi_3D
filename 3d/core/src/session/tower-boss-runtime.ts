import type {TowerBossEncounter,TowerProfileId} from './tower.js';
import {nativeProfile} from './tower.js';
import {standardUnit} from './standard-unit.js';
import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import type {UnitCombatProfile} from '../combat/unit-combat-profile.js';
import type {UnitDuelActorConfig} from './unit-duel-state.js';
export interface TowerBossResource {readonly unit:CompiledUnitAnatomy;readonly profile:UnitCombatProfile}
export interface TowerBossSpawn {readonly id:number;readonly offset:readonly [number,number];readonly yaw:number}
/** Resource-to-runtime bridge. Arena spawn coordinates are supplied by
 * the caller; never silently replace a missing boss asset with a patient.
 * No save/progression mutation or gameplay page activation here. */
export function towerBossActors(encounter:TowerBossEncounter,spawns:readonly TowerBossSpawn[],boss:TowerBossResource):readonly UnitDuelActorConfig[]{
 if(encounter.participants.length!==4||spawns.length!==4||new Set(spawns.map(s=>s.id)).size!==4||new Set(encounter.participants.map(p=>p.id)).size!==4||encounter.participants.filter(p=>p.player).length!==1||encounter.participants.filter(p=>p.unitType.startsWith('boss-')).length!==1)throw Error('Invalid boss roster');
 return encounter.participants.map(p=>{
  const spawn=spawns.find(s=>s.id===p.id);if(!spawn||!spawn.offset.every(Number.isFinite)||!Number.isFinite(spawn.yaw))throw Error('Invalid boss spawn');
  const isBoss=p.unitType.startsWith('boss-');
  if(isBoss&&boss.unit.document.id!==p.unitType)throw Error('Wrong boss resource');
  return {id:p.id,unit:isBoss?boss.unit:standardUnit(p.unitType as TowerProfileId),...(isBoss?{profile:boss.profile}:{}),offset:spawn.offset,yaw:spawn.yaw,manual:p.player,seed:encounter.seed,patientProfile:nativeProfile(p.stats)};
 });
}
