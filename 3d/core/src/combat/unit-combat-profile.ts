/** Data beside each anatomy, independent of the shared combat code. */
export interface UnitCombatProfile {
 readonly schemaVersion:1;
 readonly preferredGap:number;
 readonly retreatGap:number;
 readonly restBelow:number;
 readonly resumeAbove:number;
 readonly decisionTicks:number;
 readonly maxChannels:number;
 readonly kickBias?:number;
 readonly injuryBias?:number;
}
export const DEFAULT_UNIT_COMBAT_PROFILE:UnitCombatProfile=Object.freeze({schemaVersion:1,preferredGap:.85,retreatGap:.60,restBelow:.25,resumeAbove:.55,decisionTicks:12,maxChannels:2,kickBias:0,injuryBias:.15});
export function compileUnitCombatProfile(value:unknown):UnitCombatProfile{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid unit combat profile');
 const p=value as UnitCombatProfile,kickBias=p.kickBias??0,injuryBias=p.injuryBias??.15;
 if(!Number.isFinite(kickBias)||kickBias<0||kickBias>.6||!Number.isFinite(injuryBias)||injuryBias<0||injuryBias>.6||p.schemaVersion!==1||![p.preferredGap,p.retreatGap,p.restBelow,p.resumeAbove,p.decisionTicks,p.maxChannels].every(Number.isFinite)||
 p.retreatGap<.45||p.preferredGap<p.retreatGap+.1||p.preferredGap>2.5||p.restBelow<.20||p.resumeAbove<=p.restBelow||p.resumeAbove>1||
 !Number.isSafeInteger(p.decisionTicks)||p.decisionTicks<6||p.decisionTicks>120||!Number.isSafeInteger(p.maxChannels)||p.maxChannels<1||p.maxChannels>8)throw Error('Invalid unit combat profile');
 return Object.freeze({schemaVersion:1,preferredGap:p.preferredGap,retreatGap:p.retreatGap,restBelow:p.restBelow,resumeAbove:p.resumeAbove,decisionTicks:p.decisionTicks,maxChannels:p.maxChannels,kickBias,injuryBias});
}
