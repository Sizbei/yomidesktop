// Stateful fake desktopHost that follows main.cjs: same status shape (phase/phaseKey/phaseVars/ready/error), same
// command results, IPC-style rejections. Query: state=ready|perms|broken|nodicts|loading|paused|repairing|crashed,
// lang=it, mac=1, fail=anki,dict,repair, engine=slow. window.__stub.snapshot()/restore() isolate test cases.
// __stub.fail may also get info/infohang/infolate/dictreject live (cases only).
(function(){
const q=new URLSearchParams(location.search);
const isMac=q.get('mac')==='1';
if(isMac)Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36'});
const STATES=['ready','perms','broken','nodicts','loading','paused','repairing','crashed'];
const state=q.get('state')||'ready';if(!STATES.includes(state))throw new Error('stub: unknown state '+state);
const fail=new Set((q.get('fail')||'').split(',').filter(Boolean));
const slowEngine=q.get('engine')==='slow';
const tr=(key,vars)=>I18N.translator(status?.language||q.get('lang')||'en')(key,vars);
// main.cjs phase(): every status message keeps its key; only a startup crash sets error:true.
const phase=(key,vars={})=>({phase:tr(key,vars),phaseKey:key,phaseVars:vars,ready:key==='phase.ready',error:false});
const scanKeys={shift:'Shift',ctrl:isMac?'Control':'Ctrl',alt:isMac?'Option':'Alt'};
// Mirrors setup.cjs suggestedDictionaries.
const suggested=[['jitendex','Jitendex','dictionary','39 MB'],['jmnedict','JMnedict','names','11 MB'],['kanjidic','KANJIDIC','kanji','1 MB'],['bccwj','BCCWJ','frequency','19 MB'],['jpdb','JPDB','frequency','6 MB'],['jiten','Jiten','frequency','5 MB'],['jiten-youtube','Jiten (YouTube)','frequency','5 MB'],['jiten-drama','Jiten (Drama)','frequency','5 MB']].map(([id,title,kind,size])=>({id,title,kind,size}));
const loaded=!['loading','crashed'].includes(state);
const ipcError=message=>new Error("Error invoking remote method 'desktop:command': Error: "+message);
let status;
status={language:q.get('lang')||'en'};
const prefs={language:status.language,enabled:state!=='paused',scanKey:'shift',ankiServer:'http://127.0.0.1:8765',ankiDeck:'Yomitan',ankiAutoMeaning:false,ankiPrepared:state!=='perms',startAtLogin:true,ocrEnabled:true};
const flags={setupInfoCalls:0,installed:['jitendex']};
const statePhase={loading:()=>phase('phase.start'),broken:()=>phase('phase.failed',{key:'Shift'}),crashed:()=>({phase:'Error: the dictionary engine did not start',phaseKey:null,phaseVars:undefined,ready:false,error:true})}[state]||(()=>phase('phase.ready',{key:'Shift'}));
const ankiKey=state==='perms'?'anki.notConnected':'anki.connectedReady';
Object.assign(status,{enabled:prefs.enabled,scanKeyLabel:'Shift',scanKeyId:'shift',native:true,version:'0.0.0-test',
 dictionariesLoaded:loaded,dictionaries:loaded&&state!=='nodicts'?['Jitendex [2026-11-02]','JMnedict [2026-11-02]','KANJIDIC [2026-11-02]','BCCWJ','JPDB'].map(title=>({title})):[],
 repairable:['broken','repairing'].includes(state)?['JPDB']:[],total:state==='loading'?5:0,imported:state==='loading'?2:0,
 setupProgress:state==='repairing'?{title:'JPDB',index:0,total:1,part:.4}:null,
 permissions:state==='perms'?{accessibility:false,screen:true}:{accessibility:true,screen:true},
 anki:tr(ankiKey),ankiKey,ocr:tr('ocr.ready'),...statePhase()});
const engineReady=()=>loaded&&(!slowEngine||flags.setupInfoCalls>2);
const listeners=[];const copy=o=>JSON.parse(JSON.stringify(o));
const emit=()=>{const s=copy(status);listeners.forEach(f=>f(s));};
const setStatus=update=>{Object.assign(status,update);emit();};
// Timers started by one case must not change the state restored for the next one.
let generation=0;const later=(ms,fn)=>{const g=generation;return new Promise((res,rej)=>setTimeout(()=>{if(g!==generation)return;try{res(fn());}catch(e){rej(e);}},ms));};
const log=window.__commands=[];
const setupInfo=()=>({install:null,justInstalled:false,scanKey:prefs.scanKey,scanKeyLabel:status.scanKeyLabel,language:prefs.language,
 dictionaries:suggested.map(d=>({...d,kind:tr('kind.'+d.kind),about:tr('about.'+d.id),installed:engineReady()&&flags.installed.includes(d.id)})),
 engineReady:engineReady(),ankiServer:prefs.ankiServer,ankiDeck:prefs.ankiDeck,ankiAutoMeaning:prefs.ankiAutoMeaning,ankiPrepared:prefs.ankiPrepared,startAtLogin:prefs.startAtLogin});
function install(ids){
 if(!engineReady()||fail.has('dictreject'))throw ipcError(tr('err.starting'));
 const wanted=suggested.filter(d=>ids.includes(d.id));
 return later(150,()=>{const results=wanted.map(d=>fail.has('dict')?{id:d.id,ok:false,message:'Failed to fetch'}:{id:d.id,ok:true});
  for(const r of results)if(r.ok&&!flags.installed.includes(r.id))flags.installed.push(r.id);
  setStatus({setupProgress:null,dictionariesLoaded:true});return results;});
}
const handlers={
 status:()=>({...copy(status),preferences:{...prefs,ankiKey:undefined}}),
 'setup-info':()=>{if(fail.has('infohang'))return new Promise(()=>{});if(fail.has('info'))throw ipcError('engine bridge timed out');
  // infolate: answers after 5 s, past the wizard's 4 s timeout (a plain timer: it must still arrive after a restore).
  if(fail.has('infolate'))return new Promise(r=>setTimeout(()=>r(setupInfo()),5000));flags.setupInfoCalls++;return setupInfo();},
 'browser-import-list':()=>isMac&&state==='perms'?[{id:'c',browser:'Chrome',profile:'Default',bytes:312e6,hasSettings:true,running:false}]:[],
 'browser-import':()=>({ok:true}),
 toggle:p=>{prefs.enabled=Boolean(p.enabled);setStatus({enabled:prefs.enabled});return copy(status);},
 'ocr-toggle':p=>{prefs.ocrEnabled=Boolean(p.enabled);setStatus({ocr:tr(prefs.ocrEnabled?'ocr.ready':'ocr.off')});return true;},
 'set-key':p=>{let next=String(p.key),label=scanKeys[next];
  if(next==='custom'){const code=Number(p.code);label=String(p.label||'').trim().slice(0,20);const modifier={16:'shift',17:'ctrl',18:'alt'}[code];
   if(modifier){next=modifier;label=scanKeys[next];}else if(!Number.isInteger(code)||code<4||code===7||code>254||code===27||!label)throw ipcError(tr('err.badKey'));}
  else if(!label)throw ipcError(tr('err.badKey'));
  prefs.scanKey=next;setStatus({...(engineReady()?phase('phase.ready',{key:label}):{}),scanKeyLabel:label,scanKeyId:next});return true;},
 'set-language':p=>{const next=String(p.language);if(!I18N.strings[next])throw ipcError(tr('err.command'));prefs.language=next;status.language=next;
  const update={language:next,anki:tr(status.ankiKey||(prefs.ankiPrepared?'anki.prepared':'anki.todo')),ocr:tr(prefs.ocrEnabled?'ocr.ready':'ocr.off')};
  if(status.phaseKey)Object.assign(update,phase(status.phaseKey,status.phaseVars));setStatus(update);return true;},
 'anki-test':()=>later(150,()=>{if(fail.has('anki')){setStatus({anki:tr('anki.notConnected'),ankiKey:'anki.notConnected'});return {ok:false,message:tr('anki.openHint')+'connect ECONNREFUSED 127.0.0.1:8765'};}
  setStatus({anki:tr('anki.connected'),ankiKey:'anki.connected'});return {ok:true,version:6};}),
 'anki-prepare':p=>later(150,()=>{const deck=String(p.deck||prefs.ankiDeck).trim();if(!deck||deck.length>200)throw ipcError(tr('anki.badDeck'));
  if(fail.has('anki'))throw ipcError(tr('anki.openHint')+'connect ECONNREFUSED 127.0.0.1:8765');
  Object.assign(prefs,{ankiDeck:deck,ankiPrepared:true});setStatus({anki:tr('anki.connectedReady'),ankiKey:'anki.connectedReady'});return {model:'Yomitan Japanese',deck,version:6};}),
 'install-dictionaries':p=>install(p.ids||[]),
 'repair-dictionaries':()=>{if(fail.has('repair'))throw ipcError(tr('err.starting'));
  if(!engineReady())throw ipcError(tr('err.starting'));
  setStatus({setupProgress:{title:'JPDB',index:0,total:1}});
  return later(150,()=>{setStatus({setupProgress:null,repairable:[]});return [{id:'jpdb',ok:true}];});},
 'start-at-login':p=>{prefs.startAtLogin=Boolean(p.enabled);return true;},
 'finish-setup':p=>{if(p.startAtLogin!==undefined)prefs.startAtLogin=Boolean(p.startAtLogin);return true;},
};
for(const name of ['settings','open-setup','open-link','request-permission','open-backup','lookup','quit'])handlers[name]=()=>true;
window.desktopHost={onStatus(f){listeners.push(f);return ()=>{const i=listeners.indexOf(f);if(i>=0)listeners.splice(i,1);};},
 command(name,payload){log.push([name,payload]);const h=handlers[name];
  try{if(!h)throw ipcError(tr('err.command'));return Promise.resolve(h(payload||{}));}catch(e){return Promise.reject(e);}}};
const replace=(target,source)=>{for(const k of Object.keys(target))delete target[k];Object.assign(target,copy(source));};
window.__stub={state,fail,slowEngine,suggestedCount:suggested.length,status,prefs,flags,
 snapshot:()=>copy({status,prefs,flags}),
 restore(snap){generation++;replace(status,snap.status);replace(prefs,snap.prefs);replace(flags,snap.flags);emit();}};
window.__emit=emit;window.__status=status;
})();
