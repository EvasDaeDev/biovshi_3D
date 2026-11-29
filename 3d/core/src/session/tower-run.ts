import {createTowerPlan,newTowerProgress,completeTowerProgress,resetTowerProgress,towerMatchLaunch,earnedTowerStats,towerCycleWins,type TowerPlan,type TowerProgress,type TowerAttempt} from './tower.js';
import type {MatchArena,MatchLaunch,MatchResult} from './quick-match.js';

type Catalog=Readonly<Record<string,MatchArena>>;
export interface RunAttempt extends TowerAttempt {readonly token:number}
export interface TowerRun {
 readonly version:1;
 readonly progress:TowerProgress;
 readonly planSeed:number;
 readonly plan:TowerPlan;
 readonly selected:number;
 readonly serial:number;
 readonly attempt:RunAttempt|null;
}
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=0xffffffff;
const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
function fresh(progress:TowerProgress,catalog:Catalog,seed:number,serial:number):TowerRun{
 return {version:1,progress,planSeed:seed>>>0,plan:createTowerPlan(progress.level,catalog,seed),selected:0,serial,attempt:null};
}
export function newTowerRun(catalog:Catalog,seed:number):TowerRun{return fresh(newTowerProgress(),catalog,seed,0);}
export function readTowerRun(raw:unknown,catalog:Catalog):TowerRun{
 if(!raw||typeof raw!=='object')throw Error('Invalid Tower save');
 const r=raw as TowerRun,p=r.progress;
 if(r.version!==1||!p||!nonnegative(p.level)||p.level<1||!nonnegative(p.record)||p.record<p.level-1||
  !nonnegative(p.floorHistoryGeneration)||!uint(r.planSeed)||!nonnegative(r.serial)||
  !Array.isArray(p.stats)||p.stats.length!==3||!p.stats.every(x=>Number.isSafeInteger(x)&&x>=2))throw Error('Invalid Tower save');
 const base=earnedTowerStats(towerCycleWins(p.level)),delta=p.stats.map((v,i)=>v-base[i]!);
 if(delta.some(v=>Math.abs(v)>1)||delta.reduce((a,b)=>a+b,0)!==0)throw Error('Invalid Tower stats');
 const plan=createTowerPlan(p.level,catalog,r.planSeed);
 if(JSON.stringify(r.plan)!==JSON.stringify(plan)||!nonnegative(r.selected)||!plan.options[r.selected])throw Error('Saved Tower plan does not match native catalog');
 if(r.attempt!==null){
  const a=r.attempt,offer=plan.options[r.selected]!;
  if(!a||!nonnegative(a.token)||a.token<1||a.token!==r.serial||a.floor!==p.level||
   a.generation!==p.floorHistoryGeneration||a.option!==r.selected||a.arenaId!==offer.arenaId||!uint(a.seed))
   throw Error('Invalid Tower attempt');
  towerMatchLaunch(p,plan,r.selected,'local',a.seed);
 }
 return r;
}
export function chooseTowerOffer(r:TowerRun,selected:number):TowerRun{
 if(r.attempt||!Number.isInteger(selected)||!r.plan.options[selected])throw Error('Cannot change Tower offer');
 return {...r,selected};
}
export function beginTowerAttempt(r:TowerRun,seed:number):TowerRun{
 if(r.attempt)throw Error('Tower attempt already exists');
 const launch=towerMatchLaunch(r.progress,r.plan,r.selected,'local',seed);
 const serial=r.serial+1;
 return {...r,serial,attempt:{token:serial,floor:r.progress.level,generation:r.progress.floorHistoryGeneration,arenaId:launch.arenaId,option:r.selected,seed:seed>>>0}};
}
export function launchTowerAttempt(r:TowerRun,token:number):MatchLaunch{
 if(!r.attempt||r.attempt.token!==token)throw Error('Stale Tower attempt');
 return towerMatchLaunch(r.progress,r.plan,r.attempt.option,'local',r.attempt.seed);
}
export function finishTowerAttempt(r:TowerRun,token:number,result:MatchResult,catalog:Catalog):TowerRun{
 const launch=launchTowerAttempt(r,token);
 if(result.winnerId!==null&&(!Number.isInteger(result.winnerId)||result.winnerId<0||result.winnerId>=launch.participants))throw Error('Invalid Tower winner');
 const progress=completeTowerProgress(r.progress,r.attempt!,result);
 const seed=(Math.imul(r.attempt!.seed,1664525)+1013904223)>>>0;
 return fresh(progress,catalog,seed,r.serial);
}
export function abandonTowerAttempt(r:TowerRun):TowerRun{return {...r,attempt:null};}
export function restartTowerRun(r:TowerRun,catalog:Catalog,seed:number):TowerRun{
 return fresh(resetTowerProgress(r.progress),catalog,seed,r.serial);
}
