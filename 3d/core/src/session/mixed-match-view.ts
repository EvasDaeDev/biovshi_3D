import {unitViewDirection} from '../combat/unit-manual-aim.js';
import {angleDelta,UNIT_MANEUVER} from '../combat/unit-maneuver.js';
import type {HeadFrame} from '../rig/head-frame.js';
import type {PhysicsSegmentPose,Vec3} from '../types.js';
import type {UnitWalkDirection} from '../rig/unit-walk.js';
import type {CompiledUnitAnatomy} from './unit-anatomy.js';
import type {UnitDuelActorSnapshot,UnitMoveCommand} from './unit-duel-state.js';
import type {MatchResult} from './quick-match.js';
export interface MixedLook {readonly yaw:number;readonly pitch:number}
export type MixedActor=UnitDuelActorSnapshot&{readonly physical?:{readonly parts:readonly PhysicsSegmentPose[]}|null};
export interface MixedSnapshot {readonly tick:number;readonly actors:readonly MixedActor[]}
const mid=(p:PhysicsSegmentPose):Vec3=>[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2];
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
/** Camera and strike selection use one absolute gaze; the physical body
 * turns by planted steps and never teleports to the mouse direction. */
export function moveMixedLook(look:MixedLook,dx:number,dy:number):MixedLook{
 if(![look.yaw,look.pitch,dx,dy].every(Number.isFinite))throw Error('Invalid mixed look');
 return {yaw:angleDelta(look.yaw+dx*.0025,0),pitch:clamp(look.pitch-dy*.0025,-1.35,1.35)};
}
export function mixedMove(bodyYaw:number,look:MixedLook,forward:UnitWalkDirection,sideways:UnitWalkDirection):UnitMoveCommand{
 const error=angleDelta(look.yaw,bodyYaw),turn=clamp(error,-UNIT_MANEUVER.turnStep,UNIT_MANEUVER.turnStep);
 // Walk relative to the facing direction only after it follows the view.
 // This avoids moving backwards when the camera turns through 180 degrees.
 return {direction:Math.abs(error)>.35?0:forward,sideways:Math.abs(error)>.35?0:sideways,turn:Math.abs(error)<.025?0:turn};
}
export function mixedHeadFrame(parts:readonly PhysicsSegmentPose[],eyeId:string,look:MixedLook):HeadFrame|null{
 const eye=parts.find(p=>p.id===eyeId);if(!eye)return null;
 const forward=unitViewDirection(look.yaw,look.pitch),pitch=Math.asin(forward[1]);
 return {center:mid(eye),radius:eye.radius,forward,up:[-Math.sin(look.yaw)*Math.sin(pitch),Math.cos(pitch),Math.cos(look.yaw)*Math.sin(pitch)]};
}
/** Presentation-only adapter for LabCamera, CombatHud and UnitNameplates.
 * Never rebuild an absent segment or derive health from rendered meshes. */
export function mixedMatchView(s:MixedSnapshot,units:ReadonlyMap<number,CompiledUnitAnatomy>,playerId:number,look:MixedLook,result:MatchResult|null){
 const playerIndex=s.actors.findIndex(a=>a.id===playerId&&a.manual&&!a.fall&&!a.rig.health.cause);
 const rigSegments=s.actors.map(a=>a.physical?.parts??a.rig.segments);
 const roots:number[]=[],headFrames:(HeadFrame|null)[]=[];
 for(const [i,a] of s.actors.entries()){
  const unit=units.get(a.id);if(!unit)throw Error('Missing mixed view anatomy');
  const parts=rigSegments[i]!,root=parts.find(p=>p.id===unit.transforms.rootId)??parts[0];
  const center=root?mid(root):[0,0,0];
  const ground=parts.length?Math.max(0,Math.min(...parts.map(p=>Math.min(p.a[1],p.b[1])-p.radius))):0;
  roots.push(center[0]!,ground,center[2]!,a.yaw);
  headFrames.push(a.fall||a.rig.health.cause?null:mixedHeadFrame(parts,unit.document.eyes,i===playerIndex?look:{yaw:a.yaw,pitch:0}));
 }
 return {tick:s.tick,elapsedSeconds:s.tick/60,fighterIds:s.actors.map(a=>a.id),roots,rigSegments,headFrames,playerIndex,
  lifeStates:s.actors.map(a=>a.fall||a.rig.health.cause?'incapacitated':'active'),health:s.actors.map(a=>a.rig.health),stamina:s.actors.map(a=>a.stamina),oil:s.actors.map(a=>a.rig.oil),fight:{ended:result!==null,winnerId:result?.winnerId??null}};
}

/** A single input edge can survive a committed walking step, not a pause.
 * Fixed-tick expiry; no damage or movement authority in the UI buffer. */
export class MixedAttackBuffer {
 private pendingRole:'arm'|'leg'|null=null;
 private expires=0;
 request(role:'arm'|'leg',tick:number):void{this.pendingRole=role;this.expires=tick+60;}
 pending(tick:number):'arm'|'leg'|null{if(tick>=this.expires)this.clear();return this.pendingRole;}
 take(tick:number,moving:boolean):'arm'|'leg'|null{const role=this.pending(tick);if(moving)return null;this.clear();return role;}
 clear():void{this.pendingRole=null;this.expires=0;}
}
