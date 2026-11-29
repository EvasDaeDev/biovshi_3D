/** P5: one archive operation per completed round, independent of the UI.
 * A failed attempt can be retried explicitly; never bake a successful round twice.
 * The caller supplies the existing P4 capture/bake/store implementation. */
export class RoundFloorTransition {
 state='idle';
 pending=null;
 constructor(archive,notify=()=>{}){this.archive=archive;this.notify=notify;}
 update(state,error=null){this.state=state;this.notify(state,error);}
 run(retry=false){
  if(this.pending)return this.pending;
  if(this.state==='saved'||this.state==='skipped')return Promise.resolve(true);
  if(this.state==='failed'&&!retry)return Promise.resolve(false);
  // Schedule work after publishing the pending promise so even a synchronous
  // duplicate request cannot invoke the archive a second time.
  const operation=Promise.resolve().then(()=>this.archive()).then(()=>{
   this.update('saved');return true;
  },error=>{this.update('failed',error);return false;}).finally(()=>{this.pending=null;});
  this.pending=operation;
  this.update('saving');
  return operation;
 }
 skip(){
  if(this.state!=='failed'||this.pending)return false;
  this.update('skipped');return true;
 }
}

/** Real physics keeps stepping while waiting. Never force-settle a body.
 * The wall-clock bound is an error path, not a simulated fight deadline. */
export async function waitForSettled(ready,{current=()=>true,now=()=>Date.now(),
 sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),timeoutMs=90000}={}){
 const deadline=now()+timeoutMs;
 for(;;){
  if(!current())throw Error('Раунд уже сменился');
  if(ready())return;
  if(now()>=deadline)throw Error('Физические тела ещё не остановились');
  await sleep(Math.min(200,Math.max(1,deadline-now())));
 }
}

export async function boundedBake(encode,surface,timeoutMs=10000){
 let timer;
 try{
  return await Promise.race([Promise.resolve().then(()=>encode(surface)),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Запекание пола не завершилось')),timeoutMs);})]);
 }finally{clearTimeout(timer);}
}
