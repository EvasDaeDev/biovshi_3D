import {angularLimitError} from '../core/dist/rig/ragdoll-angular-limits.js';
/** Bounded velocity correction outside configured XYZ limits. Spherical
 * joints retain anchor authority. No rotation teleport or neutral motor.
 * This is a soft angular stop, not a native hard Rapier constraint. */
export function correctRagdollAngularLimits(rag){
 for(const j of rag.joints){
  if(!j.angularLimit)continue;
  const a=j.a.rb,b=j.b.rb,error=angularLimitError(j.angularLimit,a.rotation(),b.rotation()),n=Math.hypot(...error);
  if(n<1e-5)continue;
  const u=error.map(v=>v/n),av=a.angvel(),bv=b.angvel();
  const relative=(bv.x-av.x)*u[0]+(bv.y-av.y)*u[1]+(bv.z-av.z)*u[2];
  const delta=Math.max(0,Math.min(.45,Math.min(4,n*14)-relative));
  if(!delta)continue;
  const ma=a.isFixed()?Infinity:a.mass(),mb=b.isFixed()?Infinity:b.mass();
  if(!Number.isFinite(ma)&&!Number.isFinite(mb))continue;
  const shareA=!Number.isFinite(ma)?0:!Number.isFinite(mb)?1:mb/(ma+mb),shareB=1-shareA;
  if(shareA>0)a.setAngvel({x:av.x-u[0]*delta*shareA,y:av.y-u[1]*delta*shareA,z:av.z-u[2]*delta*shareA},true);
  if(shareB>0)b.setAngvel({x:bv.x+u[0]*delta*shareB,y:bv.y+u[1]*delta*shareB,z:bv.z+u[2]*delta*shareB},true);
 }
}
