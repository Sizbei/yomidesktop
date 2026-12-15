// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const {app,BrowserWindow,session,ipcMain,screen,Tray,Menu,nativeImage,dialog,shell,globalShortcut}=require('electron');
const fs=require('node:fs');const fsp=fs.promises;const path=require('node:path');const crypto=require('node:crypto');const {spawn,execFile}=require('node:child_process');const readline=require('node:readline');
const {placePopup,validateSource,contained,localAnkiUrl,safeInside,hintFor,hintPlace,screenProbeWanted,screenGrantStep,nativeLifecycle,macKeySupported,trayInput,trayModel}=require('./core.cjs');
const anki=require('./anki.cjs');
const {suggestedDictionaries,installedIds,emptyDictionaries,repairableDictionaries,ankiLinks}=require('./setup.cjs');
const {PopupSession}=require('./popup-session.cjs');
const I18N=require('./ui/i18n.js');
const selfInstall=require('./install.cjs');
const browserImports=require('./browser-import.cjs');
const helperProcess=require('./helper-process.cjs');
const root=process.env.YOMIDESKTOP_ROOT||(app.isPackaged?path.dirname(process.execPath):path.resolve(__dirname,'..'));
const isMac=process.platform==='darwin';
// macOS: never write inside the signed .app bundle (breaks the seal and the permission grants).
const data=process.env.YOMIDESKTOP_DATA||(isMac&&app.isPackaged?path.join(app.getPath('appData'),'YomiDesktop'):path.join(root,'data'));fs.mkdirSync(data,{recursive:true});
// Tests swap in a stand-in helper; never in a packaged app.
const macHelper=(!app.isPackaged&&process.env.YOMIDESKTOP_DEBUG&&process.env.YOMIDESKTOP_HELPER)||path.join(__dirname,'native','TextProbe-mac');
app.setName('YomiDesktop');app.setPath('userData',path.join(data,'profile'));
const testMode=process.argv.includes('--self-test');
let preferences={language:'en',scanKey:'shift',enabled:true,ocrEnabled:true,ankiServer:'http://127.0.0.1:8765',ankiKey:'',ankiDeck:'Yomitan',startAtLogin:false};
const preferencesFile=path.join(data,'preferences.json');
const hadPreferences=fs.existsSync(preferencesFile);
try{preferences={...preferences,...JSON.parse(fs.readFileSync(preferencesFile,'utf8'))};}catch{}
// A saved key the mac helper has no code for would never scan: fall back to Shift.
if(isMac&&preferences.scanKey==='custom'&&!macKeySupported(preferences.customKey?.code))preferences={...preferences,scanKey:'shift'};
// Existing installs skip the setup wizard; a fresh install opens it.
if(preferences.setupDone===undefined)preferences.setupDone=hadPreferences&&Boolean(preferences.ankiPrepared||fs.existsSync(path.join(data,'dictionary-import.json')));
const scanKeys={shift:{code:0x10,label:'Shift',yomitan:'shift'},ctrl:{code:0x11,label:isMac?'Control':'Ctrl',yomitan:'ctrl'},alt:{code:0x12,label:isMac?'Option':'Alt',yomitan:'alt'}};
// The key id the UI marks as in use; it follows the same fallback as scanKey().
const scanKeyId=()=>preferences.scanKey==='custom'&&preferences.customKey?'custom':scanKeys[preferences.scanKey]?preferences.scanKey:'shift';
const scanKey=()=>preferences.scanKey==='custom'&&preferences.customKey?{code:preferences.customKey.code,label:preferences.customKey.label,yomitan:null}:scanKeys[preferences.scanKey]||scanKeys.shift;
const t=(key,vars)=>I18N.translator(preferences.language)(key,vars);
const ankiText=key=>t(key||(preferences.ankiPrepared?'anki.prepared':'anki.todo'));
const ocrText=()=>!preferences.ocrEnabled?t('ocr.off'):status.ocrAvailable===undefined?t('ocr.preparing'):t(status.ocrAvailable?'ocr.ready':'ocr.unavailable');
// Status messages remember their key, so they can be shown again in another language.
const phase=(key,vars={})=>({phase:t(key,vars),phaseKey:key,phaseVars:vars,ready:key==='phase.ready',error:key==='phase.startFailed'});
const readyPhase=()=>phase('phase.ready',{key:scanKey().label});
const ocrTitle=()=>{if(popupReady)popup.webContents.executeJavaScript(`document.getElementById('desktop-ocr').title=${JSON.stringify(t('popup.ocr'))}`).catch(()=>{});};
const savePrefs=()=>{const tmp=preferencesFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(preferences,null,2));fs.renameSync(tmp,preferencesFile);};
let mainWindow,engine,popup,tray,native,extensionId,shuttingDown=false,engineReady=false,popupReady=false;
let status={language:preferences.language,enabled:preferences.enabled,ocrEnabled:preferences.ocrEnabled,dictionaries:[],native:false,vlc:'',ankiKey:null,imported:0,total:0};
let popupSize={width:400,height:250},scanLength=16,contextExtent=200,requestId=0,lastQueryKey='',lastCursor={x:0,y:0};
let nativeBusySince=0,watchdog,permissionPoll,vlcBridge,lastSourcePid=0,lastSourceWindow=0,lastUnsupported='';
// macOS: the Screen Recording re-check (F1), helpers that never start (F4) and debug-only fake permissions for the menu (F12).
let screenChecking=false,screenRestartArmed=true,hintPending=0,failedSpawns=0,nativeFailed=false,intendedKill=null,startupFailed=false,fakePerms=null;
const ownerRequests=new Map();
Object.assign(status,phase('phase.start'),{anki:ankiText()});
const popupSession=new PopupSession({visible:()=>popupVisible(),bounds:()=>popup.getBounds(),close:()=>hidePopup()});
const logFile=path.join(data,'diagnostics.log');
function log(event,details=''){try{fs.appendFileSync(logFile,`${new Date().toISOString()} ${event} ${String(details).slice(0,1200)}\n`);}catch{/* a full disk must not stop the app: there is nowhere left to report it */}}
function setStatus(update){if(update.dictionaries)update={...update,repairable:repairableDictionaries(update.dictionaries).map(d=>d.title)};Object.assign(status,update);if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('desktop:status',status);if(tray)refreshTray();}
function errorMessage(e){return e?.message||String(e);}
function trustedWindow(e){return [mainWindow,popup,engine,...BrowserWindow.getAllWindows()].some(w=>w&&!w.isDestroyed()&&w.webContents===e.sender&&(/^(file:|chrome-extension:)/.test(e.sender.getURL())));}
function safeWeb(w){
  w.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith(`chrome-extension://${extensionId}/`)){openEnginePage(url);return {action:'deny'};}if(/^https?:\/\//.test(url))shell.openExternal(url);return {action:'deny'};});
  w.webContents.on('will-navigate',(event,url)=>{if(url.startsWith('file:')&&!/\.html([?#]|$)/i.test(url)){event.preventDefault();return;}// a dropped file must not replace the page or open a "Save as" box
  if(!url.startsWith('file:')&&!url.startsWith(`chrome-extension://${extensionId}/`)){event.preventDefault();if(/^https?:\/\//.test(url))shell.openExternal(url);}});
  w.webContents.on('render-process-gone',(_event,details)=>{log('renderer-gone',details.reason);if(w===engine)dbBusy=false;if(!shuttingDown){setStatus(phase('phase.restart'));w.webContents.reload();}});
}
function windowOptions(extra={}){return {show:false,icon:path.join(__dirname,'extension','images','icon128.png'),backgroundColor:'#1d2027',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,spellcheck:false,backgroundThrottling:false},...extra};}
function showPage(page){const [width,height]=page==='setup.html'?[680,730]:[460,830];const b=mainWindow.getBounds();mainWindow.setMinimumSize(page==='setup.html'?540:400,480);if(b.width!==width||b.height!==height)mainWindow.setBounds({x:b.x+Math.round((b.width-width)/2),y:b.y,width,height});mainWindow.loadFile(path.join(__dirname,'ui',page));}
function createMain(){
  mainWindow=new BrowserWindow(windowOptions({width:460,height:830,minWidth:400,minHeight:480,title:'YomiDesktop',autoHideMenuBar:true}));safeWeb(mainWindow);
  // macOS: coming back from System Settings, look again at the permissions (no polling).
  if(isMac)mainWindow.on('focus',()=>{if(native?.stdin?.writable)native.stdin.write(JSON.stringify({checkPermissions:true})+'\n');checkScreenGrant();});
  showPage(preferences.setupDone?'index.html':'setup.html');
  mainWindow.on('close',e=>{if(!shuttingDown&&!testMode){e.preventDefault();mainWindow.hide();}});
  mainWindow.webContents.on('did-finish-load',()=>mainWindow.webContents.send('desktop:status',status));
  // macOS ignores the login item's args: a start at login is recognised by wasOpenedAtLogin (logged for a manual check).
  const openedAtLogin=isMac&&Boolean(app.getLoginItemSettings().wasOpenedAtLogin);if(isMac)log('opened-at-login',String(openedAtLogin));
  if((!(process.argv.includes('--background')||openedAtLogin)||!preferences.setupDone)&&!testMode)mainWindow.show();
}
let trayIcons;
// Without a Dock icon (LSUIElement) showing a window does not bring the app forward by itself.
const showMain=()=>{mainWindow.show();if(isMac)app.focus({steal:true});};
// macOS (spec 6 R3): the menu comes from trayModel and is rebuilt only when it changed.
let lastTrayJson='';
const trayActions={'allow-accessibility':()=>requestPermission('accessibility'),'allow-screen':()=>requestPermission('screen'),pause:()=>toggleEnabled(!preferences.enabled),ocr:()=>setOcr(!preferences.ocrEnabled),login:()=>setStartAtLogin(!preferences.startAtLogin),settings:showMain,quit:()=>app.quit()};
const trayItem=({id,...item})=>trayActions[id]?{...item,click:()=>Promise.resolve().then(trayActions[id]).catch(e=>log('tray-error',errorMessage(e)))}:item;
function refreshTray(){
  if(isMac){const model=trayModel(trayInput({preferences,status,engineReady,dbBusy,startupFailed,nativeFailed,fakePerms,keyLabel:scanKey().label}),t),json=JSON.stringify(model);
    if(json===lastTrayJson)return;lastTrayJson=json;tray.setImage(preferences.enabled?trayIcons.on:trayIcons.off);tray.setToolTip(model.tooltip);tray.setContextMenu(Menu.buildFromTemplate(model.items.map(trayItem)));return;}
  tray.setImage(preferences.enabled?trayIcons.on:trayIcons.off);
  tray.setToolTip(preferences.enabled?t('tray.tip',{key:scanKey().label}):t('tray.paused'));
  tray.setContextMenu(Menu.buildFromTemplate([{label:t('tray.open'),click:showMain},{label:t(preferences.enabled?'tray.off':'tray.on'),click:()=>toggleEnabled(!preferences.enabled)},{type:'separator'},{label:t('tray.quit'),click:()=>app.quit()}]));
}
// Paused: the tray icon turns black and white.
function grayIcon(image){
  const size=image.getSize(),pixels=Buffer.from(image.toBitmap());
  for(let i=0;i<pixels.length;i+=4){const g=Math.round(pixels[i]*.114+pixels[i+1]*.587+pixels[i+2]*.299);pixels[i]=pixels[i+1]=pixels[i+2]=g;}
  return nativeImage.createFromBitmap(pixels,size);
}
function toggleEnabled(value){preferences.enabled=Boolean(value);savePrefs();if(native?.stdin.writable)native.stdin.write(JSON.stringify({enabled:preferences.enabled})+'\n');setStatus({enabled:preferences.enabled});if(!value)hidePopup();}
// Shared by the IPC commands and the macOS menu (menu items can't send IPC: spec 6 R3.2a).
function setOcr(enabled){preferences.ocrEnabled=Boolean(enabled);savePrefs();sendOwnPids();const update={ocr:ocrText(),ocrEnabled:preferences.ocrEnabled};if(isMac){lastUnsupported='';if(['phase.noDirectMac','phase.noText'].includes(status.phaseKey))Object.assign(update,readyPhase());}setStatus(update);}
function setStartAtLogin(enabled){preferences.startAtLogin=Boolean(enabled);app.setLoginItemSettings({openAtLogin:preferences.startAtLogin,path:process.execPath,args:['--background']});savePrefs();if(tray)refreshTray();}
// macOS: the reader asks for the permission (this also adds YomiDesktop to the list), then the Settings pane opens.
async function requestPermission(name){const pane={accessibility:'Privacy_Accessibility',screen:'Privacy_ScreenCapture'}[name];if(!isMac||!pane)return false;if(native?.stdin?.writable)native.stdin.write(JSON.stringify({requestPermission:name})+'\n');await new Promise(r=>setTimeout(r,500));await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?'+pane);return true;}
// macOS menu bar: a black and white template image (macOS draws it light or dark); paused, it is faded.
function macTrayIcons(){
  const on=nativeImage.createFromPath(path.join(__dirname,'ui','trayTemplate.png'));on.setTemplateImage(true);
  const pixels=Buffer.from(on.toBitmap({scaleFactor:2}));for(let i=3;i<pixels.length;i+=4)pixels[i]=Math.round(pixels[i]*.35);
  const off=nativeImage.createFromBitmap(pixels,{width:on.getSize().width*2,height:on.getSize().height*2,scaleFactor:2});off.setTemplateImage(true);
  return {on,off};
}
function createTray(){
  if(isMac)trayIcons=macTrayIcons();
  else{const icon=nativeImage.createFromPath(path.join(__dirname,'extension','images','icon32.png'));trayIcons={on:icon,off:grayIcon(icon)};}
  const on=trayIcons.on;
  tray=new Tray(preferences.enabled?on:trayIcons.off);tray.on('double-click',showMain);if(isMac)tray.on('click',checkScreenGrant);refreshTray();
}
function openEnginePage(url){const w=new BrowserWindow(windowOptions({width:1000,height:780,title:t('window.options'),autoHideMenuBar:true}));safeWeb(w);w.on('page-title-updated',e=>e.preventDefault());w.loadURL(url).then(()=>w.show());w.webContents.on('did-finish-load',sendOwnPids);}
async function waitFor(w,expression,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(await w.webContents.executeJavaScript(expression).catch(()=>false))return;await new Promise(r=>setTimeout(r,100));}throw new Error(t('err.engine'));}
async function bridge(method,...args){if(!engine||engine.isDestroyed())throw new Error(t('err.noEngine'));return engine.webContents.executeJavaScript(`window.yomiBridge[${JSON.stringify(method)}](...${JSON.stringify(args)})`);}
async function importData(){
  const migration=process.env.YOMIDESKTOP_MIGRATION||path.resolve(root,'..','..','work','migration');
  const manifestFile=path.join(migration,'manifest.json');const completedFile=path.join(data,'dictionary-import.json');
  if(fs.existsSync(completedFile))return;
  if(!fs.existsSync(manifestFile)){log('dictionary-import-skipped','fresh profile');return;}// Fresh install: dictionaries are imported from Yomitan settings.
  const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));if(!manifest.complete)throw new Error('Incomplete archive.');
  const total=Object.values(manifest.tables).reduce((a,b)=>a+b,0);
  setStatus({...phase('loading.import'),total,imported:0});
  const checkpointFile=path.join(data,'migration-checkpoint.json');let done=[];
  try{done=JSON.parse(fs.readFileSync(checkpointFile,'utf8'));}catch{}
  let imported=0;const bases={};
  for(const chunk of manifest.chunks){
    const base=bases[chunk.store]||0;bases[chunk.store]=base+chunk.count;
    if(!done.includes(chunk.file)){
      const payload=await fsp.readFile(safeInside(migration,chunk.file));
      if(crypto.createHash('sha256').update(payload).digest('hex')!==chunk.sha256)throw new Error('Integrity check failed: '+chunk.file);
      await bridge('importChunk',chunk.store,JSON.parse(payload),base);
      done.push(chunk.file);const tmp=checkpointFile+'.tmp';await fsp.writeFile(tmp,JSON.stringify(done));await fsp.rename(tmp,checkpointFile);
    }
    imported+=chunk.count;if(done.length%12===0)setStatus({imported});
  }
  const counts=await bridge('counts');for(const [name,count] of Object.entries(manifest.tables))if(counts[name]!==count)throw new Error(`Count ${name}: expected ${count}, found ${counts[name]}`);
  const original=JSON.parse(fs.readFileSync(path.join(migration,'settings-original.json'),'utf8'));
  for(const p of original.profiles){p.options.general.showGuide=false;p.options.general.enableYomitanApi=false;p.options.clipboard.enableBackgroundMonitor=false;p.options.clipboard.enableSearchPageMonitor=false;}
  // Cards use exactly the Firefox Yomitan Anki settings.
  anki.applyMapping(original,preferences.ankiServer,preferences.ankiKey,preferences.ankiDeck,{notes:t('anki.notes')});
  await bridge('setOptions',original);await bridge('notify');
  fs.writeFileSync(completedFile,JSON.stringify({date:new Date().toISOString(),counts,dictionaries:(await bridge('dictionaries')).map(d=>d.title)},null,2));
  setStatus({imported:total,total});log('dictionary-import-complete',JSON.stringify(counts));
}
// A browser copy is kept only when the copied database works: terms present, and every dictionary's stored counts
// equal what its database holds (the check of Yomitan's own settings page).
async function finishBrowserImport(){
  const counts=await bridge('counts'),dictionaries=await bridge('dictionaries');
  const check=browserImports.countsMatch(dictionaries,await bridge('dictionaryCounts',dictionaries.map(d=>d.title)));
  if(!(counts.terms>0)||!dictionaries.length||!check.ok)throw new Error(`check failed: terms ${counts.terms}, dictionaries ${dictionaries.length}`+(check.ok?'':`, ${check.title} ${check.field} ${check.live} of ${check.stored}`));
  await bridge('normalizeImported');await bridge('notify');
  const summary={browser:browserImport.browser,profile:browserImport.profile,dictionaries:dictionaries.length,hasSettings:browserImport.hasSettings!==false};
  browserImports.commit(importRoot,summary);log('browser-import-done',JSON.stringify(summary));
  preferences.cardsVersion=2;savePrefs();  // the browser's Anki settings are kept: no one-time mapping over them
  setStatus({browserImport:{...summary,state:'done'},dictionaries:await bridge('dictionaries')});
}
let relaunching=false;
function relaunch(extra=[]){
  if(relaunching)return;relaunching=true;shuttingDown=true;
  // The helper exits first (killed after 3 s), then the new instance starts.
  helperProcess.stopChild(native,()=>{
    app.relaunch({args:[...process.argv.slice(1).filter(a=>a!=='--background'&&a!=='--apply-browser-import'),...extra]});
    app.exit(0);
  });
}
async function startEngine(){
  const ext=await session.defaultSession.extensions.loadExtension(path.join(__dirname,'extension'),{allowFileAccess:true});extensionId=ext.id;
  engine=new BrowserWindow(windowOptions({width:500,height:400}));safeWeb(engine);
  engine.webContents.on('console-message',(_event,d)=>{if(d.level==='error'||d.level===3)log('engine-error',d.message);});
  session.defaultSession.serviceWorkers.on('console-message',(_event,d)=>{if(d.level===3)log('engine-worker-error',d.message);});
  await engine.loadURL(`chrome-extension://${extensionId}/desktop/bridge.html`);await waitFor(engine,'Boolean(window.yomiBridge)');
  await importData();
  // During a browser copy's check the browser's Anki settings stay as they are (recorded only once the copy is kept).
  if(preferences.cardsVersion!==2&&browserImport?.state!=='verifying'){
    // One-time switch to the Firefox Yomitan card settings (plus frequency/source in Notes).
    await bridge('setOptions',anki.applyMapping(await bridge('options'),preferences.ankiServer,preferences.ankiKey,preferences.ankiDeck,{model:preferences.ankiModel,autoMeaning:preferences.ankiAutoMeaning,notes:t('anki.notes')}));
    preferences.cardsVersion=2;savePrefs();
  }
  const options=await bridge('options');const current=options.profiles[options.profileCurrent].options;
  popupSize={width:Math.max(300,Math.round(current.general.popupWidth*current.general.popupScalingFactor)),height:Math.max(200,Math.round(current.general.popupHeight*current.general.popupScalingFactor))};scanLength=current.scanning.length;contextExtent=current.sentenceParsing.scanExtent;
  setStatus({dictionariesLoaded:true,dictionaries:await bridge('dictionaries'),...readyPhase()});
  popup=new BrowserWindow(windowOptions({width:popupSize.width,height:popupSize.height,frame:false,alwaysOnTop:true,skipTaskbar:true,resizable:true,minWidth:280,minHeight:180,hasShadow:true,focusable:false,...(isMac?{type:'panel'}:{})}));safeWeb(popup);
  popup.setAlwaysOnTop(true,'screen-saver');
  if(isMac)popup.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
  popup.webContents.on('console-message',(_event,d)=>{if(d.level==='error'||d.level===3)log('popup-error',d.message);});
  await popup.loadURL(`chrome-extension://${extensionId}/desktop/popup.html`);await waitFor(popup,'Boolean(window.yomiDesktop)');popupReady=true;ocrTitle();
  popup.on('resize',()=>{if(popupVisible()&&!popupSession.hintShowing){const b=popup.getBounds();popupSize={width:b.width,height:b.height};}});
  popup.on('close',e=>{if(!shuttingDown){e.preventDefault();hidePopup();}});
  engineReady=true;sendOwnPids();
}
// Windows reports physical pixels; macOS reports points, which is what Electron uses there.
const toDip=p=>isMac?{x:p.x,y:p.y}:screen.screenToDipPoint(p);
const toDipRect=r=>isMac?r:screen.screenToDipRect(null,r);
function sendOwnPids(){if(!native?.stdin?.writable)return;const pids=[process.pid,...BrowserWindow.getAllWindows().map(w=>w.webContents.getOSProcessId())];native.stdin.write(JSON.stringify({pids,enabled:preferences.enabled,extent:contextExtent,ocr:preferences.ocrEnabled,scanKey:scanKey().code})+'\n');}
function requestOcr(event){if(!preferences.ocrEnabled||!native?.stdin?.writable||!popupSession.accepts(event))return;native.stdin.write(JSON.stringify({ocrPoint:{x:event.x,y:event.y,sequence:event.sequence,gesture:event.gesture,window:event.hwnd}})+'\n');}
// A non-activating window (focusable:false, so full-screen games keep the focus) stops receiving
// mouse clicks once it has been hidden and shown again. So the popup is shown once and then only
// moved off screen and back: popupOpen says whether the user can see it.
let popupOpen=false;
// macOS (spec 6 J2): a hint shows in the popup window without popupOpen; hintOpen says the window shows one.
let hintOpen=false;const hintsSeen=new Set();
const popupVisible=()=>Boolean(popupOpen&&popup&&!popup.isDestroyed());
// macOS keeps windows on screen, so there the popup is really hidden (a panel still takes clicks after showInactive).
function parkPopup(){if(isMac){popup.hide();return;}const b=popup.getBounds();popup.setBounds({x:-32000,y:-32000,width:b.width,height:b.height});}
function hidePopup(){const hinted=hintOpen||popupSession.hintShowing;popupSession.reset();requestId++;lastQueryKey='';if(popup&&!popup.isDestroyed()&&(popupOpen||hinted)){popupOpen=false;parkPopup();}hintOpen=false;vlcBridge?.release();}
function offerHint(event,pointer){if(!isMac||!popupReady)return;const hint=hintFor(event,{ocrEnabled:preferences.ocrEnabled},hintsSeen);if(!hint)return;showHint(t(hint.textKey),pointer,hint.key);}
async function showHint(text,pointer,key){
  let id=-1,pending=false;
  // The popup measures the text first; the window takes that size only if no newer press or hint came meanwhile.
  try{hidePopup();id=requestId;hintPending++;pending=true;
    const size=await Promise.race([popup.webContents.executeJavaScript(`window.yomiDesktop.hint(${JSON.stringify(text)})`),new Promise((_,reject)=>setTimeout(()=>reject(new Error('hint-timeout')),3000))]);hintPending--;pending=false;if(id!==requestId)return;
    popup.setMinimumSize(1,1);popup.setBounds(hintPlace(size,pointer,screen.getDisplayNearestPoint(pointer).workArea));
    popup.showInactive();popup.moveTop();hintOpen=true;if(key)hintsSeen.add(key);/* seen only once it was really shown */popupSession.hint(Math.min(4500,Math.max(2500,1500+60*text.length)));
  }catch(e){if(pending)hintPending--;log('hint-error',errorMessage(e));if(id===-1||id===requestId)hidePopup();}
}
const debugLog=(...a)=>{if(process.env.YOMIDESKTOP_DEBUG)log(...a);};
// True while a dictionary is deleted or written: the database is locked and lookups would wait for minutes.
let dbBusy=false;let browserCopying=false;
// A copy being staged or waiting for the restart (journal): an install now would be lost or copied over.
const browserCopyPending=()=>browserCopying||fs.existsSync(path.join(importRoot,'pending.json'));
const LOOKUP_TIMEOUT_MS=10000;
async function lookup(raw){
  // Every exit that shows nothing must end the session's pending state, or the next press only "closes".
  if(!engineReady||!preferences.enabled||!popupReady){debugLog('lookup-skip',`engine ${engineReady} enabled ${preferences.enabled} popup ${popupReady}`);popupSession.empty();return;}
  if(!popupSession.accepts({gesture:raw.nativeGesture,sequence:raw.nativeSequence})){debugLog('lookup-skip','stale gesture/sequence');return;}
  const source=validateSource(raw,scanLength);if(!source){debugLog('lookup-skip','invalid source');popupSession.empty();return;}
  if(dbBusy){debugLog('lookup-skip','dictionaries installing');popupSession.empty();if(status.phaseKey!=='phase.installing')setStatus(phase('phase.installing'));offerHint({kind:'busy'},toDip({x:source.x,y:source.y}));return;}
  lastSourcePid=source.pid||0;lastSourceWindow=source.hwnd||0;
  const key=source.source+'\0'+source.text+'\0'+source.offset;
  const pointer=toDip({x:source.x,y:source.y});
  const anchor=source.rect?toDipRect({x:Math.round(source.rect.x),y:Math.round(source.rect.y),width:Math.round(source.rect.width),height:Math.round(source.rect.height)}):{...pointer,width:1,height:1};
  if(key===lastQueryKey){if(popupVisible()){popupSession.begin(pointer,anchor,source.nativeGesture!==undefined);popupSession.shown(anchor);popup.moveTop();}else debugLog('lookup-skip','same text, lookup in flight');return;}
  popupSession.begin(pointer,anchor,source.nativeGesture!==undefined);
  const id=++requestId;lastQueryKey=key;const started=Date.now();
  // A hint in the window goes away now, and on macOS a hidden window takes the popup's place and size before it renders (no old results in a hint-sized box).
  if(hintOpen){parkPopup();hintOpen=false;popupSession.clearHint();}
  try{
    if(isMac&&!popup.isVisible()){const area0=screen.getDisplayNearestPoint(pointer).workArea;popup.setMinimumSize(280,180);popup.setBounds(placePopup(anchor,popupSize,area0));}
    // A lookup that never answers (database locked by an import from the options page, a stuck renderer) gives up
    // instead of leaving the press pending; hidePopup() in the catch also drops its late answer (requestId++).
    let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('lookup-timeout')),LOOKUP_TIMEOUT_MS);});
    const result=await Promise.race([popup.webContents.executeJavaScript(`window.yomiDesktop.lookup(${JSON.stringify(source)})`),timeout]).finally(()=>clearTimeout(timer));
    if(id!==requestId||result.stale){if(id===requestId){lastQueryKey='';popupSession.empty();}debugLog('lookup-stale',String(id===requestId));return;}
    // The answer to an earlier press arriving after a newer press: drop it (it would flash at the old word).
    if(source.nativeGesture!==undefined&&source.nativeGesture!==popupSession.gesture){lastQueryKey='';popupSession.empty();debugLog('lookup-stale','older press');return;}
    if(!result.count){debugLog('lookup-empty',`${source.provider} ${result.count}`);hidePopup();return;}
    const p=toDip({x:source.x,y:source.y});
    const a=source.rect?toDipRect({x:Math.round(source.rect.x),y:Math.round(source.rect.y),width:Math.round(source.rect.width),height:Math.round(source.rect.height)}):{...p,width:1,height:1};
    const area=screen.getDisplayNearestPoint(p).workArea;
    const wasVisible=popup.isVisible();popup.setBounds(placePopup(a,popupSize,area));if(isMac)popup.setMinimumSize(280,180);if(!wasVisible)popup.showInactive();popupOpen=true;popup.moveTop();
    debugLog('popup-show',`wasVisible ${wasVisible} nowVisible ${popup.isVisible()} ${JSON.stringify(popup.getBounds())}`);
    popupSession.shown(anchor);
    lastUnsupported='';setStatus({...readyPhase(),lastLookupMs:Date.now()-started});
    // Opt-in only (YOMIDESKTOP_DEBUG=1): which reader answered. Looked-up text is never logged otherwise.
    // Timing: reader queue + reading (helper), then dictionary lookup and rendering (popup) until shown.
    if(process.env.YOMIDESKTOP_DEBUG)log('lookup-debug',`${source.provider} ${source.source} ${Array.from(source.query).slice(0,6).join('')} ${result.count} reader-wait ${raw.readerMs?.wait??'?'}ms read ${raw.readerMs?.read??'?'}ms lookup+render ${Date.now()-started}ms`);
    vlcBridge?.hold(source);
  }catch(e){if(id!==requestId)return;hidePopup();log('lookup-error',errorMessage(e));setStatus(phase('phase.failed',{key:scanKey().label}));}
}
// macOS (F1): while OCR waits for Screen Recording, a separate helper run reports the current grant; the running helper
// only sees a new grant after a restart (once per grant, never while a popup or hint is in use).
function checkScreenGrant(){
  if(!screenProbeWanted({isMac,ocrEnabled:preferences.ocrEnabled,hasNative:Boolean(native),nativeReady:Boolean(status.native),screen:status.permissions?.screen,checking:screenChecking,shuttingDown}))return;
  screenChecking=true;const child=native;
  execFile(macHelper,['--status'],{timeout:3000,killSignal:'SIGKILL'},(error,out)=>{screenChecking=false;
    const step=screenGrantStep({armed:screenRestartArmed,sameChild:native===child,nativeReady:Boolean(status.native),screen:status.permissions?.screen,ocrEnabled:preferences.ocrEnabled,shuttingDown,busy:Boolean(popupVisible()||hintOpen||hintPending||popupSession.active||nativeBusySince)},{error,out});
    screenRestartArmed=step.armed;if(step.restart&&native===child){log('screen-granted','helper restart');intendedKill=child;helperProcess.killChild(child);}});
}
// F4/F7: the helper's lifecycle decisions come from nativeLifecycle; the flags change before setStatus (the menu skips unchanged menus).
function nativeEvent(event){const next=nativeLifecycle({failedSpawns,nativeFailed,isMac,shuttingDown},event);failedSpawns=next.failedSpawns;nativeFailed=next.nativeFailed;return next;}
function startNative(){
  if(shuttingDown)return;
  let sawReady=false,readyAt=0;
  const child=native=spawn(isMac?macHelper:path.join(__dirname,'native','TextProbe.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe']});native.stdin.on('error',e=>log('native-stdin-error',errorMessage(e)));sendOwnPids();
  native.on('error',e=>{log('native-error',errorMessage(e));const step=nativeEvent({kind:'error',pidDefined:child.pid!==undefined});if(step.phaseKey)setStatus({native:false,...phase(step.phaseKey)});});
  native.stderr.on('data',d=>{if(process.env.YOMIDESKTOP_DEBUG)for(const line of String(d).trim().split('\n'))log('native-debug',line);});
  const lines=readline.createInterface({input:native.stdout});
  lines.on('line',line=>{let event;try{event=JSON.parse(line);}catch{return;}
    switch(event.kind){
      case 'ready':sawReady=true;readyAt=Date.now();nativeEvent({kind:'ready'});popupSession.newReader();log('native-ready');setStatus({native:true});sendOwnPids();break;
      case 'shortcut-hook':log('shortcut-hook',event.ok?'ready':'polling-fallback');break;
      case 'ocr-ready':status.ocrAvailable=Boolean(event.available);setStatus({ocr:ocrText()});log('ocr-ready',event.available?'ja':'unavailable');break;
      case 'shift-down':popupSession.shiftDown(event.gesture);debugLog('key-down',`gesture ${event.gesture} closes ${popupSession.suppressed===event.gesture}`);break;
      case 'shift-up':debugLog('key-up',`gesture ${event.gesture}`);break;
      case 'pointer-move':popupSession.pointer(toDip({x:event.x,y:event.y}));break;
      case 'owner-attached':{const key=String(event.window),resolve=ownerRequests.get(key);if(resolve){ownerRequests.delete(key);resolve(event.ok);}break;}
      case 'cursor':{
        popupSession.noteScan(event.sequence);if(!popupSession.accepts(event))break;
        lastCursor={x:event.x,y:event.y};const p=toDip(lastCursor);
        if(popupVisible()&&contained(p,popup.getBounds()))break;
        popupSession.begin(p);
        if(event.delegated)vlcBridge?.cursor(event).then(found=>{if(found===false&&popupSession.accepts(event)){if(preferences.ocrEnabled)requestOcr(event);else popupSession.empty();}}).catch(()=>{if(popupSession.accepts(event)){if(preferences.ocrEnabled)requestOcr(event);else popupSession.empty();}});
        break;
      }
      case 'result':{
        debugLog('result',`${event.data?.kind||'null'} ${event.data?.provider||''} accepted ${popupSession.accepts(event)}`);
        if(!popupSession.accepts(event))break;
        if(event.data?.kind==='delegated')break;
        if(event.data?.kind==='unsupported'){
          popupSession.empty();
          const source=String(event.data.source||'App'),key=source+':'+event.data.reason;
          if(key!==lastUnsupported){lastUnsupported=key;log('text-unavailable',source+' '+event.data.reason);setStatus(preferences.ocrEnabled?phase('phase.noText'):phase(isMac?'phase.noDirectMac':'phase.noDirect',{source}));}
          offerHint({...event.data,source},toDip(lastCursor));
        }else if(event.data)lookup({...event.data,nativeGesture:event.gesture,nativeSequence:event.sequence,readerMs:{wait:event.waitMs,read:event.readMs}});else popupSession.empty();
        break;
      }
      case 'escape':requestId++;if(popupSession.escape())break;if(popupSession.active||popupVisible())hidePopup();break;
      case 'pointer-down':if(popupSession.pointerDown())break;if(popupVisible()){if(!contained(toDip({x:event.x,y:event.y}),popup.getBounds()))hidePopup();}break;
      case 'foreground':if(event.pid!==process.pid&&(event.pid!==lastSourcePid||(lastSourceWindow&&event.hwnd!==lastSourceWindow)))hidePopup();break;
      case 'vlc-windows':vlcBridge?.windows(event.windows);break;
      case 'permissions':setStatus({permissions:{accessibility:Boolean(event.accessibility),screen:Boolean(event.screen)}});log('permissions',JSON.stringify(event));break;
      case 'heartbeat':if(event.busy){if(!nativeBusySince)nativeBusySince=Date.now();}else nativeBusySince=0;break;
      case 'provider-error':log('provider-error',event.error);break;
      case 'raise-app':log('raise-anki',event.result);break;
    }
  });
  native.on('exit',()=>{nativeBusySince=0;const step=nativeEvent({kind:'exit',sawReady,ranMs:sawReady?Date.now()-readyAt:0,intended:intendedKill===child});/* our own kills (grant restart, hung reader) are not crashes */hidePopup();setStatus({native:false,...(step.phaseKey?phase(step.phaseKey):{})});if(step.restart){log('native-restart');setTimeout(startNative,1000);}else if(step.phaseKey)log('native-gave-up',`${failedSpawns} failed starts`);});
}
// Setup wizard and repair: download and import suggested dictionaries, one at a time. Two imports of the same
// dictionary running together both write it (it then shows twice), so a request made while one runs gets its result.
let installing=null;
function installDictionaries(ids){
  if(!installing)installing=runInstall(ids).finally(()=>{installing=null;dbBusy=false;});
  return installing;
}
async function runInstall(ids){
  hintsSeen.delete('installing');
  if(fs.existsSync(path.join(importRoot,'pending.json')))throw new Error(t('err.starting'));
  const wanted=suggestedDictionaries.filter(d=>(ids||[]).includes(d.id));const results=[];
  for(const [index,d] of wanted.entries()){
    setStatus({setupProgress:{index,total:wanted.length,title:d.title}});
    try{
      // An interrupted earlier import leaves an empty dictionary behind: remove it, then import again.
      const brokenTitles=new Set(emptyDictionaries(await bridge('dictionaries')).map(x=>String(x.title||'')).filter(title=>d.match.test(title)));
      for(const title of brokenTitles){dbBusy=true;try{await bridge('deleteDictionary',title);}finally{dbBusy=false;}log('setup-dictionary-repair',title);}
      if(!installedIds(await bridge('dictionaries')).includes(d.id)){try{await bridge('importUrl',d.url);}finally{dbBusy=false;}}results.push({id:d.id,ok:true});log('setup-dictionary',d.title);}
    catch(e){results.push({id:d.id,ok:false,message:errorMessage(e)});log('setup-dictionary-error',d.title+' '+errorMessage(e));}
  }
  try{setStatus({setupProgress:null,dictionaries:await bridge('dictionaries'),dictionariesLoaded:true});}
  finally{hintsSeen.delete('installing');if(status.setupProgress)setStatus({setupProgress:null});if(status.phaseKey==='phase.installing')setStatus(readyPhase());}
  return results;
}
async function handleCommand(event,name,payload={}){
  if(!trustedWindow(event))throw new Error(t('err.unauthorized'));
  switch(name){
    case 'engine-sync':{
      if(event.sender!==engine?.webContents)return false;
      const options=await bridge('options'),p=options.profiles[options.profileCurrent].options;
      scanLength=p.scanning.length;contextExtent=p.sentenceParsing.scanExtent;
      popupSize={width:Math.max(300,Math.round(p.general.popupWidth*p.general.popupScalingFactor)),height:Math.max(200,Math.round(p.general.popupHeight*p.general.popupScalingFactor))};
      sendOwnPids();setStatus({dictionaries:await bridge('dictionaries')});return true;
    }
    case 'import-progress':{if(event.sender!==engine?.webContents||!status.setupProgress)return false;
      // From 0.15 on the download is done and the import writes to the database (bridge.js importUrl).
      if(Number(payload.part)>=0.15)dbBusy=true;
      setStatus({setupProgress:{...status.setupProgress,part:Math.max(0,Math.min(1,Number(payload.part)||0))}});return true;}
    case 'status':return {...status,ocr:ocrText(),ocrEnabled:preferences.ocrEnabled,scanKeyLabel:scanKey().label,scanKeyId:scanKeyId(),preferences:{...preferences,ankiKey:undefined},version:app.getVersion()};
    case 'toggle':toggleEnabled(payload.enabled);return status;
    case 'ocr-toggle':setOcr(payload.enabled);return true;
    case 'settings':openEnginePage(`chrome-extension://${extensionId}/settings.html`);return true;
    // Settings and dictionaries exported from Yomitan in a browser are imported with Yomitan's own Backup section.
    // macOS: Yomitan in a browser profile, copied at the next start (docs/macos/plan-4-browser-import.md).
    case 'browser-import-list':{
      if(!isMac)return [];
      return browserImports.findYomitanProfiles(app.getPath('appData')).map(c=>({id:c.id,browser:c.browser,profile:c.profile,bytes:c.bytes,hasSettings:c.hasSettings,running:browserImports.browserRunning(c.path)}));
    }
    case 'browser-import':{
      if(!isMac)return {ok:false,code:'unsupported'};
      if(installing||dbBusy||browserCopying)return {ok:false,code:'busy'};
      const candidate=browserImports.findYomitanProfiles(app.getPath('appData')).find(c=>c.id===String(payload.id));
      if(!candidate)return {ok:false,code:'missing'};
      let freeBytes;try{const s=fs.statfsSync(data);freeBytes=s.bavail*s.bsize;}catch{}
      browserCopying=true;setStatus({browserImport:{state:'copying',browser:candidate.browser,profile:candidate.profile}});
      try{await browserImports.stage(candidate,importRoot,{freeBytes,from:payload.from==='wizard'?'wizard':'main'});}
      catch(e){browserCopying=false;setStatus({browserImport:{state:'error',code:e.code||'failed'}});log('browser-import-error',e.code||errorMessage(e));return {ok:false,code:e.code||'failed'};}
      log('browser-import-staged',`${candidate.browser} ${candidate.id}`);setStatus({browserImport:{state:'restarting'}});
      setTimeout(()=>relaunch(['--apply-browser-import']),400);return {ok:true};
    }
    case 'open-backup':openEnginePage(`chrome-extension://${extensionId}/settings.html#backup`);return true;
    case 'lookup':return lookup({...payload,source:'YomiDesktop',title:t('manual')});
    case 'anki-test':{
      const server=localAnkiUrl(payload.server||preferences.ankiServer);const key=String(payload.key||preferences.ankiKey||'');
      try{const version=await anki.call(server,key,'version');setStatus({anki:t('anki.connected'),ankiKey:'anki.connected'});return {ok:true,version};}catch(e){setStatus({anki:t('anki.notConnected'),ankiKey:'anki.notConnected'});return {ok:false,message:t('anki.openHint')+errorMessage(e)};}
    }
    case 'anki-prepare':{
      const server=localAnkiUrl(payload.server||preferences.ankiServer),key=String(payload.key||preferences.ankiKey||''),deck=String(payload.deck||preferences.ankiDeck).trim();if(!deck||deck.length>200)throw new Error(t('anki.badDeck'));
      const setup=Boolean(payload.setup),autoMeaning=setup?Boolean(payload.autoMeaning):Boolean(preferences.ankiAutoMeaning);
      const result=await anki.prepare(server,key,deck,fetch,{createModel:setup,t});
      preferences.ankiServer=server;preferences.ankiKey=key;preferences.ankiDeck=deck;preferences.ankiPrepared=true;preferences.ankiModel=result.model;preferences.ankiAutoMeaning=autoMeaning;preferences.cardsVersion=2;savePrefs();
      await bridge('setOptions',anki.applyMapping(await bridge('options'),server,key,deck,{model:result.model,autoMeaning,notes:t('anki.notes')}));setStatus({anki:t('anki.connectedReady'),ankiKey:'anki.connectedReady'});return result;
    }
    case 'request-permission':return requestPermission(payload.pane);
    // macOS (spec 6 R1.1): a sample text in the app language, opened in TextEdit (fixed arguments, no shell).
    case 'open-sample':{if(!isMac)return false;const file=path.join(data,'try.txt');
      try{fs.writeFileSync(file,t('sample.intro',{key:scanKey().label})+'\n\n'+t('sample.lines')+'\n\n'+t('sample.fallback'));}catch(e){log('open-sample-error',errorMessage(e));return false;}
      execFile('open',['-a','TextEdit',file],e=>{if(e)log('open-sample-error',errorMessage(e));});return true;}
    case 'open-video':return vlcBridge?.openVideo();
    // Setup wizard
    case 'setup-info':{
      const installed=engineReady?installedIds(await bridge('dictionaries')):[];
      // Offered only on the first run of a copy that is not in the install folder (the extracted ZIP).
      const installFolder=isMac?root:await selfInstall.target();
      const canInstall=!isMac&&!preferences.setupDone&&(app.isPackaged||Boolean(process.env.YOMIDESKTOP_INSTALL_TEST))&&!selfInstall.same(installFolder,root);
      return {install:canInstall?{folder:installFolder}:null,justInstalled:process.argv.includes('--just-installed'),scanKey:preferences.scanKey,scanKeyLabel:scanKey().label,language:preferences.language,dictionaries:suggestedDictionaries.map(({url,match,...d})=>({...d,kind:t('kind.'+d.kind),about:t('about.'+d.id),installed:installed.includes(d.id)})),engineReady,ankiServer:preferences.ankiServer,ankiDeck:preferences.ankiDeck,ankiAutoMeaning:Boolean(preferences.ankiAutoMeaning),ankiPrepared:Boolean(preferences.ankiPrepared),startAtLogin:Boolean(preferences.startAtLogin)};
    }
    case 'set-key':{
      let next=String(payload.key);const previous=scanKey().yomitan;
      if(next==='custom'){
        // Any keyboard key except Esc (closes the popup), or the middle/side mouse buttons (4-6); Shift/Ctrl/Alt use their own entries.
        const code=Number(payload.code),label=String(payload.label||'').trim().slice(0,20);
        const modifier={16:'shift',17:'ctrl',18:'alt'}[code];
        if(modifier)next=modifier;else{if(!Number.isInteger(code)||code<4||code===7||code>254||code===27||!label||(isMac&&!macKeySupported(code)))throw new Error(t('err.badKey'));preferences.customKey={code,label};}
      }else if(!scanKeys[next])throw new Error(t('err.badKey'));
      preferences.scanKey=next;savePrefs();sendOwnPids();
      const wanted=scanKey().yomitan;
      if(engineReady&&previous&&wanted&&previous!==wanted){const options=await bridge('options');for(const profile of options.profiles)for(const input of profile.options.scanning.inputs)if(input.include===previous)input.include=wanted;await bridge('setOptions',options);}
      setStatus({...(engineReady?readyPhase():{}),scanKeyLabel:scanKey().label,scanKeyId:scanKeyId()});return true;
    }
    case 'install-dictionaries':{
      if(!engineReady)throw new Error(t('err.starting'));
      if(browserCopyPending())throw new Error(t('err.browserCopy'));
      return installDictionaries(payload.ids);
    }
    // A suggested dictionary whose import was interrupted (listed, but empty): remove it and import it again.
    case 'repair-dictionaries':{
      if(!engineReady)throw new Error(t('err.starting'));
      if(browserCopyPending())throw new Error(t('err.browserCopy'));
      return installDictionaries(repairableDictionaries(await bridge('dictionaries')).map(d=>d.id));
    }
    case 'install-app':{
      const result=await selfInstall.install({root,shell,desktopPath:app.getPath('desktop'),version:app.getVersion(),desktop:Boolean(payload.desktop),language:preferences.language,onProgress:pct=>setStatus({installProgress:pct})});
      log('self-install',result.folder);
      // The installed copy takes over: it has its own data folder, so it doesn't clash with this one.
      // It starts once this one has fully closed, so the reader and the VLC port are free.
      if(!testMode||process.env.YOMIDESKTOP_INSTALL_RELAUNCH){app.once('quit',()=>spawn(result.runtime,['--just-installed'],{cwd:result.folder,detached:true,stdio:'ignore'}).unref());setTimeout(()=>app.quit(),600);}
      return {ok:true,folder:result.folder};
    }
    case 'open-link':{const url=ankiLinks[payload.id];if(!url)return false;shell.openExternal(url);return true;}
    case 'finish-setup':{
      preferences.setupDone=true;
      if(payload.startAtLogin!==undefined){preferences.startAtLogin=Boolean(payload.startAtLogin);app.setLoginItemSettings({openAtLogin:preferences.startAtLogin,path:process.execPath,args:['--background']});}
      savePrefs();if(tray)refreshTray();showPage('index.html');return true;
    }
    case 'open-setup':showPage('setup.html');return true;
    case 'start-at-login':setStartAtLogin(payload.enabled);return true;
    case 'set-language':{
      const next=String(payload.language);if(!I18N.strings[next])throw new Error(t('err.command'));
      preferences.language=next;savePrefs();
      const update={language:next,anki:ankiText(status.ankiKey),ocr:ocrText()};
      if(status.phaseKey)Object.assign(update,phase(status.phaseKey,status.phaseVars));
      setStatus(update);ocrTitle();
      // The text added to the cards' Notes field follows the language.
      if(engineReady&&preferences.cardsVersion===2)bridge('options').then(o=>{for(const profile of o.profiles)for(const format of profile.options.anki?.cardFormats||[])if(/\{frequency-harmonic-rank\}/.test(format.fields?.Notes?.value||''))format.fields.Notes.value=t('anki.notes');return bridge('setOptions',o);}).catch(e=>log('language-notes-error',errorMessage(e)));
      return true;
    }
    case 'quit':app.quit();return true;
    default:throw new Error(t('err.command'));
  }
}
// Up to 2.5.0 a tiny YomiDesktop.exe started YomiDesktopRuntime.exe (antivirus flagged the tiny one).
// Now YomiDesktop.exe is the program itself: point "start at login" to it and remove the old file.
function leaveOldLauncher(){
  if(!app.isPackaged||path.basename(process.execPath).toLowerCase()!=='yomidesktop.exe')return;
  if(preferences.startAtLogin)app.setLoginItemSettings({openAtLogin:true,path:process.execPath,args:['--background']});
  fs.promises.unlink(path.join(root,'YomiDesktopRuntime.exe')).catch(()=>{});
}
// Only the process holding the single-instance lock may touch the profile folders. After a browser copy the app
// relaunches itself: the new process waits up to 5 s for the old one to release the lock.
let gotLock=app.requestSingleInstanceLock()||testMode;
if(!gotLock&&process.argv.includes('--apply-browser-import')){const wait=new Int32Array(new SharedArrayBuffer(4));const end=Date.now()+5000;while(!gotLock&&Date.now()<end){Atomics.wait(wait,0,0,100);gotLock=app.requestSingleInstanceLock();}}
// macOS: a copy of Yomitan from a browser (staged by 'browser-import') replaces the engine's data folders now,
// before the extension or any storage is opened. No lock (another YomiDesktop runs) or self-test: nothing is touched.
const importRoot=path.join(data,'browser-import');let browserImport=null;
// A swap that fails part way is put back (recover); if even that fails, the app must not start on a half-swapped profile.
if(isMac&&gotLock&&!testMode){try{browserImport=browserImports.recover(path.join(data,'profile'),importRoot);if(browserImport)log('browser-import',JSON.stringify(browserImport));}
  catch(e){log('browser-import-error',errorMessage(e));dialog.showErrorBox('YomiDesktop',t('bimport.err.recover',{folder:importRoot}));app.exit(1);gotLock=false;}}
