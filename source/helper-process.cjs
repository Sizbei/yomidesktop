// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// macOS: stopping the TextProbe-mac helper so it never outlives YomiDesktop.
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
module.exports={stopChild,killChild};
