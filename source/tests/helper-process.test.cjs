// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const helper=require('../helper-process.cjs');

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
  helper.stopChild(c,()=>done++,30);
  assert.equal(c.stdinEnded,true);
  c.exit(0);await tick(60);
  assert.equal(done,1);assert.deepEqual(c.signals,[]);
});

test('stopChild kills a helper that does not exit in time',async()=>{
  const c=fakeChild();let done=0;
  helper.stopChild(c,()=>done++,20);
  await tick(50);
  assert.deepEqual(c.signals,['SIGKILL']);assert.equal(done,0);
  c.exit(null,'SIGKILL');assert.equal(done,1);
});

test('stopChild on an exited helper does nothing but call back',()=>{
  const c=fakeChild();c.exitCode=0;let done=0;
  helper.stopChild(c,()=>done++,20);
  assert.equal(c.stdinEnded,false);assert.equal(done,1);
  let done2=0;helper.stopChild(null,()=>done2++);assert.equal(done2,1);
});

test('killChild sends SIGTERM, then SIGKILL to the same child if it is still alive',async()=>{
  const c=fakeChild();
  helper.killChild(c,20);
  assert.deepEqual(c.signals,['SIGTERM']);
  await tick(50);
  assert.deepEqual(c.signals,['SIGTERM','SIGKILL']);
});

test('killChild sends no SIGKILL once the child exited',async()=>{
  const c=fakeChild();
  helper.killChild(c,20);c.exit(null,'SIGTERM');
  await tick(50);
  assert.deepEqual(c.signals,['SIGTERM']);
});
