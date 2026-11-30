// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const videoPause=require('../video-pause.cjs');

// sent: every command written; writable: whether send() succeeds.
function setup({enabled=true}={}){
  const sent=[];const io={writable:true};
  const video=videoPause.create({send:cmd=>{if(!io.writable)return false;sent.push(cmd);return true;},enabled:()=>enabled});
  const resumes=()=>sent.filter(c=>c.media.action==='resume');
  return {video,sent,io,resumes};
}
const X={pid:42,bundle:'com.google.Chrome',method:'mediaKey',confirmed:false};

test('show then hide pauses, then resumes once',()=>{
  const {video,sent,resumes}=setup();
  video.popupShown(42);
  assert.deepEqual(sent,[{media:{action:'pause',pid:42}}]);
  video.popupHidden();video.popupHidden();
  assert.equal(resumes().length,1);
});

test('show, hide, show, paused:null arrives, hide: a resume is still sent (R2-4)',()=>{
  const {video,resumes}=setup();
  video.popupShown(42);video.popupHidden();
  video.popupShown(42);
  video.helperEvent({kind:'media-paused',paused:null});  // the first resume's answer, while the second popup is open
  video.popupHidden();
  assert.equal(resumes().length,2);
});

test('hide while the scan key is held resumes on key up',()=>{
  const {video,resumes}=setup();
  video.popupShown(42);video.keyDown();video.popupHidden();
  assert.equal(resumes().length,0);
  video.keyUp();
  assert.equal(resumes().length,1);
});

test('paused:null with the popup closed clears the request and nothing more is sent (B2)',()=>{
  const {video,sent}=setup();
  video.popupShown(42);video.keyDown();video.popupHidden();
  video.keyUp();const before=sent.length;
  video.helperEvent({kind:'media-paused',paused:X});video.helperEvent({kind:'media-paused',paused:null});
  video.keyDown();video.keyUp();video.helperReady();
  assert.equal(sent.length,before);
});

test('paused:null with the popup closed but the key held keeps the request',()=>{
  const {video,resumes}=setup();
  video.popupShown(42);video.keyDown();video.popupHidden();
  video.helperEvent({kind:'media-paused',paused:null});
  video.keyUp();
  assert.equal(resumes().length,1);
});

test('a helper restart resumes with what the old helper reported, confirmed kept (B1)',()=>{
  const {video,io,resumes}=setup();
  video.popupShown(42);video.helperEvent({kind:'media-paused',paused:X});
  io.writable=false;video.helperExited();video.popupHidden();
  assert.equal(resumes().length,0);
  io.writable=true;video.helperReady();
  assert.deepEqual(resumes(),[{media:{action:'resume',known:X}}]);
});

test('a failed send keeps the request',()=>{
  const {video,io,resumes}=setup();
  video.popupShown(42);io.writable=false;video.popupHidden();
  io.writable=true;video.keyDown();video.keyUp();
  assert.equal(resumes().length,1);
});

test('disabled sends nothing',()=>{
  const {video,sent}=setup({enabled:false});
  video.popupShown(42);video.popupHidden();video.keyDown();video.keyUp();video.helperReady();
  assert.equal(video.quitting(),false);
  assert.deepEqual(sent,[]);
});

test('quitting resumes once, even with the popup open and the key held',()=>{
  const {video,resumes}=setup();
  video.popupShown(42);video.keyDown();
  assert.equal(video.quitting(),true);assert.equal(video.quitting(),false);
  assert.equal(resumes().length,1);
});

test('a bad pid is ignored (B6)',()=>{
  for(const pid of [0,-1,1.5,'42',null,undefined,NaN,{}]){
    const {video,sent}=setup();
    video.popupShown(pid);video.popupHidden();
    assert.deepEqual(sent,[],String(pid));
  }
});

test('a popup shown again without a pid does not pause again',()=>{
  const {video,sent}=setup();
  video.popupShown(42);video.popupShown(null);
  assert.equal(sent.length,1);
});

// B4/B5: stopping the helper.
function fakeChild(){
  const c=new EventEmitter();c.exitCode=null;c.signalCode=null;c.signals=[];c.stdinEnded=false;
  c.stdin={end:()=>{c.stdinEnded=true;}};
  c.kill=(sig='SIGTERM')=>{c.signals.push(sig);return true;};
  c.exit=(code,signal=null)=>{c.exitCode=code;c.signalCode=signal;c.emit('exit',code,signal);};
  return c;
}
const tick=ms=>new Promise(r=>setTimeout(r,ms));

test('stopChild closes stdin and calls back once on exit, without a kill',async()=>{
  const c=fakeChild();let done=0;
  videoPause.stopChild(c,()=>done++,30);
  assert.equal(c.stdinEnded,true);
  c.exit(0);await tick(60);
  assert.equal(done,1);assert.deepEqual(c.signals,[]);
});

test('stopChild kills a helper that does not exit in time',async()=>{
  const c=fakeChild();let done=0;
  videoPause.stopChild(c,()=>done++,20);
  await tick(50);
  assert.deepEqual(c.signals,['SIGKILL']);assert.equal(done,0);
  c.exit(null,'SIGKILL');assert.equal(done,1);
});

test('stopChild on an exited helper does nothing but call back',()=>{
  const c=fakeChild();c.exitCode=0;let done=0;
  videoPause.stopChild(c,()=>done++,20);
  assert.equal(c.stdinEnded,false);assert.equal(done,1);
  let done2=0;videoPause.stopChild(null,()=>done2++);assert.equal(done2,1);
});

test('killChild sends SIGTERM, then SIGKILL to the same child if it is still alive',async()=>{
  const c=fakeChild();
  videoPause.killChild(c,20);
  assert.deepEqual(c.signals,['SIGTERM']);
  await tick(50);
  assert.deepEqual(c.signals,['SIGTERM','SIGKILL']);
});

test('killChild sends no SIGKILL once the child exited',async()=>{
  const c=fakeChild();
  videoPause.killChild(c,20);c.exit(null,'SIGTERM');
  await tick(50);
  assert.deepEqual(c.signals,['SIGTERM']);
});

test('a pause reported after its resume was sent does not ask for a second resume',()=>{
  const {video,resumes}=setup();
  video.popupShown(42);video.popupHidden();  // resume sent while the helper is still pausing
  video.helperEvent({kind:'media-paused',paused:X});  // the pause finishes; the queued resume will undo it
  video.keyDown();video.keyUp();
  assert.equal(resumes().length,1);
  video.popupShown(42);video.popupHidden();  // a later popup pauses and resumes as usual
  assert.equal(resumes().length,2);
});
