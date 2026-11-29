import test from 'node:test';
import assert from 'node:assert/strict';
import {RoundFloorTransition,waitForSettled,boundedBake} from '../../lab-next/round-floor-transition.js';

test('completed round shares one in-flight write and never archives twice',async()=>{
 let count=0,release;
 const states=[];
 const transition=new RoundFloorTransition(()=>{count++;return new Promise(ok=>{release=ok;});},state=>states.push(state));
 const first=transition.run(),second=transition.run();
 assert.equal(first,second);
 await Promise.resolve();
 assert.equal(count,1);
 release();
 assert.equal(await first,true);
 assert.equal(await transition.run(),true);
 assert.equal(count,1);
 assert.deepEqual(states,['saving','saved']);
});
test('failed save blocks normal navigation; explicit retry or skip is allowed',async()=>{
 let writes=0;
 const transition=new RoundFloorTransition(async()=>{if(++writes===1)throw Error('storage');});
 assert.equal(transition.skip(),false);
 assert.equal(await transition.run(),false);
 assert.equal(transition.state,'failed');
 assert.equal(await transition.run(),false);
 assert.equal(writes,1);
 assert.equal(await transition.run(true),true);
 assert.equal(writes,2);
 const failed=new RoundFloorTransition(async()=>{throw Error('storage');});
 await failed.run();
 assert.equal(failed.skip(),true);
 assert.equal(await failed.run(),true);
 assert.equal(failed.state,'skipped');
});
test('waits for real settled physics and rejects timeout or retired round',async()=>{
 let t=0;
 const options={now:()=>t,sleep:async ms=>{t+=ms;},timeoutMs:1000};
 await waitForSettled(()=>t>=400,options);
 assert.equal(t,400);
 t=0;
 await assert.rejects(waitForSettled(()=>false,options),/не остановились/);
 assert.equal(t,1000);
 t=0;
 await assert.rejects(waitForSettled(()=>false,{...options,current:()=>t<200}),/сменился/);
});
test('PNG encoding is bounded, and late completion cannot start a second write',async()=>{
 assert.equal(await boundedBake(async value=>value,'png'), 'png');
 await assert.rejects(boundedBake(()=>new Promise(()=>{}),null,5),/не завершилось/);
});
