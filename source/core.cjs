// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const path = require('node:path');
function clamp(n,min,max){return Math.min(Math.max(n,min),Math.max(min,max));}
function placePopup(anchor,size,area){
  const width=Math.min(size.width,area.width),height=Math.min(size.height,area.height);
  let x=anchor.x,y=anchor.y+anchor.height+10;
  if(y+height>area.y+area.height)y=anchor.y-height-10;
  return {x:Math.round(clamp(x,area.x,area.x+area.width-width)),y:Math.round(clamp(y,area.y,area.y+area.height-height)),width,height};
}
function validateSource(input,scanLength=16){
  if(!input||typeof input.text!=='string'||!Number.isInteger(input.offset)||input.offset<0||input.offset>=input.text.length)return null;
  if(input.text.length>10000)return null;
  const text=input.text.replace(/\u0000/g,'');
  const query=Array.from(text.slice(input.offset)).slice(0,scanLength).join('');
  if(!query||/^\s/u.test(query)||!/[\p{L}\p{N}]/u.test(Array.from(query)[0]))return null;
  return {...input,text,query};
}
function contained(p,r){return p.x>=r.x&&p.x<r.x+r.width&&p.y>=r.y&&p.y<r.y+r.height;}
function localAnkiUrl(value){
  const u=new URL(value);if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password)throw new Error('AnkiConnect deve essere un indirizzo HTTP locale.');return u.href;
}
function safeInside(root,file){const p=path.resolve(root,file);if(p!==root&&!p.startsWith(path.resolve(root)+path.sep))throw new Error('Percorso non valido');return p;}
// Spec 6 J2: which hint a press earns. Returns {key, textKey} (textKey is an i18n key) or null; never mutates seen.
function hintFor(event,{ocrEnabled}={},seen=new Set()){
  let hint=null;
  if(event?.kind==='busy')hint={key:'installing',textKey:'hint.installing'};
  else if(event?.kind==='unsupported'&&event.reason==='no-screen-permission')hint={key:'screen',textKey:'hint.screen'};
  else if(event?.kind==='unsupported'&&!ocrEnabled)hint={key:`noDirect:${event.source}:${event.pid}`,textKey:'hint.noDirect'};
  return hint&&!seen.has(hint.key)?hint:null;
}
// Deprecated (F3): kept until main.cjs calls hintPlace; remove it then.
// Spec 6 R2.4: width = length*6.4+24 (13px system font) in [160,420]; height 44 for one line, 64 if it wraps.
// The box sits above the pointer (top = pointer.y-height-12) and 12 px to its right; if that clips
// the top of the work area it flips below (top = pointer.y+24). Then it is clamped inside the area.
const HINT_CHAR=6.4,HINT_PAD=24,HINT_MIN=160,HINT_MAX=420;
function hintBounds(text,pointer,area){
  const length=String(text??'').length;
  const width=Math.round(clamp(length*HINT_CHAR+HINT_PAD,HINT_MIN,HINT_MAX));
  const height=length*HINT_CHAR<=width-HINT_PAD?44:64;
  let y=pointer.y-height-12;
  if(y<area.y)y=pointer.y+24;
  return {x:Math.round(clamp(pointer.x+12,area.x,area.x+area.width-width)),y:Math.round(clamp(y,area.y,area.y+area.height-height)),width,height};
}
// F3: the hint box from the popup's measurement of its text ({width,height} in px, padding included).
// Width is capped at 420 and both sides at the work area; a missing or broken measurement uses 420x64.
// Placement as hintBounds: 12 px right of the pointer, above it with a 12 px gap, below it (pointer.y+24) at the top.
function hintPlace(size,pointer,area){
  const valid=Number.isFinite(size?.width)&&size.width>0&&Number.isFinite(size?.height)&&size.height>0;
  const width=Math.min(valid?Math.ceil(size.width):HINT_MAX,HINT_MAX,area.width),height=Math.min(valid?Math.ceil(size.height):64,area.height);
  let y=pointer.y-height-12;
  if(y<area.y)y=pointer.y+24;
  return {x:Math.round(clamp(pointer.x+12,area.x,area.x+area.width-width)),y:Math.round(clamp(y,area.y,area.y+area.height-height)),width,height};
}
// F1 (E1): ask the helper about Screen Recording only while OCR waits for it and nothing else is in flight.
function screenProbeWanted({isMac,ocrEnabled,hasNative,nativeReady,screen,checking,shuttingDown}){
  return Boolean(isMac&&ocrEnabled&&hasNative&&nativeReady&&screen===false&&!checking&&!shuttingDown);
}
// F1 (E1): one helper restart per grant. A denied probe re-arms; a granted one restarts only when it is safe now,
// otherwise it stays armed for the next probe. A failed or unreadable probe changes nothing.
function screenGrantStep({armed,sameChild,nativeReady,screen,ocrEnabled,shuttingDown,busy},{error,out}){
  let probe=null;
  if(!error)try{probe=JSON.parse(out);}catch{probe=null;}
  if(!probe||typeof probe!=='object')return {restart:false,armed};
  if(probe.screen===false)return {restart:false,armed:true};
  if(probe.screen!==true||!armed)return {restart:false,armed};
  const clear=sameChild&&nativeReady&&screen===false&&ocrEnabled&&!shuttingDown&&!busy;
  return clear?{restart:true,armed:false}:{restart:false,armed:true};
}
// F4/F7 (E2): the helper's lifecycle. On macOS three helpers in a row that exit before 'ready' stop the restarts;
// a spawn error (no pid) never restarts. Windows keeps restarting on every exit.
const NATIVE_MAX_FAILED_SPAWNS=3;
function nativeLifecycle({failedSpawns,nativeFailed,isMac,shuttingDown},event){
  const same={failedSpawns,nativeFailed,restart:false,phaseKey:null};
  if(event?.kind==='ready')return {failedSpawns:0,nativeFailed:false,restart:false,phaseKey:null};
  if(event?.kind==='error'){
    if(event.pidDefined)return same;
    return {failedSpawns,nativeFailed:isMac?true:nativeFailed,restart:false,phaseKey:isMac?'phase.noReaderMac':'phase.noReader'};
  }
  if(event?.kind!=='exit'||shuttingDown)return same;
  if(event.sawReady)return {...same,restart:true};
  const count=failedSpawns+1;
  if(isMac&&count>=NATIVE_MAX_FAILED_SPAWNS)return {failedSpawns:count,nativeFailed:true,restart:false,phaseKey:'phase.noReaderMac'};
  return {failedSpawns:count,nativeFailed,restart:true,phaseKey:null};
}
// F4/F12 (E3): the trayModel input from the app state. Fake permissions (debug) replace the reported ones here only.
function trayInput({preferences,status,engineReady,dbBusy,startupFailed,nativeFailed,fakePerms,keyLabel}){
  const permissions=fakePerms??status.permissions;
  return {
    enabled:preferences.enabled,ocrEnabled:preferences.ocrEnabled,startAtLogin:preferences.startAtLogin,keyLabel,
    accessibility:permissions?.accessibility,screenRecording:permissions?.screen,
    installing:Boolean(dbBusy||status.setupProgress),starting:!engineReady||!status.native,failed:Boolean(startupFailed||nativeFailed),
  };
}
// Spec 6 R3.0-R3.2, F4, F6: the menu bar menu as data (failed > ax > screen > paused > starting > installing > ready). Permissions count as granted until reported.
function trayModel(input,t){
  const {enabled,ocrEnabled,installing,starting,failed,startAtLogin,keyLabel}=input;
  const accessibility=input.accessibility!==false,screenRecording=input.screenRecording!==false;
  const [stateKey,extra]=failed?['tray.state.error']:!accessibility?['tray.state.ax',{id:'allow-accessibility',label:t('tray.allowAx')}]
    :ocrEnabled&&!screenRecording?['tray.state.screen',{id:'allow-screen',label:t('tray.allowScreen')}]
    :!enabled?['tray.state.paused']:starting?['tray.state.starting']:installing?['tray.state.installing']:['tray.state.ready'];
  const state=t(stateKey,{key:keyLabel});
  const separator=()=>({type:'separator'});
  const items=[
    {id:'state',label:state,enabled:false},...(extra?[extra]:[]),separator(),
    {id:'pause',label:t(enabled?'tray.pause':'tray.resume')},
    {id:'ocr',label:t('tray.ocr'),type:'checkbox',checked:Boolean(ocrEnabled)},
    {id:'login',label:t('tray.login'),type:'checkbox',checked:Boolean(startAtLogin)},separator(),
    {id:'settings',label:t('tray.settings')},separator(),
    {id:'quit',label:t('tray.quitApp'),accelerator:'CommandOrControl+Q'},
  ];
  return {tooltip:state,items};
}
module.exports={clamp,placePopup,validateSource,contained,localAnkiUrl,safeInside,hintFor,hintBounds,hintPlace,screenProbeWanted,screenGrantStep,nativeLifecycle,trayInput,trayModel};
