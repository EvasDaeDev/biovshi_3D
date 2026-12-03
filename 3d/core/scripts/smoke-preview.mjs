import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const site=resolve(dirname(fileURLToPath(import.meta.url)),'../../../_site');
const types={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.webp':'image/webp','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  let path=resolve(site,'.'+pathname);if(pathname.endsWith('/'))path=resolve(path,'index.html');
  if(!path.startsWith(site+sep)){res.writeHead(403).end();return;}
  const bytes=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]??'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end('Not found');}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
const modelCatalog=JSON.parse(await readFile(resolve(site,'3d/lab-next/models/patients/catalog.json'),'utf8'));
const expectedGeometry=modelCatalog.active?'glb':'ellipsoid';
assert.equal(Object.keys(modelCatalog.units).length,11);
for(const file of Object.values(modelCatalog.units))assert.ok((await readFile(resolve(site,'3d/lab-next/models/patients',file))).length>0,file);
const arenaCatalog=JSON.parse(await readFile(resolve(site,'3d/lab-next/models/arenas/catalog.json'),'utf8'));
const expectedRingGeometry=arenaCatalog.ring?'glb':'native';
const locationCatalog=JSON.parse(await readFile(resolve(site,'3d/lab-next/location-catalog.json'),'utf8'));
const expectedOptions=['location-ring','location-square',...(arenaCatalog.cross?['location-cross']:[]),...(arenaCatalog.biolab?['location-biolab']:[])];
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1000,height:720}});
 const errors=[],external=[],modules=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error'&&/WebGLProgram|Shader Error/.test(m.text()))errors.push(m.text());});
 await page.route('**/*',route=>{if(route.request().url().startsWith(base+'/')){if(route.request().resourceType()==='script')modules.push(route.request().url());return route.continue();}external.push(route.request().url());return route.abort();});
 // Unified workspace keeps one visible editor, one entity selector and the projection while the sidebar scrolls.
 await page.goto(base+'/3d/lab-next/editor.html?tab=anatomy&unit=boss-long_arms',{waitUntil:'domcontentloaded'});
 const anatomyFrame=page.frameLocator('#editor-anatomy'),poseFrame=page.frameLocator('#editor-poses');
 await anatomyFrame.locator('#rig-state[data-state=ready]').waitFor({timeout:45000});
 await anatomyFrame.locator('#unit:enabled').waitFor({state:'attached'});
 await page.locator('#editor-anatomy[data-synced="boss-long_arms"]').waitFor();
 const scroll=await anatomyFrame.locator('aside').evaluate(el=>{const before=document.getElementById('viewport').getBoundingClientRect().top;el.scrollTop=500;return {before,after:document.getElementById('viewport').getBoundingClientRect().top,scroll:el.scrollTop};});
 assert.ok(scroll.scroll>0);assert.equal(scroll.before,scroll.after);
 await anatomyFrame.locator('#joint').selectOption('L.arm.2.upperArm');
 assert.equal(await anatomyFrame.locator('#viewport').getAttribute('data-parent-id'),'abdomen.ext.3');
 assert.equal(await anatomyFrame.locator('#viewport').getAttribute('data-parent-highlight'),'true');
 await anatomyFrame.locator('#show-parent').uncheck();
 assert.equal(await anatomyFrame.locator('#viewport').getAttribute('data-parent-highlight'),'false');
 await anatomyFrame.locator('#show-parent').check();
 await anatomyFrame.locator('#joint').selectOption('pelvis');
 assert.equal(await anatomyFrame.locator('#viewport').getAttribute('data-parent-highlight'),'false');
 await anatomyFrame.locator('#joint').selectOption('L.arm.2.lowerArm');
 assert.equal(await anatomyFrame.locator('#viewport').getAttribute('data-parent-id'),'L.arm.2.upperArm');
 const origRadius=Number(await anatomyFrame.locator('#author-radius').inputValue());
 const beforeCollider=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 const origVisual=await anatomyFrame.locator('#visual-radius').inputValue();
 await anatomyFrame.locator('#author-radius').fill(String(origRadius+.03));
 assert.equal(Number(await anatomyFrame.locator('#author-radius-range').inputValue()),origRadius+.03);
 await anatomyFrame.locator('#author-radius').press('Enter');
 assert.equal(await anatomyFrame.locator('#visual-radius').inputValue(),origVisual);
 const afterCollider=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 assert.deepEqual(afterCollider.a,beforeCollider.a);assert.deepEqual(afterCollider.b,beforeCollider.b);
 assert.equal(afterCollider.collider.radius,origRadius+.03);
 const origAxis=Number(await anatomyFrame.locator('#collider-axis').inputValue());
 await anatomyFrame.locator('#collider-axis').fill(String(origAxis*.5));await anatomyFrame.locator('#collider-axis').press('Enter');
 const shorter=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 assert.deepEqual(shorter.a,beforeCollider.a);assert.deepEqual(shorter.b,beforeCollider.b);
 assert.ok(Math.abs(Math.hypot(...shorter.collider.a.map((v,i)=>v-shorter.collider.b[i]))-origAxis*.5)<1e-8);
 await anatomyFrame.locator('#undo').click();
 assert.equal(await anatomyFrame.locator('#undo').isEnabled(),true);
 await anatomyFrame.locator('#visual-radius').fill('0.2');await anatomyFrame.locator('#visual-radius').press('Enter');
 const sized=JSON.parse(await anatomyFrame.locator('#anatomy-json').inputValue());
 assert.equal(sized.visualDimensions['L.arm.2.lowerArm'].radius,.2);
 assert.equal(sized.segments.find(p=>p.id==='L.arm.2.lowerArm').collider.radius,origRadius+.03);
 await anatomyFrame.locator('#undo').click();await anatomyFrame.locator('#undo').click();
 assert.equal(Number(await anatomyFrame.locator('#author-radius').inputValue()),origRadius);
 await anatomyFrame.locator('#translate').click();
 assert.ok(await anatomyFrame.locator('#translate').isEnabled());
 await anatomyFrame.locator('[data-view="front"]').click();
 const boneBefore=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 const dragPoint=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionProjection());
 const viewBox=await anatomyFrame.locator('#viewport').boundingBox();
 assert.ok(dragPoint&&viewBox);
 await page.mouse.move(viewBox.x+dragPoint.x,viewBox.y+dragPoint.y);
 await page.mouse.down();
 await page.mouse.move(viewBox.x+dragPoint.x-32,viewBox.y+dragPoint.y,{steps:5});
 const boneDuring=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 assert.equal(boneDuring.preview,true);
 assert.ok(Math.hypot(...boneDuring.a.map((v,i)=>v-boneBefore.a[i]))>.01);
 await page.mouse.up();
 await anatomyFrame.locator('#undo:enabled').waitFor();
 const boneAfter=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 assert.equal(boneAfter.preview,false);
 assert.ok(Math.hypot(...boneAfter.a.map((v,i)=>v-boneBefore.a[i]))>.01);
 await anatomyFrame.locator('#undo').click();
 const boneRestored=await anatomyFrame.locator('#viewport').evaluate(()=>window.editorSession.selectionPose());
 assert.ok(Math.hypot(...boneRestored.a.map((v,i)=>v-boneBefore.a[i]))<1e-8);
 assert.ok(await anatomyFrame.locator('#model-preview').isChecked());
 await anatomyFrame.locator('#mirror-edit').check();
 await page.locator('#workspace-poses').click();
 await poseFrame.locator('#viewport[data-state=ready]').waitFor({timeout:45000});
 await page.locator('#editor-poses[data-synced="boss-long_arms"]').waitFor();
 assert.equal(await poseFrame.locator('#viewport').getAttribute('data-segments'),'28');
 assert.equal(await poseFrame.locator('#segment').inputValue(),'L.arm.2.lowerArm');
 assert.equal(await poseFrame.locator('#viewport').getAttribute('data-parent-id'),'L.arm.2.upperArm');
 await poseFrame.locator('#segment').selectOption('chest');
 assert.equal(await poseFrame.locator('#viewport').getAttribute('data-parent-id'),'abdomen.ext.5');
 await poseFrame.locator('#segment').selectOption('L.arm.2.lowerArm');
 assert.ok(await poseFrame.locator('#mirror-edit').isChecked());
 assert.equal(await page.locator('#editor-anatomy').isVisible(),false);
 await page.locator('#workspace-anatomy').click();
 await page.locator('#editor-anatomy[data-synced="boss-long_arms"]').waitFor();
 assert.equal(await anatomyFrame.locator('#joint').inputValue(),'L.arm.2.lowerArm');
 assert.equal(await page.locator('#editor-poses').isVisible(),false);
 // Corrected anatomy editor uses P4 topology and the production GLB templates.
 await page.goto(base+'/3d/lab-next/unit-rig.html?p4=1&standalone=1',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.state==='ready'&&!document.getElementById('unit').disabled);
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'17');
 assert.ok(await page.locator('#model-preview').isChecked());
 await page.locator('#unit').selectOption('boss-long_arms');
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.unit==='boss-long_arms'&&!document.getElementById('unit').disabled);
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'28');
 assert.ok(await page.locator('#model-preview').isChecked());
 await page.locator('#authoring summary').click();
 await page.locator('#joint').selectOption('L.arm.2.lowerArm');
 assert.equal(await page.locator('#author-mesh-key').inputValue(),'L.lowerArm');
 await page.locator('#author-mesh-key').fill('R.lowerArm');await page.locator('#apply-segment').click();
 await page.locator('#author-hp').fill('6');await page.locator('#author-hp').press('Enter');
 assert.match(await page.locator('#segment-health').textContent(),/6 \/ 6 HP/);
 await page.locator('#undo').click();
 assert.notEqual(await page.locator('#author-hp').inputValue(),'6');
 await page.locator('#redo').click();
 assert.equal(await page.locator('#author-hp').inputValue(),'6');
 assert.equal(JSON.parse(await page.locator('#anatomy-json').inputValue()).meshKeys['L.arm.2.lowerArm'],'R.lowerArm');
 await page.locator('#unit').selectOption('boss-long_legs');
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.unit==='boss-long_legs'&&!document.getElementById('unit').disabled);
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'28');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 assert.ok(await page.locator('#model-preview').isChecked());
 await page.locator('#extension-pose-editor summary').click();
 await page.locator('#extension-slot').selectOption('stance');
 await page.locator('#extension-joint').selectOption('abdomen.ext.1');
 await page.locator('#extension-angles input').first().evaluate(input=>{input.value=String(Number(input.max)*.5);input.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#extension-save').click();
 assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('eccepry:pose-editor:v1:boss-long_legs:extension')).slots.stance['abdomen.ext.1']));
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.state==='ready'&&!document.getElementById('unit').disabled);
 await page.locator('#unit').selectOption('boss-long_legs');
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.unit==='boss-long_legs'&&!document.getElementById('unit').disabled);
 await page.locator('#extension-pose-editor summary').click();
 await page.locator('#extension-slot').selectOption('stance');
 await page.locator('#extension-joint').selectOption('abdomen.ext.1');
 assert.ok(Number(await page.locator('#extension-angles input').first().inputValue())!==0);
 await page.evaluate(()=>localStorage.removeItem('eccepry:pose-editor:v1:boss-long_legs:extension'));
 // Preserve the historical diagnostic tests and resources.
 await page.goto(base+'/3d/lab-next/unit-rig.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.state==='ready');
 assert.equal(await page.locator('#unit option').count(),6);
 await page.locator('#authoring summary').click();
 await page.locator('#joint').selectOption('head');
 const beforeAdd=Number(await page.locator('#rig-state').getAttribute('data-segments'));
 await page.locator('#new-part-id').fill('test-antenna');await page.locator('#add-part').click();
 assert.equal(Number(await page.locator('#rig-state').getAttribute('data-segments')),beforeAdd+1);
 assert.equal(await page.locator('#joint').inputValue(),'test-antenna');
 await page.locator('#remove-part').click();
 assert.equal(Number(await page.locator('#rig-state').getAttribute('data-segments')),beforeAdd);
 await page.locator('#joint').selectOption('head');
 await page.locator('#author-hp').fill('13');await page.locator('#apply-segment').click();
 assert.match(await page.locator('#segment-health').textContent(),/13 \/ 13 HP/);
 const validDraft=await page.locator('#anatomy-json').inputValue();
 await page.locator('#anatomy-json').fill('{');await page.locator('#apply-anatomy').click();
 assert.match(await page.locator('#author-status').textContent(),/Ошибка/);
 assert.equal(await page.locator('#rig-state').getAttribute('data-state'),'ready');
 await page.locator('#anatomy-json').fill(validDraft);await page.locator('#apply-anatomy').click();
 await page.locator('#authoring summary').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'18');
 assert.ok(await page.locator('#auto-fall').isChecked());
 await page.locator('#auto-fall').uncheck();
 await page.locator('#unit').selectOption('boss-long_arms');
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.unit==='boss-long_arms'&&document.getElementById('rig-state')?.dataset.state==='ready');
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'28');
 assert.equal(await page.locator('canvas').count(),1);
 await page.locator('#joint').selectOption('L.arm.2.lower');
 assert.equal(await page.locator('#angles input').count(),6);
 assert.equal(await page.locator('#angles input:enabled').count(),2);
 await page.locator('#reset-pose').click();
 await page.locator('#unit').selectOption('boss-legs');
 await page.waitForFunction(()=>document.getElementById('rig-state')?.dataset.unit==='boss-legs'&&document.getElementById('rig-state')?.dataset.state==='ready');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 await page.locator('#joint').selectOption('L.leg.2.upper');
 await page.locator('#hit-five').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'23');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'3');
 assert.equal(await page.locator('#rig-state').getAttribute('data-lost'),'3');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-branches'),'1');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-segments'),'3');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-dynamic'),'1');
 assert.match(await page.locator('#segment-health').textContent(),/0 \/ 5 HP.*отделён/);
 await page.locator('#advance-time').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-tick'),'60');
 for(let i=0;i<4;i++)await page.locator('#advance-time').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-dynamic'),'0');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-segments'),'3');
 await page.locator('#restore-unit').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-branches'),'0');
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'26');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 await page.locator('#walk-step').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-preparation-ticks'),'6');
 assert.ok(await page.locator('#rig-state').getAttribute('data-walk-preparing'));
 assert.equal(await page.locator('#rig-state').getAttribute('data-walk-swing'),'');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 assert.equal(await page.locator('#rig-state').getAttribute('data-walk-distance'),'0');
 await page.locator('#walk-second').click();
 assert.ok(Number(await page.locator('#rig-state').getAttribute('data-walk-distance'))>.1);
 assert.equal(await page.locator('#rig-state').getAttribute('data-walk-steps'),'1');
 const liftMargin=await page.locator('#rig-state').getAttribute('data-lift-margin');
 assert.ok(liftMargin!==null&&liftMargin!==''&&Number.isFinite(Number(liftMargin)));
 const stanceMargin=await page.locator('#rig-state').getAttribute('data-stance-margin');
 assert.ok(stanceMargin!==null&&stanceMargin!==''&&Number.isFinite(Number(stanceMargin)));
 assert.ok(Number(await page.locator('#rig-state').getAttribute('data-reach-error'))<1e-7);
 assert.equal(await page.locator('#rig-state').getAttribute('data-segments'),'26');
 await page.locator('#reset-pose').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-walk-distance'),'0');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 await page.locator('#fall-unit').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall'),'dynamic');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-bodies'),'26');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-joints'),'25');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-hinges'),'6');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-reason'),'manual');
 assert.ok(await page.locator('#walk-second').isDisabled());
 await page.locator('#fall-step').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-ticks'),'60');
 for(let i=0;i<4;i++){if(await page.locator('#fall-step').isDisabled())break;await page.locator('#fall-step').click();}
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall'),'settled');
 assert.ok(Number(await page.locator('#rig-state').getAttribute('data-fall-ticks'))<=300);
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-bodies'),'0');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-joints'),'0');
 await page.locator('#restore-unit').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall'),'idle');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-bodies'),'0');
 assert.equal(await page.locator('#rig-state').getAttribute('data-planted'),'4');
 await page.locator('#auto-fall').check();
 for(const id of ['L.leg.2.upper','R.leg.2.upper','L.leg.1.upper']){
  await page.locator('#joint').selectOption(id);
  await page.locator('#hit-five').click();
 }
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall'),'idle');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-pending'),'insufficient-legs');
 await page.locator('#advance-time').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall'),'dynamic');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-reason'),'insufficient-legs');
 assert.equal(await page.locator('#rig-state').getAttribute('data-tick'),'12');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-ticks'),'48');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-bodies'),'17');
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-joints'),'16');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-branches'),'3');
 assert.equal(await page.locator('#rig-state').getAttribute('data-detached-segments'),'9');
 await page.locator('#restore-unit').click();
 assert.equal(await page.locator('#rig-state').getAttribute('data-fall-reason'),'');
 await page.goto(base+'/3d/lab-next/unit-duel.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('duel-state')?.dataset.state==='ready');
 assert.equal(await page.locator('#unit-a option').count(),6);
 assert.equal(await page.locator('#unit-b option').count(),6);
 assert.equal(await page.locator('canvas').count(),1);
 await page.locator('#auto-attack').uncheck();
 await page.locator('#damage-segment').selectOption('head');await page.locator('#damage-cut').click();
 assert.equal(await page.locator('#duel-state').getAttribute('data-falls'),'1');
 await page.locator('#damage-actor').selectOption('1');await page.locator('#damage-segment').selectOption('head');await page.locator('#damage-cut').click();
 assert.equal(await page.locator('#duel-state').getAttribute('data-falls'),'2');
 assert.equal(await page.locator('#duel-state').getAttribute('data-branches'),'2');
 for(let i=0;i<5;i++)await page.locator('#step-duel').click();
 assert.equal(await page.locator('#duel-state').getAttribute('data-tick'),'300');
 assert.equal(await page.locator('#duel-state').getAttribute('data-dynamic-bodies'),'0');
 assert.equal(await page.locator('#duel-state').getAttribute('data-detached-dynamic'),'0');
 await page.locator('#reset-duel').click();await page.waitForFunction(()=>document.getElementById('duel-state')?.dataset.state==='ready'&&document.getElementById('duel-state')?.dataset.tick==='0');
 assert.equal(await page.locator('#duel-state').getAttribute('data-falls'),'0');
 await page.goto(base+'/3d/lab-next/mixed-match.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>['ready','error'].includes(document.getElementById('stats')?.dataset.state),{},{timeout:45000});
 assert.equal(await page.locator('#stats').getAttribute('data-state'),'ready',await page.locator('#stats').textContent());
 assert.equal(await page.locator('#stats').getAttribute('data-fighters'),'4');
 assert.equal(await page.locator('#stats').getAttribute('data-camera'),'gopro');
 assert.equal(await page.locator('#combat-hud').isVisible(),true);
 const mixedReticle=page.locator('#player-reticle');
 await mixedReticle.waitFor({state:'visible'});
 const centered=async()=>{const r=await mixedReticle.boundingBox(),v=page.viewportSize();assert.ok(r&&Math.abs(r.x+r.width/2-v.width/2)<.5&&Math.abs(r.y+r.height/2-v.height/2)<.5);};
 await centered();
 await page.locator('#audio-settings-open').click();
 await page.locator('#camera-mode').selectOption('third-person');
 await page.locator('#audio-settings-close').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.camera==='third-person');
 await centered();
 await page.locator('#mixed-play').click();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2,{},{timeout:30000});
 const mixedOrigin=await page.locator('#stats').evaluate(e=>[Number(e.dataset.x),Number(e.dataset.z)]);
 await page.keyboard.down('ShiftLeft');
 await page.keyboard.down('KeyW');
 try{await page.waitForFunction(([x,z])=>{const d=document.getElementById('stats').dataset;return Math.hypot(Number(d.x)-x,Number(d.z)-z)>.04;},mixedOrigin,{timeout:30000});}
 finally{await page.keyboard.up('KeyW');await page.keyboard.up('ShiftLeft');}
 await page.keyboard.press('KeyJ');
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.attackRequests)>0);
 await page.keyboard.press('Escape');
 await page.locator('#audio-settings').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.paused==='true');
 const mixedPausedTick=await page.locator('#stats').getAttribute('data-tick');
 await page.waitForTimeout(150);
 assert.equal(await page.locator('#stats').getAttribute('data-tick'),mixedPausedTick);
 await page.locator('#camera-mode').selectOption('corner-1');
 await page.locator('#audio-settings-close').click();
 await mixedReticle.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.camera==='corner-1');
 for(const [type,segments] of [['brute','18'],['long','20']]){
  await page.goto(base+'/3d/lab-next/rig.html?scenario=duel-boss-'+type+'&seed=7&poses=stock&player=0',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running'&&Number(document.getElementById('stats')?.dataset.tick)>2,{},{timeout:45000});
  assert.equal(await page.locator('#stats').getAttribute('data-boss-segments'),segments);
  assert.equal(await page.locator('#stats').getAttribute('data-boss-endurance'),'70');
  assert.equal(await page.locator('#stats').getAttribute('data-segment-geometry'),'mixed-fallback');
  assert.equal(await page.locator('#stats').getAttribute('data-camera'),'gopro');
  assert.equal(await page.locator('#combat-hud').isVisible(),true);
  assert.equal(await page.locator('#control-patient').inputValue(),'0');
 }
 // Corrected boss is a roster entry of the ordinary match, not a new game mode.
 await page.goto(base+'/3d/lab-next/rig.html?play=1&scenario=location-ring&patients=2&boss=boss-brute&player=0&seed=7&poses=stock&session=scaled-boss-smoke',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running',{},{timeout:45000});
 assert.equal(await page.locator('#stats').getAttribute('data-boss-segments'),'17');
 assert.equal(await page.locator('#stats').getAttribute('data-boss-endurance'),'55');
 assert.equal(await page.locator('#stats').getAttribute('data-segment-geometry'),expectedGeometry);
 await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2);
 assert.equal(await page.locator('#stats').getAttribute('data-camera'),'gopro');
 assert.equal(await page.locator('#combat-hud').isVisible(),true);
 assert.equal(await page.locator('#control-patient').inputValue(),'0');
 await page.goto(base+'/3d/lab-next/rig.html?play=1&scenario=location-ring&patients=2&boss=boss-long&player=0&seed=7&poses=stock&session=long-boss-smoke',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running',{},{timeout:45000});
 assert.equal(await page.locator('#stats').getAttribute('data-boss-segments'),'20');
 assert.equal(await page.locator('#stats').getAttribute('data-boss-endurance'),'55');
 assert.equal(await page.locator('#stats').getAttribute('data-segment-geometry'),expectedGeometry);
 await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2);
 assert.equal(await page.locator('#stats').getAttribute('data-camera'),'gopro');
 assert.equal(await page.locator('#combat-hud').isVisible(),true);
 assert.equal(await page.locator('#control-patient').inputValue(),'0');
 // Real native match, player is the boss: every physical segment must
 // have its own GLB instance (not just a global model availability flag)
 // and independent health entry in the existing combat HUD.
 for(const [type,count] of [['boss-arms',26],['boss-long_arms',28],['boss-legs',26],['boss-long_legs',28]]){
  const testLegs=type.endsWith('legs');
  await page.goto(base+'/3d/lab-next/rig.html?play=1&scenario=location-ring&patients=2&boss='+type+(testLegs?'&bossTest=1':'')+'&player=1&seed=7&poses=stock&session=p4-'+type+'-smoke',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running',{},{timeout:45000});
  assert.equal(await page.locator('#stats').getAttribute('data-boss-segments'),String(count));
  assert.equal(await page.locator('#stats').getAttribute('data-boss-endurance'),'55');
  assert.equal(await page.locator('#stats').getAttribute('data-boss-glb-segments'),expectedGeometry==='glb'?String(count):'0');
  assert.equal(await page.locator('#stats').getAttribute('data-camera'),'gopro');
  assert.equal(await page.locator('#control-patient').inputValue(),'1');
  assert.equal(await page.locator('#combat-hud').isVisible(),true);
  assert.equal(await page.locator('#combat-hud svg rect[data-segment]').count(),count);
  for(const side of ['L','R'])assert.equal(await page.locator('#combat-hud svg rect[data-segment="'+side+(testLegs?'.leg.2.foot':'.arm.2.hand')+'"]').count(),1);
  await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
  await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2);
 }
 await page.goto(base+'/3d/lab-next/rig.html?play=1&bossFloorTest=25&seed=7&poses=stock',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running',{},{timeout:45000});
 assert.equal(await page.locator('#stats').getAttribute('data-boss-segments'),'28');
 assert.equal(await page.locator('#stats').getAttribute('data-boss-endurance'),'55');
 assert.equal(await page.locator('#control-patient').inputValue(),'0');
 assert.equal(await page.locator('#combat-hud svg rect[data-segment]').count(),17);
 await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2);
 await page.goto(base+'/3d/lab-next/rig.html',{waitUntil:'domcontentloaded'});
 try{
  await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running'&&Number(document.getElementById('stats')?.dataset.tick)>2,{},{timeout:45000});
 }catch(e){throw new Error('Lab startup failed: '+await page.locator('#stats').innerText()+'; browser errors: '+errors.join('; '),{cause:e});}
 assert.equal(await page.locator('canvas').count(),1);
 assert.equal(await page.locator('#stats').getAttribute('data-segment-geometry'),expectedGeometry);
 assert.equal(await page.locator('#stats').getAttribute('data-camera-height'),'3');
 assert.equal(await page.locator('#stats').getAttribute('data-arena-geometry'),expectedRingGeometry);
 if(arenaCatalog.ring){
  const limits=JSON.parse(await page.locator('#stats').getAttribute('data-camera-fixture-radii'));
  assert.equal(limits.length,4);
  // Current GLB includes four named camera assemblies. Future models without
  // a fixture in a quadrant keep the native mount.
  for(let i=0;i<4;i++){
   await page.locator('#camera-mode').selectOption('corner-'+(i+1));
   await page.waitForFunction(mode=>document.getElementById('stats')?.dataset.camera===mode,'corner-'+(i+1));
   const mount=await page.locator('#stats').evaluate(el=>({x:Number(el.dataset.cameraX),z:Number(el.dataset.cameraZ),y:Number(el.dataset.cameraHeight)}));
   assert.equal(mount.y,3);
   if(limits[i]!==null)assert.ok(Math.hypot(mount.x,mount.z)<=limits[i]+1e-6,JSON.stringify({i,mount,limit:limits[i]}));
  }
  await page.locator('#camera-mode').selectOption('corner-1');
  assert.ok(Number(await page.locator('#stats').getAttribute('data-arena-visual-triangles'))>0);
  assert.ok(Number(await page.locator('#stats').getAttribute('data-arena-visual-meshes'))>0);
 }
 assert.match(await page.locator('#round-clock').textContent(),/^\d+:\d{2}$/);
 await page.waitForFunction(()=>/^\d+ FPS · CPU \d+%.*GPU/.test(document.querySelector('#frame-meter').textContent));
 assert.equal(await page.locator('#patient-hud .patient-card').count(),3);
 assert.equal(await page.locator('#stats').getAttribute('data-nameplates'),'3');
 const openingSeed=await page.locator('#stats').getAttribute('data-seed');
 await page.locator('#reset').click();
 await page.waitForFunction(seed=>{
  const d=document.getElementById('stats')?.dataset;
  return d?.state==='running'&&d.seed!==seed&&Number(d.tick)>2;
 },openingSeed);
 assert.equal(await page.locator('#patient-hud .patient-card [data-segment]').count(),51);
 const assetRelease=await page.locator('#stats').getAttribute('data-build');
 // Exercise the real GPU shader on a uniform input. At 100% a cell has
 // both ink and background, repeats every ten logical pixels and is static.
 const asciiCheck=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const T=await import(root+'vendor/three.module.js');
  const {CameraEffects,EFFECT_DEFAULTS,renderWorldOverlay}=await import(root+'camera-effects.js');
  const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:false});renderer.setSize(40,40);
  const scene=new T.Scene();scene.background=new T.Color(1,1,1);
  const camera=new T.PerspectiveCamera(60,1,.1,10),fx=new CameraEffects(T,renderer),gl=renderer.getContext();
  const read=(ascii,time,profile,asciiSize=10,asciiCount=24)=>{fx.draw(scene,camera,{darkness:0,vignette:0,haze:0,signal:0,ascii,asciiSize,asciiCount},time,profile);const w=renderer.domElement.width,h=renderer.domElement.height,pixels=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
  const cell=(p,n=10,w=40)=>Array.from({length:n*n},(_,i)=>p[(Math.floor(i/n)*w+i%n)*4]);
  const a=read(1,0,'corner'),b=read(1,500,'corner'),off=read(0,0,'corner'),mounted=read(1,0,'gopro');
  const repeats=(p,n,w)=>cell(p,n,w).every((v,i)=>v===p[(Math.floor(i/n)*w+i%n+n)*4]&&v===p[((Math.floor(i/n)+n)*w+i%n)*4]);
  const samples=cell(a),periodic=repeats(a,10,40);
  renderer.setPixelRatio(2);const hi=read(1,0,'corner'),hiPeriodic=repeats(hi,20,80);renderer.setPixelRatio(1);
  const alternate=read(1,0,'corner',8,2),alternatePeriodic=repeats(alternate,8,40);
  const result={periodic,hiPeriodic,alternatePeriodic,static:a.every((v,i)=>v===b[i]),contrast:Math.max(...samples)-Math.min(...samples),offUniform:new Set(cell(off)).size===1,mountedContrast:Math.max(...cell(mounted))-Math.min(...cell(mounted)),defaults:[EFFECT_DEFAULTS.corner.ascii,EFFECT_DEFAULTS.gopro.ascii],error:gl.getError()};
  // A red overlay in front is solid, behind an opaque wall it is occluded.
  const overlay=new T.Scene(),wall=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshBasicMaterial({color:0xffffff})),label=new T.Mesh(new T.PlaneGeometry(.5,.5),new T.MeshBasicMaterial({color:0xff0000,depthWrite:false}));wall.position.z=-2;scene.add(wall);label.position.z=-1;overlay.add(label);
  const pixel=new Uint8Array(4),overlayPixel=z=>{label.position.z=z;read(1,0,'corner');renderWorldOverlay(renderer,overlay,camera);gl.readPixels(20,20,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);return [...pixel];};
  const front=overlayPixel(-1),behind=overlayPixel(-3);result.overlay=front[0]>240&&front[1]<10&&front[2]<10&&Math.abs(behind[0]-behind[1])<100;result.depth=behind[1]>10||behind[0]<10;
  scene.remove(wall);wall.geometry.dispose();wall.material.dispose();label.geometry.dispose();label.material.dispose();
  // Informational GPU-inclusive wall time on the CI renderer, not a
  // hardware FPS claim. Keep the workload small.
  renderer.setSize(256,256);
  const measure=ascii=>{fx.draw(scene,camera,{darkness:0,vignette:0,haze:0,signal:0,ascii},0,'corner');gl.finish();const start=performance.now();for(let i=0;i<8;i++){fx.draw(scene,camera,{darkness:0,vignette:0,haze:0,signal:0,ascii},i,'corner');gl.finish();}return (performance.now()-start)/8;};
  result.ms={base:measure(0),ascii:measure(1)};
  fx.target.dispose();fx.material.dispose();for(const mesh of fx.scene.children)mesh.geometry.dispose();renderer.dispose();renderer.forceContextLoss();
  return result;
 },assetRelease);
 assert.equal(asciiCheck.error,0);assert.equal(asciiCheck.periodic,true);assert.equal(asciiCheck.hiPeriodic,true);assert.equal(asciiCheck.alternatePeriodic,true);assert.equal(asciiCheck.overlay,true);assert.equal(asciiCheck.depth,true);assert.equal(asciiCheck.static,true);
 assert.ok(asciiCheck.contrast>20&&asciiCheck.mountedContrast>20);assert.equal(asciiCheck.offUniform,true);assert.deepEqual(asciiCheck.defaults,[1,1]);
 console.log('ASCII shader 256x256 ms/frame (CI renderer)',asciiCheck.ms);

 const labelCheck=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const T=await import(root+'vendor/three.module.js');
  const {UnitNameplates}=await import(root+'unit-nameplates.js');
  const {unitIdentity}=await import('/releases/'+release+'/3d/core/dist/session/unit-visual.js');
  const scene=new T.Scene(),labels=new UnitNameplates(T,scene);
  labels.reset(new Map([[0,unitIdentity({id:0})],[1,unitIdentity({id:1,unitType:'boss-brute',displayName:'Босс · Потрошитель'})]]));
  const head={id:'head',a:[0,1,0],b:[0,1,0],radius:.15};
  const mesh=new T.Object3D();mesh.position.y=1;
  const meshes=new Map([['0:head',mesh],['1:head',mesh]]);
  const s={fighterIds:new Uint32Array([0,1]),lifeStates:['active','active'],rigSegments:[[head],[head]]};
  labels.update(s,meshes);
  const boss=labels.labels.get(1),active=labels.visibleCount;
  const sprite=boss.sprite.isSprite,red=boss.identity.color,y=boss.sprite.position.y;
  s.lifeStates[1]='incapacitated';labels.update(s,meshes);const after=labels.visibleCount;
  labels.clear();return {active,sprite,red,y,after,remaining:scene.children.length};
 },assetRelease);
 assert.deepEqual(labelCheck,{active:2,sprite:true,red:'#ff3636',y:1.35,after:1,remaining:0});
 const portraits=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const response=await fetch(root+'portraits/catalog.json');
  if(!response.ok)throw Error('Portrait catalog unavailable');
  const files=await response.json();
  const {loadPatientPortraits}=await import(root+'patient-portraits.js');
  const loaded=await loadPatientPortraits();
  return {expected:files.length,loaded:loaded.size};
 },assetRelease);
 assert.equal(portraits.loaded,portraits.expected,'every catalog portrait must decode');
 const audio=JSON.parse(await readFile(resolve(site,'3d/lab-next/audio/catalog.json'),'utf8'));
 assert.ok(audio.step&&audio.crit&&audio.womanPain7&&audio.detach2&&audio.victory);
 assert.ok(!audio.music&&!audio.menuMusic,'music must not be decoded into spatial effect buffers');
 const musicTracks=await readFile(resolve(site,'3d/lab-next/music-tracks.js'),'utf8');
 assert.ok(musicTracks.includes('music_01.mp3')&&musicTracks.includes('Long20Three.mp3'));
 for(const file of ['music_01.mp3','Long20Three.mp3'])assert.ok((await readFile(resolve(site,'3d/lab-next/audio',file))).length>0,file);
 for(const file of new Set(Object.values(audio)))assert.ok((await readFile(resolve(site,'3d/lab-next/audio',file))).length>0,file);

 if(modelCatalog.active){
  const pixels=await page.evaluate(async release=>{
   const root='/releases/'+release+'/3d/lab-next/';
   const T=await import(root+'vendor/three.module.js');
   const {loadPatientModel}=await import(root+'patient-model.js');
   const model=await loadPatientModel(),image=document.createElement('canvas');
   image.width=image.height=32;
   const ctx=image.getContext('2d');
   for(const [x,y,color] of [[0,0,'red'],[16,0,'lime'],[0,16,'blue'],[16,16,'white']]){
    ctx.fillStyle=color;ctx.fillRect(x,y,16,16);
   }
   const texture=new T.CanvasTexture(image);
   const input=new T.MeshStandardMaterial({map:texture});
   const head=model.create('head',.1541374,0,input,input);
   const face=head.getObjectByName('portrait');
   const box=face.geometry.boundingBox,center=box.getCenter(new T.Vector3());
   const {x:width,y:height}=box.getSize(new T.Vector3());
   const camera=new T.OrthographicCamera(-width/2,width/2,height/2,-height/2,.01,10);
   camera.position.copy(center);camera.position.z+=1;camera.lookAt(center);
   const scene=new T.Scene(),material=new T.MeshBasicMaterial({map:face.material.map});
   scene.add(new T.Mesh(face.geometry,material));
   const renderer=new T.WebGLRenderer(),target=new T.WebGLRenderTarget(32,32);
   try{
    renderer.setRenderTarget(target);renderer.render(scene,camera);
    return [[8,24],[24,24],[8,8],[24,8]].map(([x,y])=>{
     const pixel=new Uint8Array(4);
     renderer.readRenderTargetPixels(target,x,y,1,1,pixel);
     return [...pixel.slice(0,3)].map(value=>Number(value>127));
    });
   }finally{renderer.dispose();target.dispose();material.dispose();}
  },assetRelease);
  assert.deepEqual(pixels,[[1,0,0],[0,1,0],[0,0,1],[1,1,1]],'GLB portrait preserves top, bottom, left and right');
 }
 if(arenaCatalog.cross){
  await page.locator('#scenario').selectOption('location-cross');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location==='cross'&&Number(d.tick)>3;},{},{timeout:45000});
  assert.equal(await page.locator('#stats').getAttribute('data-arena-geometry'),'glb');
  assert.ok(Number(await page.locator('#stats').getAttribute('data-arena-visual-colors'))>3,'Cross GLB must retain distinct base colors, not just emissive lamps');
  assert.equal(await page.locator('#stats').getAttribute('data-nav-floor-triangles'),'10');
  assert.equal(await page.locator('#stats').getAttribute('data-nav-wall-segments'),'12');
  const mounts=[];
  for(let i=1;i<=4;i++){
   await page.locator('#camera-mode').selectOption('corner-'+i);
   await page.waitForFunction(i=>document.getElementById('stats').dataset.camera==='corner-'+i,i);
   mounts.push(await page.locator('#stats').evaluate(e=>[Number(e.dataset.cameraX),Number(e.dataset.cameraZ),Number(e.dataset.cameraHeight)]));
  }
  assert.equal(new Set(mounts.map(String)).size,4);
  assert.ok(mounts.every(([x,z,y])=>y===3&&Math.max(Math.abs(x),Math.abs(z))>5.65));
  await page.locator('#scenario').selectOption('location-ring');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location==='ring'&&Number(d.tick)>3;},{},{timeout:45000});
  await page.locator('#camera-mode').selectOption('corner-1');
 }
 if(arenaCatalog.biolab){
  await page.locator('#scenario').selectOption('location-biolab');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location==='biolab'&&Number(d.tick)>3;},{},{timeout:45000});
  const data=await page.locator('#stats').evaluate(e=>({...e.dataset}));
  assert.equal(data.arenaGeometry,'glb');
  assert.ok(Number(data.arenaVisualTextures)>0,'Biolab must load embedded base color textures');
  assert.ok(Number(data.arenaVisualTriangles)>0);
  assert.equal(data.authoredObjects,'1');
  for(let i=1;i<=4;i++){
   await page.locator('#camera-mode').selectOption('corner-'+i);
   await page.waitForFunction(i=>document.getElementById('stats').dataset.camera==='corner-'+i,i);
   assert.equal(await page.locator('#stats').getAttribute('data-camera-height'),'3');
  }
  await page.locator('#scenario').selectOption('location-ring');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location==='ring'&&Number(d.tick)>3;},{},{timeout:45000});
  await page.locator('#camera-mode').selectOption('corner-1');
 }
 if(process.argv.includes('--assets-only')){
  // The initial checks already require active GLBs (no fallback), a
  // WebGL frame, working simulation, camera height, HUD and round reset.
  await page.locator('#camera-mode').selectOption('gopro');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.camera==='gopro'&&d.cameraEffects==='gopro';});
  await page.locator('#camera-mode').selectOption('third-person');
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.camera==='third-person'&&d.cameraEffects==='gopro';},{},{timeout:30000});
  assert.equal(await page.locator('#gopro-angle').isEnabled(),false);
  for(const [id,geometry] of [['square','native'],['ring',expectedRingGeometry]]){
   await page.locator('#scenario').selectOption('location-'+id);
   await page.waitForFunction(([id,geometry])=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location===id&&d.arenaGeometry===geometry&&Number(d.tick)>3;},[id,geometry],{timeout:45000});
  }
  await page.goto(base+'/');
  await page.getByRole('link',{name:'Быстрый бой'}).click();
  await page.locator('#arena').selectOption('location-ring');
  await page.locator('#participants').selectOption('2');
  await page.locator('#start-match').click();
  await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.location==='ring'&&Number(d.tick)>3;},{},{timeout:45000});
  assert.equal(await page.locator('#stats').getAttribute('data-arena-geometry'),expectedRingGeometry);
  assert.equal(await page.locator('#stats').getAttribute('data-segment-geometry'),expectedGeometry);
  await page.goto(base+'/3d/lab-next/pose-editor.html?standalone=1');
  await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.state==='ready',{},{timeout:45000});
  assert.equal(await page.locator('#viewport').getAttribute('data-segments'),'17');
  assert.equal(await page.locator('#viewport').getAttribute('data-geometry'),expectedGeometry);
  assert.ok(modules.length>0&&modules.every(url=>url.includes('/releases/'+assetRelease+'/')),JSON.stringify(modules));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Visual-assets smoke passed: GLB, portraits, GoPro, arena switch, quick fight, pose editor.');
 }else{
 await page.locator('#support-debug').check();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.supportCount)>0);
 await page.locator('#support-debug').uncheck();
 const mounts=[];
 for(const n of [1,2,3,4]){
  await page.keyboard.press('Digit'+n);
  await page.waitForFunction(number=>document.getElementById('stats')?.dataset.camera==='corner-'+number,n);
  mounts.push(await page.locator('#stats').evaluate(el=>el.dataset.cameraX+':'+el.dataset.cameraZ));
 }
 assert.equal(new Set(mounts).size,4);
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.cameraEffects==='corner');
 await page.locator('#toggle-camera-effects').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.cameraEffects==='off');
 assert.equal(await page.locator('#toggle-camera-effects').getAttribute('aria-pressed'),'false');
 await page.locator('#toggle-camera-effects').click();
 await page.locator('#camera-mode').selectOption('gopro');
 await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.camera==='gopro'&&d.cameraEffects==='gopro';});
 assert.equal(await page.locator('#camera-patient').isEnabled(),true);
 for(const angle of [90,120,105]){
  await page.locator('#gopro-angle').selectOption(String(angle));
  await page.waitForFunction(want=>{
   const fov=Number(document.getElementById('stats').dataset.cameraFov);
   const horizontal=2*Math.atan(Math.tan(fov*Math.PI/360)*innerWidth/innerHeight)*180/Math.PI;
   return Math.abs(horizontal-want)<.01;
  },angle);
 }
 await page.locator('#camera-mode').focus();
 await page.locator('#camera-mode').selectOption('free');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.camera==='free'&&document.activeElement?.tagName==='CANVAS');
 const xz=()=>page.locator('#stats').evaluate(el=>[Number(el.dataset.cameraX),Number(el.dataset.cameraZ)]);
 const startCamera=await xz();
 await page.mouse.move(540,540);
 await page.mouse.down();
 await page.mouse.move(610,550,{steps:3});
 await page.mouse.up();
 await page.keyboard.down('KeyW');
 try{
  await page.waitForFunction(([x,z])=>{const d=document.getElementById('stats').dataset;
   return Math.hypot(Number(d.cameraX)-x,Number(d.cameraZ)-z)>.08&&d.controlled==='';},startCamera);
 }finally{await page.keyboard.up('KeyW');}
 await page.locator('#control-patient').selectOption('1');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.camera==='gopro');
 const reticle=page.locator('#player-reticle');
 await reticle.waitFor({state:'visible'});
 const box=await reticle.boundingBox();
 const {width,height}=page.viewportSize();
 assert.ok(Math.abs(box.x+box.width/2-width/2)<.5&&Math.abs(box.y+box.height/2-height/2)<.5);
 assert.equal(await page.locator('#camera-mode option[value="free"]').evaluate(option=>option.disabled),true);
 await page.locator('#control-patient').selectOption('');
 await reticle.waitFor({state:'hidden'});
 await page.locator('#camera-mode').selectOption('corner-1');
 await page.locator('#pause').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.textContent.includes('PAUSED'));
 await page.locator('#reset').click();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)===0);
 assert.equal(await page.locator('#round-clock').textContent(),'0:00');
 await page.locator('#scenario').selectOption('motion-review');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.patients==='2'&&d.reviewPhase==='idle'&&Number(d.tick)===0;});
 await page.locator('#playback-rate').selectOption('0.25');
 await page.locator('#frame-step').click();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)===1);
 await page.locator('#frame-step').click();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)===2);
 assert.equal(await page.locator('#stats').getAttribute('data-hits'),'0');
 assert.equal(await page.locator('#stats').getAttribute('data-playback'),'0.25');
 await page.locator('#playback-rate').selectOption('1');
 await page.locator('#pause').click();
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.tick)>2);
 await page.locator('#scenario').selectOption('duel');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&Number(d.hits)>0;},{},{timeout:45000});
 await page.locator('#scenario').selectOption('duel-mixed');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&Number(d.hits)>0;},{},{timeout:45000});
 await page.locator('#scenario').selectOption('duel-prone');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.location==='ring'&&d.posture==='prone'&&Number(d.hits)>0;},{},{timeout:45000});
 assert.deepEqual(await page.locator('#scenario option[value^="location-"]').evaluateAll(options=>options.map(o=>o.value)),expectedOptions);
 await page.locator('#scenario').selectOption('location-ring');
 await page.locator('#vision-debug').check();
 await page.locator('#route-debug').check();
 await page.waitForFunction(()=>{
  const d=document.getElementById('stats')?.dataset;
  return d?.location==='ring'&&Number(d.drawnVision)>0&&Number(d.drawnRoutes)>0;
 });
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;
  return d?.state==='running'&&d.location==='ring'&&d.patients==='3'&&Number(d.hits)>0;},{},{timeout:45000});
 await page.locator('#patient-count').selectOption('2');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.location==='ring'&&d.patients==='2'&&Number(d.tick)>3;});
 assert.equal(await page.locator('#patient-hud .patient-card').count(),2);
 await page.locator('#control-patient').selectOption('1');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.controlled==='1');
 const controlStart=await page.locator('#stats').evaluate(el=>[Number(el.dataset.controlledX),Number(el.dataset.controlledZ)]);
 await page.keyboard.down('KeyW');
 try{await page.waitForFunction(([x,z])=>{const d=document.getElementById('stats')?.dataset;return Math.hypot(Number(d.controlledX)-x,Number(d.controlledZ)-z)>.035;},controlStart,{timeout:30000});}finally{await page.keyboard.up('KeyW');}
 await page.locator('#control-patient').selectOption('');
 await page.locator('#patient-count').selectOption('8');
 await page.waitForFunction(()=>{
  const d=document.getElementById('stats')?.dataset;
  return d?.state==='running'&&d.location==='ring'&&d.patients==='8'&&
    document.querySelectorAll('#patient-hud .patient-card').length===8;
 });
 await page.locator('#patient-count').selectOption('3');
 await page.locator('#vision-debug').uncheck();
 await page.locator('#route-debug').uncheck();
 await page.locator('#scenario').selectOption('location-square');
 await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;
  return d.state==='running'&&d.location==='square'&&d.authoredObjects==='1'&&Number(d.tick)>0;
 });
 assert.equal(await page.locator('#patient-count option').count(),7);
 await page.locator('#patient-count').selectOption('8');
 await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;
  return d.state==='running'&&d.location==='square'&&d.patients==='8';
 });
 await page.locator('#scenario').selectOption('damage');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.health==='3';});
 const vignette=page.locator('#player-damage-vignette');
 await page.locator('#toggle-camera-effects').click();
 await page.waitForFunction(()=>document.getElementById('stats').dataset.cameraEffects==='off');
 await page.locator('#damage-hit').click();
 await page.waitForFunction(()=>Number(getComputedStyle(document.getElementById('player-damage-vignette')).opacity)>.1);
 await page.waitForFunction(geometry=>{const d=document.getElementById('stats')?.dataset;return d?.health==='2'&&d.segmentGeometry===geometry&&d.hitTint==='0:R.upperArm';},expectedGeometry);
 await page.waitForFunction(()=>getComputedStyle(document.getElementById('player-damage-vignette')).opacity==='0');
 await page.locator('#toggle-camera-effects').click();
 const firstCard=page.locator('#patient-hud [data-patient-id="0"]');
 assert.equal(await firstCard.locator('[data-segment="R.upperArm"]').getAttribute('data-state'),'damaged');
 assert.equal(await firstCard.locator('[data-segment="L.upperArm"]').getAttribute('data-state'),'healthy');
 assert.equal(await page.locator('#stats').getAttribute('data-endurance'),'34');
 const hitTick=Number(await page.locator('#stats').getAttribute('data-tick'));
 await page.waitForFunction(t=>Number(document.getElementById('stats')?.dataset.tick)>=t+18,hitTick);
 await page.locator('#damage-crit').click();
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.health==='0'&&d.detachedBranches==='1'&&d.branchSegments==='3';});
 for(const id of ['R.upperArm','R.lowerArm','R.hand'])assert.equal(await firstCard.locator('[data-segment="'+id+'"]').getAttribute('data-state'),'destroyed');
 assert.equal(await firstCard.getAttribute('data-bleeding'),'active');
 assert.ok(Number(await page.locator('#stats').getAttribute('data-max-endurance'))<35);
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.oil)>0,{},{timeout:30000});
 await page.locator('#damage-segment').selectOption('L.hand');
 await page.locator('#control-patient').selectOption('');
 await page.locator('#damage-hit').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.health==='2');
 assert.equal(await vignette.evaluate(el=>el.getAnimations().length),0,'damage in spectator mode does not flash');
 await page.locator('#control-patient').selectOption('0');
 const singleHitTick=Number(await page.locator('#stats').getAttribute('data-tick'));
 await page.waitForFunction(t=>Number(document.getElementById('stats')?.dataset.tick)>=t+18,singleHitTick);
 await page.locator('#damage-crit').click();
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.settledSingles==='1'&&d.visibleCones==='0';},{},{timeout:45000});
 assert.equal(await firstCard.evaluate(el=>getComputedStyle(el,'::after').opacity),'0','ordinary bleeding does not tint the card');
 await page.locator('#damage-segment').selectOption('chest');
 await page.locator('#damage-hit').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.health==='2');
 const chestHitTick=Number(await page.locator('#stats').getAttribute('data-tick'));
 await page.waitForFunction(t=>Number(document.getElementById('stats')?.dataset.tick)>=t+18,chestHitTick);
 await page.locator('#damage-crit').click();
 await page.waitForFunction(()=>document.querySelector('#patient-hud [data-patient-id="0"]')?.dataset.bleeding==='critical');
 assert.equal(await firstCard.evaluate(el=>getComputedStyle(el,'::after').backgroundColor),'rgba(160, 0, 20, 0.3)');
 await page.locator('#scenario').selectOption('corpse');
 await page.waitForFunction(()=>document.querySelector('#patient-hud [data-patient-id="1"]')?.dataset.life==='incapacitated');
 assert.equal(await page.locator('#patient-hud [data-patient-id="1"]').evaluate(el=>getComputedStyle(el,'::after').backgroundColor),'rgba(0, 0, 0, 0.7)');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.ragdollBodies==='15'&&d.ragdollJoints==='14';},{},{timeout:30000});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.incapacitated==='1'&&d.bodySegments==='17'&&Number(d.tick)>60;},{},{timeout:30000});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.settled==='1'&&Number(d.bodyCones)>0&&Number(d.bodyCones)<=4&&d.ragdollBodies==='0'&&d.ragdollJoints==='0'&&d.visibleCones==='0';},{},{timeout:45000});
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.staticRemains==='17',{}, {timeout:30000});
 await page.locator('#terrain-debug').check();
 await page.locator('#terrain-debug').uncheck();
 await page.locator('#scenario').selectOption('fall');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.incapacitated==='0');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&['falling','down','rising'].includes(d.balance);},{},{timeout:30000});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.balance==='standing'&&Number(d.tick)>100;},{},{timeout:30000});
 await page.locator('#scenario').selectOption('terrain-hill');
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.graded==='4'&&Number(d.tick)>4;},{},{timeout:45000});
 assert.equal(await page.locator('#control-patient').inputValue(),'0','hill uses selected patient zero');
 // Regression: a focused debug checkbox must not capture movement keys.
 await page.locator('#terrain-debug').focus();
 await page.keyboard.down('KeyW');
 try{
  await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.y)>.11,{},{timeout:30000});
 }catch(error){
  const diagnostic=await page.evaluate(()=>({stats:{...document.getElementById('stats').dataset},control:document.getElementById('control-patient').value,focused:document.activeElement?.id,focusType:document.activeElement?.type}));
  throw new Error('Hill traversal failed: '+JSON.stringify(diagnostic)+'; browser errors: '+errors.join('; '),{cause:error});
 }finally{await page.keyboard.up('KeyW');}
 await page.locator('#scenario').selectOption('walk');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running'&&document.getElementById('stats')?.dataset.mode==='biped');
 const fullScreen=await page.evaluate(async()=>{
  await document.documentElement.requestFullscreen();
  return document.fullscreenElement===document.documentElement;
 });
 assert.equal(fullScreen,true);
 await page.locator('#camera-mode').focus();
 await page.locator('#camera-mode').selectOption('third-person');
 await page.waitForFunction(()=>document.activeElement?.tagName==='CANVAS'&&document.getElementById('stats').dataset.camera==='third-person');
 await reticle.waitFor({state:'visible'});
 const chaseBox=await reticle.boundingBox();
 const chaseViewport=page.viewportSize();
 assert.ok(Math.abs(chaseBox.x+chaseBox.width/2-chaseViewport.width/2)<.5&&Math.abs(chaseBox.y+chaseBox.height/2-chaseViewport.height/2)<.5,'manual chase reticle shares the screen center');
 const walkStart=Number(await page.locator('#stats').getAttribute('data-z'));
 await page.keyboard.down('KeyW');
 try{
  await page.waitForFunction(start=>Number(document.getElementById('stats').dataset.z)<start-.05,walkStart);
 }finally{await page.keyboard.up('KeyW');}
 await page.locator('#camera-mode').focus();
 await page.evaluate(()=>document.exitFullscreen());
 await page.waitForFunction(()=>!document.fullscreenElement&&document.activeElement?.tagName==='CANVAS');
 await page.locator('#camera-mode').selectOption('corner-1');
 await page.locator('#next-round').click();
 assert.match(await page.locator('#floor-status').innerText(),/Сначала необходимо завершить бой/,'cannot archive an unfinished or noncombat round');
 assert.equal(await page.locator('#stats').getAttribute('data-floor-visuals'),'0');
 await page.keyboard.down('KeyW');
 try{await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.steps)>=3,{},{timeout:30000});}finally{await page.keyboard.up('KeyW');}
 await page.locator('#scenario').selectOption('arms');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.posture==='prone',{},{timeout:30000});
 const z=Number(await page.locator('#stats').getAttribute('data-z'));
 await page.keyboard.down('KeyW');
 try{await page.waitForFunction(start=>Number(document.getElementById('stats')?.dataset.z)<start-.06,z,{timeout:30000});}finally{await page.keyboard.up('KeyW');}
 assert.equal(await page.locator('#stats').getAttribute('data-mode'),'arm-crawl');
 await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.planted)>0,{},{timeout:30000});
 for(const [scenario,mode] of [['one-arm','arm-crawl'],['stump','arm-crawl'],['head','head-crawl'],['torso','torso-crawl'],['normal','biped']]){
  await page.locator('#scenario').selectOption(scenario);
  await page.waitForFunction(({mode,scenario})=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.mode===mode&&d.posture===(scenario==='normal'?'upright':'prone')&&Number(d.tick)>3;},{mode,scenario},{timeout:30000});
  if(scenario!=='normal'){
   const start=Number(await page.locator('#stats').getAttribute('data-z'));
   await page.keyboard.down('KeyW');
   try{await page.waitForFunction(z=>Number(document.getElementById('stats')?.dataset.z)<z-.015,start,{timeout:30000});}finally{await page.keyboard.up('KeyW');}
  }
 }
 await page.locator('#scenario').selectOption('one-leg');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.mode==='single-support');
 await page.keyboard.down('KeyW');
 try{await page.waitForFunction(()=>Number(document.getElementById('stats')?.dataset.hop)>.025,{},{timeout:30000});}finally{await page.keyboard.up('KeyW');}
 await page.goto(base+'/3d/lab-next/rig.html?scenario=one-arm',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.mode==='arm-crawl'&&d.posture==='prone';},{},{timeout:45000});
 const release=await page.locator('#stats').getAttribute('data-build');
 const spectralBalance=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const {createStepTone,stepDirectionTone}=await import(root+'footstep-audio.js');
  const recording=await fetch(root+'audio/step_1.mp3');
  if(!recording.ok||(await recording.arrayBuffer()).byteLength===0)throw Error('Missing footstep recording');
  const audio=new OfflineAudioContext(2,128,44100);
  const frequencies=new Float32Array([300,3000]);
  const measure=node=>{
   const magnitude=new Float32Array(2);
   node.getFrequencyResponse(frequencies,magnitude,new Float32Array(2));
   return magnitude;
  };
  return [-2,2].map(z=>{
   const tone=createStepTone(audio),settings=stepDirectionTone([0,0,0],[0,0,-1],[-1,0,z]);
   tone.body.gain.value=settings.body;
   tone.edge.gain.value=settings.edge;
   const body=measure(tone.body),edge=measure(tone.edge);
   return body[1]*edge[1]/(body[0]*edge[0]);
  });
 },release);
 assert.ok(spectralBalance[0]>2*spectralBalance[1],JSON.stringify(spectralBalance));
 const shadowPixels=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const T=await import(root+'vendor/three.module.js');
  const {configureGoProShadow,segmentShadow}=await import(root+'gopro-shadow.js');
  const {createSegmentVisual}=await import(root+'segment-visual.js');
  const renderer=new T.WebGLRenderer();
  const target=new T.WebGLRenderTarget(128,128);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-2,2,2,-2,.1,12);
  camera.position.set(0,6,-1);
  camera.up.set(0,0,-1);
  camera.lookAt(0,0,-1);
  const lamp=new T.SpotLight(0xffffff,9,9,Math.PI/4,.25,1);
  lamp.position.set(0,2,4);
  lamp.target.position.set(0,0,-2);
  configureGoProShadow(T,renderer,lamp);
  scene.add(lamp,lamp.target,new T.AmbientLight(0xffffff,.14));
  const material=new T.MeshStandardMaterial({color:0xffffff});
  const floor=new T.Mesh(new T.PlaneGeometry(12,12),material);
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  const column=new T.Mesh(new T.CylinderGeometry(.25,.25,1.6),material);
  column.position.set(-.55,.8,0);
  column.castShadow=true;
  const patient=segmentShadow(createSegmentVisual('L.upperLeg',.35,1.25,material));
  patient.position.set(.55,.75,0);
  scene.add(floor,column,patient);
  const points=[new T.Vector3(-.825,0,-2),new T.Vector3(.825,0,-2),new T.Vector3(0,0,-2)];
  try{
   camera.updateMatrixWorld();
   renderer.setRenderTarget(target);
   return [true,false].map(shadows=>{
    lamp.castShadow=shadows;
    renderer.render(scene,camera);
    const pixel=new Uint8Array(4);
    return points.map(p=>{
     const {x,y}=p.clone().project(camera);
     renderer.readRenderTargetPixels(target,Math.floor((x+1)*64),Math.floor((y+1)*64),1,1,pixel);
     return pixel[0];
    });
   });
  }finally{
   renderer.setRenderTarget(null);
   target.dispose();
   lamp.shadow.dispose();
   renderer.dispose();
  }
 },release);
 const [withShadows,withoutShadows]=shadowPixels;
 assert.ok(withShadows[0]+10<withoutShadows[0],JSON.stringify(shadowPixels));
 assert.ok(withShadows[1]+10<withoutShadows[1],JSON.stringify(shadowPixels));
 assert.equal(withShadows[2],withoutShadows[2]);

 const ornaments=await page.evaluate(async release=>{
  const {createSegmentVisual}=await import('/releases/'+release+'/3d/lab-next/segment-visual.js');
  return ['chest','head','R.upperArm','L.upperLeg','R.lowerArm','L.lowerLeg'].map(id=>
   createSegmentVisual(id,.1,.4,undefined).children.slice(1).map(mesh=>[mesh.name,mesh.userData.segment]));
 },release);
 assert.deepEqual(ornaments,[
  [['clavicle','chest'],['clavicle','chest']],
  [],
  [['elbow','R.upperArm']],
  [['knee','L.upperLeg']],
  [],[],
 ]);
 const faces=await page.evaluate(async release=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const {createSegmentVisual}=await import(root+'segment-visual.js');
  const {assignPatientPortraits,loadPatientPortraits}=await import(root+'patient-portraits.js');
  const portraits=await loadPatientPortraits(),material=portraits.values().next().value;
  const group=createSegmentVisual('head',.1,0,undefined,material);
  const panel=group.getObjectByName('portrait'),image=material.map.image;
  const fighters=Array.from({length:8},(_,id)=>({id}));
  const first=[...assignPatientPortraits(fighters,portraits,()=>0).values()];
  const second=[...assignPatientPortraits(fighters,portraits,()=>.999).values()];
  return {count:portraits.size,first,second,front:panel.position.z,radius:group.children[0].scale.z,
   aspect:panel.scale.x/panel.scale.y,sourceAspect:image.width/image.height,side:material.side};
 },release);
 assert.ok(faces.count>=4);
 assert.equal(new Set(faces.first.slice(0,faces.count)).size,Math.min(faces.count,8));
 assert.notDeepEqual(faces.first,faces.second);
 assert.ok(faces.front>faces.radius&&faces.front-faces.radius<.002);
 assert.ok(Math.abs(faces.aspect-faces.sourceAspect)<1e-8);
 assert.equal(faces.side,0,'portrait is rendered only from the front');
 if(modelCatalog.active){
  const skin=await page.evaluate(async release=>{
   const root='/releases/'+release+'/3d/lab-next/';
   const T=await import(root+'vendor/three.module.js');
   const {loadPatientModel,paintModel,disposePatientVisual}=await import(root+'patient-model.js');
   const {loadPatientPortraits}=await import(root+'patient-portraits.js');
   const model=await loadPatientModel(),portraits=await loadPatientPortraits();
   if(!model)return null;
   const palette=new T.MeshStandardMaterial({color:0xffffff}),portrait=portraits.values().next().value;
   const a=model.create('head',.1541374,0,palette,portrait),b=model.create('head',.1541374,0,palette,portrait);
   const face=a.getObjectByName('portrait');
   const sameGeometry=a.children[0].geometry===b.children[0].geometry;
   const differentMaterial=a.children[0].material!==b.children[0].material;
   const before=b.children[0].material.color.clone();
   paintModel(a,{critical:false,strength:1},0,1,new T.Color(1,0,0));
   const tinted=a.children[0].material.color.r===1&&b.children[0].material.color.equals(before);
   const normal=face.geometry.getAttribute('normal');
   let z=0;for(let i=0;i<normal.count;i++)z+=normal.getZ(i);
   const result={sameGeometry,differentMaterial,tinted,portrait:face.material===b.getObjectByName('portrait').material&&face.material.map.image===portrait.map.image&&!face.material.map.flipY&&portrait.map.flipY,normalZ:z/normal.count};
   disposePatientVisual(a);disposePatientVisual(b);palette.dispose();return result;
  },release);
  assert.ok(skin&&skin.sameGeometry&&skin.differentMaterial&&skin.tinted&&skin.portrait&&skin.normalZ>0,JSON.stringify(skin));
 }
 assert.match(release,/^[a-f0-9]{20}$/);
 // Real IndexedDB persistence across reload, session and arena switches.
 // A synthetic settled remain avoids spending another 60 seconds waiting for
 // a complete simulated round just to exercise browser storage.
 const floorSession='ci-floor-'+release;
 const floorUrl=base+'/3d/lab-next/rig.html?scenario=one-arm&session='+encodeURIComponent(floorSession);
 await page.goto(floorUrl,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.floorVisuals==='0';},{},{timeout:45000});
 const archived={
  schemaVersion:1,arenaId:'one-arm@165',
  mounds:[{id:'stored',source:'segment',x:1,z:1,radius:.35,height:.16}],
  visuals:[{id:1,fighterId:0,segmentId:'L.hand',settled:true,length:0,radius:.08,
   position:{x:1,y:.08,z:1},rotation:{x:0,y:0,z:0,w:1}}],
  oilMarks:[{id:1,fighterId:0,tick:12,point:[1,.01,1]}],
 };
 await page.evaluate(async({release,session,archived})=>{
  const storage=await import('/releases/'+release+'/3d/lab-next/floor-storage.js');
  await storage.saveFloorHistory(session,'one-arm@165',archived);
 },{release,session:floorSession,archived});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;
  return d?.state==='running'&&d.floorVisuals==='1'&&d.floorMounds==='1'&&d.oil==='1'&&d.visibleCones==='0'&&d.staticRemains==='1';},{},{timeout:45000});
 assert.match(await page.locator('#floor-status').innerText(),/Пол сохранён/);
 const bakedLayer=await page.evaluate(async({release,session,archived})=>{
  const root='/releases/'+release+'/3d/lab-next/';
  const [T,storage,{BakedOil,encodeBakedOil,decodeBakedOil},{loadOilAtlases}]=await Promise.all(
   ['vendor/three.module.js','floor-storage.js','baked-oil.js','oil-atlas.js'].map(path=>import(root+path))
  );
  const baker=new BakedOil(T,new T.Scene(),await loadOilAtlases(T));
  baker.configure(null,[]);
  const first=baker.compose(null,archived.oilMarks);
  const next=baker.compose(first,[{fighterId:0,point:[-1,.01,-1],radius:.35}]);
  await storage.saveFloorHistory(session,archived.arenaId,{...archived,oilMarks:[],oilTexture:await encodeBakedOil(next)});
  const floor=await storage.loadFloorHistory(session,archived.arenaId);
  const image=await decodeBakedOil(floor.oilTexture),ctx=image.getContext('2d');
  const coverage=point=>{
   const center=Math.floor((point+7)*image.width/14);
   const data=ctx.getImageData(center-18,center-18,36,36).data;
   return data.some((v,i)=>i%4===3&&v>16);
  };
  return {size:[image.width,image.height],old:coverage(1),fresh:coverage(-1),marks:floor.oilMarks.length,empty:ctx.getImageData(0,0,1,1).data[3]};
 },{release,session:floorSession,archived});
 assert.deepEqual(bakedLayer,{size:[2048,2048],old:true,fresh:true,marks:0,empty:0});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;
  return d?.state==='running'&&d.bakedOil==='2048'&&d.oil==='0';
 },{},{timeout:45000});
 await page.locator('#scenario').selectOption('walk');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.floorVisuals==='0');
 await page.locator('#scenario').selectOption('one-arm');
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.floorVisuals==='1');
 await page.goto(base+'/3d/lab-next/rig.html?scenario=one-arm&session='+encodeURIComponent(floorSession+'-other'),{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.floorVisuals==='0';},{},{timeout:45000});
 await page.goto(floorUrl,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.floorVisuals==='1';},{},{timeout:45000});
 await page.locator('#reset').click();
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.floorVisuals==='0';},{},{timeout:45000});
 const deleted=await page.evaluate(async({release,session})=>{
  const storage=await import('/releases/'+release+'/3d/lab-next/floor-storage.js');
  return await storage.loadFloorHistory(session,'one-arm@165');
 },{release,session:floorSession});
 assert.equal(deleted,null,'clean Reset deletes persisted floor, not only in-memory meshes');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.floorVisuals==='0';},{},{timeout:45000});
 // Real authored arenas use isolated floor histories within one session.
 await page.evaluate(async({release,session,archived})=>{
  const storage=await import('/releases/'+release+'/3d/lab-next/floor-storage.js');
  await storage.saveFloorHistory(session,'square@9m-column50-v1-165',{...archived,arenaId:'square@9m-column50-v1-165'});
 },{release,session:floorSession,archived});
 for(const [id,count] of [['square','1'],['ring','0'],['square','1']]){
  await page.locator('#scenario').selectOption('location-'+id);
  await page.waitForFunction(([arena,count])=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.location===arena&&d.floorVisuals===count;},[id,count]);
  assert.equal(await page.locator('#stats').getAttribute('data-arena-geometry'),id==='ring'?expectedRingGeometry:'native');
 }
 await page.goto(base+'/');
 assert.equal(await page.locator('#launch-tower').isEnabled(),true);
 await page.locator('#launch-tower').click();
 await page.locator('#tower-start').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.getElementById('tower-start')?.disabled===false);
 assert.equal(await page.locator('#tower-floor').textContent(),'Этаж 1');
 assert.equal(await page.locator('#tower-offers input').count(),2);
 const offered=await page.locator('#tower-offers').textContent();
 await page.reload();
 await page.waitForFunction(()=>document.getElementById('tower-start')?.disabled===false);
 assert.equal(await page.locator('#tower-offers').textContent(),offered);
 await page.locator('#tower-start').click();
 await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running');
 assert.equal(await page.locator('#control-patient').inputValue(),'0');
 assert.equal(await page.locator('#control-patient option').count(),1);
 const towerHint=await page.locator('#scene-hint').textContent();
 assert.match(towerHint,/^Башня · этаж 1 · /);
 const currentArena=await page.locator('#stats').getAttribute('data-location');
 assert.ok(locationCatalog[currentArena]?.name,'Tower arena must exist in the gameplay location catalog: '+currentArena);
 assert.equal(towerHint,'Башня · этаж 1 · '+locationCatalog[currentArena].name+' · рост пациента 1,65 м','Tower HUD retains the actual arena name');
 await page.locator('#combat-hud').waitFor({state:'visible'});
 assert.equal(await page.locator('#combat-hud [data-segment]').count(),17);
 assert.equal(await page.locator('#patient-overlay').isVisible(),false);
 await page.keyboard.press('Escape');
 await page.locator('#audio-settings').waitFor({state:'visible'});
 await page.locator('#camera-mode').selectOption('third-person');
 await page.locator('#audio-settings-close').click();
 await page.waitForFunction(()=>document.querySelector('#combat-hud [data-camera]')?.textContent==='CAM 02');
 await page.locator('#audio-settings-open').click();
 await page.locator('#camera-mode').selectOption('gopro');
 await page.locator('#audio-settings-close').click();
 await page.waitForFunction(()=>document.querySelector('#combat-hud [data-camera]')?.textContent==='CAM 01');
 await page.locator('#audio-settings-open').click();
 await page.locator('#match-exit').click();
 await page.locator('#tower-abandon').waitFor({state:'visible'});
 await page.locator('#tower-abandon').click();
 assert.equal(await page.locator('#tower-floor').textContent(),'Этаж 1');
 // Seed a legal fifth-floor save through the actual domain transitions.
 await page.evaluate(async ({release,catalog})=>{const {newTowerRun,beginTowerAttempt,finishTowerAttempt}=await import('/releases/'+release+'/3d/core/dist/session/tower-run.js');let run=newTowerRun(catalog,7);for(let i=0;i<4;i++){run=beginTowerAttempt(run,7);run=finishTowerAttempt(run,run.attempt.token,{winnerId:0,elapsedSeconds:1,tick:60,hits:1,detached:0},catalog);}localStorage.setItem('eccepry:3d:tower:v1',JSON.stringify(run));},{release:assetRelease,catalog:locationCatalog});
 await page.reload();await page.waitForFunction(()=>document.getElementById('tower-start')?.disabled===false);
 assert.equal(await page.locator('#tower-floor').textContent(),'Этаж 5');assert.equal(await page.locator('#tower-offers input').count(),1);
 await page.locator('#tower-start').click();await page.waitForFunction(()=>document.getElementById('stats')?.dataset.state==='running');
 assert.match(await page.locator('#scene-hint').textContent(),/^Башня · этаж 5 · /);
 assert.equal(await page.locator('#control-patient option').count(),1);
 await page.keyboard.press('Escape');await page.locator('#audio-settings').waitFor({state:'visible'});await page.locator('#match-exit').click();await page.locator('#tower-abandon').waitFor({state:'visible'});
 assert.equal(await page.locator('#tower-floor').textContent(),'Этаж 5');await page.locator('#tower-abandon').click();
 await page.evaluate(()=>localStorage.removeItem('eccepry:3d:tower:v1'));
 await page.goto(base+'/');
 assert.equal(await page.locator('#launch-totalizator').isEnabled(),false);
 assert.equal(await page.locator('canvas').count(),0);
 await page.locator('#audio-settings-open').click();
 assert.equal(await page.locator('#music-volume').inputValue(),'50');
 await page.locator('#music-volume').evaluate(input=>{input.value='0';input.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#sound-volume').evaluate(input=>{input.value='35';input.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.equal(await page.locator('body').getAttribute('data-music-state'),'muted');
 await page.locator('#audio-settings-close').click();
 await page.getByRole('link',{name:'Быстрый бой'}).click();
 await page.locator('#arena option[value="location-square"]').waitFor({state:'attached'});
 assert.deepEqual(await page.locator('#arena option').evaluateAll(options=>options.map(o=>o.value)),expectedOptions);
 await page.locator('#arena').selectOption('location-square');
 assert.equal(await page.locator('#participants option').count(),7);
 await page.locator('#participants').selectOption('2');
 await page.locator('form').evaluate(form=>{
  const seed=document.createElement('input');seed.type='hidden';seed.name='seed';seed.value='19';form.append(seed);
 });
 await page.locator('#start-match').click();
 await page.locator('#match-preparation').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.getElementById('stats').dataset.state==='running');
 assert.equal(await page.locator('#stats').getAttribute('data-tick'),'0');
 assert.equal(await page.locator('#stats').getAttribute('data-location'),'square');
 assert.equal(await page.locator('#stats').getAttribute('data-patients'),'2');
 await page.locator('#audio-settings-open').click();
 assert.equal(await page.locator('#music-volume').inputValue(),'0');
 assert.equal(await page.locator('#sound-volume').inputValue(),'35');
 const pausedTick=await page.locator('#stats').getAttribute('data-tick');
 await page.waitForTimeout(600);
 assert.equal(await page.locator('#stats').getAttribute('data-tick'),pausedTick,'settings freezes preparation and simulation');
 await page.locator('#audio-settings-close').click();
 assert.equal(await page.locator('#scenario').isVisible(),false);
 assert.equal(await page.locator('#stats').getAttribute('data-camera-height'),'3');
 await page.waitForTimeout(500);
 assert.equal(await page.locator('#stats').getAttribute('data-tick'),'0','preparation does not step combat');
 await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
 await page.waitForFunction(()=>Number(document.getElementById('stats').dataset.tick)>3);
 assert.equal(await page.locator('body').getAttribute('data-music-track'),'music');
 // Check the reusable result flow with the fixed ring duel.
 await page.locator('#match-exit').click();
 await page.waitForFunction(()=>document.getElementById('start-match')?.disabled===false);
 assert.equal(await page.locator('#arena').inputValue(),'location-square');
 assert.equal(await page.locator('#participants').inputValue(),'2');
 await page.locator('#back-main-menu').click();
 await page.locator('#launch-game').waitFor({state:'visible'});
 await page.getByRole('link',{name:'Быстрый бой'}).click();
 await page.locator('#arena').selectOption('location-ring');
 await page.locator('#participants').selectOption('2');
 await page.locator('form').evaluate(form=>{
  const seed=document.createElement('input');seed.type='hidden';seed.name='seed';seed.value='19';form.append(seed);
 });
 const quickFloorSession='ci-quick-floor-'+release;
 await page.locator('form').evaluate((form,session)=>{
  const field=document.createElement('input');field.type='hidden';field.name='session';field.value=session;form.append(field);
 },quickFloorSession);
 // Rendering a full textured arena on SwiftShader is not a real-time clock.
 // Keep the real renderer and all simulation rules, but reduce pixel cost
 // during this long functional check. Earlier camera/asset assertions ran
 // at 1000x720. Bound BOTH simulation ticks and host wall time.
 const resultViewport=page.viewportSize();
 await page.locator('#start-match').click();
 const duelDiagnostic=()=>page.evaluate(()=>{
  const d=document.getElementById('stats')?.dataset??{};
  return {state:d.state,seed:d.seed,tick:Number(d.tick)||0,fight:d.fight,
   active:d.active,hits:d.hits,location:d.location,patients:d.patients,
   arenaGeometry:d.arenaGeometry,meshes:d.arenaVisualMeshes,triangles:d.arenaVisualTriangles,
   fps:document.getElementById('frame-meter')?.textContent,
   clock:document.getElementById('round-clock')?.textContent,
   preparation:document.getElementById('match-preparation')?.textContent,
   resultHidden:document.getElementById('match-result')?.hidden,
   stats:document.getElementById('stats')?.textContent};
 });
 try{
  await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;return d?.state==='running'&&d.location==='ring'&&d.seed==='19'&&d.patients==='2';},{},{timeout:45000});
  assert.equal(await page.locator('#stats').getAttribute('data-arena-geometry'),expectedRingGeometry);
  await page.setViewportSize({width:640,height:480});
  const wallStart=Date.now();
  await page.waitForFunction(()=>{const d=document.getElementById('stats')?.dataset;
   return d?.state==='error'||Number(d?.tick)>=7200||d?.fight==='ended';
  },{},{timeout:240000,polling:250});
  const info=await duelDiagnostic();
  console.log('MATCH_RESULT_DIAGNOSTIC',JSON.stringify({...info,wallSeconds:(Date.now()-wallStart)/1000}));
  assert.equal(info.fight,'ended','Seed 19 must finish naturally within 120 simulated seconds: '+JSON.stringify(info));
  assert.ok(info.tick<=7200,'Exceeded simulated duel budget: '+JSON.stringify(info));
  await page.locator('#match-result').waitFor({state:'visible',timeout:10000});
 }catch(error){
  const info=await duelDiagnostic().catch(()=>({unavailable:true}));
  throw new Error('Quick-match natural result failed: '+JSON.stringify(info)+'; browser errors: '+errors.join('; '),{cause:error});
 }finally{
  if(resultViewport)await page.setViewportSize(resultViewport);
 }
 assert.match(await page.locator('#match-result-title').textContent(),/Победил пациент № [01]|Ничья/);
 assert.match(await page.locator('#match-result p').textContent(),/Время боя \d+:\d{2}/);
 // The real finished duel must automatically archive its actual settled anatomy.
 await page.waitForFunction(()=>['saved','failed'].includes(document.getElementById('match-floor-status')?.dataset.state),{},{timeout:110000,polling:250});
 assert.equal(await page.locator('#match-floor-status').getAttribute('data-state'),'saved',await page.locator('#match-floor-status').textContent());
 const quickFloor=await page.evaluate(async({release,session})=>{
  const {loadFloorHistory}=await import('/releases/'+release+'/3d/lab-next/floor-storage.js');
  const catalog=await (await fetch('/3d/lab-next/location-catalog.json')).json();
  const ring=catalog.ring,arena='ring@'+(ring.terrain?.revision??ring.floorRevision)+'-165';
  const floor=await loadFloorHistory(session,arena);
  return {arena,visuals:floor?.visuals.length??0,mounds:floor?.mounds.length??0,oil:floor?.oilMarks.length??-1,png:floor?.oilTexture?.type??null};
 },{release,session:quickFloorSession});
 assert.ok(quickFloor.visuals>0&&quickFloor.mounds>0,JSON.stringify(quickFloor));
 assert.equal(quickFloor.oil,0);
 assert.equal(quickFloor.png,'image/png');
 await page.locator('#control-patient').selectOption('0');
 await page.locator('#match-again').click();
 await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;return d.state==='running'&&d.controlled==='0'&&d.camera==='gopro';});
 assert.equal(Number(await page.locator('#stats').getAttribute('data-floor-visuals')),quickFloor.visuals);
 assert.equal(Number(await page.locator('#stats').getAttribute('data-floor-mounds')),quickFloor.mounds);
 assert.equal(await page.locator('#stats').getAttribute('data-baked-oil'),'2048');
 await page.locator('#match-preparation').waitFor({state:'hidden',timeout:15000});
 const replayStart=await page.locator('#stats').evaluate(e=>Number(e.dataset.controlledZ));
 await page.keyboard.down('KeyW');
 try{
  await page.waitForFunction(z=>Math.abs(Number(document.getElementById('stats').dataset.controlledZ)-z)>.05,replayStart);
 }finally{await page.keyboard.up('KeyW');}
 await page.locator('#combat-hud').waitFor({state:'visible'});
 await page.locator('#audio-settings-open').click();
 await page.locator('#match-main-menu').click();
 await page.locator('#launch-game').waitFor({state:'visible'});
 assert.equal(await page.locator('canvas').count(),0);
 // Abandoning the second, unfinished round must not append or clear its floor.
 const retained=await page.evaluate(async({release,session,arena})=>{
  const {loadFloorHistory}=await import('/releases/'+release+'/3d/lab-next/floor-storage.js');
  const floor=await loadFloorHistory(session,arena);
  return {visuals:floor?.visuals.length,mounds:floor?.mounds.length,png:floor?.oilTexture?.type};
 },{release,session:quickFloorSession,arena:quickFloor.arena});
 assert.deepEqual(retained,{visuals:quickFloor.visuals,mounds:quickFloor.mounds,png:quickFloor.png});
 // The editor must render the actual selected P4 topology, not a 17-slot dummy.
 for(const [type,count] of [['boss-brute',17],['boss-long',20],['boss-arms',26],['boss-legs',26],['boss-long_arms',28],['boss-long_legs',28]]){
  await page.goto(base+'/3d/lab-next/pose-editor.html?standalone=1&unit='+type+'&pose=stance',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.state==='ready',{},{timeout:45000});
  assert.equal(await page.locator('#viewport').getAttribute('data-anatomy'),type);
  assert.equal(await page.locator('#viewport').getAttribute('data-segments'),String(count));
  assert.equal(await page.locator('#segment option').count(),count);
 }
 await page.locator('#segment').selectOption('abdomen.ext.1');
 const angle=page.locator('#extra-pose-angles input').first();
 const original=await angle.inputValue(),changed=String(Number(await angle.getAttribute('max'))*.5);
 await angle.fill(changed);await angle.press('Tab');
 assert.ok(await page.locator('#undo').isEnabled());
 await page.locator('#undo').click();assert.equal(await angle.inputValue(),original);
 await page.locator('#redo').click();assert.ok(Math.abs(Number(await angle.inputValue())-Number(changed))<.001);
 await page.evaluate(()=>{localStorage.removeItem('eccepry:pose-editor:v1:boss-long_legs');localStorage.removeItem('eccepry:pose-editor:v1:boss-long_legs:extension');});
 await page.goto(base+'/3d/lab-next/pose-editor.html?standalone=1');
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.state==='ready',{},{timeout:45000});
  assert.equal(await page.locator('#viewport').getAttribute('data-segments'),'17');
 const editorViewport=page.locator('#viewport'),reference=page.locator('#reference-geometry');
 assert.equal(await editorViewport.getAttribute('data-geometry'),expectedGeometry);
 assert.equal(await reference.isVisible(),expectedGeometry==='glb');
 await page.locator('#tab-lighting').click();
 assert.equal(await page.locator('#viewport').getAttribute('data-preview'),'lighting');
 await page.locator('#light-flashlight-number').fill('12');await page.locator('#light-flashlight-number').press('Enter');
 assert.equal(Number(await page.locator('#light-flashlight').inputValue()),12);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('eccepry:scene-lighting:v1')).flashlight),12);
 await page.locator('#reset-lighting').click();
 await page.locator('#tab-effects').click();
 await page.locator('#effects-profile').selectOption('gopro');
 const ascii=page.locator('#effect-ascii'),defaultAscii=await ascii.inputValue();
 await ascii.evaluate(input=>{input.value='12';input.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.equal(await page.locator('#ascii-value').textContent(),'12%');
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('eccepry:camera-effects:v1')));
 assert.equal(saved.gopro.ascii,.12);
 assert.equal(saved.corner.ascii,1);
 await page.locator('#effect-asciiSize-number').fill('16');await page.locator('#effect-asciiSize-number').press('Enter');
 await page.locator('#effect-asciiCount-number').fill('8');await page.locator('#effect-asciiCount-number').press('Enter');
 assert.equal(await page.locator('#effect-asciiSize').inputValue(),'16');assert.equal(await page.locator('#effect-asciiCount').inputValue(),'8');
 const asciiSettings=await page.evaluate(()=>JSON.parse(localStorage.getItem('eccepry:camera-effects:v1')));assert.equal(asciiSettings.gopro.asciiSize,16);assert.equal(asciiSettings.gopro.asciiCount,8);assert.equal(asciiSettings.corner.asciiSize,10);assert.equal(asciiSettings.corner.asciiCount,24);
 // Hold a real startup dependency during reload to exercise the readiness
 // gate deterministically, rather than relying on a slow CI machine.
 const defaultsPattern='**/patient-poses.json';
 let releaseDefaults,requestedDefaults;
 const defaultsGate=new Promise(resolve=>{releaseDefaults=resolve;});
 const defaultsRequested=new Promise(resolve=>{requestedDefaults=resolve;});
 const delayDefaults=async route=>{requestedDefaults();await defaultsGate;await route.continue();};
 await page.route(defaultsPattern,delayDefaults);
 try{
  await page.reload({waitUntil:'domcontentloaded'});
  await defaultsRequested;
  assert.equal(await editorViewport.getAttribute('data-state'),'loading');
  assert.ok(await page.locator('#tab-effects').isDisabled());
  assert.ok(await page.locator('#tab-anatomy').isDisabled());
  assert.ok(await page.locator('#tab-lighting').isDisabled());
  assert.ok(await page.locator('#pose').isDisabled());
 }finally{releaseDefaults();await page.unroute(defaultsPattern,delayDefaults);}
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.state==='ready',{},{timeout:45000});
 await page.locator('#tab-effects').click();
 assert.equal(await page.locator('#tab-effects').getAttribute('aria-selected'),'true');
 await page.locator('#panel-effects').waitFor({state:'visible'});
 await page.locator('#effects-profile').selectOption('gopro');
 assert.equal(await ascii.inputValue(),'12');assert.equal(await page.locator('#effect-asciiSize').inputValue(),'16');assert.equal(await page.locator('#effect-asciiCount').inputValue(),'8');
 await page.locator('#reset-effects').click();
 assert.equal(await ascii.inputValue(),defaultAscii);assert.equal(await page.locator('#effect-asciiSize').inputValue(),'10');assert.equal(await page.locator('#effect-asciiCount').inputValue(),'24');
 await page.locator('#tab-anatomy').click();
 await page.locator('#pose').selectOption('combatGuard');
 assert.equal(await editorViewport.getAttribute('data-segments'),'17');
 await page.locator('#pose').selectOption('tPose');
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.segments==='17');
 await page.locator('[data-view="front"]').click();
 assert.equal(await page.locator('[data-view="front"]').getAttribute('aria-pressed'),'true');
 if(expectedGeometry==='glb'){
  await reference.check();
  assert.equal(await editorViewport.getAttribute('data-geometry'),'glb-reference');
 }
 const boneLength=await page.locator('#length').inputValue();
 await page.locator('#collider-radius').fill('0.11');
 await page.locator('#collider-radius').press('Tab');
 await page.locator('#collider-length').fill('0.20');
 await page.locator('#collider-length').press('Tab');
 assert.equal(await page.locator('#length').inputValue(),boneLength);
 assert.equal(await page.locator('#collider-span').textContent(),'0,42 м');
 await page.locator('#length').fill('0.38');
 await page.locator('#length').press('Tab');
 assert.equal(await page.locator('#collider-length').inputValue(),'0.2');
 if(expectedGeometry==='glb'){
  assert.equal(await editorViewport.getAttribute('data-geometry'),'glb-reference');
  await reference.uncheck();
  assert.equal(await editorViewport.getAttribute('data-geometry'),'glb');
 }
 await page.locator('#show-bones').uncheck();
 await page.locator('#show-geometry').uncheck();
 await page.locator('#show-colliders').uncheck();
 await page.locator('#show-colliders').check();
 await page.locator('#show-bones').check();
 await page.locator('#show-geometry').check();
 await page.locator('#reset-pose').click();
 await page.locator('#radius').fill('0.14');
 await page.locator('#radius').press('Tab');
 await page.locator('#pose').selectOption('punch');
 assert.ok(await page.locator('#radius').isDisabled());
 assert.equal(await page.locator('#radius').inputValue(),'0.14');
 await page.locator('#enabled').uncheck();
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.segments==='14');
 const downloadPromise=page.waitForEvent('download');
 await page.locator('#export').click();
 const download=await downloadPromise, poseFile=await download.path();
 const exported=JSON.parse(await readFile(poseFile,'utf8'));
 assert.equal(exported.slots.tPose.find(part=>part.id==='L.upperArm').radius,.14);
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.state==='ready',{},{timeout:45000});
 await page.locator('#pose').selectOption('punch');
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.segments==='14');
 await page.locator('#reset-pose').click();
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.segments==='17');
 await page.locator('#import').setInputFiles(poseFile);
 await page.waitForFunction(()=>document.getElementById('status')?.textContent==='Позы импортированы.');
 await page.locator('#pose').selectOption('punch');
 await page.waitForFunction(()=>document.getElementById('viewport')?.dataset.segments==='14');
 await page.evaluate(async release=>{
  const {readPoseDraft,POSE_DRAFT_KEY}=await import('/releases/'+release+'/3d/lab-next/pose-draft.js');
  const response=await fetch('/releases/'+release+'/3d/lab-next/patient-poses.json');
  const baseline=await response.json();
  const slots={...readPoseDraft(localStorage)?.slots,stance:baseline.slots.stance.map(segment=>
   segment.id==='chest'?{...segment,rotation:[(segment.rotation?.[0]??0)-.45,segment.rotation?.[1]??0,segment.rotation?.[2]??0]}:segment)};
  localStorage.setItem(POSE_DRAFT_KEY,JSON.stringify({...baseline,slots}));
 },release);
 const motionURL=base+'/3d/lab-next/rig.html?scenario=motion-review';
 const sampleReview=async suffix=>{
  await page.goto(motionURL+suffix);
  await page.waitForFunction(()=>document.getElementById('stats').dataset.state==='running');
  await page.locator('#pause').click();
  await page.locator('#reset').click();
  await page.waitForFunction(()=>{const d=document.getElementById('stats').dataset;
   return d.state==='running'&&d.tick==='0'&&d.reviewPhase==='idle'&&Number.isFinite(Number(d.thoraxPitch))&&d.thoraxPitch!=='';
  });
  return Number(await page.locator('#stats').getAttribute('data-thorax-pitch'));
 };
 const draftThorax=await sampleReview(''),stockThorax=await sampleReview('&poses=stock');
 assert.ok(draftThorax-stockThorax>10,JSON.stringify({draftThorax,stockThorax}));
 assert.ok(modules.length>0);assert.ok(modules.every(url=>url.includes('/releases/'+release+'/')),JSON.stringify(modules));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Browser smoke passed: offline modules, WebGL first frame, fixed ticks, pause and reset.');
 }
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
