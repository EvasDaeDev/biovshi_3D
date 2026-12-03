// Change only the requested field. Preserve every unrelated asymmetry.
export function editDimension(doc,id,field,value,peer=null){
 const next=structuredClone(doc);
 for(const key of [id,...(peer?[peer]:[])]){
  const part=next.segments.find(p=>p.id===key);if(!part)throw Error('Неизвестный сегмент');
  if(field==='hp'){next.damage.hp={...next.damage.hp,[key]:value};continue;}
  if(field==='radius'||field==='nominalLength'){part[field]=value;continue;}
  if(field==='visualRadius'||field==='visualLength'){
   const old=next.visualDimensions?.[key]??{radius:part.radius,length:part.nominalLength};
   next.visualDimensions={...next.visualDimensions,[key]:{...old,[field==='visualRadius'?'radius':'length']:value}};
   continue;
  }
  throw Error('Неизвестный параметр');
 }
 return next;
}
