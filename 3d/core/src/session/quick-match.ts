import type {WorldSnapshot} from '../types.js';

export interface MatchArena {readonly id:string;readonly capacity:number}
export interface MatchLaunch {
 readonly arenaId:string;
 readonly participants:number;
 readonly seed:number|null;
 readonly sessionId:string;
 readonly player:number|null;
}
export interface MatchLaunchInput {
 readonly scenario?:string|null;
 readonly patients?:string|null;
 readonly seed?:string|null;
 readonly session?:string|null;
 readonly player?:string|null;
}

/** One validated launch contract for the product setup and the existing rig.
 * Diagnostics deliberately retain their separate scenario selection. */
export function resolveMatchLaunch(input:MatchLaunchInput,catalog:Readonly<Record<string,MatchArena>>):MatchLaunch{
 const valid=(id:string)=>Object.hasOwn(catalog,id)&&catalog[id]?.id===id&&Number.isInteger(catalog[id]?.capacity)&&catalog[id]!.capacity>=2&&catalog[id]!.capacity<=10;
 const requested=input.scenario?.startsWith('location-')?input.scenario.slice(9):'ring';
 const arenaId=valid(requested)?requested:valid('ring')?'ring':Object.keys(catalog).find(valid);
 if(!arenaId)throw new Error('No playable 3D arena');
 const raw=Number(input.patients);
 const participants=Math.min(catalog[arenaId]!.capacity,Math.max(2,Number.isInteger(raw)&&raw>0?raw:3));
 const seed=input.seed!=null&&/^\d{1,10}$/.test(input.seed)&&Number(input.seed)<=0xffffffff?Number(input.seed):null;
 const sessionId=input.session?.trim()&&input.session.length<=128?input.session:'quick-match';
 const player=input.player!=null&&/^\d+$/.test(input.player)&&Number(input.player)<participants?Number(input.player):null;
 return {arenaId,participants,seed,sessionId,player};
}
export function matchSetupParameters(launch:MatchLaunch):Record<string,string>{
 return {scenario:'location-'+launch.arenaId,patients:String(launch.participants),
  ...(launch.seed!==null?{seed:String(launch.seed)}:{}),
  ...(launch.sessionId!=='quick-match'?{session:launch.sessionId}:{})};
}

export interface MatchResult {
 readonly winnerId:number|null;
 readonly elapsedSeconds:number;
 readonly hits:number;
 readonly detached:number;
 readonly tick:number;
}
/** Only the authoritative ended snapshot can produce an outcome.
 * The caller latches the first result; no wall-clock or visual winner. */
export function readMatchResult(snapshot:Pick<WorldSnapshot,'fight'|'damageStats'|'elapsedSeconds'|'tick'|'fighterIds'>):MatchResult|null{
 if(!snapshot.fight?.ended||!snapshot.damageStats)return null;
 const winnerId=snapshot.fight.winnerId;
 if(winnerId!==null&&!snapshot.fighterIds.includes(winnerId))throw new Error('Unknown match winner');
 return Object.freeze({winnerId,elapsedSeconds:snapshot.elapsedSeconds,hits:snapshot.damageStats.hits,detached:snapshot.damageStats.detached,tick:snapshot.tick});
}
