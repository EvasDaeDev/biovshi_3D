import {groupedBodyTerrain} from '../core/dist/collision/body-terrain.js';
/** Four anatomical groups, using declared roles and not naming patterns.
 * All surviving IDs belong to exactly one group, including custom torso
 * segments. Detached chains can be represented by one cone. */
export function unitBodyMounds(unit,parts,baseHeight){
 const eyes=new Set([unit.document.eyes]),arms=new Set(),legs=new Set();
 const parent=unit.transforms.get(unit.document.eyes)?.parent;
 if(parent&&parent!==unit.transforms.rootId)eyes.add(parent);
 for(const limb of unit.limbs.limbs){
  const set=limb.role==='arm'?arms:legs;
  limb.chain.forEach((id,i)=>set.add(id));
 }
 const groups=[[],[],[],[]];
 for(const p of parts){
  if(eyes.has(p.id))groups[0].push(p);
  else if(legs.has(p.id))groups[3].push(p);
  else if(p.id===unit.transforms.rootId)groups[2].push(p);
  else groups[1].push(p);
 }
 return groupedBodyTerrain(groups,baseHeight);
}
export function unitBranchMounds(parts,baseHeight){return groupedBodyTerrain([parts],baseHeight);}
