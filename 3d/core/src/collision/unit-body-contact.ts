import type {PhysicsSegmentPose} from '../types.js';
import {capsuleContact} from './capsule-contact.js';
import type {CompiledUnitAnatomy} from '../session/unit-anatomy.js';
const point=(v:readonly number[])=>({x:v[0]!,y:v[1]!,z:v[2]!});
export function unitBodyIds(unit:CompiledUnitAnatomy):ReadonlySet<string>{
 const limbs=new Set(unit.limbs.limbs.flatMap(l=>l.chain));
 return new Set(unit.anatomy.segments.filter(p=>!limbs.has(p.id)).map(p=>p.id));
}
/** Narrow-phase body capsule penetration, excluding functional attack/
 * walking chains. An AABB reject avoids testing distant capsule pairs. */
export function unitBodyPenetration(a:readonly PhysicsSegmentPose[],b:readonly PhysicsSegmentPose[],aIds:ReadonlySet<string>,bIds:ReadonlySet<string>):number{
 let max=0;
 for(const p of a){if(!aIds.has(p.id))continue;
  for(const q of b){if(!bIds.has(q.id))continue;
   const r=p.radius+q.radius;
   if([0,1,2].some(i=>Math.min(p.a[i]!,p.b[i]!)-Math.max(q.a[i]!,q.b[i]!)>=r||Math.min(q.a[i]!,q.b[i]!)-Math.max(p.a[i]!,p.b[i]!)>=r))continue;
   const c=capsuleContact({a:point(p.a),b:point(p.b),r:p.radius},{a:point(q.a),b:point(q.b),r:q.radius});
   if(c)max=Math.max(max,c.penetration);
  }
 }
 return max;
}
