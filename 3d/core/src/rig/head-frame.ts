import type {PhysicsSegmentPose,Vec3} from '../types.js';
export interface HeadFrame {readonly center:Vec3;readonly radius:number;readonly up:Vec3;readonly forward:Vec3;readonly cameraCenter?:Vec3;readonly visualUp?:Vec3;readonly visualForward?:Vec3}
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(a:Vec3,f:Vec3):Vec3=>{const n=Math.hypot(...a);return n>1e-8?[a[0]/n,a[1]/n,a[2]/n]:f;};
const project=(a:Vec3,b:Vec3):Vec3=>{const d=dot(a,b);return [a[0]-d*b[0],a[1]-d*b[1],a[2]-d*b[2]];};
/** Presentation frame for a spherical head: perception yaw, final neck tilt.
 * Does not alter horizontal P3 perception or the collision geometry. */
export function headFrame(parts:readonly PhysicsSegmentPose[],gazeYaw:number,pitch?:number):HeadFrame|null{
 const h=parts.find(p=>p.id==='head');if(!h)return null;
 const n=parts.find(p=>p.id==='neck');
 const up:Vec3=n?norm([n.b[0]-n.a[0],n.b[1]-n.a[1],n.b[2]-n.a[2]],[0,1,0]):[0,1,0];
 const heading:Vec3=[Math.sin(gazeYaw),0,-Math.cos(gazeYaw)],right:Vec3=[Math.cos(gazeYaw),0,Math.sin(gazeYaw)];
 const lateral=project(right,up);
 const forward=Math.hypot(...lateral)<1e-5?norm(project(heading,up),[0,0,-1]):norm(cross(up,norm(lateral,right)),heading);
 if(pitch!==undefined){
  const aimed:Vec3=[Math.sin(gazeYaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(gazeYaw)*Math.cos(pitch)];
  const crown=norm(project(up,aimed),[-Math.sin(gazeYaw)*Math.sin(pitch),Math.cos(pitch),Math.cos(gazeYaw)*Math.sin(pitch)]);
  return {center:[(h.a[0]+h.b[0])/2,(h.a[1]+h.b[1])/2,(h.a[2]+h.b[2])/2],radius:h.radius,up:crown,forward:aimed};
 }
 return {center:[(h.a[0]+h.b[0])/2,(h.a[1]+h.b[1])/2,(h.a[2]+h.b[2])/2],radius:h.radius,up,forward};
}
/** A virtual mount removes strike-only translation without altering the
 * actual head center, physical rig or original gaze frame. */
export function withCameraMount(frame:HeadFrame|null,unstruck:readonly PhysicsSegmentPose[]):HeadFrame|null{
 if(!frame)return null;
 const head=unstruck.find(p=>p.id==='head');if(!head)return frame;
 return {...frame,cameraCenter:[(head.a[0]+head.b[0])*.5,(head.a[1]+head.b[1])*.5,(head.a[2]+head.b[2])*.5]};
}
export function headCameraPosition(h:HeadFrame):Vec3{
 return h.cameraCenter??h.center;
}

/** The centre ray and the first-person view share the same head mount. */
export function headAimPoint(frame:HeadFrame,distance:number):Vec3{
 const mount=headCameraPosition(frame);
 return [
  mount[0]+frame.forward[0]*distance,
  mount[1]+frame.forward[1]*distance,
  mount[2]+frame.forward[2]*distance,
 ];
}

/** The authored visible skull orientation is separate from the aim/camera ray. */
export function withAuthoredHeadOrientation(frame:HeadFrame|null,orientation:{up:Vec3;forward:Vec3;weight:number}|null):HeadFrame|null{
 if(!frame||!orientation)return frame;
 const w=Math.max(0,Math.min(1,orientation.weight)),blend=(a:Vec3,b:Vec3):Vec3=>[a[0]+(b[0]-a[0])*w,a[1]+(b[1]-a[1])*w,a[2]+(b[2]-a[2])*w];
 const forward=norm(blend(frame.forward,orientation.forward),frame.forward);
 const up=norm(project(blend(frame.up,orientation.up),forward),frame.up);
 return {...frame,visualUp:up,visualForward:forward};
}

/** Anatomical skull limits relative to the moving torso, not the world
 * horizon. Yaw/pitch/roll in radians, in that order. The gaze ray and
 * camera up remain untouched. A ragdoll instead uses its Rapier frame. */
export const HEAD_ROTATION_LIMITS=Object.freeze({yaw:80*Math.PI/180,pitch:40*Math.PI/180,roll:30*Math.PI/180});
const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:Vec3,k:number):Vec3=>[a[0]*k,a[1]*k,a[2]*k];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const clamp=(v:number,limit:number)=>Math.max(-limit,Math.min(limit,v));
export function withHeadRotationLimits(frame:HeadFrame|null,parts:readonly PhysicsSegmentPose[],bodyYaw:number):HeadFrame|null{
 if(!frame)return null;
 const bodyRight:Vec3=[Math.cos(bodyYaw),0,Math.sin(bodyYaw)];
 const chest=parts.find(p=>p.id==='chest'),spine=parts.filter(p=>p.id.startsWith('abdomen.ext.')).at(-1)??parts.find(p=>p.id==='abdomen');
 const right=chest?norm(sub(chest.b,chest.a),bodyRight):bodyRight;
 const spineUp=spine?sub(spine.b,spine.a):[0,1,0] as Vec3;
 const fallbackUp=norm(project([0,1,0],right),[0,0,1]);
 const up=norm(project(spineUp,right),fallbackUp),forward=norm(cross(up,right),[Math.sin(bodyYaw),0,-Math.cos(bodyYaw)]);
 const desired=norm(frame.visualForward??frame.forward,forward),crown=norm(frame.visualUp??frame.up,up);
 const rawYaw=Math.atan2(dot(desired,right),dot(desired,forward)),rawPitch=Math.asin(clamp(dot(desired,up),1));
 const basis=(yaw:number,pitch:number)=>{
  const heading=add(mul(forward,Math.cos(yaw)),mul(right,Math.sin(yaw)));
  const lateral=add(mul(right,Math.cos(yaw)),mul(forward,-Math.sin(yaw)));
  return {lateral,forward:add(mul(heading,Math.cos(pitch)),mul(up,Math.sin(pitch))),up:add(mul(up,Math.cos(pitch)),mul(heading,-Math.sin(pitch)))};
 };
 const raw=basis(rawYaw,rawPitch);
 const roll=clamp(Math.atan2(dot(crown,raw.lateral),dot(crown,raw.up)),HEAD_ROTATION_LIMITS.roll);
 const limited=basis(clamp(rawYaw,HEAD_ROTATION_LIMITS.yaw),clamp(rawPitch,HEAD_ROTATION_LIMITS.pitch));
 return {...frame,visualForward:limited.forward,visualUp:add(mul(limited.up,Math.cos(roll)),mul(limited.lateral,Math.sin(roll)))};
}
