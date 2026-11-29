/** Presentation metadata only. Adapted from v1 game/patients.js,
 * boss/names.js and utils/colors.js. Never changes combat traits or anatomy. */
export const UNIT_MODELS={
 "basic": "patient-basic.glb",
 "fast": "patient-fast.glb",
 "strong": "patient-strong.glb",
 "agile": "patient-agile.glb",
 "elite": "patient-elite.glb",
 "boss-brute": "boss-brute.glb",
 "boss-long": "boss-long.glb",
 "boss-legs": "boss-legs.glb",
 "boss-arms": "boss-arms.glb",
 "boss-long_legs": "boss-long_legs.glb",
 "boss-long_arms": "boss-long_arms.glb"
} as const;
export type UnitType=keyof typeof UNIT_MODELS;
export const isUnitType=(value:unknown):value is UnitType=>typeof value==='string'&&Object.hasOwn(UNIT_MODELS,value);
export const isBossUnit=(value:unknown):boolean=>isUnitType(value)&&value.startsWith('boss-');
export const BOSS_NAMES=['Потрошитель','Костолом','Гниломорд','Мясоруб','Хряп','Кадавр','Шрамыч','Костогрыз','Недодел','Живодёр','Трупоед','Перешив'] as const;
const PATIENT_COLORS=['#65eeff','#ffb36b','#ff397b','#b961ff'] as const;
export const BOSS_LABEL_COLOR='#ff3636';
export function patientLetter(id:number):string{
 if(!Number.isSafeInteger(id)||id<0)return '—';
 let label='';
 for(let n=id+1;n>0;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;
 return label;
}
export function bossName(floor:number):string{
 const ordinal=Number.isSafeInteger(floor)&&floor>0?Math.max(1,Math.floor(floor/5)):1;
 const index=ordinal-1,repeat=Math.floor(index/BOSS_NAMES.length)+1;
 return BOSS_NAMES[index%BOSS_NAMES.length]!+(repeat>1?' '+repeat:'');
}
export interface UnitVisualDefinition {
 readonly id:number;
 readonly unitType?:UnitType;
 readonly displayName?:string;
}
export interface UnitIdentity {
 readonly unitType:UnitType|null;
 readonly label:string;
 readonly color:string;
 readonly boss:boolean;
}
export function unitIdentity(fighter:UnitVisualDefinition):UnitIdentity{
 const unitType=isUnitType(fighter.unitType)?fighter.unitType:null;
 const boss=isBossUnit(unitType);
 const name=typeof fighter.displayName==='string'?fighter.displayName.trim().slice(0,80):'';
 return {unitType,boss,label:name||(boss?'Босс':patientLetter(fighter.id)),
  color:boss?BOSS_LABEL_COLOR:PATIENT_COLORS[fighter.id%4]??PATIENT_COLORS[0]};
}
