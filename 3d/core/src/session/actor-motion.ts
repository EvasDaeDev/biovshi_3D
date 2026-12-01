import {compileAuthoredMotion,type AuthoredMotion} from '../rig/authored-motion.js';
import {readPoseDocument,type PoseDocument} from '../rig/pose-editor.js';
import type {FighterDefinition} from '../types.js';
/** Compile once per round/resource. Native P4 pose units are independent
 * of the actor's world scale. Keep authored/legacy mode uniform in U1b. */
export function actorMotionResolver(defaultScale:number,source:PoseDocument|undefined){
 const defaultMotion=source?compileAuthoredMotion(source):undefined,authoredStalk=!!defaultMotion?.stalk;
 const cache=new Map<PoseDocument,AuthoredMotion>();if(source&&defaultMotion)cache.set(source,defaultMotion);
 const resolve=(fighter:FighterDefinition)=>{
  const scale=fighter.patientScale??defaultScale;
  if(!Number.isFinite(scale)||scale<=0||fighter.patientScale!==undefined&&scale!==defaultScale&&(scale<.6||scale>1)&&!(fighter.bossTactics===true&&Math.abs(scale-defaultScale*1.5)<1e-9))throw new RangeError('Unsupported actor scale');
  let authored=defaultMotion;
  if(fighter.patientPoses!==undefined){
   authored=cache.get(fighter.patientPoses);
   if(!authored){
    const poses=readPoseDocument(fighter.patientPoses);
    if(Object.values(poses.slots).some(parts=>parts.some(p=>!p.enabled)))throw Error('Incomplete actor pose');
    authored=compileAuthoredMotion(poses);
    if(!!authored.stalk!==authoredStalk)throw Error('Incompatible actor motion mode');
    cache.set(fighter.patientPoses,authored);
   }
  }
  // Do not mutate the cached authored motion shared by ordinary patients.
  return {scale,authored:fighter.bossTactics===true&&authored?{...authored,bossForwardLean:true}:authored};
 };
 return Object.assign(resolve,{authoredStalk});
}
