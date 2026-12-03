import {createTowerPlan,prepareTowerBossEncounter,newTowerProgress,earnedTowerStats,nativeProfile,isBossFloor,TOWER_CYCLE_LENGTH} from '../core/dist/session/tower.js';
/** A real four-patient native P4 encounter. This explicit preview has a
 * separate archive namespace and never starts/finishes a saved Tower run. */
export function towerBossPreview(floor,catalog,seed){
 if(!isBossFloor(floor)||floor>TOWER_CYCLE_LENGTH||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid Tower boss preview');
 const progress={...newTowerProgress(floor-1),level:floor,stats:earnedTowerStats(floor-1)};
 const plan=createTowerPlan(floor,catalog,seed),encounter=prepareTowerBossEncounter(progress,plan,0,'preview',seed);
 const launch={arenaId:encounter.arenaId,participants:encounter.participants.length,seed,sessionId:'tower-boss-preview:'+floor+':'+seed,player:0};
 return {encounter,launch};
}
export function applyTowerBossEncounter(config,encounter,roster){
 if(config.location?.id!==encounter.arenaId||config.seed!==encounter.seed||config.fighters.length!==encounter.participants.length||encounter.participants.length!==4||!config.combatEnabled||!config.tacticalCombat)throw Error('Tower boss encounter config mismatch');
 const bossCount=encounter.participants.filter(p=>p.unitType.startsWith('boss-')).length;
 if(bossCount!==1||encounter.participants[0].id!==0||!encounter.participants[0].player)throw Error('Invalid Tower boss participants');
 return {...config,fighters:config.fighters.map((f,i)=>{
  const p=encounter.participants[i];if(f.id!==p.id)throw Error('Tower boss fighter ID mismatch');
  const native={...f,unitType:p.unitType,profile:nativeProfile(p.stats)};
  if(!p.unitType.startsWith('boss-'))return native;
  // Retain the accepted scaled boss constructor (including its critical
  // cap of 3); floor movement/turning use the native profile contract.
  return {...roster.fighter(native,config.patientScale??1,p.unitType,true),displayName:p.displayName};
 })};
}

// Compatibility alias for the isolated diagnostic route.
export const applyTowerBossPreview=applyTowerBossEncounter;
