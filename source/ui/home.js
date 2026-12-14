'use strict';
const $=id=>document.getElementById(id);const host=window.desktopHost;
let t=I18N.translator('en'),language='en',last=null;
function setLanguage(next){
  language=I18N.strings[next]?next:'en';t=I18N.translator(language);document.documentElement.lang=language;
  I18N.apply(document,t);$('toggle').setAttribute('aria-label',t('switch.title'));if(/Macintosh/.test(navigator.userAgent))$('autostart-label').textContent=t('autostart.mac');$('language').value=language;if(last)update(last);
}
function update(s){
  last=s;
  if(s.language&&s.language!==language){setLanguage(s.language);return;}
  if(s.scanKeyLabel)$('key-label').textContent=s.scanKeyLabel;
  // The menu shows which key is in use (Other covers a custom key).
  if(s.scanKeyId)for(const b of document.querySelectorAll('#key-menu button'))b.setAttribute('aria-pressed',String((b.dataset.key||'custom')===s.scanKeyId));
  $('note-close').textContent=t('note.close',{key:s.scanKeyLabel||$('key-label').textContent});
  const loaded=Boolean(s.dictionariesLoaded||s.error);
  $('loading').classList.toggle('done',loaded);for(const e of document.querySelectorAll('header,main'))e.inert=!loaded;$('loading-text').textContent=t(s.total?'loading.import':'loading');
  $('progress').hidden=!s.total||s.imported>=s.total;$('progress').max=s.total||1;$('progress').value=s.imported;
  // The ready message is already the big title: the status line only shows problems or news.
  $('status').textContent=s.error||!s.ready?s.phase:'';$('status').classList.toggle('error',Boolean(s.error)||s.phaseKey==='phase.failed');
  // macOS: without Accessibility the key does nothing, so say that under the title instead of a silent "On".
  const needsAccess=Boolean(s.permissions&&!s.permissions.accessibility&&!s.error&&s.ready);if(needsAccess)$('status').textContent=t('perm.first');$('status').classList.toggle('warn',needsAccess);
  // An app whose text can't be read directly: offer OCR right under the line that says so.
  $('turn-on-ocr').hidden=s.phaseKey!=='phase.noDirectMac'||Boolean(s.error);
  if(typeof s.ocrEnabled==='boolean')$('ocr-toggle').checked=s.ocrEnabled;
  $('toggle').checked=Boolean(s.enabled);$('toggle-label').textContent=t(s.enabled?'on':'paused');document.body.classList.toggle('paused',!s.enabled);
  // The count sits in the section title; the line below only speaks when there is nothing to count.
  $('dictionary-count').textContent=s.dictionaries.length?t('dict.count',{n:s.dictionaries.length}):'';
  $('dict-description').textContent=s.dictionaries.length?'':t(s.dictionariesLoaded||s.error?'dict.none':'dict.loading');$('dict-description').hidden=Boolean(s.dictionaries.length);
  // A dictionary whose import was interrupted is listed but empty: offer to install it again.
  const broken=s.repairable||[];
  $('dict-repair').hidden=!broken.length&&!s.setupProgress;
  $('dict-repair-text').textContent=s.setupProgress?t('dict.repairing',{name:s.setupProgress.title}):t('dict.broken',{names:broken.join(', ')});
  $('dict-repair-button').hidden=Boolean(s.setupProgress);$('dict-repair-button').textContent=t('dict.repair');
  $('dictionaries').closest('details').hidden=!s.dictionaries.length;$('dictionaries').replaceChildren(...s.dictionaries.map(d=>{const li=document.createElement('li');li.textContent=d.title;return li;}));
  // macOS: the panel shows while a permission is missing.
  const perms=s.permissions;MacPermissions.render($('mac-perms'),perms&&(!perms.accessibility||!perms.screen)?perms:undefined,t,host,()=>$('toggle').focus());
  // Every update (a language change too) re-renders; BrowserImport skips a rebuild when nothing changed.
  browserStatus=s.browserImport;renderBrowserImport();
  $('anki-state').textContent=s.anki;$('ocr-state').textContent=s.ocr||t('ocr.preparing');$('ocr-state').hidden=s.ocr===t('ocr.ready');
}
$('language').replaceChildren(...Object.entries(I18N.languages).map(([code,name])=>new Option(name,code)));
setLanguage('en');
host.onStatus(update);
host.command('status').then(s=>{update(s);$('anki-server').value=s.preferences.ankiServer;$('anki-deck').value=s.preferences.ankiDeck;$('autostart').checked=s.preferences.startAtLogin;$('ocr-toggle').checked=s.preferences.ocrEnabled!==false;});
$('language').onchange=()=>host.command('set-language',{language:$('language').value});
// macOS names the keys Control and Option.
if(/Macintosh/.test(navigator.userAgent))for(const [key,label] of [['ctrl','Control'],['alt','Option']]){const b=document.querySelector(`#key-menu button[data-key="${key}"]`);if(b)b.textContent=label;}
let browserList=[],browserStatus;
// The manual export guide is only a fallback for browsers the app cannot read directly.
const renderBrowserImport=()=>{BrowserImport.render($('browser-import'),{list:browserList,status:browserStatus,from:'main'},t,host,loadBrowserList);$('yomitan-import').hidden=browserList.length>0;};
async function loadBrowserList(){browserList=await host.command('browser-import-list').catch(()=>[]);renderBrowserImport();}
loadBrowserList();addEventListener('focus',loadBrowserList);
$('import-open').onclick=()=>host.command('open-backup').catch(()=>{});
$('dict-repair-button').onclick=()=>{$('dict-repair-button').hidden=true;$('dict-repair-text').focus();host.command('repair-dictionaries').catch(e=>{$('dict-repair-button').hidden=false;$('dict-repair-text').textContent=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');});};
$('toggle').onchange=()=>host.command('toggle',{enabled:$('toggle').checked});
const closeKeyMenu=(refocus)=>{$('key-menu').hidden=true;$('key-capture').hidden=true;$('key-label').setAttribute('aria-expanded','false');removeEventListener('keydown',captureKey,true);removeEventListener('mousedown',captureMouse,true);if(refocus)$('key-label').focus();};
$('key-label').onclick=()=>{if($('key-menu').hidden){$('key-menu').hidden=false;$('key-label').setAttribute('aria-expanded','true');}else closeKeyMenu();};
// Esc closes the open menu (capture handles its own Esc first).
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('key-menu').hidden){closeKeyMenu(true);}});
for(const b of document.querySelectorAll('#key-menu button[data-key]'))b.onclick=async()=>{await host.command('set-key',{key:b.dataset.key}).catch(()=>{});closeKeyMenu(true);};
const keyNames={en:{' ':'Space',CapsLock:'Caps Lock',Enter:'Enter',Delete:'Del',End:'End',PageUp:'Page ↑',PageDown:'Page ↓'},it:{' ':'Spazio',CapsLock:'Bloc Maiusc',Enter:'Invio',Delete:'Canc',End:'Fine',PageUp:'Pag ↑',PageDown:'Pag ↓'}};
const commonKeys={Tab:'Tab',Backspace:'Backspace',Insert:'Ins',Home:'Home',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',ContextMenu:'Menu',Meta:'Windows'};
function captureKey(e){
  // Shift, Control and Option have their own buttons; pressed alone here they are usually a screen reader or a slip.
  if(['Shift','Control','Alt'].includes(e.key)||(e.key==='Meta'&&/Macintosh/.test(navigator.userAgent)))return;
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape'){closeKeyMenu(true);return;}
  const label=keyNames[language][e.key]||commonKeys[e.key]||(e.key.length===1?e.key.toUpperCase():e.key);
  host.command('set-key',{key:'custom',code:e.keyCode,label}).catch(()=>{}).finally(()=>closeKeyMenu(true));
}
// Middle and side mouse buttons (Windows codes 4, 5, 6).
const mouseButtons={1:[0x04,'mouse.middle'],3:[0x05,'mouse.back'],4:[0x06,'mouse.forward']};
function captureMouse(e){
  if(e.button===0&&!e.target.closest?.('#key-menu')){closeKeyMenu();return;}
  const button=mouseButtons[e.button];if(!button)return;
  e.preventDefault();e.stopPropagation();
  host.command('set-key',{key:'custom',code:button[0],label:t(button[1])}).catch(()=>{}).finally(()=>closeKeyMenu(true));
}
$('custom-key').onclick=()=>{$('key-capture').hidden=false;$('key-capture').focus();addEventListener('keydown',captureKey,true);addEventListener('mousedown',captureMouse,true);};
$('wizard').onclick=()=>host.command('open-setup');$('perapera').onclick=()=>host.command('open-link',{id:'perapera'});$('settings').onclick=()=>host.command('settings');
$('autostart').onchange=()=>host.command('start-at-login',{enabled:$('autostart').checked});
$('turn-on-ocr').onclick=()=>host.command('ocr-toggle',{enabled:true}).catch(()=>{});
$('ocr-toggle').onchange=()=>host.command('ocr-toggle',{enabled:$('ocr-toggle').checked});
for(const [id,action] of [['anki-test','anki-test'],['anki-prepare','anki-prepare']])$(id).onclick=async()=>{const b=$(id);b.disabled=true;$('anki-result').textContent=t('anki.connecting');try{const r=await host.command(action,{server:$('anki-server').value,key:$('anki-key').value,deck:$('anki-deck').value});$('anki-result').textContent=r.ok===false?r.message:t(action==='anki-test'?'anki.answers':'anki.ready');}catch(e){$('anki-result').textContent=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');}finally{b.disabled=false;if(document.activeElement===document.body)b.focus();}};
