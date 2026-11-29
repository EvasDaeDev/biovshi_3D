import test from 'node:test';
import assert from 'node:assert/strict';
import {readAudioSettings,updateAudioSettings,DEFAULT_AUDIO_SETTINGS} from '../dist/session/audio-settings.js';
import {MusicPlayer} from '../../lab-next/music-player.js';
test('3D audio uses independent original 50/50 defaults and validates saved channels',()=>{
 assert.deepEqual(readAudioSettings(null),DEFAULT_AUDIO_SETTINGS);
 assert.deepEqual(readAudioSettings({music:120,sounds:-1}),{music:100,sounds:0});
 assert.deepEqual(readAudioSettings({music:'5',sounds:NaN}),DEFAULT_AUDIO_SETTINGS);
 assert.deepEqual(updateAudioSettings(DEFAULT_AUDIO_SETTINGS,'music',25),{sounds:50,music:25});
});
test('menu and battle tracks never overlap; original gains and mute preserve position',async()=>{
 const tracks=new Map();
 const player=new MusicPlayer(key=>{const audio={paused:true,volume:0,currentTime:17,play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}};tracks.set(key,audio);return audio;});
 player.unlock();await Promise.resolve();
 assert.equal(tracks.get('menuMusic').volume,.425);
 assert.equal(player.state,'playing');
 player.select('music');await Promise.resolve();
 assert.equal(tracks.get('menuMusic').paused,true);
 assert.equal(tracks.get('music').volume,.5);
 player.setVolume(0);assert.equal(tracks.get('music').paused,true);
 player.setVolume(80);await Promise.resolve();assert.equal(tracks.get('music').volume,.8);
 assert.equal(tracks.get('music').currentTime,17);
 player.setHidden(true);assert.equal(tracks.get('music').paused,true);
 player.setHidden(false);await Promise.resolve();assert.equal(tracks.get('music').paused,false);
});
test('autoplay rejection is recoverable on a gesture without repeated requests',async()=>{
 let tries=0;
 const player=new MusicPlayer(()=>({paused:true,play(){if(++tries===1)return Promise.reject(Error('gesture'));this.paused=false;return Promise.resolve();},pause(){this.paused=true;}}));
 player.unlock();await Promise.resolve();assert.equal(player.state,'blocked');
 player.setVolume(70);assert.equal(tries,1);
 player.unlock();await Promise.resolve();assert.equal(player.state,'playing');assert.equal(tries,2);
});
