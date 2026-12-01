import {BODY_MAP} from './patient-hud.js';

export function resourceFraction(current,maximum){
 return Number.isFinite(current)&&Number.isFinite(maximum)&&maximum>0?Math.max(0,Math.min(1,current/maximum)):0;
}
export function combatPresentation(health,stamina,oil){
 const parts=health?.segments??[];
 return {parts,attached:parts.filter(p=>p.attached).length,total:parts.length,
  damaged:parts.some(p=>!p.attached||p.hp<p.maxHp)||Boolean(oil?.wounds?.length),
  endurance:Math.ceil(Math.max(0,health?.endurance??0)),maxEndurance:Math.ceil(Math.max(0,health?.maxEndurance??0)),
  enduranceCritical:!!health&&resourceFraction(health.endurance,health.maxEndurance)<.11,
  staminaFraction:resourceFraction(stamina?.current,stamina?.maximum),
  staminaFill:resourceFraction(stamina?.current,stamina?.base),
  staminaCapacity:resourceFraction(stamina?.maximum,stamina?.base),
  critical:!!stamina&&resourceFraction(stamina.current,stamina.maximum)<.11};
}
export function bodyPartState(p){
 if(!p?.attached)return 'missing';
 if(p.hp<=0)return 'critical';
 const r=resourceFraction(p.hp,p.maxHp);
 return r>=1?'healthy':r<=.35?'critical':'damaged';
}
const SVG='http://www.w3.org/2000/svg';
const text=(el,v)=>{v=String(v);if(el.textContent!==v)el.textContent=v;};
const attr=(el,k,v)=>{v=String(v);if(el.getAttribute(k)!==v)el.setAttribute(k,v);};
const width=(el,v)=>{const s=(v*100).toFixed(2)+'%';if(el.style.width!==s)el.style.width=s;};
export class CombatHud{
 constructor(doc){
  this.doc=doc;this.active=false;this.last=null;this.nodes=new Map();this.moved=[];
  const root=doc.createElement('section');root.id='combat-hud';root.hidden=true;
  root.setAttribute('aria-label','Боевой интерфейс');
  root.innerHTML='<div class="combat-camera"><span data-camera>CAM 01</span> / <b>LIVE</b><i></i><span data-identity></span></div><div class="combat-top"><output data-time></output><i></i><span data-settings-slot></span></div><div class="combat-body"><svg role="img" aria-label="Состояние сегментов тела"></svg><div class="combat-body-info"><output data-body-count aria-label="Сохранившиеся сегменты"></output><strong data-damage hidden>ПОВРЕЖДЕНИЕ</strong></div></div><div class="combat-endurance"><output data-endurance aria-label="Выносливость"></output></div>';
  doc.body.append(root);this.root=root;this.figure=root.querySelector('svg');
  this.camera=root.querySelector('[data-camera]');this.identity=root.querySelector('[data-identity]');this.time=root.querySelector('[data-time]');
  this.count=root.querySelector('[data-body-count]');this.damage=root.querySelector('[data-damage]');this.endurance=root.querySelector('[data-endurance]');
  this.trigger=doc.getElementById('audio-settings-open');this.triggerHome=doc.createComment('settings trigger');this.trigger.before(this.triggerHome);
  this.slot=root.querySelector('[data-settings-slot]');
  this.stamina=doc.getElementById('player-stamina');this.fill=doc.getElementById('player-stamina-fill');this.capacity=doc.getElementById('player-stamina-capacity');
 }
 setActive(active){
  if(this.active===active)return;
  this.active=active;this.root.hidden=!active;this.last=null;
  if(active){this.doc.body.dataset.combatHud='true';this.slot.append(this.trigger);text(this.trigger,'ESC / НАСТРОЙКИ');}
  else{delete this.doc.body.dataset.combatHud;this.triggerHome.after(this.trigger);text(this.trigger,'Настройки');delete this.stamina.dataset.critical;}
 }
 openSettings(){
  if(!this.active)return;
  const dialog=this.doc.getElementById('audio-settings');
  const controls=this.doc.createElement('div');controls.id='combat-settings-controls';
  dialog.querySelector('#audio-settings-close').before(controls);this.settingsControls=controls;
  for(const node of [this.doc.getElementById('control-patient').closest('p'),this.doc.getElementById('camera-mode').closest('p'),this.doc.getElementById('match-exit'),this.doc.getElementById('match-main-menu'),this.doc.getElementById('audio-unlock')]){
   if(!node)continue;
   const home=this.doc.createComment('combat settings home');node.before(home);controls.append(node);this.moved.push([node,home]);
  }
 }
 closeSettings(){
  for(const [node,home] of this.moved){home.after(node);home.remove();}
  this.moved=[];this.settingsControls?.remove();this.settingsControls=null;
 }
 rebuild(parts){
  this.figure.replaceChildren();this.nodes.clear();
  const ids=new Set(parts.map(p=>p.id)),standard=parts.length===BODY_MAP.length&&BODY_MAP.every(p=>ids.has(p[0]));
  const cols=Math.max(1,Math.ceil(Math.sqrt(parts.length/1.7)));
  const map=standard?BODY_MAP:parts.map((p,i)=>[p.id,p.id,(i%cols)*15+2,Math.floor(i/cols)*15+2,12,12]);
  attr(this.figure,'viewBox',standard?'0 0 80 139':'0 0 '+(cols*15+4)+' '+(Math.ceil(parts.length/cols)*15+4));
  for(const [id,label,x,y,w,h] of map){
   const rect=this.doc.createElementNS(SVG,'rect'),title=this.doc.createElementNS(SVG,'title');
   for(const [k,v] of Object.entries({x,y,width:w,height:h,'data-segment':id}))attr(rect,k,v);
   rect.append(title);this.figure.append(rect);this.nodes.set(id,{rect,title,label});
  }
 }
 draw(snapshot,index,identity,mode,time){
  if(!this.active)return;
  text(this.camera,mode==='third-person'?'CAM 02':'CAM 01');text(this.identity,identity?.label??'');text(this.time,time);
  if(this.last===snapshot&&this.lastIndex===index)return;
  this.last=snapshot;this.lastIndex=index;
  const p=combatPresentation(snapshot.health?.[index],snapshot.stamina?.[index],snapshot.oil?.[index]);
  if(p.parts.length!==this.nodes.size||p.parts.some(part=>!this.nodes.has(part.id)))this.rebuild(p.parts);
  for(const part of p.parts){
   const n=this.nodes.get(part.id);attr(n.rect,'data-state',bodyPartState(part));text(n.title,n.label+': '+Math.ceil(part.hp)+' / '+Math.ceil(part.maxHp));
  }
  text(this.count,p.attached+' / '+p.total);this.damage.hidden=!p.damaged;text(this.endurance,p.endurance+' / '+p.maxEndurance);attr(this.endurance.parentElement,'data-critical',p.enduranceCritical);
  attr(this.stamina,'data-critical',p.critical);width(this.fill,p.staminaFill);width(this.capacity,p.staminaCapacity);
  attr(this.stamina,'aria-valuenow',Math.round(p.staminaFraction*100));
 }
}
