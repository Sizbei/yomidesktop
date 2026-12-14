'use strict';
const $=id=>document.getElementById(id);const host=window.desktopHost;
const steps=[...document.querySelectorAll('.step')];const pills=[...document.querySelectorAll('.steps li')];
let current=0,info=null,busy=false,ankiConnected=false;
const isMac=/Macintosh/.test(navigator.userAgent);
const keyLabel={shift:'Shift',ctrl:isMac?'Control':'Ctrl',alt:isMac?'Option':'Alt'};
// macOS names the keys Control and Option.
for(const input of document.querySelectorAll('input[name="key"]')){const kbd=input.parentElement.querySelector('kbd');if(kbd&&keyLabel[input.value])kbd.textContent=keyLabel[input.value];if(isMac&&input.value==='ctrl'){const note=input.parentElement.querySelector('span');if(note){note.dataset.i18n='setup.ctrlMacNote';}}}
let t=I18N.translator('en'),language='en';
function setLanguage(next){
  language=I18N.strings[next]?next:'en';t=I18N.translator(language);document.documentElement.lang=language;document.title=t('setup.title');
  I18N.apply(document,t);if(perms)renderPerms(perms);if(isMac)document.querySelector('[data-i18n="setup.autostart"]').textContent=t('setup.autostart.mac');$('language').value=language;$('language').setAttribute('aria-label',t('language'));if(info)show(current,false);
}
$('language').replaceChildren(...Object.entries(I18N.languages).map(([code,name])=>new Option(name,code)));
$('language').onchange=async()=>{const next=$('language').value;await host.command('set-language',{language:next}).catch(()=>{});await loadInfo().catch(()=>{});setLanguage(next);};

