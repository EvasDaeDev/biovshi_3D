/** Native Tower domain, adapted from local src/tower/{floors,model,cycles,profiles}.js,
 * src/garage/model.js and src/boss/{config,progression}.js.
 * No 2D ctx, DOM, ledger, or renderer. Boss/relations execution is gated
 * until their native combat contracts exist. */
import type {PatientProfile} from '../combat/patient-profile.js';
import type {MatchArena,MatchLaunch,MatchResult} from './quick-match.js';
import {bossName,type UnitType} from './unit-visual.js';
import type {WorldConfig} from '../types.js';

export const BOSS_INTERVAL=5;
export const TOWER_CYCLE_LENGTH=30;
export const TOWER_PROFILES={
 basic:[3,3,3],fast:[7,2,3],strong:[2,7,3],agile:[3,2,7],elite:[5,5,5]
} as const;
export type TowerProfileId=keyof typeof TOWER_PROFILES;
export type TowerOpponent=TowerProfileId|'boss';
export type DangerStyle='trial'|'crowd'|'mixed';
export const BOSS_VARIANTS=['brute','long','legs','arms','long_legs','long_arms'] as const;
export type BossVariant=typeof BOSS_VARIANTS[number];
export type TowerStats=readonly [number,number,number];
export interface TowerOffer {
 readonly arenaId:string;
 readonly kind:'standard'|'danger'|'boss';
 readonly profiles:readonly TowerOpponent[];
 readonly style?:DangerStyle;
 readonly bossVariant?:BossVariant;
}
export interface TowerPlan {readonly floor:number;readonly options:readonly TowerOffer[]}
export interface TowerProgress {
 readonly level:number;
 readonly record:number;
 readonly floorHistoryGeneration:number;
 readonly stats:TowerStats;
}
export interface TowerAttempt {
 readonly floor:number;
 readonly generation:number;
 readonly arenaId:string;
 readonly option:number;
 readonly seed:number;
}
export const isBossFloor=(level:number)=>Number.isSafeInteger(level)&&level>0&&level%BOSS_INTERVAL===0;
export const towerCycleWins=(level:number)=>(level-1)%TOWER_CYCLE_LENGTH;
export function towerFloorLabel(level:number):string{
 const cycle=Math.floor((level-1)/TOWER_CYCLE_LENGTH),floor=towerCycleWins(level)+1;
 let n=cycle,label='';
 while(n>0){n--;label=String.fromCharCode(65+n%26)+label;n=Math.floor(n/26);}
 return label?label+'-'+String(floor).padStart(2,'0'):String(floor);
}
export function earnedTowerStats(wins:number):TowerStats{
 return [3+Math.floor((wins+1)/3),3+Math.floor((wins+2)/3),3+Math.floor(wins/3)];
}
export function bossStats(level:number):TowerStats{
 const bonus=2*Math.max(0,Math.floor(level/BOSS_INTERVAL)-1);
 return [3+bonus,3+bonus,3+bonus];
}
export function bossVariant(level:number):BossVariant{
 return BOSS_VARIANTS[(Math.max(1,Math.floor(level/BOSS_INTERVAL))-1)%BOSS_VARIANTS.length]!;
}
export function newTowerProgress(record=0,generation=0):TowerProgress{
 return {level:1,record,floorHistoryGeneration:generation,stats:earnedTowerStats(0)};
}
export const towerStandardSpecialistRate=(floor:number)=>Math.min(.55,.12+floor*.045)*.7;
const specialists=['fast','strong','agile'] as const;
const styles=['trial','crowd','mixed'] as const;
const roll=(random:()=>number,max:number)=>Math.min(max-1,Math.floor(random()*max));
export function towerStandardSpecialist(random:()=>number):TowerProfileId{
 const choice=random();return choice<8/21?'fast':choice<13/21?'strong':'agile';
}
function opponents(floor:number,count:number,style:DangerStyle|null,random:()=>number):TowerProfileId[]{
 const result=Array.from({length:count},(_,i):TowerProfileId=>{
  if(floor>=8&&style&&random()<(style==='trial'?.28:.18))return 'elite';
  if(style&&i===0)return specialists[roll(random,3)]!;
  const rate=style==='trial'?1:style==='crowd'?.30:style ? .80:towerStandardSpecialistRate(floor);
  if(random()>=rate)return 'basic';
  return style?specialists[roll(random,3)]!:towerStandardSpecialist(random);
 });
 if(style==='mixed'&&count>=2){result[0]='fast';result[1]=random()<.5?'strong':'agile';}
 return result;
}
export function towerRandom(seed:number):()=>number{
 let state=seed>>>0;
 return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
}
/** Original offer rules, bounded by the actual native catalog, not old 2D arena IDs.
 * A boss needs three enemies plus the player; never silently replace it. */
