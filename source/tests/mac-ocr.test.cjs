// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// macOS reader: Apple Vision OCR picks the character under the point (native/TextProbe-mac --ocr-image).
const test=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');const {execFileSync}=require('node:child_process');
const probe=path.join(__dirname,'..','native','TextProbe-mac'),image=path.join(__dirname,'fixtures','keiei-regression.png');
const ocr=(x,y)=>JSON.parse(execFileSync(probe,['--ocr-image',image,String(x),String(y)],{encoding:'utf8'}));
test('macOS OCR returns the line and the offset of the character under the point',{skip:process.platform!=='darwin'?'macOS only':!require('node:fs').existsSync(probe)&&'run npm run build:mac-native first'},()=>{
  assert.deepEqual([ocr(90,40).text,ocr(90,40).offset],['経営',0]);
  assert.deepEqual([ocr(150,40).query,ocr(150,40).offset],['営',1]);
  assert.deepEqual([ocr(140,125).text,ocr(140,125).offset],['土呂',1]);
});

// A 1000x480 pt capture at 2x: the 720x200 strip around the pointer is read first, the whole image only when needed.
const shot=(x,y)=>JSON.parse(execFileSync(probe,['--ocr-shot',path.join(__dirname,'fixtures','ocr-shot-2x.png'),String(x),String(y),'2'],{encoding:'utf8'}));
test('macOS OCR reads the strip around the pointer when the line ahead of it is inside the strip',{skip:process.platform!=='darwin'?'macOS only':!require('node:fs').existsSync(probe)&&'run npm run build:mac-native first'},()=>{
  const a=shot(100,235);  // 捕 at the start of a line longer than the strip
  assert.equal(a.log,'strip 3 lines hit');assert.equal(a.text.slice(a.offset,a.offset+4),'捕まった');
  const b=shot(440,310);assert.equal(b.text.slice(b.offset),'断を急ぐ必要はない。');
  assert.deepEqual([b.region.width,b.region.height],[720,200]);
});
test('macOS OCR falls back to the whole capture when the strip has no hit',{skip:process.platform!=='darwin'?'macOS only':!require('node:fs').existsSync(probe)&&'run npm run build:mac-native first'},()=>{
  const r=shot(500,20);  // blank top of the capture: nothing in the strip or the full image near the pointer
  assert.match(r.log,/^strip \d+ lines no hit, full \d+ lines no hit$/);assert.equal(r.text,null);
});
