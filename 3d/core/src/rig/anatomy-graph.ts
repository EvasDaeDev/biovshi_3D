/** Validated severing topology, independent of geometry, pose and limb names.
 * This is only the first anatomy contract: transform parents and joint
 * constraints are separate concepts and must not be inferred from this graph. */
export interface AnatomySegment {
 readonly id:string;
 readonly parent:string|null;
 readonly radius:number;
 readonly nominalLength:number;
 /** Optional capsule dimensions, centred on the unchanged skeletal axis. */
 readonly collider?:{readonly radius:number;readonly length:number};
 readonly protected:boolean;
}

export class AnatomyGraph {
 readonly segments:readonly AnatomySegment[];
 readonly rootId:string;
 private readonly byId=new Map<string,AnatomySegment>();
 private readonly branches=new Map<string,readonly string[]>();
 constructor(segments:readonly AnatomySegment[]){
  if(!Array.isArray(segments)||segments.length<1)throw Error('Anatomy must contain segments');
  const roots:string[]=[];
  for(const raw of segments){
   if(!raw||typeof raw.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(raw.id)||this.byId.has(raw.id))
    throw Error('Invalid or duplicate anatomy segment ID');
   if(!Number.isFinite(raw.radius)||raw.radius<=0||!Number.isFinite(raw.nominalLength)||raw.nominalLength<0||typeof raw.protected!=='boolean')
    throw Error('Invalid anatomy dimensions or protection: '+raw.id);
   if(raw.parent!==null&&typeof raw.parent!=='string')throw Error('Invalid anatomy parent: '+raw.id);
   const c=raw.collider;
   if(c!==undefined&&(!c||typeof c!=='object'||!Number.isFinite(c.radius)||c.radius<=0||c.radius>1||!Number.isFinite(c.length)||c.length<0||c.length>3||(raw.nominalLength===0&&c.length!==0)))throw Error('Invalid segment collider: '+raw.id);
   const part=Object.freeze({...raw,...(c?{collider:Object.freeze({...c})}:{})});
   this.byId.set(part.id,part);
   if(part.parent===null)roots.push(part.id);
  }
  if(roots.length!==1)throw Error('Anatomy must have exactly one root');
  this.rootId=roots[0]!;
  this.segments=Object.freeze([...this.byId.values()]);
  const children=new Map<string,string[]>();
  for(const part of this.segments){
   if(part.parent===null)continue;
   if(!this.byId.has(part.parent))throw Error('Missing anatomy parent: '+part.id);
   const siblings=children.get(part.parent)??[];
   siblings.push(part.id);children.set(part.parent,siblings);
  }
  // With exactly one root and exactly one parent per non-root node,
  // unreachable nodes imply a cycle. Breadth-first order matches P4.
  const reachable=[this.rootId];
  for(let i=0;i<reachable.length;i++)reachable.push(...(children.get(reachable[i]!)??[]));
  if(reachable.length!==this.segments.length)throw Error('Anatomy contains a cycle or disconnected segments');
  for(const part of this.segments){
   const branch=[part.id];
   for(let i=0;i<branch.length;i++)branch.push(...(children.get(branch[i]!)??[]));
   this.branches.set(part.id,Object.freeze(branch));
  }
 }
 get(id:string):AnatomySegment|undefined{return this.byId.get(id);}
 isProtected(id:string):boolean{return this.byId.get(id)?.protected??false;}
 descendants(id:string):readonly string[]{return this.branches.get(id)??[];}
 severingChain(id:string):readonly string[]{
  const part=this.byId.get(id);
  return !part||part.protected?[]:this.descendants(id);
 }
}
