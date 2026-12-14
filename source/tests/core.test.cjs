const test=require('node:test');const assert=require('node:assert/strict');
const {placePopup,validateSource,localAnkiUrl}=require('../core.cjs');const anki=require('../anki.cjs');
test('popup remains on the target monitor, including negative coordinates',()=>{
  for(const area of [{x:0,y:0,width:1920,height:1080},{x:-1920,y:0,width:1920,height:1080},{x:0,y:-1440,width:2560,height:1440}])for(const anchor of [{x:area.x+1,y:area.y+1,width:30,height:30},{x:area.x+area.width-5,y:area.y+area.height-5,width:30,height:30}]){const p=placePopup(anchor,{width:400,height:250},area);assert(p.x>=area.x&&p.y>=area.y);assert(p.x+p.width<=area.x+area.width&&p.y+p.height<=area.y+area.height);}
});
test('the character offset is preserved and surrogate pairs are not split',()=>{const p=validateSource({text:'昨日は𠮷野に行った。',offset:3},2);assert.equal(p.query,'𠮷野');assert.equal(p.offset,3);assert.equal(validateSource({text:'abc',offset:-1}),null);assert.equal(validateSource({text:'a b',offset:1}),null);});
test('Anki connection is restricted to loopback',()=>{assert.equal(localAnkiUrl('http://127.0.0.1:8765'),'http://127.0.0.1:8765/');for(const u of ['https://example.com','http://example.com:8765','http://user:secret@localhost:8765'])assert.throws(()=>localAnkiUrl(u));});
test('Anki preparation never creates note types or notes',async()=>{
  const actions=[];const fetcher=async(_url,request)=>{const body=JSON.parse(request.body);actions.push(body);const result=body.action==='version'?6:body.action==='modelNames'?[]:null;return {ok:true,json:async()=>({result,error:null})};};
  await assert.rejects(anki.prepare('http://127.0.0.1:8765','','Parole',fetcher),/missing the note type/);assert(!actions.some(a=>['createModel','addNote','createDeck'].includes(a.action)));
});
test('existing Firefox note type is checked and never overwritten',async()=>{
  const actions=[];const fetcher=async(_url,request)=>{const b=JSON.parse(request.body);actions.push(b.action);return {ok:true,json:async()=>({result:b.action==='version'?6:b.action==='modelNames'?[anki.modelName]:b.action==='modelFieldNames'?Object.keys(anki.fieldMarkers):null,error:null})};};const r=await anki.prepare('http://localhost:8765','','Parole',fetcher);assert.equal(r.deck,'Parole');assert.equal(r.model,'Kaishi 1.5k');assert(!actions.includes('createModel'));assert(!actions.includes('updateModelTemplates'));assert(!actions.includes('addNote'));
});
test('desktop mapping copies the Firefox card settings, adding frequency and source to Notes',()=>{const options={profileCurrent:0,profiles:[{options:{dictionaries:[{name:'A'},{name:'B'}],anki:{}}}]};anki.applyMapping(options,'http://localhost:8765','','Yomitan');assert.deepEqual(options.profiles[0].options.dictionaries.map(d=>d.name),['A','B']);const a=options.profiles[0].options.anki;const {cardFormats,...rest}=anki.firefoxAnki;for(const [k,v] of Object.entries(rest))assert.deepEqual(a[k],v,k);const expected=structuredClone(cardFormats);expected[0].fields.Notes.value=anki.extraFields.Notes;assert.deepEqual(a.cardFormats,expected);assert(a.cardFormats[0].fields.Notes.value.includes('{frequency-harmonic-rank}'));assert(a.cardFormats[0].fields.Notes.value.includes('{document-title}'));assert.equal(a.cardFormats[0].model,'Kaishi 1.5k');assert.equal(a.cardFormats[0].fields['Word Meaning'].value,'');assert.equal(a.enable,true);});
test('setup wizard creates the starter note type only when asked and maps cards to it',async()=>{
  const actions=[];let created=null;const fetcher=async(_url,request)=>{const b=JSON.parse(request.body);actions.push(b.action);if(b.action==='createModel')created=b.params;const result=b.action==='version'?6:b.action==='modelNames'?(created?[created.modelName]:[]):b.action==='modelFieldNames'?created.inOrderFields:null;return {ok:true,json:async()=>({result,error:null})};};
  const r=await anki.prepare('http://127.0.0.1:8765','','Giapponese',fetcher,{createModel:true});
  assert.equal(r.model,anki.starterModel);assert.deepEqual(created.inOrderFields,Object.keys(anki.fieldMarkers));assert(actions.includes('createDeck'));assert(!actions.includes('addNote'));
  const options={profileCurrent:0,profiles:[{options:{anki:{}}}]};const mapped=anki.applyMapping(options,'http://127.0.0.1:8765','','Giapponese',{model:r.model,autoMeaning:true});
  const format=mapped.profiles[0].options.anki.cardFormats.find(f=>f.model);assert.equal(format.model,anki.starterModel);assert.equal(format.deck,'Giapponese');assert.equal(format.fields['Word Meaning'].value,'{glossary-first}');
});
test('suggested dictionaries are recognised by title, including older names',()=>{
  const {installedIds,suggestedDictionaries}=require('../setup.cjs');
  assert.equal(suggestedDictionaries.length,8);assert(suggestedDictionaries.every(d=>/^https:\/\//.test(d.url)));
  assert.deepEqual(installedIds([{title:'Jitendex.org [2026-04-04]'},{title:'JPDBv2㋕'},{title:'Youtube'},{title:'Jiten'},{title:'Jiten (Drama)'}]).sort(),['jiten','jiten-drama','jiten-youtube','jitendex','jpdb']);
});
test('an interrupted import (dictionary with no entries) does not count as installed',()=>{
  const {installedIds,emptyDictionaries}=require('../setup.cjs');
  const broken={title:'Jitendex.org [2026-11-23]',counts:{terms:{total:0},termMeta:{total:0},kanji:{total:0},kanjiMeta:{total:0},tagMeta:{total:0},media:{total:0}}};
  const fine={title:'JMnedict [2026-11-29]',counts:{terms:{total:668037},termMeta:{total:0},kanji:{total:0},kanjiMeta:{total:0},tagMeta:{total:12},media:{total:0}}};
  assert.deepEqual(installedIds([broken,fine]),['jmnedict']);
  assert.deepEqual(emptyDictionaries([broken,fine,{title:'Old, no counts'}]).map(d=>d.title),['Jitendex.org [2026-11-23]']);
  const partial={...fine,title:'BCCWJ',importSuccess:false};
  assert.deepEqual(emptyDictionaries([partial]).map(d=>d.title),['BCCWJ']);
  assert.deepEqual(installedIds([partial]),[]);
});
test('a dictionary imported twice is broken and offered for repair',()=>{
  const {emptyDictionaries,installedIds,repairableDictionaries}=require('../setup.cjs');
  const full={terms:{total:437367},termMeta:{total:0},kanji:{total:0},kanjiMeta:{total:0},tagMeta:{total:46},media:{total:472}};
  const twice=[{title:'Jitendex.org [2026-11-23]',counts:full},{title:'Jitendex.org [2026-11-23]',counts:full},{title:'JMnedict [2026-11-29]',counts:full}];
  assert.deepEqual(emptyDictionaries(twice).map(d=>d.title),['Jitendex.org [2026-11-23]','Jitendex.org [2026-11-23]']);
  assert.deepEqual(installedIds(twice),['jmnedict']);
  assert.deepEqual(repairableDictionaries(twice).map(d=>d.id),['jitendex']);
});
test('only suggested dictionaries are offered for automatic repair',()=>{
  const {repairableDictionaries}=require('../setup.cjs');
  const zero={terms:{total:0},termMeta:{total:0},kanji:{total:0},kanjiMeta:{total:0},tagMeta:{total:0},media:{total:0}};
  assert.deepEqual(repairableDictionaries([{title:'Jitendex.org [2026-11-23]',counts:zero},{title:'My own dictionary',counts:zero}]).map(d=>d.id),['jitendex']);
});
// VLC integration is Windows-only (PE headers, VLC_PLUGIN_PATH); not ported to macOS.
test('VLC setup: module folder per architecture, vlcrc filter and token, old folders replaced',{skip:process.platform!=='win32'},()=>{
  const vlc=require('../vlc-setup.cjs');const path=require('node:path');
  assert.equal(vlc.exeArch(process.execPath),process.arch==='ia32'?'x86':'x64');
  assert.equal(vlc.exeArch(__filename),null);
  const folder=path.join(__dirname,'..','vlc-plugin','x64');
  assert.deepEqual(vlc.pluginPath(['C:/Other/plugins','C:/Old/YomiDesktop/source/vlc-plugin','C:/Old/YomiDesktop/source/vlc-plugin/x86'],folder),['C:/Other/plugins',folder]);
  const before='[core]\r\n#sub-filter=\r\nsub-filter=marq\r\nvolume=256\r\n';
  const after=vlc.updateVlcrc(before,'a'.repeat(64));
  assert.match(after,/\r\nsub-filter=marq:yomidesktop\r\n/);assert.match(after,/\r\nyomidesktop-token=a{64}\r\n/);assert.match(after,/#sub-filter=\r\n/);assert.match(after,/volume=256/);
  assert.equal(vlc.updateVlcrc(after,'a'.repeat(64)),after,'Running twice changes nothing');
  assert.match(vlc.updateVlcrc('','b'.repeat(64)),/^\r\n# YomiDesktop: direct subtitle text\r\nsub-filter=yomidesktop\r\nyomidesktop-token=b{64}\r\n$/);
});
// Spec 6: hints at the pointer and the menu bar model.
const {translator}=require('../ui/i18n.js');
const core=require('../core.cjs');
test('hintFor: each trigger gives its key and text',()=>{
  const seen=new Set();
  assert.deepEqual(core.hintFor({kind:'unsupported',source:'Preview',pid:42},{ocrEnabled:false},seen),{key:'noDirect:Preview:42',textKey:'hint.noDirect'});
  assert.deepEqual(core.hintFor({kind:'unsupported',source:'Preview',pid:42,reason:'no-screen-permission'},{ocrEnabled:true},seen),{key:'screen',textKey:'hint.screen'});
  assert.deepEqual(core.hintFor({kind:'unsupported',source:'Preview',pid:42,reason:'no-screen-permission'},{ocrEnabled:false},seen),{key:'screen',textKey:'hint.screen'});
  assert.deepEqual(core.hintFor({kind:'busy'},{ocrEnabled:true},seen),{key:'installing',textKey:'hint.installing'});
  assert.equal(seen.size,0,'hintFor does not mutate seen');
});
test('hintFor: ordinary misses give no hint',()=>{
  const seen=new Set();
  assert.equal(core.hintFor({kind:'unsupported',source:'Preview',pid:42,reason:'no-character-provider'},{ocrEnabled:true},seen),null);
  for(const event of [null,undefined,{count:0},{kind:'stale'},{kind:'failed'},{kind:'result',count:0}])assert.equal(core.hintFor(event,{ocrEnabled:false},seen),null,JSON.stringify(event));
});
test('hintFor: once per app, once per install run',()=>{
  const seen=new Set();const ev={kind:'unsupported',source:'Preview',pid:42};
  const first=core.hintFor(ev,{ocrEnabled:false},seen);seen.add(first.key);
  assert.equal(core.hintFor(ev,{ocrEnabled:false},seen),null);
  assert.equal(core.hintFor({...ev,pid:43},{ocrEnabled:false},seen).key,'noDirect:Preview:43');
  assert.equal(core.hintFor({...ev,source:'Books'},{ocrEnabled:false},seen).key,'noDirect:Books:42');
  const busy=core.hintFor({kind:'busy'},{ocrEnabled:false},seen);seen.add(busy.key);
  assert.equal(core.hintFor({kind:'busy'},{ocrEnabled:false},seen),null);
  seen.delete('installing');
  assert.equal(core.hintFor({kind:'busy'},{ocrEnabled:false},seen).key,'installing');
  seen.add('screen');assert.equal(core.hintFor({...ev,reason:'no-screen-permission'},{ocrEnabled:true},seen),null);
});
test('hintFor: text in English and Italian',()=>{
  const en=translator('en'),it=translator('it');
  assert.equal(en('hint.noDirect'),'Can’t read text here. Turn on Read Images (OCR) in the menu bar.');
  assert.equal(en('hint.screen'),'Allow Screen Recording in the menu bar to read images.');
  assert.equal(en('hint.installing'),'Dictionaries are still installing.');
  for(const key of ['hint.noDirect','hint.screen','hint.installing']){assert.notEqual(it(key),en(key),key);assert.notEqual(it(key),key,key);}
});
test('hintBounds: width and height follow the text',()=>{
  const area={x:0,y:0,width:1920,height:1080},pointer={x:500,y:500};
  const it=translator('it'),longest=Math.max(...['hint.noDirect','hint.screen','hint.installing'].flatMap(k=>[it(k),translator('en')(k)]).map(s=>s.length));
  const big=core.hintBounds('x'.repeat(longest),pointer,area);
  assert(big.width<=420);assert(longest*6.4<=2*(big.width-24),'fits on two lines');
  const small=core.hintBounds('Hi',pointer,area);assert.equal(small.width,160);assert.equal(small.height,44);
  assert.equal(core.hintBounds('x'.repeat(30),pointer,area).width,30*6.4+24);
  assert.equal(core.hintBounds('x'.repeat(80),pointer,area).height,64);
  assert.equal(core.hintBounds('x'.repeat(80),pointer,area).width,420);
});
test('hintBounds: above the pointer, flips below at the top, stays inside at the corners',()=>{
  const area={x:0,y:25,width:1440,height:875};
  const b=core.hintBounds('Dictionaries are still installing',{x:500,y:500},area);
  assert.equal(b.x,512);assert.equal(b.y,500-b.height-12);assert(b.y+b.height<500);
  const top=core.hintBounds('Dictionaries are still installing',{x:500,y:40},area);
  assert.equal(top.y,40+24);
  for(const a of [area,{x:-1920,y:0,width:1920,height:1080},{x:0,y:-1440,width:2560,height:1440}])for(const p of [{x:a.x,y:a.y},{x:a.x+a.width-1,y:a.y},{x:a.x,y:a.y+a.height-1},{x:a.x+a.width-1,y:a.y+a.height-1}]){
    const r=core.hintBounds('x'.repeat(60),p,a);
    assert(r.x>=a.x&&r.y>=a.y&&r.x+r.width<=a.x+a.width&&r.y+r.height<=a.y+a.height,JSON.stringify({a,p,r}));
  }
});
const trayBase={enabled:true,accessibility:true,screenRecording:true,ocrEnabled:false,installing:false,startAtLogin:false,keyLabel:'Shift'};
const trayIds=m=>m.items.map(i=>i.type==='separator'?'-':i.id);
test('trayModel: five states in priority order',()=>{
  const t=translator('en');const first=input=>core.trayModel({...trayBase,...input},t).items[0].label;
  assert.equal(first({}),'Press Shift on a word to look up');
  assert.equal(first({installing:true}),'Installing dictionaries…');
  assert.equal(first({installing:true,enabled:false}),'Paused');
  assert.equal(first({installing:true,enabled:false,ocrEnabled:true,screenRecording:false}),'OCR needs Screen Recording');
  assert.equal(first({installing:true,enabled:false,ocrEnabled:true,screenRecording:false,accessibility:false}),'Accessibility is off');
  assert.equal(first({screenRecording:false}),'Press Shift on a word to look up','Screen Recording only matters with OCR on');
  assert.equal(first({accessibility:undefined,screenRecording:undefined,ocrEnabled:true}),'Press Shift on a word to look up','permissions default to true');
});
test('trayModel: item order, separators and extra items',()=>{
  const t=translator('en');
  assert.deepEqual(trayIds(core.trayModel(trayBase,t)),['state','-','pause','ocr','login','-','settings','-','quit']);
  assert.deepEqual(trayIds(core.trayModel({...trayBase,accessibility:false},t)),['state','allow-accessibility','-','pause','ocr','login','-','settings','-','quit']);
  assert.deepEqual(trayIds(core.trayModel({...trayBase,ocrEnabled:true,screenRecording:false},t)),['state','allow-screen','-','pause','ocr','login','-','settings','-','quit']);
  for(const s of [{enabled:false},{installing:true}])assert.deepEqual(trayIds(core.trayModel({...trayBase,...s},t)),['state','-','pause','ocr','login','-','settings','-','quit']);
  const m=core.trayModel(trayBase,t),by=id=>m.items.find(i=>i.id===id);
  assert.equal(by('state').enabled,false);
  assert.equal(by('settings').accelerator,'CommandOrControl+,');assert.equal(by('quit').accelerator,'CommandOrControl+Q');
  assert.equal(m.tooltip,by('state').label);
  assert.equal(core.trayModel({...trayBase,accessibility:false},t).tooltip,'Accessibility is off');
});
test('trayModel: checkboxes and pause follow their inputs',()=>{
  const t=translator('en');const by=(input,id)=>core.trayModel({...trayBase,...input},t).items.find(i=>i.id===id);
  assert.equal(by({},'ocr').type,'checkbox');assert.equal(by({},'ocr').checked,false);assert.equal(by({ocrEnabled:true},'ocr').checked,true);
  assert.equal(by({},'login').type,'checkbox');assert.equal(by({},'login').checked,false);assert.equal(by({startAtLogin:true},'login').checked,true);
  assert.equal(by({},'pause').label,'Pause YomiDesktop');assert.equal(by({enabled:false},'pause').label,'Resume YomiDesktop');
});
test('trayModel: English and Italian labels, stable JSON',()=>{
  const en=core.trayModel({...trayBase,accessibility:false},translator('en'));
  assert.deepEqual(en.items.filter(i=>i.label).map(i=>i.label),['Accessibility is off','Allow Accessibility…','Pause YomiDesktop','Read Images (OCR)','Open at Login','Settings…','Quit YomiDesktop']);
  assert.equal(core.trayModel({...trayBase,ocrEnabled:true,screenRecording:false},translator('en')).items[1].label,'Allow Screen Recording…');
  const it=core.trayModel({...trayBase,accessibility:false},translator('it'));
  const itLabels=it.items.filter(i=>i.label).map(i=>i.label);
  for(let i=0;i<itLabels.length;i++){assert(!itLabels[i].startsWith('tray.'),itLabels[i]);}
  assert.notDeepEqual(itLabels,en.items.filter(i=>i.label).map(i=>i.label));
  assert.match(core.trayModel(trayBase,translator('it')).tooltip,/Shift/);
  assert.equal(JSON.stringify(core.trayModel(trayBase,translator('en'))),JSON.stringify(core.trayModel({...trayBase},translator('en'))));
});
test('spec 6 strings exist in both languages',()=>{
  const {strings}=require('../ui/i18n.js');
  const keys=['hint.noDirect','hint.screen','hint.installing','tray.state.ax','tray.state.screen','tray.state.paused','tray.state.installing','tray.state.ready','tray.allowAx','tray.allowScreen','tray.pause','tray.resume','tray.ocr','tray.login','tray.settings','tray.quitApp','setup.trySample','sample.intro','sample.lines','sample.fallback','status.turnOnOcr'];
  for(const k of keys){assert(strings.en[k],'en '+k);assert(strings.it[k],'it '+k);}
  assert.equal(strings.en['sample.lines'],strings.it['sample.lines']);assert.equal(strings.en['sample.lines'].split('\n').length,5);
  assert.equal(translator('en')('phase.noDirectMac',{source:'Preview'}),'Preview: can’t read text directly.');
  assert.equal(translator('en')('phase.noDirect',{source:'Preview'}),'Preview: direct reading not available. You can turn on OCR.');
});
