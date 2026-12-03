// World-space attachment edits are converted to the real parent FK basis.
// All descendants follow the transform graph when the draft is compiled.
export function movedAttachment(document,frames,id,delta,opposite=null){
 const next=structuredClone(document);
 const move=(segment,d)=>{
  const link=next.transforms.find(l=>l.id===segment),frame=frames.get(link?.parent);
  if(!frame)return;
  const old=link.offset??[0,0,0];
  link.offset=[frame.x,frame.y,frame.z].map((axis,i)=>old[i]+axis.reduce((sum,v,j)=>sum+v*d[j],0));
 };
 move(id,delta);if(opposite)move(opposite,[-delta[0],delta[1],delta[2]]);
 return next;
}
