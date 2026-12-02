import {compileSpineExtension} from './spine-extension.js';
import type {FighterDefinition} from '../types.js';
import {standardUnit} from './standard-unit.js';
import type {UnitAnatomyDocument} from './unit-anatomy.js';
/** First corrected boss uses the unchanged P4 skeleton and visual mesh. */
export function scaledBossFighter(fighter:FighterDefinition,patientScale:number):FighterDefinition{
 if(!Number.isFinite(patientScale)||patientScale<=0)throw new RangeError('Invalid patient scale');
 const base=standardUnit('basic').document;
 const unitAnatomy:UnitAnatomyDocument={...base,id:'boss-brute-base',model:'boss-brute.glb',damage:{...base.damage,defaultHP:4,hp:Object.fromEntries(base.segments.map(p=>[p.id,p.id==='head'?9:p.id==='chest'?6:4])),traumaThreshold:55}};
 return {...fighter,profile:{...(fighter.profile??{movement:3,turning:3,temperament:'balanced' as const}),critical:3},unitType:'boss-brute',displayName:'Громила',patientScale:patientScale*1.5,unitAnatomy,bossTactics:true};
}

export function longBossFighter(fighter:FighterDefinition,patientScale:number,spec:import('./spine-extension.js').SpineExtensionSpec):FighterDefinition{
 const boss=scaledBossFighter(fighter,patientScale),extension=compileSpineExtension(boss.unitAnatomy!,spec);
 return {...boss,unitType:'boss-long',displayName:'Длиннотелый',spineExtension:spec,segmentIds:[...boss.segmentIds,...extension.segmentIds]};
}
