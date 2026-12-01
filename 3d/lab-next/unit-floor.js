import {boneFrame} from '../core/dist/rig/bone-frame.js';
import {segmentOrientation} from './compound.js';
import {createFloorHistory} from '../core/dist/arena/floor-history.js';
import {isUnitType} from '../core/dist/session/unit-visual.js';
import {bodyPool} from './body-pool.js';

/** The P4 archive owns the scope, limits and canonical IDs. Only settled
 * geometry belongs here; a living winner is not a floor decoration. */
export function captureUnitFloor(arenaId,previous,mounds,branches,bodies,units,marks,baseHeight){
 if(branches.some(b=>!b.settled)||bodies.some(b=>!b.settled))throw Error('Cannot archive an arena while physics bodies are falling');
 const visuals=[...(previous?.visuals??[])];
 const pools=[];
 for(const body of bodies){const pool=bodyPool(body.parts,body.fighterId,0,baseHeight);if(pool)pools.push(pool);}
 for(const entry of [...branches,...bodies]){
  const unitId=units.get(entry.fighterId)?.document.id;
  if(!unitId)throw Error('Missing archived unit identity');
  for(const p of entry.parts){
   const f=boneFrame(p.a,p.b);
   visuals.push({fighterId:entry.fighterId,segmentId:p.id,settled:true,length:f.length,radius:p.radius,
    position:{x:f.center[0],y:f.center[1],z:f.center[2]},rotation:segmentOrientation(p),unitId,...(isUnitType(unitId)?{unitType:unitId}:{})});
  }
 }
 const floor=createFloorHistory(arenaId,mounds,visuals,[...(previous?.oilMarks??[]),...marks,...pools]);
 return {...floor,...(previous?.oilTexture?{oilTexture:previous.oilTexture}:{})};
}

/** Restore the rigid visual pose from the P4 center/quaternion record. No
 * Rapier object is created; the caller can use the rigid GLB or fallback. */
export function unitFloorPart(v){
 const {x,y,z,w}=v.rotation,n=Math.hypot(x,y,z,w),q=[x/n,y/n,z/n,w/n];
 const [a,b,c,d]=q;
 const up=[2*(a*b-c*d),1-2*(a*a+c*c),2*(b*c+a*d)];
 const forward=[2*(a*c+b*d),2*(b*c-a*d),1-2*(a*a+b*b)];
 const center=[v.position.x,v.position.y,v.position.z];
 return {id:v.segmentId,radius:v.radius,a:center.map((p,i)=>p-up[i]*v.length/2),b:center.map((p,i)=>p+up[i]*v.length/2),orientation:{up,forward}};
}
