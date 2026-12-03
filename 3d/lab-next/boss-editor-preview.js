import {bossBaseAnatomy,compileBossVariant} from '../core/dist/session/boss-variant.js';
import {compileSpineExtension,extendSpinePose} from '../core/dist/session/spine-extension.js';
import {compileAdditionalArmMounts,mountAdditionalArms} from '../core/dist/rig/additional-arm-mounts.js';
import {compileMultiSupport,mountMultiLegs} from '../core/dist/rig/multi-support.js';
const directory=new URL('./units/',import.meta.url);
const json=async path=>{const response=await fetch(new URL(path,directory));if(!response.ok)throw Error('Анатомия: HTTP '+response.status);return response.json();};
export async function loadEditorBoss(type,read=json){
 if(!type)return null;
 const entry=(await read('catalog.json')).units[type];if(!entry)throw Error('Не найдена анатомия '+type);
 const spec=entry.p4Extension?await read(entry.p4Extension):undefined,unit=compileBossVariant(type,spec);
 const spine=spec?compileSpineExtension(bossBaseAnatomy(),spec):null;
 const arms=spec?.limbs?.some(l=>l.role==='arm')?compileAdditionalArmMounts(unit):null;
 const legs=spec?.limbs?.some(l=>l.role==='leg')?compileMultiSupport(unit):null;
 const active=unit.anatomy.segments.map(p=>p.id);
 return {unit,expand(source){let parts=spine?extendSpinePose(source,spine,1):source;if(arms)parts=mountAdditionalArms(parts,arms,0);if(legs)parts=mountMultiLegs(parts,legs,active,0);return parts;}};
}
