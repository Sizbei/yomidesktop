'use strict';
const $=id=>document.getElementById(id);const host=window.desktopHost;
const steps=[...document.querySelectorAll('.step')];const pills=[...document.querySelectorAll('.steps li')];
let current=0,info=null,busy=false,ankiConnected=false;
// visit: bumped by every navigating show(); a wait that sees another visit stops (Back or Close cancels a pending Next).
// nextPending: one Next/Install at a time. infoFailShown: the "not responding" note is up, so a second Next moves on.
let visit=0,nextPending=false,infoFailShown=false,engineError=false,step2Since=0;
const INFO_TIMEOUT=4000,INFO_RETRIES=10,RETRY_MS=1000,ENGINE_POLL=700,ENGINE_GIVE_UP=20000,WAIT_TICK=100;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const note=text=>{$('nav-note').textContent=text;};
const isMac=/Macintosh/.test(navigator.userAgent);
const keyLabel={shift:'Shift',ctrl:isMac?'Control':'Ctrl',alt:isMac?'Option':'Alt'};
// macOS names the keys Control and Option.
for(const input of document.querySelectorAll('input[name="key"]')){const kbd=input.parentElement.querySelector('kbd');if(kbd&&keyLabel[input.value])kbd.textContent=keyLabel[input.value];if(isMac&&input.value==='ctrl'){const note=input.parentElement.querySelector('span');if(note){note.dataset.i18n='setup.ctrlMacNote';}}}
let t=I18N.translator('en'),language='en';
function setLanguage(next){
  language=I18N.strings[next]?next:'en';t=I18N.translator(language);document.documentElement.lang=language;document.title=t('setup.title');
  I18N.apply(document,t);if(perms)renderPerms(perms);if(isMac)document.querySelector('[data-i18n="setup.autostart"]').textContent=t('setup.autostart.mac');$('language').value=language;$('language').setAttribute('aria-label',t('language'));show(current,false);renderBrowserImport();
}
$('language').replaceChildren(...Object.entries(I18N.languages).map(([code,name])=>new Option(name,code)));
$('language').onchange=async()=>{const next=$('language').value;await host.command('set-language',{language:next}).catch(()=>{});await refreshInfo();setLanguage(next);};