if(!gotLock){app.quit();}
else{
  app.on('second-instance',()=>mainWindow?.show());
  // Debug only (YOMIDESKTOP_DEBUG=1): write "scan X Y" or "hide" to <data>/debug-command to drive the app without focus changes.
  // Also "perms <ax 0|1> <screen 0|1>" / "perms real" (the menu only) and "hint [i18n key]" (at the pointer).
  if(process.env.YOMIDESKTOP_DEBUG)fs.watch(data,(_t,name)=>{if(name!=='debug-command')return;let cmd='';try{cmd=fs.readFileSync(path.join(data,name),'utf8').trim();if(!cmd)return;fs.unlinkSync(path.join(data,name));}catch{return;}
    const [verb,x,y]=cmd.split(/\s+/);debugLog('debug-command',cmd);
    if(verb==='dicts')Promise.all([bridge('dictionaries'),bridge('options')]).then(([info,o])=>{const p=o.profiles[o.profileCurrent].options;debugLog('debug-dicts',JSON.stringify({installed:info.map(d=>({title:d.title,counts:d.counts?.terms?.total})),profile:p.dictionaries.map(d=>({name:d.name,enabled:d.enabled}))}));}).catch(e=>debugLog('debug-dicts',errorMessage(e)));
    if(verb==='probe')native?.stdin?.write(JSON.stringify({debugProbe:{pid:Number(x),text:y}})+'\n');
    if(verb==='counts')bridge('counts').then(c=>debugLog('debug-counts',JSON.stringify(c))).catch(e=>debugLog('debug-counts',errorMessage(e)));
    if(verb==='terms')bridge('terms',x||'').then(r=>debugLog('debug-terms',JSON.stringify((r?.dictionaryEntries||[]).slice(0,4).map(e=>[e.headwords?.[0]?.term,e.dictionaryEntries?.length??e.definitions?.length]))+' len '+r?.originalTextLength)).catch(e=>debugLog('debug-terms',errorMessage(e)));
    if(verb==='perms'){fakePerms=x==='real'?null:{accessibility:x==='1',screen:y==='1'};if(tray)refreshTray();}
    if(verb==='hint'&&isMac&&popupReady)showHint(t(x||'hint.screen'),screen.getCursorScreenPoint());
    if(verb==='tray')debugLog('debug-tray',lastTrayJson);
    if(verb==='grantcheck')checkScreenGrant();
    if(verb==='hide')hidePopup();else if(verb==='scan')native?.stdin?.write(JSON.stringify({debugScan:{x:Number(x),y:Number(y)}})+'\n');});
  ipcMain.handle('desktop:command',handleCommand);
  ipcMain.on('desktop:close-popup',e=>{if(popup?.webContents===e.sender)hidePopup();});
  ipcMain.on('desktop:popup-log',(e,event,details)=>{if(popup?.webContents===e.sender)log(String(event),details);});
  // "View added note": Anki opens its window behind the others, the reader brings it to the front.
  ipcMain.on('desktop:raise-anki',e=>{if(popup?.webContents===e.sender&&native?.stdin?.writable){native.stdin.write(JSON.stringify({raiseApp:'anki'})+'\n');setTimeout(hidePopup,400);}});
  ipcMain.on('desktop:subtitle-hit',(e,payload)=>{if(vlcBridge?.owns(e.sender))lookup(payload);});
  app.on('window-all-closed',()=>{});
  app.on('activate',()=>mainWindow?.show());
  app.on('before-quit',()=>{shuttingDown=true;popupSession.reset();clearInterval(watchdog);clearInterval(permissionPoll);globalShortcut.unregisterAll();vlcBridge?.close();if(native){native.stdin?.end();native.kill();}});
  app.whenReady().then(async()=>{
    if(browserImport?.state==='restored')setStatus({browserImport:{state:'restored',browser:browserImport.browser,profile:browserImport.profile}});
    Menu.setApplicationMenu(isMac?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null);createMain();if(!testMode){createTray();leaveOldLauncher();}
    try{
      if(browserImport?.state==='verifying'){
        try{await Promise.race([startEngine(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('engine did not start in 60 s')),60000))]);await finishBrowserImport();}
        catch(e){log('browser-import-error',errorMessage(e));browserImports.markRestore(importRoot,errorMessage(e));relaunch(['--apply-browser-import']);return;}
      }else await startEngine();
      if(testMode){await require(process.env.YOMIDESKTOP_INSTALL_SMOKE?'./tests/install-smoke.cjs':process.env.YOMIDESKTOP_SETUP_TEST?'./tests/setup-smoke.cjs':process.env.YOMIDESKTOP_POPUP_BUTTONS?'./tests/popup-buttons.cjs':'./tests/integration.cjs').run({app,engine,popup,popupSession,popupVisible,bridge,lookup,data,root,status,mainWindow});const stale=path.join(data,'self-test-error.txt');if(fs.existsSync(stale))fs.unlinkSync(stale);app.quit();return;}
      if(!isMac){const {VlcBridge}=require('./vlc.cjs');vlcBridge=new VlcBridge({root,data,source:__dirname,createWindow:(opts)=>{const w=new BrowserWindow(windowOptions(opts));safeWeb(w);return w;},attachOwner:(w,target)=>new Promise(resolve=>{if(!native?.stdin?.writable){resolve(false);return;}const hwnd=Number(w.getNativeWindowHandle().readBigUInt64LE(0)),key=String(hwnd);ownerRequests.set(key,resolve);sendOwnPids();native.stdin.write(JSON.stringify({ownerWindow:hwnd,owner:target.hwnd})+'\n');setTimeout(()=>{if(ownerRequests.delete(key))resolve(false);},1500);}),setStatus,lookup,hidePopup,screen,dialog,log});await vlcBridge.start();}
      startNative();log('application-ready');
      // macOS (spec 6 R3.4): look at the permissions every minute, without the Screen Recording probe (it can bring back the system notice).
      if(isMac)permissionPoll=setInterval(()=>{if(native?.stdin?.writable)native.stdin.write(JSON.stringify({checkPermissions:true,probeScreen:false})+'\n');checkScreenGrant();},60000);
      watchdog=setInterval(()=>{if(nativeBusySince&&Date.now()-nativeBusySince>7000){log('provider-timeout');nativeBusySince=0;intendedKill=native;if(isMac)helperProcess.killChild(native);else native?.kill();}},1000);
    }catch(e){log('startup-error',e.stack||errorMessage(e));startupFailed=true;setStatus(phase('phase.startFailed'));if(testMode){fs.writeFileSync(path.join(data,'self-test-error.txt'),e.stack||String(e));app.exit(1);}else mainWindow.show();}
  });
}
