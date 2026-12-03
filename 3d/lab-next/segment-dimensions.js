// Change only the requested field. Preserve every unrelated asymmetry.
export function editDimension(doc,id,field,value,peer=null){
 const next=structuredClone(doc);
 for(const key of [id,...(peer?[peer]:[])]){
  const part=next.segments.find(p=>p.id===key);if(!part)throw Error('Неизвестный сегмент');
  if(field==='hp'){next.damage.hp={...next.damage.hp,[key]:value};continue;}
  if(field==='radius'){part.radius=value;continue;}
  if(field==='colliderRadius'||field==='colliderLength'){
   part.collider={...(part.collider??{radius:part.radius,length:part.nominalLength}),[field==='colliderRadius'?'radius':'length']:value};continue;
  }
  if(field==='nominalLength'){
   if(value===part.nominalLength)continue;
   // Capture the previous independent sizes before changing the skeleton.
   part.collider??={radius:part.radius,length:part.nominalLength};
   next.visualDimensions??={};next.visualDimensions[key]??={radius:part.radius,length:part.nominalLength};
   // A zero-axis segment can only have a spherical collider. Reject an
   // ambiguous conversion instead of silently resizing a physical shape.
   if(value===0&&part.collider.length!==0)throw Error('Сначала обнулите длину оси коллайдера.');
   part.nominalLength=value;continue;
  }
  if(field==='visualRadius'||field==='visualLength'){
   const old=next.visualDimensions?.[key]??{radius:part.radius,length:part.nominalLength};
   next.visualDimensions={...next.visualDimensions,[key]:{...old,[field==='visualRadius'?'radius':'length']:value}};
   continue;
  }
  throw Error('Неизвестный параметр');
 }
 return next;
}