function show(index,navigate=true){
  if(navigate){visit++;nextPending=false;infoFailShown=false;if(index===2)step2Since=Date.now();}
  current=index;steps.forEach((s,i)=>{s.hidden=i!==index;});
  pills.forEach((p,i)=>{p.classList.toggle('current',i===index-1);p.classList.toggle('done',i<index-1);if(i===index-1)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');});
  $('back').hidden=index===0;$('skip').hidden=index!==3;ankiButtons();
  $('next').textContent=t(index===2||(index===0&&installWanted())?'setup.install':index===3?'setup.prepare':index===4?'setup.finish':'setup.next');
  if(index===0){$('install-box').hidden=!info?.install;$('installed-note').hidden=!info?.justInstalled;}
  if(!busy&&!nextPending)note(infoFailShown?t('setup.infoFail'):'');
  if(index===2&&!busy){renderDictionaries();if(navigate)watchEngine();}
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
// The user's own edits win over the saved values that arrive later.
const touched={deck:false,meaning:false};
$('anki-deck').addEventListener('input',()=>{touched.deck=true;});$('anki-meaning').addEventListener('input',()=>{touched.meaning=true;});
// Fill the form once, from whichever setup-info answers first; never over what the user already chose. Start at login stays as the page has it.
function fillForm(next){
  if(formFilled)return;formFilled=true;
  if(!selectedKey()){const radio=document.querySelector(`input[name=key][value="${next.scanKey||'shift'}"]`);if(radio)radio.checked=true;}
  if(!touched.deck)$('anki-deck').value=next.ankiDeck||'Yomitan';
  if(!touched.meaning)$('anki-meaning').checked=Boolean(next.ankiAutoMeaning);
}
// The one setup-info loader: callers share the call in flight; each call gives up after 4 s (the bridge has no timeout),
// and only the latest call may set info. Resolves to the new info, or null.
let infoCall=0,infoPending=null;
function refreshInfo(){
  if(infoPending)return infoPending;
  const my=++infoCall;let timer;
  const late=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('setup-info timed out')),INFO_TIMEOUT);});
  infoPending=Promise.race([host.command('setup-info'),late]).then(next=>{
    if(my!==infoCall)return null;
    info=next;fillForm(next);
    // On step 2 the note is about the engine, so only a ready engine takes it back.
    if(infoFailShown&&(current!==2||next.engineReady)){infoFailShown=false;if(!busy&&!nextPending)note('');}
    return next;
  },()=>null).finally(()=>{clearTimeout(timer);if(my===infoCall)infoPending=null;});
  return infoPending;
}
const loadInfo=refreshInfo;
// First load: retry a host that isn't answering yet. A late answer only sets the language; it never changes the step.
async function start(){
  for(let tries=0;tries<=INFO_RETRIES&&!info;tries++){
    if(tries)await sleep(RETRY_MS);
    if(info)return;
    const next=await refreshInfo();
    if(next){setLanguage(next.language);return;}
  }
}
// Step 2: each visit asks again (a dictionary may have been copied from a browser meanwhile), then polls while the
// engine starts. Leaving the step ends the poll.
async function watchEngine(){
  const my=visit;let shown=false;
  for(;;){
    await refreshInfo();
    if(my!==visit)return;
    // Re-render for this visit's first answer and once the engine is ready (keeps focus and unticked boxes).
    if(info&&(!shown||info.engineReady)&&!busy){renderDictionaries();shown=true;}
    if(info?.engineReady)return;
    await sleep(ENGINE_POLL);
    if(my!==visit)return;
  }
}
// The UI battery shortens the give-up with window.__setupGiveUpMs; the app never sets it.
const engineStuck=(from=step2Since)=>engineError||Date.now()-Math.max(step2Since,from)>=(window.__setupGiveUpMs||ENGINE_GIVE_UP);
function renderDictionaries(){
  // Until the engine answers, nothing is locked and the line says it is starting.
  $('dict-total').textContent=t('setup.dictWait');
  if(!info)return;
  const unticked=new Set([...document.querySelectorAll('#dict-list input:not(:checked):not(:disabled)')].map(b=>b.value));
  const focused=document.activeElement?.closest?.('#dict-list')?document.activeElement.value:null;
  $('dict-list').replaceChildren(...info.dictionaries.map(entry=>{
    const d={...entry,installed:info.engineReady&&entry.installed};
    const li=document.createElement('li');const label=document.createElement('label');
    const box=document.createElement('input');box.type='checkbox';box.value=d.id;box.checked=!d.installed&&!unticked.has(d.id);box.disabled=d.installed;box.dataset.id=d.id;
    const text=document.createElement('span');const nameEl=document.createElement('span');nameEl.id='dict-name-'+d.id;nameEl.textContent=d.title;const small=document.createElement('small');small.id='dict-about-'+d.id;small.textContent=d.about;text.append(nameEl,small);
    const tag=document.createElement('span');tag.className='tag';tag.id='tag-'+d.id;tag.textContent=d.installed?t('setup.dictHave'):d.size;tag.title=d.kind;if(d.installed)tag.classList.add('ok');
    box.setAttribute('aria-labelledby',nameEl.id);box.setAttribute('aria-describedby',small.id+' '+tag.id);label.append(box,text,tag);li.append(label);return li;
  }));
  if(focused)document.querySelector(`#dict-list input[value="${focused}"]`)?.focus();
  if(!info.engineReady)return;
  const pending=info.dictionaries.filter(d=>!d.installed).length;
  $('dict-total').textContent=t(pending?'setup.dictPick':'setup.dictAll');
}
const tickedDictionaries=()=>[...document.querySelectorAll('#dict-list input:checked:not(:disabled)')].map(b=>b.value);
// Resolves true to go on to the next step. Never traps: nothing ticked goes on at once, and after the note
// (startup error or ~20 s without the engine) a second Next goes on without installing.
async function installDictionaries(my){
  // Without setup info the list is empty or stale: wait for it and show it before installing anything.
  const hadInfo=Boolean(info);
  if(hadInfo&&!tickedDictionaries().length)return true;
  if(!info?.engineReady){
    if(infoFailShown)return true;
    const pressed=Date.now();
    while(!info?.engineReady){
      if(my!==visit)return false;
      if(engineStuck(pressed)){infoFailShown=true;note(t('setup.infoFail'));return false;}
      await sleep(WAIT_TICK);
    }
    if(my!==visit)return false;
    if(!hadInfo){renderDictionaries();return false;}
  }
  const ids=tickedDictionaries();
  if(!ids.length)return true;
  $('dict-total').textContent='';setBusy(true,t('setup.dontClose'));$('dict-progress').hidden=false;$('dict-bar').max=ids.length*100;$('dict-bar').value=0;
  try{
    const results=await host.command('install-dictionaries',{ids});
    for(const r of results){const tag=$('tag-'+r.id);if(tag){tag.textContent=t(r.ok?'setup.dictOk':'setup.dictFail');tag.className='tag '+(r.ok?'ok':'err');tag.title=r.message||'';}}
    await refreshInfo();
    const failed=results.filter(r=>!r.ok);$('dict-bar').value=ids.length*100;
    if(failed.length){$('dict-status').textContent=t('setup.dictSomeFailed',{n:failed.length});$('dict-status').className='bad';return false;}
    $('dict-status').textContent=t('setup.dictDone');$('dict-status').className='good';return true;
  }catch(e){$('dict-status').textContent=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'');$('dict-status').className='bad';return false;}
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

