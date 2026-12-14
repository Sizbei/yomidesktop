// Stateful fake desktopHost. ?state=perms|ready|loading|broken|paused|nodicts|repairing &lang=it
(function(){
if(new URLSearchParams(location.search).get('mac')==='1')Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140 Safari/537.36'});
const q=new URLSearchParams(location.search);const state=q.get('state')||'ready';const lang=q.get('lang')||'en';
const S=k=>I18N.strings[lang][k]??I18N.strings.en[k];
const dicts=['Jitendex [2026-11-02]','JMnedict [2026-11-02]','KANJIDIC [2026-11-02]','BCCWJ','JPDB'].map(title=>({title}));
const status={language:lang,scanKeyLabel:'Shift',scanKeyId:'shift',enabled:state!=='paused',ready:!['loading','broken'].includes(state),dictionariesLoaded:state!=='loading',
 phase:state==='broken'?S('phase.failed').replace('{key}','Shift'):S('phase.ready').replace('{key}','Shift'),error:state==='broken',
 dictionaries:['loading','nodicts'].includes(state)?[]:dicts,repairable:state==='broken'?['JPDB']:[],total:state==='loading'?5:0,imported:2,
 setupProgress:state==='repairing'?{title:'JPDB',index:0,total:1,part:.4}:undefined,
 permissions:state==='perms'?{accessibility:false,screen:true}:{accessibility:true,screen:true},
 anki:S(state==='perms'?'anki.notConnected':'anki.connectedReady'),ocr:S('ocr.ready'),
 preferences:{ankiServer:'http://127.0.0.1:8765',ankiDeck:'Yomitan',startAtLogin:true,ocrEnabled:true}};
const info={language:lang,scanKey:'shift',ankiDeck:'Yomitan',ankiAutoMeaning:false,engineReady:true,install:false,scanKeyLabel:'Shift',
 dictionaries:[['jitendex','Jitendex','Dictionary','about.jitendex','34 MB',true],['jmnedict','JMnedict','Names','about.jmnedict','16 MB',false],['kanjidic','KANJIDIC','Kanji','about.kanjidic','3 MB',false],['bccwj','BCCWJ','Frequency','about.bccwj','2 MB',false],['jpdb','JPDB','Frequency','about.jpdb','4 MB',false],['jiten','Jiten','Frequency','about.jiten','3 MB',false]].map(([id,title,kind,about,size,installed])=>({id,title,kind,about:S(about),size,installed}))};
const listeners=[];const emit=()=>listeners.forEach(f=>f(JSON.parse(JSON.stringify(status))));
const log=window.__commands=[];
const fail=q.get('fail')||'';
const handlers={
 status:()=>status,'setup-info':()=>info,
 'browser-import-list':()=>state==='perms'?[{id:'c',browser:'Chrome',profile:'Default',bytes:312e6,hasSettings:true}]:[],
 toggle:p=>{status.enabled=p.enabled;emit();return {ok:true};},
 'set-key':p=>{status.scanKeyLabel=p.label||({shift:'Shift',ctrl:'Control',alt:'Option'})[p.key];status.scanKeyId=p.key;emit();return {ok:true};},
 'set-language':p=>{status.language=p.language;info.language=p.language;emit();return {ok:true};},
 'anki-test':()=>new Promise((res,rej)=>setTimeout(()=>fail.includes('anki')?rej(new Error("Error invoking remote method 'x': Error: "+S('anki.openHint').trim())):res({ok:true}),150)),
 'anki-prepare':()=>new Promise(res=>setTimeout(()=>res({ok:true}),150)),
 'install-dictionaries':()=>new Promise(res=>setTimeout(()=>res(info.dictionaries.filter(d=>!d.installed).map(d=>({id:d.id,ok:!fail.includes('dict')}))),150)),
 'repair-dictionaries':()=>{status.setupProgress={title:'JPDB',index:0,total:1,part:.2};emit();return {ok:true};},
};
window.desktopHost={onStatus(f){listeners.push(f);},command(name,payload){log.push([name,payload]);const h=handlers[name];try{return Promise.resolve(h?h(payload||{}):{ok:true});}catch(e){return Promise.reject(e);}}};
window.__emit=emit;window.__status=status;
})();
