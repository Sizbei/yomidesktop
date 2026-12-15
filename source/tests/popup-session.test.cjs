const test=require('node:test');const assert=require('node:assert/strict');
const {PopupSession}=require('../popup-session.cjs');
function setup(){
  let visible=false,timer=null,closes=0;const bounds={x:10,y:40,width:200,height:100};
  const session=new PopupSession({visible:()=>visible,bounds:()=>bounds,close:()=>{visible=false;closes++;session.reset();},schedule:fn=>{timer=fn;return fn;},cancel:id=>{if(timer===id)timer=null;}});
  return {session,bounds,get closes(){return closes;},get visible(){return visible;},open(){session.begin({x:15,y:15},{x:10,y:10,width:20,height:20});visible=true;session.shown({x:10,y:10,width:20,height:20});},tick(){const fn=timer;timer=null;fn?.();}};
}
test('moving out after releasing Shift closes popup',()=>{const t=setup();t.open();t.session.pointer({x:400,y:400});assert(t.visible);t.tick();assert(!t.visible);assert.equal(t.closes,1);});
test('pointer can cross the gap into popup and use it',()=>{const t=setup();t.open();t.session.pointer({x:15,y:35});t.session.pointer({x:15,y:50});t.tick();assert(t.visible);t.session.pointer({x:250,y:50});t.tick();assert(!t.visible);});
test('second Shift closes and ignores delayed results for that press',()=>{const t=setup();t.session.shiftDown(1);t.session.noteScan(1);t.open();t.session.shiftDown(2);t.session.noteScan(2);assert(!t.visible);assert(!t.session.accepts({gesture:2,sequence:2}));assert(!t.session.accepts({gesture:1,sequence:1}));t.session.shiftDown(3);t.session.noteScan(3);assert(t.session.accepts({gesture:3,sequence:3}));});
test('dismissal invalidates results that arrive after pointer left',()=>{const t=setup();t.session.shiftDown(1);t.session.noteScan(4);t.open();t.session.pointer({x:400,y:400});t.tick();assert(!t.session.accepts({gesture:1,sequence:4}));});
test('a reader restart resets sequence without blocking future lookups',()=>{const t=setup();t.session.noteScan(100);t.session.reset();t.session.newReader();t.session.shiftDown(1);assert(t.session.accepts({gesture:1,sequence:1}));});
test('asynchronous lookup does not overwrite a newer outside pointer position',()=>{const t=setup();t.open();t.session.pointer({x:400,y:400});t.session.begin({x:15,y:15},{x:10,y:10,width:20,height:20},true);t.tick();assert(!t.visible);});
test('OCR box rounding cannot immediately dismiss the result at its scan point',()=>{const t=setup();t.open();t.session.begin({x:15,y:15},{x:25,y:25,width:10,height:10},true);t.session.shown({x:25,y:25,width:10,height:10});t.tick();assert(t.visible);});
test('small pointer jitter and a missed OCR scan preserve the current popup',()=>{const t=setup();t.open();t.session.pointer({x:33,y:15});t.session.begin({x:33,y:15});t.session.empty();t.tick();assert(t.visible);t.session.pointer({x:400,y:400});t.tick();assert(!t.visible);});
test('an empty scan on a different word still closes the previous popup',()=>{const t=setup();t.open();t.session.pointer({x:400,y:400});t.session.begin({x:400,y:400});t.session.empty();t.tick();assert(!t.visible);});
test('a press while a lookup is still pending (nothing on screen) starts a new lookup instead of closing',()=>{const t=setup();t.session.shiftDown(1);t.session.noteScan(1);t.session.begin({x:15,y:15});assert(!t.visible);t.session.shiftDown(2);t.session.noteScan(2);assert.equal(t.closes,0);assert(t.session.accepts({gesture:2,sequence:2}));assert(!t.session.accepts({gesture:1,sequence:1}));});
test('a lookup that ends without a popup (empty) does not swallow the next press',()=>{const t=setup();t.session.shiftDown(1);t.session.begin({x:15,y:15});t.session.empty();t.session.shiftDown(2);assert(t.session.accepts({gesture:2,sequence:5}));});
// Hints: the fake keeps every scheduled callback so the hint timer and the close timer can coexist.
function hintSetup(){
  let visible=false,closes=0;const timers=new Set();const bounds={x:10,y:40,width:200,height:100};
  const session=new PopupSession({visible:()=>visible,bounds:()=>bounds,close:()=>{visible=false;closes++;session.reset();},schedule:(fn,ms)=>{const id={fn,ms};timers.add(id);return id;},cancel:id=>{timers.delete(id);}});
  return {session,timers,get closes(){return closes;},get visible(){return visible;},
    open(){session.begin({x:15,y:15},{x:10,y:10,width:20,height:20});visible=true;session.shown({x:10,y:10,width:20,height:20});},
    hintTimer(ms){return [...timers].find(t=>t.ms===ms);}};
}
test('a press while a hint shows closes the hint and the same gesture is accepted',()=>{const t=hintSetup();t.session.hint(3000);assert(t.session.hintShowing);t.session.shiftDown(1);t.session.noteScan(1);assert.equal(t.closes,1);assert(!t.session.hintShowing);assert.equal(t.hintTimer(3000),undefined);assert(t.session.accepts({gesture:1,sequence:1}));});
test('escape() and pointerDown() close a hint and report it',()=>{for(const m of ['escape','pointerDown']){const t=hintSetup();t.session.hint(3000);assert.equal(t.session[m](),true);assert.equal(t.closes,1);assert(!t.session.hintShowing);assert.equal(t.hintTimer(3000),undefined);}});
test('escape() and pointerDown() with no hint do nothing',()=>{const t=hintSetup();assert.equal(t.session.escape(),false);assert.equal(t.session.pointerDown(),false);assert.equal(t.closes,0);});
test('the hint never makes visible() true',()=>{const t=hintSetup();t.session.hint(3000);assert(!t.visible);});
test('the hint closes itself after its time',()=>{const t=hintSetup();t.session.hint(3000);t.hintTimer(3000).fn();assert.equal(t.closes,1);assert(!t.session.hintShowing);});
test('the hint timer does nothing after shown() displays a real popup',()=>{const t=hintSetup();t.session.hint(1000);const pending=t.hintTimer(1000);t.open();assert(!t.session.hintShowing);assert.equal(t.hintTimer(1000),undefined);pending.fn();assert.equal(t.closes,0);assert(t.visible);});
test('a hint followed by an empty lookup leaves nothing showing',()=>{const t=hintSetup();t.session.hint(3000);t.session.shiftDown(1);t.session.begin({x:15,y:15});t.session.empty();assert(!t.session.hintShowing);assert(!t.visible);assert.equal(t.hintTimer(3000),undefined);});
test('reset() clears the hint and cancels its timer',()=>{const t=hintSetup();t.session.hint(3000);const pending=t.hintTimer(3000);t.session.reset();assert(!t.session.hintShowing);assert.equal(t.hintTimer(3000),undefined);pending.fn();assert.equal(t.closes,0);});
test('with a real popup and no hint, a press still suppresses as before',()=>{const t=hintSetup();t.session.shiftDown(1);t.open();t.session.shiftDown(2);assert.equal(t.closes,1);assert(!t.session.accepts({gesture:2,sequence:1}));});
test('holding the key and moving over unreadable text keeps the hint up',()=>{const t=hintSetup();t.session.hint(3000);t.session.begin({x:300,y:300});t.session.pointer({x:301,y:300});t.session.empty();for(const id of [...t.timers])if(id.ms===180)id.fn();assert.equal(t.closes,0);assert(t.session.hintShowing);});
test('the hint timer waits for a lookup still running instead of killing it',()=>{const t=hintSetup();t.session.hint(3000);const pending=t.hintTimer(3000);t.session.begin({x:15,y:15});pending.fn();assert.equal(t.closes,0);assert(t.session.hintShowing);const again=t.hintTimer(250);assert(again,'rescheduled');t.session.empty();again.fn();assert.equal(t.closes,1);assert(!t.session.hintShowing);});
test('hold and move: a later scan of the held press is accepted over a hint and the popup replaces it for good',()=>{
  // Mirrors main: showHint's hidePopup() resets, the hint shows, then a scan over real text runs lookup(), which parks the hint (clearHint) before shown().
  const t=hintSetup();t.session.shiftDown(1);t.session.noteScan(3);t.session.reset();t.session.hint(3000);const pending=t.hintTimer(3000);
  t.session.noteScan(4);assert(t.session.accepts({gesture:1,sequence:4}),'the held press still reaches lookup');
  t.session.begin({x:15,y:15},{x:10,y:10,width:20,height:20},true);t.session.pointer({x:16,y:15});assert.equal(t.closes,0,'moving under a hint closes nothing');
  t.session.clearHint();assert(!t.timers.has(pending),'parking the hint cancels its timer');
  t.open();pending.fn();assert(t.visible,'a stale hint timer cannot close the popup');assert.equal(t.closes,0);
  assert(!t.session.accepts({gesture:1,sequence:3}),'the scan that earned the hint stays rejected');
});