// Step 0 without setup info: wait for it once; if it doesn't come, say so and let a second Next move on.
async function needInfo(my){
  if(info||infoFailShown)return true;
  note(t('setup.preparing'));
  await refreshInfo();
  if(my!==visit)return false;
  if(!info){infoFailShown=true;note(t('setup.infoFail'));return false;}
  note('');
  // Windows: the answer offers to install the app, so show that offer first.
  if(info.install){show(0);return false;}
  return true;
}
async function next(my){
  if(current===0&&!(await needInfo(my)))return;
  // The installed copy restarts on its own and the setup goes on there.
  if(current===0&&installWanted()){await installApp();return;}
  if(current===1&&selectedKey()){setBusy(true);try{await host.command('set-key',{key:selectedKey()});}finally{setBusy(false);}}
  if(current===2&&!(await installDictionaries(my)))return;
  if(current===3&&!(await prepareAnki()))return;
  if(current===4){setBusy(true);await host.command('finish-setup',{startAtLogin:$('autostart').checked});return;}
  if(my===visit)show(current+1);
}
$('next').onclick=async()=>{
  if(busy||nextPending)return;
  const my=visit;nextPending=true;
  try{await next(my);}finally{if(my===visit)nextPending=false;}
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
$('close-setup').onclick=()=>{if(busy)return;visit++;nextPending=false;host.command('finish-setup',{}).catch(()=>{});};
// macOS: copy Yomitan's dictionaries and settings from a browser profile (re-checked when the window gets focus,
// e.g. after quitting the browser).
let browserList=[],browserStatus;
const renderBrowserImport=()=>BrowserImport.render($('browser-import'),{list:browserList,status:browserStatus,from:'wizard'},t,host,loadBrowserList);
async function loadBrowserList(){browserList=await host.command('browser-import-list').catch(()=>[]);renderBrowserImport();}
loadBrowserList();addEventListener('focus',loadBrowserList);
// macOS: until Accessibility is on, the welcome text asks for it and the last step shows the Allow row again.
let perms;
// Focus a line that is not a control (the screen reader reads it); no ring, as for the step headings.
const focusQuietly=e=>{if(!e)return;e.tabIndex=-1;e.focus();};
function renderPerms(p){
  perms=p;MacPermissions.render($('mac-perms'),p,t,host,()=>focusQuietly($('mac-perms').querySelector('p.hint')));
  const missing=Boolean(p&&!p.accessibility);
  $('try-sample').disabled=missing;$('done-perm-note').hidden=!missing;$('done-heading').textContent=t(missing?'setup.doneHPerm':'setup.doneH');MacPermissions.render($('done-perms'),missing?p:undefined,t,host,()=>focusQuietly($('done-heading')));
  const welcome=document.querySelector('[data-i18n-html^="setup.welcomeP2"]');if(welcome)welcome.innerHTML=t(missing?'setup.welcomeP2.mac':'setup.welcomeP2');
}
host.command('status').then(s=>renderPerms(s.permissions)).catch(()=>{});
host.onStatus(s=>{engineError=Boolean(s.error);renderPerms(s.permissions);if(s.browserImport!==browserStatus){browserStatus=s.browserImport;renderBrowserImport();}if(s.installProgress!==undefined&&busy&&current===0){$('install-bar').value=s.installProgress;$('install-status').textContent=t('setup.installing',{pct:s.installProgress});}const p=s.setupProgress;if(p&&current===2){const part=p.part||0;$('dict-bar').value=Math.round((p.index+part)*100);const text=t(part<0.15?'setup.dictDownloading':'setup.dictProgress',{title:p.title,i:p.index+1,n:p.total});$('dict-status').className='';if($('dict-status').textContent!==text)$('dict-status').textContent=text;}});
setLanguage('en');
show(0);start();
