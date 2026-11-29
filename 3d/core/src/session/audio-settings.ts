/** Adapted from local v1 src/audio/audio.js; independent 3D storage. */
export const AUDIO_SETTINGS_KEY='eccepry:3d:audio:v1';
export type AudioChannel='sounds'|'music';
export interface AudioSettings {readonly sounds:number;readonly music:number}
export const DEFAULT_AUDIO_SETTINGS:AudioSettings=Object.freeze({sounds:50,music:50});
export function volume(value:number):number{return Number.isFinite(value)?Math.max(0,Math.min(100,value)):0;}
export function readAudioSettings(raw:unknown):AudioSettings{
 const value=raw&&typeof raw==='object'?raw as Partial<AudioSettings>:{};
 return {sounds:typeof value.sounds==='number'&&Number.isFinite(value.sounds)?volume(value.sounds):50,
  music:typeof value.music==='number'&&Number.isFinite(value.music)?volume(value.music):50};
}
export function updateAudioSettings(settings:AudioSettings,channel:AudioChannel,value:number):AudioSettings{
 return {...settings,[channel]:volume(value)};
}
