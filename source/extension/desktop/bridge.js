import {Application} from '../js/application.js';
import {DictionaryDatabase} from '../js/dictionary/dictionary-database.js';
import {OptionsUtil} from '../js/data/options-util.js';
import {DictionaryWorker} from '../js/dictionary/dictionary-worker.js';
await Application.main(true,async(application)=>{
  const database=new DictionaryDatabase();await database.prepare();
  const optionsUtil=new OptionsUtil();await optionsUtil.prepare();
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('dict',60);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  window.yomiBridge={
    options:()=>application.api.optionsGetFull(),
    setOptions:async(o)=>{const clean=await optionsUtil.update(o);await application.api.setAllSettings(clean,'desktop');return clean;},
    dictionaries:()=>application.api.getDictionaryInfo(),
    // Live counts per dictionary (in the order of names), compared with the stored ones after a browser copy.
    dictionaryCounts:async(names)=>(await database.getDictionaryCounts(names,false)).counts,
    counts:async()=>{const names=Array.from(db.objectStoreNames);const counts={};for(const name of names){counts[name]=await new Promise((resolve,reject)=>{const q=db.transaction(name).objectStore(name).count();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}return counts;},
    importChunk:(name,rows,base=0)=>new Promise((resolve,reject)=>{
      const tx=db.transaction(name,'readwrite');const store=tx.objectStore(name);
      tx.oncomplete=()=>resolve(rows.length);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Import interrupted'));
      for(const [index,row] of rows.entries()){if(row.content?.$arrayBuffer){const b=atob(row.content.$arrayBuffer);row.content=Uint8Array.from(b,c=>c.charCodeAt(0)).buffer;}if(store.keyPath===null)store.put(row,base+index+1);else store.put(row);}
    }),
    clear:async()=>{for(const name of Array.from(db.objectStoreNames))await new Promise((resolve,reject)=>{const tx=db.transaction(name,'readwrite');tx.objectStore(name).clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});},
    notify:()=>application.api.triggerDatabaseUpdated('import','desktop'),
    // Setup wizard: download a Yomitan dictionary and enable it, like Yomitan's own import.
    // Progress goes to the wizard as one number from 0 to 1: download 0-0.15, check 0.15-0.3, writing 0.3-1.
    importUrl:async(url)=>{
      let sent=-1,last=0;const report=(part)=>{part=Math.max(0,Math.min(1,part));const now=Date.now();if(part<=sent)return;/* the importer has several stages: never go backwards */if(part-sent<0.01&&now-last<1000)return;sent=part;last=now;window.desktopHost.command('import-progress',{part}).catch(()=>{});};
      // A stalled download (Wi-Fi drop, sleep) must fail, not freeze the wizard: abort after 30 s without data.
      const IDLE_MS=30000,ctl=new AbortController();let timer;const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),IDLE_MS);};
      const chunks=[];let received=0;
      try{
        arm();const response=await fetch(url,{cache:'no-store',signal:ctl.signal});if(!response.ok)throw new Error('Download failed ('+response.status+')');
        const size=Number(response.headers.get('content-length'))||0;arm();
        for(const reader=response.body.getReader();;){const {done,value}=await reader.read();if(done)break;arm();chunks.push(value);received+=value.length;if(size)report(0.15*received/size);}
      }catch(e){if(ctl.signal.aborted)throw new Error('Download failed (no data for '+IDLE_MS/1000+' s)');throw e;}
      finally{clearTimeout(timer);}
      const archive=await new Blob(chunks).arrayBuffer();report(0.15);
      let phase=0;const onProgress=({index,count,nextStep})=>{if(nextStep&&count>0)phase++;if(phase&&count>0)report(phase===1?0.15+0.15*index/count:0.3+0.7*index/count);};
      const full=await application.api.optionsGetFull();
      const details={prefixWildcardsSupported:full.global.database.prefixWildcardsSupported,yomitanVersion:chrome.runtime.getManifest().version};
      const {result,errors}=await new DictionaryWorker().importDictionary(archive,details,onProgress);
      if(!result||result.importSuccess===false)throw new Error((errors||[]).map(e=>e?.message||String(e)).join('; ')||'Import failed');
      const latest=await application.api.optionsGetFull();
      for(const profile of latest.profiles){
        const o=profile.options;
        if(!o.dictionaries.some(d=>d.name===result.title))o.dictionaries.push({name:result.title,alias:result.title,enabled:true,allowSecondarySearches:false,definitionsCollapsible:'not-collapsible',partsOfSpeechFilter:true,useDeinflections:true,styles:result.styles??''});
        if(result.sequenced&&o.general.mainDictionary==='')o.general.mainDictionary=result.title;
      }
      await application.api.setAllSettings(await optionsUtil.update(latest),'desktop');
      await application.api.triggerDatabaseUpdated('dictionary','import');
      return {title:result.title};
    },
    // Removes a dictionary and its entries in every profile (used to redo an interrupted import).
    deleteDictionary:async(title)=>{
      await new DictionaryWorker().deleteDictionary(title,()=>{});
      const latest=await application.api.optionsGetFull();
      for(const profile of latest.profiles){const o=profile.options;o.dictionaries=o.dictionaries.filter(d=>d.name!==title);if(o.general.mainDictionary===title)o.general.mainDictionary='';}
      await application.api.setAllSettings(await optionsUtil.update(latest),'desktop');
      await application.api.triggerDatabaseUpdated('dictionary','delete');
      return true;
    },
    // After a copy from a browser profile: YomiDesktop's own option changes, and entries for dictionaries that the
    // copied settings do not list (a browser profile without settings). Safe to run again.
    normalizeImported:async()=>{
      const latest=await application.api.optionsGetFull();const info=await application.api.getDictionaryInfo();
      for(const profile of latest.profiles){
        const o=profile.options;o.general.showGuide=false;o.general.enableYomitanApi=false;o.clipboard.enableBackgroundMonitor=false;o.clipboard.enableSearchPageMonitor=false;
        for(const d of info)if(!o.dictionaries.some(x=>x.name===d.title))o.dictionaries.push({name:d.title,alias:d.title,enabled:true,allowSecondarySearches:false,definitionsCollapsible:'not-collapsible',partsOfSpeechFilter:true,useDeinflections:true,styles:d.styles??''});
      }
      await application.api.setAllSettings(await optionsUtil.update(latest),'desktop');
      return true;
    },
    terms:(text)=>application.api.termsFind(text,{}, {current:true}),
    kanji:(text)=>application.api.kanjiFind(text,{current:true}),
  };
  document.documentElement.dataset.ready='true';
  let syncTimer;
  const sync=()=>{clearTimeout(syncTimer);syncTimer=setTimeout(()=>window.desktopHost.command('engine-sync').catch(()=>{}),150);};
  application.on('optionsUpdated',sync);application.on('databaseUpdated',sync);
});
