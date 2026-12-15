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
test('hintPlace: size comes from the measurement, rounded up and capped',()=>{
  assert.equal(typeof core.hintPlace,'function');
  const area={x:0,y:0,width:1920,height:1080},pointer={x:500,y:500};
  assert.deepEqual(core.hintPlace({width:207.49,height:60.2},pointer,area),{x:512,y:500-61-12,width:208,height:61});
  assert.equal(core.hintPlace({width:60,height:44},pointer,area).width,60,'no minimum width');
  assert.equal(core.hintPlace({width:420,height:44},pointer,area).width,420);
  assert.equal(core.hintPlace({width:600,height:64},pointer,area).width,420,'420 cap');
  const narrow=core.hintPlace({width:400,height:64},{x:100,y:40},{x:0,y:0,width:300,height:50});
  assert.deepEqual(narrow,{x:0,y:0,width:300,height:50},'a narrow, short work area caps both sides');
});
test('hintPlace: above the pointer, flips below at the top, clamps right and bottom',()=>{
  const area={x:0,y:25,width:1440,height:875},size={width:200,height:44};
  assert.deepEqual(core.hintPlace(size,{x:500,y:500},area),{x:512,y:444,width:200,height:44});
  assert.equal(core.hintPlace(size,{x:500,y:81},area).y,25,'fits exactly above: no flip');
  assert.equal(core.hintPlace(size,{x:500,y:80},area).y,104,'flips to pointer.y+24');
  assert.equal(core.hintPlace(size,{x:500,y:40},area).y,64);
  assert.equal(core.hintPlace(size,{x:1439,y:500},area).x,1240,'kept inside the right edge');
  assert.equal(core.hintPlace(size,{x:10,y:50},{x:0,y:0,width:400,height:100}).y,56,'flipped below, then kept inside the bottom');
});
test('hintPlace: negative-origin displays and every corner stay inside, in whole pixels',()=>{
  assert.deepEqual(core.hintPlace({width:200,height:44},{x:-5,y:500},{x:-1920,y:0,width:1920,height:1080}),{x:-200,y:444,width:200,height:44});
  assert.equal(core.hintPlace({width:200,height:44},{x:100,y:-1430},{x:0,y:-1440,width:2560,height:1440}).y,-1406);
  for(const a of [{x:0,y:25,width:1440,height:875},{x:-1920,y:0,width:1920,height:1080},{x:0,y:-1440,width:2560,height:1440}])for(const p of [{x:a.x,y:a.y},{x:a.x+a.width-1,y:a.y},{x:a.x,y:a.y+a.height-1},{x:a.x+a.width-1,y:a.y+a.height-1}]){
    const r=core.hintPlace({width:396.2,height:83.4},p,a);
    assert(r.x>=a.x&&r.y>=a.y&&r.x+r.width<=a.x+a.width&&r.y+r.height<=a.y+a.height,JSON.stringify({a,p,r}));
    assert(Object.values(r).every(Number.isInteger),JSON.stringify(r));
  }
});
test('hintPlace: a missing or broken measurement falls back to 420x64',()=>{
  const area={x:0,y:0,width:1920,height:1080},pointer={x:500,y:500};
  for(const size of [null,undefined,{},{width:NaN,height:44},{width:Infinity,height:44},{width:-1,height:44},{width:200,height:0},{width:'200',height:'44'}]){
    const r=core.hintPlace(size,pointer,area);
    assert.deepEqual(r,{x:512,y:500-64-12,width:420,height:64},String(JSON.stringify(size)));
  }
  assert.deepEqual(core.hintPlace(null,{x:10,y:40},{x:0,y:0,width:300,height:50}),{x:0,y:0,width:300,height:50},'the fallback is capped by a narrow work area');
});
// Second-display placement: the rectangle stays inside the work area, in whole pixels, and leaves the pointer uncovered.
const hintInside=(r,a)=>r.x>=a.x&&r.y>=a.y&&r.x+r.width<=a.x+a.width&&r.y+r.height<=a.y+a.height&&Object.values(r).every(Number.isInteger);
const hintCovers=(r,p)=>p.x>=r.x&&p.x<r.x+r.width&&p.y>=r.y&&p.y<r.y+r.height;
test('hintPlace: displays left, right, above and below the primary, with menu bar and Dock insets',()=>{
  const areas=[
    {x:0,y:25,width:1440,height:875},        // primary, menu bar inset
    {x:80,y:25,width:1360,height:875},       // primary, Dock on the left
    {x:0,y:25,width:1440,height:805},        // primary, Dock at the bottom
    {x:-1920,y:0,width:1920,height:1080},    // left of the primary
    {x:-2560,y:-400,width:2560,height:1415}, // left and higher, with its own menu bar
    {x:1440,y:-300,width:2560,height:1415},  // right and higher
    {x:1440,y:600,width:1280,height:720},    // right and lower
    {x:0,y:-1440,width:2560,height:1440},    // above
    {x:-300,y:900,width:1920,height:1055},   // below, offset left
    {x:-800,y:-600,width:800,height:600}     // small, up and left
  ];
  const sizes=[{width:60,height:44},{width:207.49,height:60.2},{width:396.2,height:83.4},{width:600,height:64},null];
  for(const a of areas)for(const size of sizes){
    const xs=[a.x-1,a.x,a.x+1,a.x+11,a.x+12,a.x+Math.floor(a.width/2),a.x+a.width-433,a.x+a.width-432,a.x+a.width-13,a.x+a.width-1,a.x+a.width];
    const ys=[a.y-1,a.y,a.y+1,a.y+55,a.y+56,a.y+96,a.y+Math.floor(a.height/2),a.y+a.height-109,a.y+a.height-108,a.y+a.height-1,a.y+a.height];
    for(const x of xs)for(const y of ys)for(const p of [{x,y},{x:x+0.5,y:y+0.25}]){
      const r=core.hintPlace(size,p,a),info=JSON.stringify({a,size,p,r});
      assert(hintInside(r,a),`outside: ${info}`);
      assert(!hintCovers(r,p),`covers the pointer: ${info}`);
    }
  }
});
test('hintPlace: pointer on the border between two displays stays clear on either side',()=>{
  const left={x:0,y:25,width:1440,height:875},right={x:1440,y:0,width:1920,height:1080},size={width:200,height:44};
  // Electron may hand either display's work area for x=1440: on the right one the hint goes right, on the left one it is kept inside.
  assert.deepEqual(core.hintPlace(size,{x:1440,y:500},right),{x:1452,y:444,width:200,height:44});
  assert.deepEqual(core.hintPlace(size,{x:1440,y:500},left),{x:1240,y:444,width:200,height:44});
  // A display below: the pointer on its top row flips below the pointer, inside that display.
  const below={x:0,y:900,width:1440,height:900};
  assert.deepEqual(core.hintPlace(size,{x:300,y:900},below),{x:312,y:924,width:200,height:44});
  // The display above holds the hint when the pointer is on its last row.
  const above={x:0,y:-1080,width:1920,height:1080};
  assert.deepEqual(core.hintPlace(size,{x:300,y:-1},above),{x:312,y:-57,width:200,height:44});
});
test('hintPlace: each edge of a negative-origin display',()=>{
  const a={x:-1920,y:-1080,width:1920,height:1080},size={width:200,height:44};
  assert.deepEqual(core.hintPlace(size,{x:-1920,y:-540},a),{x:-1908,y:-596,width:200,height:44},'left edge');
  assert.deepEqual(core.hintPlace(size,{x:-1,y:-540},a),{x:-200,y:-596,width:200,height:44},'right edge: kept inside, above the pointer');
  assert.deepEqual(core.hintPlace(size,{x:-960,y:-1080},a),{x:-948,y:-1056,width:200,height:44},'top edge: below the pointer');
  assert.deepEqual(core.hintPlace(size,{x:-960,y:-1},a),{x:-948,y:-57,width:200,height:44},'bottom edge: above the pointer');
});
test('hintPlace: a work area smaller than the hint is filled, never exceeded',()=>{
  for(const a of [{x:-500,y:-90,width:300,height:50},{x:1440,y:-30,width:100,height:20}]){
    for(const p of [{x:a.x,y:a.y},{x:a.x+a.width-1,y:a.y+a.height-1},{x:a.x+a.width/2,y:a.y+a.height/2}])
      assert.deepEqual(core.hintPlace({width:396.2,height:83.4},p,a),a,JSON.stringify(p));
  }
});
test('hintPlace: fractional pointers give whole pixels inside the area',()=>{
  const a={x:-1920,y:0,width:1920,height:1080};
  assert.deepEqual(core.hintPlace({width:200,height:44},{x:-1000.5,y:500.5},a),{x:-988,y:445,width:200,height:44});
  assert.deepEqual(core.hintPlace({width:200,height:44},{x:-0.4,y:0.6},a),{x:-200,y:25,width:200,height:44});
});
const trayBase={enabled:true,accessibility:true,screenRecording:true,ocrEnabled:false,installing:false,startAtLogin:false,keyLabel:'Shift'};
const trayIds=m=>m.items.map(i=>i.type==='separator'?'-':i.id);
test('trayModel: seven states in priority order',()=>{
  const t=translator('en');const first=input=>core.trayModel({...trayBase,...input},t).items[0].label;
  assert.equal(first({}),'Press Shift on a word to look up');
  assert.equal(first({starting:false,failed:false}),'Press Shift on a word to look up');
  assert.equal(first({installing:true}),'Installing dictionaries…');
  assert.equal(first({installing:true,starting:true}),'Starting YomiDesktop…');
  assert.equal(first({installing:true,starting:true,enabled:false}),'Paused');
  assert.equal(first({installing:true,starting:true,enabled:false,ocrEnabled:true,screenRecording:false}),'OCR needs Screen Recording');
  assert.equal(first({installing:true,starting:true,enabled:false,ocrEnabled:true,screenRecording:false,accessibility:false}),'Accessibility is off');
  assert.equal(first({installing:true,starting:true,enabled:false,ocrEnabled:true,screenRecording:false,accessibility:false,failed:true}),'YomiDesktop didn’t start');
  assert.equal(first({failed:true}),'YomiDesktop didn’t start');
  assert.equal(first({starting:true}),'Starting YomiDesktop…');
  assert.equal(first({screenRecording:false}),'Press Shift on a word to look up','Screen Recording only matters with OCR on');
  assert.equal(first({accessibility:undefined,screenRecording:undefined,ocrEnabled:true}),'Press Shift on a word to look up','permissions default to true');
});
test('trayModel: starting and failed: rows, tooltip, English and Italian',()=>{
  const t=translator('en');
  assert.deepEqual(trayIds(core.trayModel({...trayBase,failed:true,accessibility:false},t)),['state','-','pause','ocr','login','-','settings','-','quit'],'failed outranks the Allow row');
  assert.deepEqual(trayIds(core.trayModel({...trayBase,starting:true,accessibility:false},t)),['state','allow-accessibility','-','pause','ocr','login','-','settings','-','quit']);
  for(const s of [{starting:true},{failed:true}]){const m=core.trayModel({...trayBase,...s},t);assert.equal(m.tooltip,m.items[0].label,JSON.stringify(s));assert.equal(m.items[0].enabled,false);}
  const label=(lang,s)=>core.trayModel({...trayBase,...s},translator(lang)).items[0].label;
  assert.equal(label('en',{starting:true}),'Starting YomiDesktop…');assert.equal(label('it',{starting:true}),'Avvio di YomiDesktop…');
  assert.equal(label('en',{failed:true}),'YomiDesktop didn’t start');assert.equal(label('it',{failed:true}),'YomiDesktop non è partito');
});
test('trayModel: item order, separators and extra items',()=>{
  const t=translator('en');
  assert.deepEqual(trayIds(core.trayModel(trayBase,t)),['state','-','pause','ocr','login','-','settings','-','quit']);
  assert.deepEqual(trayIds(core.trayModel({...trayBase,accessibility:false},t)),['state','allow-accessibility','-','pause','ocr','login','-','settings','-','quit']);
  assert.deepEqual(trayIds(core.trayModel({...trayBase,ocrEnabled:true,screenRecording:false},t)),['state','allow-screen','-','pause','ocr','login','-','settings','-','quit']);
  for(const s of [{enabled:false},{installing:true}])assert.deepEqual(trayIds(core.trayModel({...trayBase,...s},t)),['state','-','pause','ocr','login','-','settings','-','quit']);
  const m=core.trayModel(trayBase,t),by=id=>m.items.find(i=>i.id===id);
  assert.equal(by('state').enabled,false);
  assert.equal(Object.hasOwn(by('settings'),'accelerator'),false,'no ⌘, on Settings (F6)');assert.equal(by('quit').accelerator,'CommandOrControl+Q');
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
  const keys=['hint.noDirect','hint.screen','hint.installing','tray.state.ax','tray.state.screen','tray.state.paused','tray.state.installing','tray.state.ready','tray.allowAx','tray.allowScreen','tray.pause','tray.resume','tray.ocr','tray.login','tray.settings','tray.quitApp','setup.trySample','sample.intro','sample.lines','sample.fallback','status.turnOnOcr','tray.state.starting','tray.state.error','phase.noReaderMac','setup.infoFail'];
  for(const k of keys){assert(strings.en[k],'en '+k);assert(strings.it[k],'it '+k);}
  assert.equal(strings.en['sample.lines'],strings.it['sample.lines']);assert.equal(strings.en['sample.lines'].split('\n').length,5);
  assert.equal(translator('en')('phase.noDirectMac',{source:'Preview'}),'Preview: can’t read text directly.');
  assert.equal(translator('en')('phase.noDirect',{source:'Preview'}),'Preview: direct reading not available. You can turn on OCR.');
});
test('fix strings: exact copy in English and Italian',()=>{
  const en=translator('en'),it=translator('it');
  assert.equal(en('phase.noReaderMac'),'Text reading couldn’t start. Download YomiDesktop again and replace this copy.');
  assert.equal(it('phase.noReaderMac'),'La lettura del testo non è partita. Scarica di nuovo YomiDesktop e sostituisci questa copia.');
  assert.equal(en('setup.infoFail'),'YomiDesktop isn’t responding yet. Wait a moment, then press Next again.');
  assert.equal(it('setup.infoFail'),'YomiDesktop non risponde ancora. Attendi un momento, poi premi di nuovo Avanti.');
  assert.notEqual(en('phase.noReaderMac'),en('phase.noReader'));
});
test('screenProbeWanted: probe only when every precondition holds',()=>{
  const ok={isMac:true,ocrEnabled:true,hasNative:true,nativeReady:true,screen:false,checking:false,shuttingDown:false};
  assert.equal(core.screenProbeWanted(ok),true);
  for(const bad of [{isMac:false},{ocrEnabled:false},{hasNative:false},{nativeReady:false},{screen:true},{screen:undefined},{checking:true},{shuttingDown:true}])
    assert.equal(core.screenProbeWanted({...ok,...bad}),false,JSON.stringify(bad));
});
test('screenGrantStep: one restart per grant, only when it is safe',()=>{
  const clear={armed:true,sameChild:true,nativeReady:true,screen:false,ocrEnabled:true,shuttingDown:false,busy:false};
  const granted={error:null,out:'{"screen":true}'},denied={error:null,out:'{"screen":false}'};
  for(const probe of [{error:new Error('x'),out:'{"screen":true}'},{error:null,out:'nope'},{error:null,out:'null'},{error:null,out:'5'},{error:null,out:''}])
    for(const armed of [true,false])assert.deepEqual(core.screenGrantStep({...clear,armed},probe),{restart:false,armed},JSON.stringify(probe));
  assert.deepEqual(core.screenGrantStep({...clear,armed:false},denied),{restart:false,armed:true},'screen:false re-arms');
  assert.deepEqual(core.screenGrantStep(clear,denied),{restart:false,armed:true});
  assert.deepEqual(core.screenGrantStep(clear,granted),{restart:true,armed:false},'armed and all clear: restart and disarm');
  assert.deepEqual(core.screenGrantStep({...clear,armed:false},granted),{restart:false,armed:false},'disarmed: no restart');
  for(const bad of [{sameChild:false},{nativeReady:false},{screen:true},{screen:undefined},{ocrEnabled:false},{shuttingDown:true},{busy:true}])
    assert.deepEqual(core.screenGrantStep({...clear,...bad},granted),{restart:false,armed:true},JSON.stringify(bad));
});
// The checkScreenGrant wiring in main.cjs, as a model: each poll asks the running helper (it sees a revoke at once,
// a grant only after a restart), then probes `--status` when screenProbeWanted, then feeds screenGrantStep.
function grantSim({os=false,helperScreen=false}={}){
  const t=translator('en');
  const s={os,helperScreen,nativeReady:true,armed:true,restarts:0,probes:0,busy:false};
  const poll=()=>{
    if(s.os===false)s.helperScreen=false;
    if(!core.screenProbeWanted({isMac:true,ocrEnabled:true,hasNative:true,nativeReady:s.nativeReady,screen:s.helperScreen,checking:false,shuttingDown:false}))return;
    s.probes++;
    const step=core.screenGrantStep({armed:s.armed,sameChild:true,nativeReady:s.nativeReady,screen:s.helperScreen,ocrEnabled:true,shuttingDown:false,busy:s.busy},{error:null,out:JSON.stringify({screen:s.os})});
    s.armed=step.armed;
    if(step.restart){s.restarts++;s.nativeReady=false;s.helperScreen=s.respawnSees??s.os;s.nativeReady=true;}
  };
  const tray=()=>core.trayModel(core.trayInput({preferences:{enabled:true,ocrEnabled:true,startAtLogin:false},status:{native:s.nativeReady,permissions:{accessibility:true,screen:s.helperScreen}},engineReady:true,dbBusy:false,startupFailed:false,nativeFailed:false,fakePerms:null,keyLabel:'Shift'}),t).items[0].label;
  return {s,poll,tray,ready:t('tray.state.ready',{key:'Shift'}),waiting:t('tray.state.screen',{key:'Shift'})};
}
test('screen grant sequence: denied at launch, granted, revoked, granted again: one restart per grant',()=>{
  const {s,poll,tray,ready,waiting}=grantSim();
  assert.equal(tray(),waiting,'launch without the grant');
  poll();poll();
  assert.equal(s.restarts,0,'denied polls never restart');assert.equal(s.armed,true);assert.equal(tray(),waiting);
  s.os=true;poll();
  assert.equal(s.restarts,1,'the first poll that sees the grant restarts the helper');assert.equal(tray(),ready,'tray back to ready');
  const probesAfterGrant=s.probes;poll();poll();poll();
  assert.equal(s.restarts,1,'later polls with the grant: no second restart');
  assert.equal(s.probes,probesAfterGrant,'no more --status runs once the helper reports the grant');
  s.os=false;poll();
  assert.equal(s.restarts,1,'a revoke does not restart');assert.equal(s.armed,true,'a revoke re-arms');assert.equal(tray(),waiting);
  s.os=true;poll();poll();
  assert.equal(s.restarts,2,'granted again: exactly one more restart');assert.equal(tray(),ready);
});
test('screen grant sequence: a grant seen while busy waits for the next poll, then restarts once',()=>{
  const {s,poll,tray,ready}=grantSim();
  s.os=true;s.busy=true;poll();poll();
  assert.equal(s.restarts,0,'never restart under a popup or hint');assert.equal(s.armed,true,'stays armed');
  s.busy=false;poll();poll();
  assert.equal(s.restarts,1);assert.equal(tray(),ready);
});
test('screen grant sequence: a restarted helper that still cannot see the grant is not restarted in a loop',()=>{
  const {s,poll,tray,waiting}=grantSim();
  s.respawnSees=false;s.os=true;
  for(let i=0;i<5;i++)poll();
  assert.equal(s.restarts,1,'one restart per grant, even if it did not help');
  assert.equal(s.armed,false);assert.equal(tray(),waiting,'tray keeps asking for the grant');
});
test('nativeLifecycle: mac stops after three helpers that never got ready',()=>{
  let s={failedSpawns:0,nativeFailed:false,isMac:true,shuttingDown:false};
  const step=(event)=>{const r=core.nativeLifecycle(s,event);s={...s,failedSpawns:r.failedSpawns,nativeFailed:r.nativeFailed};return r;};
  assert.deepEqual(step({kind:'exit',sawReady:false}),{failedSpawns:1,nativeFailed:false,restart:true,phaseKey:null});
  assert.deepEqual(step({kind:'exit',sawReady:false}),{failedSpawns:2,nativeFailed:false,restart:true,phaseKey:null});
  assert.deepEqual(step({kind:'exit',sawReady:false}),{failedSpawns:3,nativeFailed:true,restart:false,phaseKey:'phase.noReaderMac'});
  assert.deepEqual(step({kind:'ready'}),{failedSpawns:3,nativeFailed:false,restart:false,phaseKey:null},'ready clears the failed flag but keeps the count');
});
test('nativeLifecycle: ready alone does not reset the count; a long-running helper does',()=>{
  const base={failedSpawns:0,nativeFailed:false,isMac:true,shuttingDown:false};
  assert.deepEqual(core.nativeLifecycle({...base,failedSpawns:2},{kind:'ready'}),{failedSpawns:2,nativeFailed:false,restart:false,phaseKey:null});
  assert.deepEqual(core.nativeLifecycle({...base,failedSpawns:2},{kind:'exit',sawReady:true,ranMs:core.NATIVE_STABLE_MS}),{failedSpawns:0,nativeFailed:false,restart:true,phaseKey:null},'a helper that stayed up restarts and resets');
  const frozen=Object.freeze({...base,failedSpawns:2});core.nativeLifecycle(frozen,{kind:'exit',sawReady:false});assert.equal(frozen.failedSpawns,2,'state is not mutated');
});
test('nativeLifecycle: mac gives up after three helpers that die soon after ready',()=>{
  let s={failedSpawns:0,nativeFailed:false,isMac:true,shuttingDown:false};
  const step=(event)=>{const r=core.nativeLifecycle(s,event);s={...s,failedSpawns:r.failedSpawns,nativeFailed:r.nativeFailed};return r;};
  const crash={kind:'exit',sawReady:true,ranMs:core.NATIVE_STABLE_MS-1};
  step({kind:'ready'});assert.deepEqual(step(crash),{failedSpawns:1,nativeFailed:false,restart:true,phaseKey:null});
  step({kind:'ready'});assert.deepEqual(step(crash),{failedSpawns:2,nativeFailed:false,restart:true,phaseKey:null});
  step({kind:'ready'});assert.deepEqual(step(crash),{failedSpawns:3,nativeFailed:true,restart:false,phaseKey:'phase.noReaderMac'});
});
test('nativeLifecycle: an exit after ready with unknown ranMs counts as short',()=>{
  const r=core.nativeLifecycle({failedSpawns:0,nativeFailed:false,isMac:true,shuttingDown:false},{kind:'exit',sawReady:true});
  assert.equal(r.failedSpawns,1);
});
test('nativeLifecycle: an intended exit restarts without counting; after a long run it resets',()=>{
  const st={failedSpawns:2,nativeFailed:false,isMac:true,shuttingDown:false};
  assert.deepEqual(core.nativeLifecycle(st,{kind:'exit',sawReady:true,ranMs:3000,intended:true}),{failedSpawns:2,nativeFailed:false,restart:true,phaseKey:null});
  assert.deepEqual(core.nativeLifecycle(st,{kind:'exit',sawReady:true,ranMs:core.NATIVE_STABLE_MS,intended:true}),{failedSpawns:0,nativeFailed:false,restart:true,phaseKey:null});
});
test('nativeLifecycle: Windows keeps restarting after short-lived helpers',()=>{
  let s={failedSpawns:0,nativeFailed:false,isMac:false,shuttingDown:false};
  for(let i=0;i<5;i++){const r=core.nativeLifecycle(s,{kind:'exit',sawReady:true,ranMs:100});assert.equal(r.restart,true);assert.equal(r.nativeFailed,false);s={...s,failedSpawns:r.failedSpawns};}
});
test('nativeLifecycle: spawn errors, Windows and shutdown',()=>{
  const mac={failedSpawns:0,nativeFailed:false,isMac:true,shuttingDown:false},win={...mac,isMac:false};
  assert.deepEqual(core.nativeLifecycle(mac,{kind:'error',pidDefined:false}),{failedSpawns:0,nativeFailed:true,restart:false,phaseKey:'phase.noReaderMac'});
  assert.deepEqual(core.nativeLifecycle(win,{kind:'error',pidDefined:false}),{failedSpawns:0,nativeFailed:false,restart:false,phaseKey:'phase.noReader'});
  assert.deepEqual(core.nativeLifecycle(mac,{kind:'error',pidDefined:true}),{failedSpawns:0,nativeFailed:false,restart:false,phaseKey:null},'a failed kill of a live helper changes nothing');
  let s=win;for(let i=0;i<5;i++){const r=core.nativeLifecycle(s,{kind:'exit',sawReady:false});assert.equal(r.restart,true);assert.equal(r.nativeFailed,false);assert.equal(r.phaseKey,null);s={...s,failedSpawns:r.failedSpawns};}
  for(const st of [mac,win])assert.equal(core.nativeLifecycle({...st,shuttingDown:true},{kind:'exit',sawReady:false}).restart,false);
  assert.equal(core.nativeLifecycle({...mac,shuttingDown:true},{kind:'exit',sawReady:true}).restart,false);
});
test('trayInput: maps app state to the menu input',()=>{
  const preferences={enabled:true,ocrEnabled:true,startAtLogin:false},status={native:true,permissions:{accessibility:true,screen:false}};
  const base={preferences,status,engineReady:true,dbBusy:false,startupFailed:false,nativeFailed:false,fakePerms:null,keyLabel:'Shift'};
  assert.deepEqual(core.trayInput(base),{enabled:true,ocrEnabled:true,installing:false,startAtLogin:false,keyLabel:'Shift',accessibility:true,screenRecording:false,starting:false,failed:false});
  assert.equal(core.trayInput({...base,status:{...status,native:false}}).starting,true);
  assert.equal(core.trayInput({...base,engineReady:false}).starting,true);
  assert.equal(core.trayInput({...base,startupFailed:true}).failed,true);
  assert.equal(core.trayInput({...base,nativeFailed:true}).failed,true);
  assert.equal(core.trayInput({...base,status:{...status,setupProgress:{done:1}}}).installing,true);
  assert.equal(core.trayInput({...base,dbBusy:true}).installing,true);
  const fake=core.trayInput({...base,fakePerms:{accessibility:false,screen:true}});
  assert.equal(fake.accessibility,false);assert.equal(fake.screenRecording,true);assert.equal(fake.enabled,true);assert.equal(fake.starting,false);
  const none=core.trayInput({...base,status:{native:true}});assert.equal(none.accessibility,undefined);assert.equal(none.screenRecording,undefined);
  assert.equal(core.trayModel(core.trayInput({...base,engineReady:false,status:{native:true}}),translator('en')).items[0].label,'Starting YomiDesktop…');
});
test('macKeySupported: keys the mac helper has no code for are refused, the rest pass',()=>{
  for(const code of [0x41,0x20,0x70,0x83,0x60,0x69,0x6A,0x6F,0x0C,0x2D,0x10,0x5B,0xA5,0xBA,0xC0,0xDB,0xDE,4,5,6])assert.equal(core.macKeySupported(code),true,`0x${code.toString(16)}`);
  for(const code of [0,3,0x07,0x0A,0x13,0x15,0x1B,0x1F,0x2C,0x2F,0x3A,0x40,0x5E,0x6C,0x84,0x9F,0xA6,0xB9,0xC1,0xDA,0xDF,0xFE,255,1.5,NaN,'65'])assert.equal(core.macKeySupported(code),false,String(code));
});