export function createTowerPlan(floor:number,catalog:Readonly<Record<string,MatchArena>>,seed:number):TowerPlan{
 if(!Number.isSafeInteger(floor)||floor<1)throw Error('Invalid Tower floor');
 const random=towerRandom(seed),boss=isBossFloor(floor),base=1+Math.floor(floor/2);
 const arenas=Object.values(catalog).filter(a=>Number.isInteger(a.capacity)&&a.capacity>=2&&a.capacity<=10).sort((a,b)=>a.id.localeCompare(b.id));
 if(!arenas.length)throw Error('No native Tower arena');
 const minimum=floor>=20?7:floor>=10?6:floor>=5?4:2;
 let style:DangerStyle=styles[roll(random,styles.length)]!;
 if(style==='crowd'&&base>=9)style='mixed';
 const required=boss?4:Math.max(minimum,style==='crowd'?base+2:0);
 const candidates=arenas.filter(a=>a.capacity>=required);
 const arena=candidates.length?candidates[roll(random,candidates.length)]!:arenas.reduce((best,a)=>a.capacity>best.capacity?a:best);
 if(boss){
  if(arena.capacity<4)throw Error('No native boss arena with four spawn slots');
  return {floor,options:[{arenaId:arena.id,kind:'boss',profiles:['boss','basic','basic'],bossVariant:bossVariant(floor)}]};
 }
 const count=Math.min(arena.capacity-1,base);
 if(style==='crowd'&&count>=arena.capacity-1)style='trial';
 if(style==='mixed'&&arena.capacity<3)style='trial';
 const dangerCount=Math.min(arena.capacity-1,Math.max(count+(style==='crowd'?1:0),style==='mixed'?2:1));
 return {floor,options:[{arenaId:arena.id,kind:'standard',profiles:opponents(floor,count,null,random)},
  {arenaId:arena.id,kind:'danger',style,profiles:opponents(floor,dangerCount,style,random)}]};
}
/** Archive key follows the original generation semantics: loss retains the
 * floor, voluntary reset and crossing a 30-floor cycle start a fresh layer. */
export function towerFloorSession(owner:string,generation:number):string{
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(owner)||!Number.isSafeInteger(generation)||generation<0)throw Error('Invalid Tower floor scope');
 return 'tower:'+owner+':'+generation;
}
export function resetTowerProgress(progress:TowerProgress):TowerProgress{
 return newTowerProgress(progress.record,progress.floorHistoryGeneration+1);
}
export function completeTowerProgress(progress:TowerProgress,attempt:TowerAttempt,result:MatchResult):TowerProgress{
 if(attempt.floor!==progress.level||attempt.generation!==progress.floorHistoryGeneration)throw Error('Stale Tower attempt');
 if(result.winnerId!==0)return newTowerProgress(progress.record,progress.floorHistoryGeneration);
 const level=progress.level+1,cycle=towerCycleWins(level)===0;
 const oldBase=earnedTowerStats(towerCycleWins(progress.level)),newBase=earnedTowerStats(towerCycleWins(level));
 const stats:TowerStats=[newBase[0]+progress.stats[0]-oldBase[0],newBase[1]+progress.stats[1]-oldBase[1],newBase[2]+progress.stats[2]-oldBase[2]];
 return {level,record:Math.max(progress.record,progress.level),floorHistoryGeneration:progress.floorHistoryGeneration+Number(cycle),stats};
}
export function nativeProfile(stats:TowerStats):PatientProfile{
 return {movement:stats[0],critical:stats[1],turning:stats[2]};
}
/** P5-F ordinary encounters can use exactly the existing 3D fighter contract.
 * Boss encounters use the shared native roster adapter; higher-cycle factions remain gated. */
