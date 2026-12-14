'use strict';
const {contained}=require('./core.cjs');

// Pointer tracking is independent of Shift, including the journey into the popup.
class PopupSession {
  constructor({visible,bounds,close,delay=180,schedule=setTimeout,cancel=clearTimeout}){
    Object.assign(this,{visible,bounds,close,delay,schedule,cancel});
    this.active=false;this.pending=false;this.entered=false;this.anchor=null;this.point=null;
    this.origin=null;this.lastShownAnchor=null;this.lastShownOrigin=null;
    this.timer=null;this.hintOn=false;this.hintTimer=null;this.gesture=0;this.suppressed=null;this.latestSequence=0;this.dismissedThrough=0;
  }
  cancelClose(){if(this.timer!==null){this.cancel(this.timer);this.timer=null;}}
  // A hint is separate from the lookup popup: it never makes visible() true and has its own timer.
  get hintShowing(){return this.hintOn;}
  clearHint(){this.hintOn=false;if(this.hintTimer!==null){this.cancel(this.hintTimer);this.hintTimer=null;}}
  hint(ms){
    this.clearHint();this.hintOn=true;
    // A lookup still running when the time is up gets to finish: shown() replaces the hint, empty() lets it close.
    const fire=()=>{this.hintTimer=null;if(!this.hintOn)return;if(this.pending){this.hintTimer=this.schedule(fire,250);return;}this.hintOn=false;this.close();};
    this.hintTimer=this.schedule(fire,ms);
  }
  closeHint(){if(!this.hintOn)return false;this.clearHint();this.close();return true;}
  escape(){return this.closeHint();}
  pointerDown(){return this.closeHint();}
  reset(){this.clearHint();this.cancelClose();this.active=false;this.pending=false;this.entered=false;this.anchor=null;this.origin=null;this.lastShownAnchor=null;this.lastShownOrigin=null;this.dismissedThrough=this.latestSequence;}
  newReader(){this.reset();this.gesture=0;this.suppressed=null;this.latestSequence=0;this.dismissedThrough=0;}
  shiftDown(gesture){
    this.gesture=gesture;
    // A press over a hint closes the hint and goes on to a normal lookup.
    if(this.closeHint()){this.suppressed=null;return;}
    // A press closes only a popup the user can see. A lookup still pending (or one that found nothing) must not
    // swallow the press: it starts a new lookup, and results of the older press are rejected by `accepts`.
    this.suppressed=this.visible()?gesture:null;
    if(this.suppressed!==null)this.close();
  }
  noteScan(sequence){if(Number.isInteger(sequence))this.latestSequence=Math.max(this.latestSequence,sequence);}
  accepts({gesture,sequence}={}){
    if(gesture!==undefined&&(gesture!==this.gesture||gesture===this.suppressed))return false;
    return sequence===undefined||(sequence>this.dismissedThrough&&sequence>=this.latestSequence);
  }
  begin(point,anchor,preservePointer=false){
    this.cancelClose();this.active=true;this.pending=true;this.entered=false;if(!preservePointer||!this.point)this.point=point;
    this.anchor=anchor||{x:point.x-2,y:point.y-2,width:5,height:5};
    this.origin=point;
    this.check();
  }
  shown(anchor){this.clearHint();this.pending=false;this.anchor=anchor;this.lastShownAnchor=anchor;this.lastShownOrigin=this.origin;this.check();}
  empty(){
    this.pending=false;
    if(this.visible()&&this.atSource(this.lastShownAnchor,this.lastShownOrigin)){this.anchor=this.lastShownAnchor;this.origin=this.lastShownOrigin;}
    else{this.anchor=null;this.origin=null;}
    this.check();
  }
  atSource(anchor=this.anchor,origin=this.origin){
    if(!this.point)return false;
    const nearby=anchor&&contained(this.point,{x:anchor.x-6,y:anchor.y-6,width:anchor.width+12,height:anchor.height+12});
    return nearby||Boolean(origin&&Math.abs(this.point.x-origin.x)<=8&&Math.abs(this.point.y-origin.y)<=8);
  }
  pointer(point){this.point=point;this.check();}
  check(){
    if(!this.active||!this.point)return;
    // A hint is not a lookup popup: moving the pointer doesn't close it; its own timer, a press, Esc or a click do.
    if(this.hintOn&&!this.visible())return;
    if(this.visible()&&contained(this.point,this.bounds())){this.entered=true;this.cancelClose();return;}
    if(!this.entered&&this.atSource()){this.cancelClose();return;}
    if(this.timer===null)this.timer=this.schedule(()=>{this.timer=null;this.close();},this.delay);
  }
}
module.exports={PopupSession};
