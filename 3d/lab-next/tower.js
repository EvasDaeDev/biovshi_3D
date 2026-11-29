import {loadArenaCatalog} from './arena-options.js';
import {towerFloorLabel,isBossFloor} from '../core/dist/session/tower.js';
import {bossName} from '../core/dist/session/unit-visual.js';
import {chooseTowerOffer,beginTowerAttempt,launchTowerAttempt,abandonTowerAttempt,restartTowerRun} from '../core/dist/session/tower-run.js';
import {loadTower,saveTower,randomTowerSeed,TOWER_KEY} from './tower-storage.js';
const $=id=>document.getElementById(id);
const names={basic:'Обычный',fast:'Быстрый',strong:'Силовой',agile:'Маневренный',elite:'Элитный',boss:'Босс'};
const styles={trial:'Отбор',crowd:'Переполнение',mixed:'Смешанный'};
const catalog=await loadArenaCatalog();
let run;
function error(e){$('tower-status').textContent=e.message;$('tower-start').disabled=true;}
function render(){
 const p=run.progress;
 $('tower-floor').textContent='Этаж '+towerFloorLabel(p.level);
 $('tower-record').textContent='Рекорд: '+p.record+' · Поколение пола: '+p.floorHistoryGeneration;
 $('tower-stats').textContent='Скорость '+p.stats[0]+' · Крит '+p.stats[1]+' · Маневренность '+p.stats[2];
 const field=$('tower-offers');field.replaceChildren();
 const legend=document.createElement('legend');legend.textContent='Выбор боя';field.append(legend);
 run.plan.options.forEach((offer,i)=>{
  const label=document.createElement('label'),radio=document.createElement('input'),text=document.createElement('span');
  label.className='tower-offer';radio.type='radio';radio.name='offer';radio.value=String(i);radio.checked=i===run.selected;
  const title=offer.kind==='boss'?'Босс · '+bossName(p.level):offer.kind==='standard'?'Обычный':'Опасный · '+styles[offer.style];
  text.textContent=title+' — '+catalog[offer.arenaId].name+' · '+offer.profiles.map(x=>names[x]).join(', ');
  label.append(radio,text);field.append(label);
  radio.onchange=()=>{try{run=saveTower(chooseTowerOffer(loadTower(catalog),i));render();}catch(e){error(e);}};
 });
 const blocked=isBossFloor(p.level)||p.level>30;
 field.disabled=Boolean(run.attempt)||blocked;
 $('tower-start').disabled=blocked;
 $('tower-start').textContent=run.attempt?'Возобновить попытку':'Начать бой';
 $('tower-abandon').hidden=!run.attempt;$('tower-reset').disabled=false;
 $('tower-status').textContent=blocked?'Этот этаж ожидает реализации нативной механики босса/фракций. Прогресс сохранён.':run.attempt?'Попытка сохранена. Возобновление начинает бой заново с тем же seed.':'Выберите бой. Победа приносит одно очко характеристик.';
}
try{run=saveTower(loadTower(catalog));render();}catch(e){error(e);}
$('tower-form').onsubmit=event=>{
 event.preventDefault();
 try{
  run=loadTower(catalog);
  if(!run.attempt)run=saveTower(beginTowerAttempt(run,randomTowerSeed()));
  const token=run.attempt.token,launch=launchTowerAttempt(run,token);
  const target=new URL('./rig.html',location.href);
  target.search=new URLSearchParams({play:'1',tower:String(token),scenario:'location-'+launch.arenaId,patients:String(launch.participants),player:'0',seed:String(launch.seed),session:launch.sessionId});
  location.assign(target);
 }catch(e){error(e);}
};
$('tower-abandon').onclick=()=>{try{run=saveTower(abandonTowerAttempt(loadTower(catalog)));render();}catch(e){error(e);}};
$('tower-reset').onclick=()=>{if(!confirm('Сбросить текущий этаж и начать новое поколение пола? Рекорд сохранится.'))return;try{run=saveTower(restartTowerRun(loadTower(catalog),catalog,randomTowerSeed()));render();}catch(e){error(e);}};
addEventListener('storage',e=>{if(e.key===TOWER_KEY||e.key===null)try{run=loadTower(catalog);render();}catch(e){error(e);}});
