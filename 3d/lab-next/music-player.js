/** Streaming music uses original v1 gains, separately from spatial SFX. */
const GAINS={music:1,menuMusic:.85};
export class MusicPlayer {
 constructor(makeAudio,notify=()=>{}){
  this.makeAudio=makeAudio;this.notify=notify;this.tracks=new Map();
  this.track='menuMusic';this.volume=50;this.hidden=false;this.active=null;this.attempt=0;this.blocked=false;this.pending=false;
 }
 setVolume(value){this.volume=value;this.sync();}
 setHidden(value){if(this.hidden===value)return;this.hidden=value;this.sync();}
 select(track){if(this.track===track)return;this.track=track;this.sync();}
 get state(){return this.hidden?'hidden':!this.volume?'muted':this.blocked?'blocked':this.active&&!this.active.paused?'playing':'ready';}
 report(){this.notify(this.track,this.state);}
 sync(force=false){
  if(this.hidden||!this.volume){
   this.attempt++;this.pending=false;this.active?.pause();this.report();return;
  }
  if(!this.tracks.has(this.track))this.tracks.set(this.track,this.makeAudio(this.track));
  const next=this.tracks.get(this.track);
  if(next!==this.active){this.attempt++;this.pending=false;this.active?.pause();this.active=next;this.blocked=false;}
  next.volume=this.volume/100*GAINS[this.track];
  if(!next.paused||this.pending||this.blocked&&!force){this.report();return;}
  const token=++this.attempt;this.pending=true;this.blocked=false;
  try{
   Promise.resolve(next.play()).then(()=>{
    if(token!==this.attempt)return;
    this.pending=false;this.report();
   },()=>{
    if(token!==this.attempt)return;
    this.pending=false;this.blocked=true;this.report();
   });
  }catch{this.pending=false;this.blocked=true;}
  this.report();
 }
 unlock(){this.sync(true);}
}
