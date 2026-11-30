// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// macOS: the video under the word pauses while its popup is open (TextProbe.swift, Media). It plays again once the
// popup is closed and the scan key is up, so moving across blank space with the key held does not restart it.
// send(cmd) writes a command to the helper and returns whether it was written; enabled() covers macOS and the preference.
function create({send,enabled}){
  let asked=false,paused=null,popupOpen=false,keyHeld=false;  // paused: what the helper reports as paused
  let resumeSent=false;  // a resume is queued in the helper after the pause it answers
  function resume(){
    if(!asked||popupOpen||keyHeld)return false;
    if(!send({media:{action:'resume',known:paused}}))return false;  // not written: kept for the next helper
    asked=false;resumeSent=true;return true;
  }
  return {
    // pid: the app under the word, only when the popup was not already showing.
    popupShown(pid){popupOpen=true;if(!enabled()||!Number.isInteger(pid)||pid<=0)return;asked=true;resumeSent=false;send({media:{action:'pause',pid}});},
    popupHidden(){popupOpen=false;return resume();},
    keyDown(){keyHeld=true;},
    keyUp(){keyHeld=false;return resume();},
    // paused:{pid,bundle,method,confirmed}|null, kept as sent so a restarted helper gets it back as `known`.
    // A pause that ended in nothing clears the request; while a popup is open a pause for it may still be queued.
    helperEvent(e){
      if(e?.kind!=='media-paused')return;
      paused=e.paused||null;
      // A pause reported after its resume was sent is undone by that queued resume: no second one.
      if(paused){if(!resumeSent)asked=true;}else if(!popupOpen&&!keyHeld)asked=false;
    },
    helperReady(){return resume();},
    helperExited(){keyHeld=false;},
    // Returns whether a resume was sent.
    quitting(){popupOpen=false;keyHeld=false;return resume();},
    resume,
  };
}
const alive=child=>Boolean(child)&&child.exitCode===null&&child.signalCode===null;
// Closes the helper's stdin (it finishes queued commands, then exits); SIGKILL if that child is still running after ms.
function stopChild(child,done=()=>{},ms=3000){
  if(!alive(child)){done();return;}
  const timer=setTimeout(()=>{if(alive(child))child.kill('SIGKILL');},ms);
  child.once('exit',()=>{clearTimeout(timer);done();});
  child.stdin?.end();
}
// A stuck helper: SIGTERM now, SIGKILL to the same child after ms if it is still running.
function killChild(child,ms=3000){
  if(!alive(child))return;
  child.kill();
  const timer=setTimeout(()=>{if(alive(child))child.kill('SIGKILL');},ms);
  child.once('exit',()=>clearTimeout(timer));
}
module.exports={create,stopChild,killChild};
