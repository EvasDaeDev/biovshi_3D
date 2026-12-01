/** Provisional lab locomotion constraints, not product combat balance. */
import {STANDARD_P4_LIMBS,type P4LimbLayout,type P4Side} from './p4-limb-layout.js';
import {livePrefix} from './limb-roles.js';
export type MobilityMode = 'biped' | 'single-support' | 'arm-crawl' | 'head-crawl' | 'torso-crawl' | 'unsupported';
export interface Mobility {
 readonly mode:MobilityMode; readonly support:readonly [boolean,boolean];
 readonly arms:readonly [number,number]; readonly prone:boolean;
 readonly speedScale:number; readonly canSprint:boolean;
}
export function mobilityFor(segments:readonly string[],layout:P4LimbLayout=STANDARD_P4_LIMBS):Mobility {
 const has=(id:string)=>segments.includes(id);
 const leg=(side:P4Side)=>livePrefix(layout[side].leg,segments)>=layout[side].leg.supportMin;
 const arm=(side:P4Side)=>livePrefix(layout[side].arm,segments);
 const left=leg('L'),right=leg('R'),arms=[arm('L'),arm('R')] as const;
 const base={support:[left,right] as const,arms};
 if(left&&right)return {...base,mode:'biped',prone:false,speedScale:1,canSprint:true};
 if(left||right)return {...base,mode:'single-support',prone:false,speedScale:.30,canSprint:false};
 if(arms[0]||arms[1])return {...base,mode:'arm-crawl',prone:true,speedScale:arms[0]&&arms[1]?.24:.13,canSprint:false};
 if(has('chest')&&has('neck')&&has('head'))return {...base,mode:'head-crawl',prone:true,speedScale:.09,canSprint:false};
 if(has('pelvis')&&has('abdomen')&&has('chest'))return {...base,mode:'torso-crawl',prone:true,speedScale:.045,canSprint:false};
 return {...base,mode:'unsupported',prone:true,speedScale:0,canSprint:false};
}
