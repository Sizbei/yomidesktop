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