export function towerMatchLaunch(progress:TowerProgress,plan:TowerPlan,option:number,owner:string,seed:number):MatchLaunch{
 const offer=plan.options[option];
 if(plan.floor!==progress.level||!offer)throw Error('Invalid Tower offer');
 if(progress.level>TOWER_CYCLE_LENGTH)throw Error('Native Tower factions not implemented');
 if(offer.kind==='boss'||offer.profiles.includes('boss')){
  const encounter=prepareTowerBossEncounter(progress,plan,option,owner,seed>>>0);
  return {arenaId:encounter.arenaId,participants:encounter.participants.length,seed:encounter.seed,sessionId:encounter.sessionId,player:0};
 }
 return {arenaId:offer.arenaId,participants:offer.profiles.length+1,seed:seed>>>0,sessionId:towerFloorSession(owner,progress.floorHistoryGeneration),player:0};
}
export function applyTowerProfiles(config:WorldConfig,progress:TowerProgress,offer:TowerOffer):WorldConfig{
 if(offer.kind==='boss'||offer.profiles.includes('boss'))throw Error('Native boss anatomy not implemented');
 if(progress.level>TOWER_CYCLE_LENGTH)throw Error('Native Tower factions not implemented');
 if(config.location?.id!==offer.arenaId||config.fighters.length!==offer.profiles.length+1||
  config.fighters.some((f,i)=>f.id!==i))throw Error('Tower config does not match offer');
 return {...config,fighters:config.fighters.map((f,i)=>{
  if(i===0)return {...f,unitType:'basic' as const,profile:nativeProfile(progress.stats)};
  const id=offer.profiles[i-1];
  if(!id||id==='boss'||!Object.hasOwn(TOWER_PROFILES,id))throw Error('Invalid Tower profile');
  return {...f,unitType:id,profile:nativeProfile(TOWER_PROFILES[id])};
 })};
}

export interface TowerBossRosterEntry {readonly id:number;readonly unitType:UnitType;readonly stats:TowerStats;readonly displayName?:string;readonly player:boolean}
export interface TowerBossEncounter {readonly floor:number;readonly arenaId:string;readonly participants:readonly TowerBossRosterEntry[];readonly seed:number;readonly sessionId:string}
/** Native mixed-roster preparation for both saved Tower attempts and previews. */
export function prepareTowerBossEncounter(progress:TowerProgress,plan:TowerPlan,option:number,owner:string,seed:number):TowerBossEncounter{
 const offer=plan.options[option];
 if(plan.floor!==progress.level||!isBossFloor(progress.level)||offer?.kind!=='boss'||offer.bossVariant!==bossVariant(progress.level)||offer.profiles.length!==3||offer.profiles[0]!=='boss'||offer.profiles.slice(1).some(id=>id==='boss'||!Object.hasOwn(TOWER_PROFILES,id))||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid Tower boss offer');
 const participants:TowerBossRosterEntry[]=[{id:0,unitType:'basic',stats:[...progress.stats],player:true},{id:1,unitType:`boss-${offer.bossVariant}`,stats:bossStats(progress.level),displayName:bossName(progress.level),player:false}];
 for(const [i,id] of offer.profiles.slice(1).entries()){if(id==='boss')throw Error('Invalid extra boss');participants.push({id:i+2,unitType:id,stats:[...TOWER_PROFILES[id]],player:false});}
 return {floor:progress.level,arenaId:offer.arenaId,participants,seed,sessionId:towerFloorSession(owner,progress.floorHistoryGeneration)};
}
