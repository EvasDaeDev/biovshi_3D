import {UnitDuelState} from '../core/dist/session/unit-duel-state.js';
import {UnitDetachedWorld} from './unit-detached.js';
import {UnitRagdollWorld} from './unit-ragdoll.js';
import {readStoredFloor} from './floor-storage.js';
import {captureUnitFloor} from './unit-floor.js';
/** A single physics clock owns all ragdolls and all cut branches. */
export class UnitDuelWorld{
 constructor(R,config,options={}){
  this.R=R;this.config=new Map(config.map(c=>[c.id,c.unit]));
  this.floorArenaId=options.location?.id??null;
  this.previousFloor=options.previousFloor==null?null:readStoredFloor(options.previousFloor,this.floorArenaId??'lab');
  this.detached=new UnitDetachedWorld(R,{...options,previousFloor:this.previousFloor});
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
 /** Import/export uses the existing P4 format; caller still owns the
  * real match-result gate, texture bake and transactional persistence. */
 archivedFloor(){return this.previousFloor?readStoredFloor(this.previousFloor,this.floorArenaId??'lab'):null;}
 isFloorSettled(){return !!this.detached.world&&!this.detached.active&&[...this.falls.values()].every(r=>!!r.settled);}
 exportSettledFloor(){
  if(!this.floorArenaId)throw Error('Native arena required for floor archive');
  if(!this.isFloorSettled())throw Error('Cannot archive an arena while physics bodies are falling');
  const branches=this.detached.snapshot().map(b=>({...b,fighterId:this.branchOwners.get(b.id)}));
  const bodies=[...this.falls].map(([fighterId,rag])=>({...rag.snapshot(),fighterId}));
  return captureUnitFloor(this.floorArenaId,this.previousFloor,this.detached.moundSnapshot(),branches,bodies,this.config,this.core.floorOilMarks(),this.detached.baseHeight);
 }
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
 dispose(){for(const rag of this.falls.values())rag.dispose();this.falls.clear();this.detached.dispose();this.previousFloor=null;}
}
