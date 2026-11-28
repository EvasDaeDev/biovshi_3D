// Original detailed cross generator palette, sRGB hex. The Blender preview
// links a procedural color ramp to Principled Base Color. A manual glTF export
// drops that graph and its constant color; omitted factor defaults to white.
// Only recover known generator materials with neither factor nor texture.
// Never override an explicitly exported color, including white.
export const CROSS_PALETTE=Object.freeze({
 floor:'77736f',floor2:'686866',floor3:'858078',grout:'424545',
 concrete:'77736b',concrete2:'68665f',concrete3:'878175',dark:'3e4140',
 wainscot:'505352',vault:'5e5e5b',vault2:'535451',rib:'807970',
 edge:'a29a8b',spall:'60594d',rust:'815941',rust2:'553b30',
 iron:'40484a',iron2:'303638',iron3:'626867',rubber:'282c2d',
 wood:'6f6050',cloth:'81746b',redcloth:'704b4a',paper:'aaa08e',
 glass:'62757a',warm:'f1d0a1',cold:'c7dfe4',red:'db4138',
 stain:'663b37',shadow:'222728'
});
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
export const colorFactor=hex=>[0,2,4].map(i=>linear(parseInt(hex.slice(i,i+2),16)/255)).concat(1);
export function recoverCrossColors(bytes){
 if(bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||
    bytes.readUInt32LE(8)!==bytes.length||bytes.toString('ascii',16,20)!=='JSON')
  throw new RangeError('Invalid cross GLB header');
 const size=bytes.readUInt32LE(12),end=20+size;
 if(size%4||end>bytes.length)throw new RangeError('Invalid cross GLB JSON chunk');
 const doc=JSON.parse(bytes.toString('utf8',20,end)),restored=[];
 for(const m of doc.materials??[]){
  const match=/^Cross_([a-z0-9]+)_Gradient(?:\.\d+)?$/.exec(m.name??'');
  if(!match||!Object.hasOwn(CROSS_PALETTE,match[1]))continue;
  const pbr=m.pbrMetallicRoughness??{};
  if(Object.hasOwn(pbr,'baseColorFactor')||Object.hasOwn(pbr,'baseColorTexture'))continue;
  m.pbrMetallicRoughness={...pbr,baseColorFactor:colorFactor(CROSS_PALETTE[match[1]])};
  restored.push(m.name);
 }
 if(!restored.length)return {bytes,restored};
 const json=Buffer.from(JSON.stringify(doc),'utf8'),padding=Buffer.alloc((4-json.length%4)%4,0x20);
 const header=Buffer.from(bytes.subarray(0,20)),length=json.length+padding.length;
 header.writeUInt32LE(20+length+bytes.length-end,8);
 header.writeUInt32LE(length,12);
 // Preserve every non-JSON chunk byte-for-byte, including mesh data.
 return {bytes:Buffer.concat([header,json,padding,bytes.subarray(end)]),restored};
}
