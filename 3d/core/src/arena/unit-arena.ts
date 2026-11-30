import type {Vec3,PhysicsSegmentPose} from '../types.js';
import type {NativeLocation,NativePoint} from './location-adapter.js';
import {PolygonNavigation} from './polygon-navigation.js';
import {physicalCapsule} from '../rig/shared-anatomy.js';
const xz=(v:Vec3):NativePoint=>({x:v[0],z:v[2]});
const mid=(p:PhysicsSegmentPose):Vec3=>[(p.a[0]+p.b[0])/2,(p.a[1]+p.b[1])/2,(p.a[2]+p.b[2])/2];
const distance=(a:NativePoint,b:NativePoint)=>Math.hypot(a.x-b.x,a.z-b.z);
/** Conservative flat-floor constraint using the same convex polygons as P4.
 * Every walking capsule is checked, not just its root. No terrain solver. */
export class UnitArena {
 readonly navigation:PolygonNavigation;
 constructor(readonly location:NativeLocation){
  if(location.terrain||location.boundary.length<3||location.spawnSlots.some(p=>Math.abs(p[1])>1e-6))throw Error('Mixed runtime requires a flat native arena');
  this.navigation=new PolygonNavigation(location);
 }
 allowsPose(pose:readonly PhysicsSegmentPose[]):boolean{
  return pose.every(raw=>{const p=physicalCapsule(raw);return this.navigation.clear(xz(p.a),xz(p.b),p.radius);});
 }
 allowsStep(before:readonly PhysicsSegmentPose[],after:readonly PhysicsSegmentPose[]):boolean{
  const old=new Map(before.map(p=>[p.id,physicalCapsule(p)]));
  return this.allowsPose(after)&&after.every(raw=>{
   const p=physicalCapsule(raw),previous=old.get(p.id);if(!previous)return false;
   return this.navigation.clear(xz(previous.a),xz(p.a),p.radius)&&this.navigation.clear(xz(previous.b),xz(p.b),p.radius)&&this.navigation.clear(xz(mid(previous)),xz(mid(p)),p.radius);
  });
 }
 sight(a:Vec3,b:Vec3):boolean{return this.navigation.sightClear(a,b);}
 waypoint(origin:Vec3,goal:Vec3,pad:number):Vec3{
  const start=xz(origin),end=xz(goal);
  if(this.navigation.clear(start,end,pad))return goal;
  const next=this.navigation.plan(start,end,pad).find(p=>distance(p,start)>.025);
  return next?[next.x,goal[1],next.z]:origin;
 }
}
