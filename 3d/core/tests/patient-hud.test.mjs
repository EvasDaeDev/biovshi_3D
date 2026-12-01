import test from 'node:test';
import assert from 'node:assert/strict';
import {BODY_MAP,segmentPresentation,patientPresentation,PatientHud} from '../../lab-next/patient-hud.js';
import {LAB_SEGMENTS} from '../dist/rig/anatomy.js';
test('HUD covers exactly the native anatomy and uses green-yellow-red-grey health',()=>{
 assert.deepEqual(BODY_MAP.map(v=>v[0]).sort(),LAB_SEGMENTS.map(v=>v.id).sort());
 const part=(hp,attached=true)=>({hp,maxHp:4,attached});
 assert.equal(segmentPresentation(part(4)).fill,'hsl(120 76% 49%)');
 assert.equal(segmentPresentation(part(2)).fill,'hsl(60 76% 49%)');
 assert.equal(segmentPresentation(part(1)).fill,'hsl(30 76% 49%)');
 for(const p of [part(0),part(4,false),undefined])assert.equal(segmentPresentation(p).fill,'#69736f');
 assert.equal(segmentPresentation(part(0)).detail,'разрушен (на месте)');
});
test('HUD uses actual endurance capacity and fixed-clock bleed timer, never post-round countdown',()=>{
 const health={endurance:8,maxEndurance:18,baseEndurance:24,lostSegments:8};
 const p=patientPresentation(health,{wounds:['L.hand'],remainingTicks:601},'active',{ended:false},0);
 assert.equal(p.capacity,.75);assert.equal(p.remaining,1/3);assert.equal(p.critical,true);assert.equal(p.bleeding,'Отказ через 11 с');
 const end=patientPresentation(health,{wounds:['L.hand'],remainingTicks:1},'active',{ended:true,winnerId:0},0);
 assert.equal(end.state,'Победитель');assert.equal(end.critical,false);assert.equal(end.bleeding,'Остановлено');
});

test('HUD reuses round identity names when IDs are reused',()=>{
 const root={ownerDocument:{},children:[]},hud=new PatientHud(root);
 const node=()=>({textContent:'',style:{},dataset:{},getAttribute(){},setAttribute(){}});
 const title=node(),dot=node();
 hud.cards.set(0,{title,dot,card:node(),segments:new Map(),state:node(),value:node(),bar:node(),capacity:node(),remaining:node(),losses:node(),bleeding:node()});
 const snapshot={fighterIds:[0]};
 hud.draw(snapshot,new Map([[0,{label:'A',color:'#65eeff'}]]));assert.equal(title.textContent,'A');
 hud.draw(snapshot,new Map([[0,{label:'Костолом',color:'#ff3636'}]]));assert.equal(title.textContent,'Костолом');
});

test('HUD retains custom anatomy on identity-only updates and replaces it on a real roster change',()=>{
 const node=()=>({children:[],textContent:'',style:{},dataset:{},attributes:new Map(),
  append(child){this.children.push(child);child.parent=this;},
  remove(){this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;},
  getAttribute(k){return this.attributes.get(k);},setAttribute(k,v){this.attributes.set(k,v);}});
 const root=node();root.ownerDocument={createElement:node,createElementNS:node};const hud=new PatientHud(root);
 const standard=BODY_MAP.map(p=>p[0]),boss=['head','neck',...Array.from({length:16},(_,i)=>'boss-segment-'+i)];
 const snapshot=ids=>({fighterIds:[0],lifeStates:['active'],health:[{segments:ids.map(id=>({id,hp:5,maxHp:5,attached:true})),endurance:70,maxEndurance:70,baseEndurance:70,lostSegments:0}]});
 hud.draw(snapshot(standard));const original=hud.cards.get(0);assert.equal(original.segments.size,17);
 hud.draw(snapshot(boss));const custom=hud.cards.get(0);assert.notEqual(custom,original);assert.equal(custom.segments.size,18);assert.equal(root.children.length,1);assert.deepEqual([...custom.segments.keys()],boss);
 assert.equal(custom.segments.get('boss-segment-0').rect.getAttribute('data-state'),'healthy');
 hud.draw({fighterIds:[0]},new Map([[0,{label:'Boss'}]]));assert.equal(hud.cards.get(0),custom);assert.equal(custom.title.textContent,'Boss');assert.equal(custom.segments.get('boss-segment-0').rect.getAttribute('data-state'),'healthy');
 assert.equal(custom.losses.textContent,'Утрачено: 0 / 18');
 const damaged=snapshot(boss);damaged.health[0].segments[2].hp=0;damaged.health[0].segments[2].attached=false;damaged.health[0].lostSegments=1;
 hud.draw(damaged);assert.equal(hud.cards.get(0),custom);assert.equal(custom.segments.get('boss-segment-0').rect.getAttribute('data-state'),'destroyed');assert.equal(custom.losses.textContent,'Утрачено: 1 / 18');
 hud.draw(snapshot(standard));assert.equal(hud.cards.get(0).segments.size,17);assert.equal(root.children.length,1);assert.equal(custom.card.parent,null);
 hud.draw({fighterIds:[]});assert.equal(root.children.length,0);assert.equal(hud.cards.size,0);
});
