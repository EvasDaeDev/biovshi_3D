import {readPoseDocument} from '../core/dist/rig/pose-editor.js';
import {compileExtensionPose} from '../core/dist/rig/extension-pose.js';
export const POSE_DRAFT_KEY='eccepry:pose-editor:v1';
export const BOSS_POSE_TYPES=Object.freeze(['boss-brute','boss-long','boss-arms','boss-legs','boss-long_arms','boss-long_legs']);
export function poseDraftKey(type){
 if(!type)return POSE_DRAFT_KEY;
 if(!BOSS_POSE_TYPES.includes(type))throw Error('Неизвестный тип существа');
 return POSE_DRAFT_KEY+':'+type;
}
export function extensionPoseDraftKey(type){return poseDraftKey(type)+':extension';}
export function readPoseDraft(storage,type){
 const saved=storage.getItem(poseDraftKey(type));
 return saved===null?null:readPoseDocument(JSON.parse(saved));
}
export function roundPatientPoses(defaults,storage){
 try{
  const draft=readPoseDraft(storage);
  if(draft)return {...defaults,slots:{...defaults.slots,...draft.slots}};
 }catch{
  // A blocked or invalid local draft must leave the released round playable.
 }
 return defaults;
}
/** Boss drafts cannot mutate shared patient poses or another boss type.
 * A missing draft preserves the previous inherited-patient behavior. */
export function bossPoseOverrides(defaults,storage,type,unit){
 const result={};
 try{
  const draft=readPoseDraft(storage,type);
  if(draft&&Object.values(draft.slots).every(parts=>parts.every(p=>p.enabled))){
   result.patientPoses={...defaults,slots:{...defaults.slots,...draft.slots}};
  }
 }catch{}
 if(unit)try{
  const raw=storage.getItem(extensionPoseDraftKey(type));
  if(raw!==null)result.extensionPoses=compileExtensionPose(JSON.parse(raw),type,unit).document;
 }catch{}
 return result;
}
