import test from 'node:test';
import assert from 'node:assert/strict';
import {UNIT_MODELS,unitIdentity,patientLetter,bossName,BOSS_LABEL_COLOR} from '../dist/session/unit-visual.js';
import {createFloorHistory,readFloorHistory} from '../dist/arena/floor-history.js';
test('legacy letter identities, boss names and red boss color',()=>{
 assert.deepEqual([0,1,25,26,701,702].map(patientLetter),['A','B','Z','AA','ZZ','AAA']);
 assert.equal(bossName(5),'Потрошитель');assert.equal(bossName(60),'Перешив');assert.equal(bossName(65),'Потрошитель 2');
 assert.equal(unitIdentity({id:1}).label,'B');
 assert.equal(unitIdentity({id:1,unitType:'fast'}).color,'#ffb36b');
 assert.deepEqual(unitIdentity({id:0,unitType:'boss-brute',displayName:'Босс · Потрошитель'}),{unitType:'boss-brute',boss:true,label:'Босс · Потрошитель',color:BOSS_LABEL_COLOR});
 assert.equal(unitIdentity({id:0,unitType:'__proto__'}).unitType,null);
 assert.equal(new Set(Object.values(UNIT_MODELS)).size,11);
});
test('floor history retains model type without changing legacy schema',()=>{
 const part={fighterId:1,segmentId:'head',settled:true,length:0,radius:.1,position:{x:0,y:.1,z:0},rotation:{x:0,y:0,z:0,w:1},unitType:'boss-brute',portrait:'face.png'};
 const floor=createFloorHistory('ring',[],[part],[]);
 assert.equal(readFloorHistory(floor,'ring').visuals[0].unitType,'boss-brute');
 assert.equal(createFloorHistory('ring',[],[{...part,unitType:'bad'}],[]).visuals[0].unitType,undefined);
 assert.equal(createFloorHistory('ring',[],[{...part,unitType:undefined}],[]).visuals[0].unitType,undefined);
});