function show(index,navigate=true){
  current=index;steps.forEach((s,i)=>{s.hidden=i!==index;});
  pills.forEach((p,i)=>{p.classList.toggle('current',i===index-1);p.classList.toggle('done',i<index-1);if(i===index-1)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');});
  $('back').hidden=index===0;$('skip').hidden=index!==3;ankiButtons();
  $('next').textContent=t(index===2||(index===0&&installWanted())?'setup.install':index===3?'setup.prepare':index===4?'setup.finish':'setup.next');
  if(index===0){$('install-box').hidden=!info?.install;$('installed-note').hidden=!info?.justInstalled;}
  if(!busy)$('nav-note').textContent='';
  if(index===2&&!busy){renderDictionaries();if(info?.engineReady)loadInfo().then(()=>{if(current===2&&!busy)renderDictionaries();}).catch(()=>{});}
  if(index===4)$('final-key').textContent=keyLabel[selectedKey()]||info?.scanKeyLabel||'Shift';
  // Focus the step's heading so a screen reader announces the new step and reading starts at the top.
  if(navigate){const heading=steps[index].querySelector('h2');heading.tabIndex=-1;heading.focus();}
}
function setBusy(value,note=''){busy=value;$('next').disabled=value;$('back').disabled=value;$('skip').disabled=value;$('close-setup').disabled=value;$('nav-note').textContent=note;if(!value&&document.activeElement===document.body)$('next').focus();}
const installWanted=()=>Boolean(info?.install)&&$('install-app').checked;
$('install-app').onchange=()=>{$('install-desktop').disabled=!$('install-app').checked;if(current===0)show(0);};
async function installApp(){
  setBusy(true,t('setup.dontClose'));$('install-progress').hidden=false;$('install-status').className='';$('install-status').textContent=t('setup.installing',{pct:0});
  try{await host.command('install-app',{desktop:$('install-desktop').checked});$('install-bar').value=100;$('install-status').textContent=t('setup.installRestart');return true;}
  catch(e){setBusy(false);$('install-status').className='bad';$('install-status').textContent=t('setup.installFail')+e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');return false;}
}
const selectedKey=()=>document.querySelector('input[name=key]:checked')?.value;

let formFilled=false;
async function loadInfo(){
  info=await host.command('setup-info');
  // Fill the form once: a later reload (language change, engine wait) must keep what the user picked.
  if(formFilled)return info;formFilled=true;
  const radio=document.querySelector(`input[name=key][value="${info.scanKey||'shift'}"]`);if(radio)radio.checked=true;
  $('anki-deck').value=info.ankiDeck||'Yomitan';$('anki-meaning').checked=info.ankiAutoMeaning;$('autostart').checked=true;
  return info;
}
async function waitForEngine(){
  while(!info.engineReady){$('dict-total').textContent=t('setup.dictWait');await new Promise(r=>setTimeout(r,700));await loadInfo();}
}
function renderDictionaries(){
  if(!info)return;
  const unticked=new Set([...document.querySelectorAll('#dict-list input:not(:checked):not(:disabled)')].map(b=>b.value));
  $('dict-list').replaceChildren(...info.dictionaries.map(d=>{
    const li=document.createElement('li');const label=document.createElement('label');
    const box=document.createElement('input');box.type='checkbox';box.value=d.id;box.checked=!d.installed&&!unticked.has(d.id);box.disabled=d.installed;box.dataset.id=d.id;
    const text=document.createElement('span');const nameEl=document.createElement('span');nameEl.id='dict-name-'+d.id;nameEl.textContent=d.title;const small=document.createElement('small');small.id='dict-about-'+d.id;small.textContent=d.about;text.append(nameEl,small);
    const tag=document.createElement('span');tag.className='tag';tag.id='tag-'+d.id;tag.textContent=d.installed?t('setup.dictHave'):d.size;tag.title=d.kind;if(d.installed)tag.classList.add('ok');
    box.setAttribute('aria-labelledby',nameEl.id);box.setAttribute('aria-describedby',small.id+' '+tag.id);label.append(box,text,tag);li.append(label);return li;
  }));
  const pending=info.dictionaries.filter(d=>!d.installed).length;
  $('dict-total').textContent=t(pending?'setup.dictPick':'setup.dictAll');
}
async function installDictionaries(){
  await waitForEngine();
  const ids=[...document.querySelectorAll('#dict-list input:checked:not(:disabled)')].map(b=>b.value);
  if(!ids.length)return true;
  $('dict-total').textContent='';setBusy(true,t('setup.dontClose'));$('dict-progress').hidden=false;$('dict-bar').max=ids.length*100;$('dict-bar').value=0;
  try{
    const results=await host.command('install-dictionaries',{ids});
    for(const r of results){const tag=$('tag-'+r.id);if(tag){tag.textContent=t(r.ok?'setup.dictOk':'setup.dictFail');tag.className='tag '+(r.ok?'ok':'err');tag.title=r.message||'';}}
    await loadInfo();
    const failed=results.filter(r=>!r.ok);$('dict-bar').value=ids.length*100;
    if(failed.length){$('dict-status').textContent=t('setup.dictSomeFailed',{n:failed.length});$('dict-status').className='bad';return false;}
    $('dict-status').textContent=t('setup.dictDone');$('dict-status').className='good';return true;
  }catch(e){$('dict-status').textContent=e.message;$('dict-status').className='bad';return false;}
  finally{setBusy(false);}
}
// Until Anki answers, Skip is the main action on the Anki step; Prepare cards only leads somewhere once it does.
function ankiButtons(){const ready=current!==3||ankiConnected;$('next').classList.toggle('secondary',!ready);$('skip').classList.toggle('secondary',ready);}
async function checkAnki(){
  $('anki-check-result').textContent=t('setup.checking');$('anki-check-result').className='';
  // A rejected call (bad address, IPC error) is a failed check too, never a stuck "Checking…".
  const r=await host.command('anki-test',{server:info?.ankiServer}).catch(()=>({ok:false}));
  ankiConnected=r.ok!==false;ankiButtons();
  $('anki-check-result').textContent=t(ankiConnected?'setup.ankiOk':'setup.ankiNo');
  $('anki-check-result').className=ankiConnected?'good':'bad';return ankiConnected;
}
async function prepareAnki(){
  setBusy(true);$('anki-result').textContent=t('setup.preparing');$('anki-result').className='hint';
  try{
    if(!ankiConnected&&!(await checkAnki())){$('anki-result').textContent=t('setup.ankiFirst');$('anki-result').className='hint bad';return false;}
    const r=await host.command('anki-prepare',{server:info?.ankiServer,deck:$('anki-deck').value,setup:true,autoMeaning:$('anki-meaning').checked});
    if(r?.ok===false)throw new Error(r.message);
    $('anki-result').textContent=t('setup.deckReady',{deck:r.deck});$('anki-result').className='hint good';return true;
  }catch(e){$('anki-result').textContent=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');$('anki-result').className='hint bad';return false;}
  finally{setBusy(false);}
}

$('next').onclick=async()=>{
  if(busy)return;
  // The installed copy restarts on its own and the setup goes on there.
  if(current===0&&installWanted()){await installApp();return;}
  if(current===1&&selectedKey()){setBusy(true);try{await host.command('set-key',{key:selectedKey()});}finally{setBusy(false);}}
  if(current===2&&!(await installDictionaries()))return;
  if(current===3&&!(await prepareAnki()))return;
  if(current===4){setBusy(true);await host.command('finish-setup',{startAtLogin:$('autostart').checked});return;}
  show(current+1);
};
$('back').onclick=()=>{if(!busy&&current>0)show(current-1);};
$('skip').onclick=()=>{if(!busy)show(4);};
$('anki-check').onclick=()=>checkAnki();
$('copy-code').onclick=async()=>{try{await navigator.clipboard.writeText('2055492159');$('copy-code').textContent=t('setup.copied');}catch{$('copy-code').textContent=t('setup.copyFail');}};
document.querySelectorAll('[data-link]').forEach(b=>{b.onclick=()=>host.command('open-link',{id:b.dataset.link});});
// Leave the wizard at any step (not while installing): the main window opens.
if(!isMac)$('close-setup').hidden=true;
// macOS: open a sample text in TextEdit to try the key before finishing (needs Accessibility).
$('try-sample').hidden=!isMac;$('try-sample').onclick=()=>host.command('open-sample').catch(()=>{});
$('close-setup').onclick=()=>{if(!busy)host.command('finish-setup',{}).catch(()=>{});};
// macOS: copy Yomitan's dictionaries and settings from a browser profile (re-checked when the window gets focus,
// e.g. after quitting the browser).
let browserList=[],browserStatus;
const renderBrowserImport=()=>BrowserImport.render($('browser-import'),{list:browserList,status:browserStatus,from:'wizard'},t,host,loadBrowserList);
async function loadBrowserList(){browserList=await host.command('browser-import-list').catch(()=>[]);renderBrowserImport();}
loadBrowserList();addEventListener('focus',loadBrowserList);
// macOS: until Accessibility is on, the welcome text asks for it and the last step shows the Allow row again.
let perms;
function renderPerms(p){
  perms=p;MacPermissions.render($('mac-perms'),p,t,host);
  const missing=Boolean(p&&!p.accessibility);
  $('try-sample').disabled=missing;$('done-perm-note').hidden=!missing;$('done-heading').textContent=t(missing?'setup.doneHPerm':'setup.doneH');MacPermissions.render($('done-perms'),missing?p:undefined,t,host);
  const welcome=document.querySelector('[data-i18n-html^="setup.welcomeP2"]');if(welcome)welcome.innerHTML=t(missing?'setup.welcomeP2.mac':'setup.welcomeP2');
}
host.command('status').then(s=>renderPerms(s.permissions)).catch(()=>{});
host.onStatus(s=>{renderPerms(s.permissions);if(s.browserImport!==browserStatus){browserStatus=s.browserImport;renderBrowserImport();}if(s.installProgress!==undefined&&busy&&current===0){$('install-bar').value=s.installProgress;$('install-status').textContent=t('setup.installing',{pct:s.installProgress});}const p=s.setupProgress;if(p&&current===2){const part=p.part||0;$('dict-bar').value=Math.round((p.index+part)*100);const text=t(part<0.15?'setup.dictDownloading':'setup.dictProgress',{title:p.title,i:p.index+1,n:p.total});$('dict-status').className='';if($('dict-status').textContent!==text)$('dict-status').textContent=text;}});
setLanguage('en');
loadInfo().then(i=>{setLanguage(i.language);show(0);}).catch(()=>show(0));
