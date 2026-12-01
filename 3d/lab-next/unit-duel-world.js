import {UnitDuelState} from '../core/dist/session/unit-duel-state.js';
import {UnitDetachedWorld} from './unit-detached.js';
import {UnitRagdollWorld} from './unit-ragdoll.js';
/** A single physics clock owns all ragdolls and all cut branches. */
export class UnitDuelWorld{
 constructor(R,config,options={}){
  this.R=R;this.config=new Map(config.map(c=>[c.id,c.unit]));
  this.detached=new UnitDetachedWorld(R,options);
  try{this.core=new UnitDuelState(config,options.location?{...options,ground:(x,z)=>this.detached.groundHeight(x,z)}:options);}catch(e){this.detached.dispose();throw e;}this.falls=new Map();this.branchOwners=new Map();this.contacts=0;this.hits=0;this.last=null;
 }
 accept(events){
  for(const e of events){
   if(e.type==='contact'){this.contacts++;this.last=e;}
   if(e.type==='damage'){
    if(e.attackerId!==null)this.hits++;
    if(e.hit.detached.length){const id=this.detached.add(e.hit.detached,e.hit.detachedMotion);this.branchOwners.set(id,e.fighterId);}
   }
   if(e.type==='fall'&&!this.falls.has(e.fighterId)&&e.handoff.pose.length){
    const slot=[...this.config.keys()].sort((a,b)=>a-b).indexOf(e.fighterId);
    this.falls.set(e.fighterId,new UnitRagdollWorld(this.R,this.config.get(e.fighterId),e.handoff,this.detached,slot));
   }
  }
  return events;
 }
 diagnosticDamage(id,segment,amount){return this.accept(this.core.diagnosticDamage(id,segment,amount));}
 autoAttack(id){return this.core.autoAttack(id);}
 start(id,request){return this.core.start(id,request);}
 aimAttack(id,aim){return this.core.aimAttack(id,aim);}
 matchResult(){return this.core.matchResult();}
 step(ticks=1,auto=false,mobile=false,maneuver=false,manualMoves=new Map()){
  if(!Number.isSafeInteger(ticks)||ticks<1||ticks>3600)throw Error('Invalid duel tick count');
  for(let i=0;i<ticks;i++){
   if(auto)this.core.autoDecide(mobile&&maneuver);
   this.accept(this.core.step(mobile,maneuver,manualMoves));
   for(const rag of this.falls.values())rag.prepareStep();
   if(this.detached.active||[...this.falls.values()].some(r=>!r.settled)){
    this.detached.step(1);
    for(const rag of this.falls.values())rag.finishStep();
   }
  }
 }
 snapshot(){
  const s=this.core.snapshot();
  return {...s,mounds:this.detached.moundSnapshot(),staticArenaColliders:this.detached.staticArenaColliders,actors:s.actors.map(a=>({...a,physical:this.falls.get(a.id)?.snapshot()??null})),branches:this.detached.snapshot().map(b=>({...b,fighterId:this.branchOwners.get(b.id)})),contacts:this.contacts,hits:this.hits,last:this.last};
 }
 dispose(){for(const rag of this.falls.values())rag.dispose();this.falls.clear();this.detached.dispose();}
}
