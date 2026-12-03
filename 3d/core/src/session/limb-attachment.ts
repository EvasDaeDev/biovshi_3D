import type {UnitAnatomyDocument} from './unit-anatomy.js';

/** Move a whole functional chain by its root. Both graphs and the limb
 * capability anchor must agree. Update explicit sever rules while retaining
 * the stump ordering, including unusual lower-body separation policies. */
export function relocateLimbAnchor(document:UnitAnatomyDocument,limbId:string,anchor:string):UnitAnatomyDocument{
 const limb=document.limbs.find(l=>l.id===limbId);
 if(!limb||!document.segments.some(p=>p.id===anchor)||limb.chain.includes(anchor))throw Error('Invalid limb anchor');
 if(limb.anchor===anchor)return document;
 const root=limb.chain[0]!,branch=new Set(limb.chain);
 const severOverrides=Object.fromEntries(Object.entries(document.damage.severOverrides??{}).map(([id,cut])=>{
  if(branch.has(id)||(!cut.includes(limb.anchor)&&!cut.includes(anchor)))return [id,cut];
  const next=cut.filter(p=>!branch.has(p));
  return [id,cut.includes(anchor)?[...next,...limb.chain]:next];
 }));
 const socket=document.leaks[root],leaks=socket?.parent===limb.anchor?{...document.leaks,[root]:{...socket,parent:anchor}}:document.leaks;
 return {...document,
  segments:document.segments.map(p=>p.id===root?{...p,parent:anchor}:p),
  transforms:document.transforms.map(p=>p.id===root?{...p,parent:anchor}:p),
  limbs:document.limbs.map(l=>l.id===limbId?{...l,anchor}:l),
  damage:{...document.damage,severOverrides},leaks};
}
