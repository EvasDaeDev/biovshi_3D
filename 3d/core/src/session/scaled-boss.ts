import {compileSpineExtension} from './spine-extension.js';
import type {FighterDefinition} from '../types.js';
import {bossBaseAnatomy,compileBossVariant,type BossVariantSpec} from './boss-variant.js';
/** First corrected boss uses the unchanged P4 skeleton and visual mesh. */
export function scaledBossFighter(fighter:FighterDefinition,patientScale:number):FighterDefinition{
 if(!Number.isFinite(patientScale)||patientScale<=0)throw new RangeError('Invalid patient scale');
 const unitAnatomy=bossBaseAnatomy();
 return {...fighter,profile:{...(fighter.profile??{movement:3,turning:3,temperament:'balanced' as const}),critical:3},unitType:'boss-brute',displayName:'Громила',patientScale:patientScale*1.5,unitAnatomy,bossTactics:true};
}

export function longBossFighter(fighter:FighterDefinition,patientScale:number,spec:import('./spine-extension.js').SpineExtensionSpec):FighterDefinition{
 const boss=scaledBossFighter(fighter,patientScale),extension=compileSpineExtension(boss.unitAnatomy!,spec);
 return {...boss,unitType:'boss-long',displayName:'Длиннотелый',spineExtension:spec,segmentIds:[...boss.segmentIds,...extension.segmentIds]};
}

/** Four-arm roster entry for the same native P4 match as ordinary patients.
 * Resource admission, attack authority and physical handoff remain in core. */
export function multiArmBossFighter(fighter:FighterDefinition,patientScale:number,type:'boss-arms'|'boss-long_arms',spec:BossVariantSpec):FighterDefinition{
 const boss=scaledBossFighter(fighter,patientScale),unit=compileBossVariant(type,spec);
 if(unit.limbs.limbs.length!==6||unit.limbs.limbs.filter(l=>l.role==='arm').length!==4)throw Error('Expected four-arm boss');
 return {...boss,unitType:type,displayName:type==='boss-arms'?'Многорукий':'Длинный многорукий',spineExtension:spec,segmentIds:unit.anatomy.segments.map(p=>p.id)};
}

/** Internal four-leg locomotion fixture. Not a public roster entry until
 * attack, impaired-support and landing preview parity has been verified. */
export function multiLegBossFighter(fighter:FighterDefinition,patientScale:number,type:'boss-legs'|'boss-long_legs',spec:BossVariantSpec):FighterDefinition{
 const boss=scaledBossFighter(fighter,patientScale),unit=compileBossVariant(type,spec);
 if(unit.limbs.limbs.length!==6||unit.limbs.limbs.filter(l=>l.role==='leg').length!==4)throw Error('Expected four-leg boss');
 return {...boss,unitType:type,displayName:type==='boss-legs'?'Многоногий':'Длинный многоногий',spineExtension:spec,segmentIds:unit.anatomy.segments.map(p=>p.id)};
}
