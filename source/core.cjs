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
// Spec 6 R3.0-R3.2: the menu bar menu as data. Permissions count as granted until reported.
function trayModel(input,t){
  const {enabled,ocrEnabled,installing,startAtLogin,keyLabel}=input;
  const accessibility=input.accessibility!==false,screenRecording=input.screenRecording!==false;
  const [stateKey,extra]=!accessibility?['tray.state.ax',{id:'allow-accessibility',label:t('tray.allowAx')}]
    :ocrEnabled&&!screenRecording?['tray.state.screen',{id:'allow-screen',label:t('tray.allowScreen')}]
    :!enabled?['tray.state.paused']:installing?['tray.state.installing']:['tray.state.ready'];
  const state=t(stateKey,{key:keyLabel});
  const separator=()=>({type:'separator'});
  const items=[
    {id:'state',label:state,enabled:false},...(extra?[extra]:[]),separator(),
    {id:'pause',label:t(enabled?'tray.pause':'tray.resume')},
    {id:'ocr',label:t('tray.ocr'),type:'checkbox',checked:Boolean(ocrEnabled)},
    {id:'login',label:t('tray.login'),type:'checkbox',checked:Boolean(startAtLogin)},separator(),
    {id:'settings',label:t('tray.settings'),accelerator:'CommandOrControl+,'},separator(),
    {id:'quit',label:t('tray.quitApp'),accelerator:'CommandOrControl+Q'},
  ];
  return {tooltip:state,items};
}
module.exports={clamp,placePopup,validateSource,contained,localAnkiUrl,safeInside,hintFor,hintBounds,trayModel};
