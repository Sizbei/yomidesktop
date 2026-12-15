// UX test battery: 134 cases (ids 1-2 and 22-154; 3-21 retired) run against the real ui/ pages with the stateful fake host (stub.js).
// window.__runUX(ids?,{layout}) runs this page's cases and returns [{id,name,pass,detail,ctx}]; every case starts from
// the same host state (snapshot/restore). window.__runLayout() runs the layout check for this window size.
// window.__sweep(contexts?) loads each {page,query,w,h} in a w x h iframe and runs everything there.
(function(){
const $=id=>document.getElementById(id);
const page=location.pathname.endsWith('setup.html')?'setup':'home';
const q=new URLSearchParams(location.search);const state=q.get('state')||'ready';const lang=q.get('lang')||'en';
const stub=window.__stub;
// fail=... and engine=slow change what the host answers: cases that need them say so, flows that assume success skip them.
const flags=stub?new Set([...stub.fail,...(stub.slowEngine?['slow']:[])]):new Set();
const T=(k,v)=>I18N.translator(lang)(k,v);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cmds=()=>window.__commands;const last=n=>[...cmds()].reverse().find(c=>c[0]===n);
const visible=e=>{if(!e)return false;const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&!e.closest('[hidden]');};
const controls=()=>[...document.querySelectorAll('button,input,select,summary,a[href]')].filter(visible);
const texts=()=>[...document.querySelectorAll('body *')].filter(e=>visible(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>[e,[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()]);
// Text the user reads, including what is typed in fields and the chosen option of a select.
const fieldTexts=()=>[...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea')].filter(visible).map(e=>[e,e.tagName==='SELECT'?(e.selectedOptions[0]?.textContent||''):e.value]).filter(([,t])=>t.trim());
// Colours: parse, alpha-blend, WCAG luminance. The window's own background (main.cjs windowOptions) is the base.
const BASE=[29,32,39];
const rgba=c=>{const m=(c||'').match(/[\d.]+/g)?.map(Number)||[0,0,0,0];return [m[0]||0,m[1]||0,m[2]||0,m.length>3?m[3]:1];};
const blend=(top,a,base)=>[0,1,2].map(i=>top[i]*a+base[i]*(1-a));
const lum=c=>{const [r,g,b]=c.slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
const ratio=(a,b)=>{const L1=lum(a),L2=lum(b);return (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05)};
const opacityFrom=e=>{let o=1;for(let n=e;n;n=n.parentElement)o*=+getComputedStyle(n).opacity;return o;};
// Background behind e: every ancestor's background colour composited from the root down, each faded by its opacity chain.
function bgOf(e){const chain=[];for(let n=e;n;n=n.parentElement)chain.push(n);let c=BASE;for(const n of chain.reverse()){const b=rgba(getComputedStyle(n).backgroundColor);if(b[3]>0)c=blend(b,b[3]*opacityFrom(n),c);}return c;}
const fgOf=e=>{const f=rgba(getComputedStyle(e).color);return blend(f,f[3]*opacityFrom(e),bgOf(e));};
const contrast=e=>ratio(fgOf(e),bgOf(e));
const name=e=>(e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(' ').map(id=>$(id)?.textContent||'').join(' ')||(e.labels?.[0]?.textContent)||e.textContent||e.title||'').trim();
const ctx=()=>({w:innerWidth,h:innerHeight,state,lang,page,fail:[...(stub?.fail||[])].join(','),engine:stub?.slowEngine?'slow':''});
const noOverflow=()=>{const w=innerWidth;const bad=[...document.querySelectorAll('body *')].filter(e=>visible(e)&&e.getBoundingClientRect().right>w+1&&!e.closest('#loading.done')).map(e=>e.tagName+'#'+e.id+'.'+e.className);return document.documentElement.scrollWidth<=w&&!bad.length||'overflow: '+bad.slice(0,4).join(', ');};
// A headless page has no window focus, so :focus-visible never matches: check the stylesheet instead. The rule must
// draw a 2px+ outline on this element (for a switch: on the <i> right after the hidden input) whose colour has 3:1
// contrast against what is behind the ring (the parent's background when the ring sits outside, offset >= 0).
const ringRules=()=>[...document.styleSheets].flatMap(s=>[...s.cssRules]).flatMap(r=>r.selectorText?[r]:[...(r.cssRules||[])]).filter(r=>r.selectorText?.includes(':focus-visible')&&r.style.outlineStyle!=='none'&&parseFloat(r.style.outlineWidth||r.style.outline)>=2);
function ringColour(rule,e){const p=document.createElement('span');p.style.color=getComputedStyle(e).color;if(rule.style.outline)p.style.outline=rule.style.outline;else{p.style.outlineStyle=rule.style.outlineStyle||'solid';p.style.outlineColor=rule.style.outlineColor||'currentcolor';}document.body.append(p);const c=getComputedStyle(p).outlineColor;p.remove();return c;}
function focusRing(e){
  if(!e)return 'element missing';
  const isSwitch=e.matches('.switch input');const target=isSwitch?e.nextElementSibling:e;
  if(isSwitch&&target?.tagName!=='I')return 'switch '+(e.id||'')+' has no <i> after its input';
  const rule=ringRules().find(r=>r.selectorText.split(',').some(sel=>{sel=sel.trim();const sib=/:focus-visible\s*\+\s*i$/.test(sel);if(isSwitch!==sib)return false;return e.matches(sel.replace(/\s*\+\s*i$/,'').replace(/:focus-visible/g,''));}));
  if(!rule)return 'no :focus-visible'+(isSwitch?'+i':'')+' rule for '+(e.id||e.tagName);
  const c=rgba(ringColour(rule,e));const behind=parseFloat(rule.style.outlineOffset||'0')>=0?target.parentElement:target;const bg=bgOf(behind);const r=ratio(blend(c,c[3],bg),bg);
  return r>=3||'ring contrast '+r.toFixed(2)+' for '+(e.id||e.tagName);
}
const click=e=>{e.click();return wait(60);};
const key=(k,code)=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:k,keyCode:code||0,bubbles:true,cancelable:true}));return wait(60);};
const show=i=>{window.show(i);return wait(60);};
const stepNow=()=>[...document.querySelectorAll('.step')].findIndex(s=>!s.hidden);
const sizes=()=>new Set(texts().map(([e])=>getComputedStyle(e).fontSize));
const emit=update=>{Object.assign(window.__status,update);window.__emit();return wait(60);};
// Fix round 8: language flip, command-log slices (the log is never cleared: always count from a baseline), live host failures.
const other=lang==='it'?'en':'it';
const flipLang=async l=>{const s=$('language');s.value=l;s.dispatchEvent(new Event('change'));await wait(250);};
const since=(from,n)=>cmds().slice(from).filter(c=>c[0]===n);
const failing=async(kind,run)=>{stub.fail.add(kind);try{return await run();}finally{stub.fail.delete(kind);}};

const C=[];const add=(id,group,where,nameText,run,needs)=>C.push({id,group,where,name:nameText,run,needs});
// Layout: one check per page; run it in many contexts with __sweep (each result's detail records the window size and state).
add(1,'layout','home','no horizontal overflow or clipping',noOverflow);
add(2,'layout','setup','no horizontal overflow or clipping, all steps',async()=>{for(let s=0;s<5;s++){await show(s);const r=noOverflow();if(r!==true)return 'step '+s+' '+r;}await show(0);return true;});
// Keyboard
add(22,'keyboard','home','no control is removed from the tab order',()=>{const bad=controls().filter(e=>e.tabIndex<0&&!e.matches('.switch input'));return !bad.length||bad.map(e=>e.id||e.tagName).join(',');});
add(23,'keyboard','home','focus ring on primary and secondary buttons',()=>focusRing($('settings')));
add(24,'keyboard','home','focus ring on the keycap',()=>focusRing($('key-label')));
add(25,'keyboard','home','focus ring on the header switch',()=>focusRing($('toggle')));
add(26,'keyboard','home','focus ring on a disclosure summary',()=>focusRing(document.querySelector('summary')));
add(27,'keyboard','home','focus ring on the language select',()=>focusRing($('language')));
add(28,'keyboard','home','focus ring on the autostart checkbox',()=>focusRing($('autostart')));
add(29,'keyboard','home','keycap says whether its menu is open (aria-expanded)',async()=>{const k=$('key-label');const a=k.getAttribute('aria-expanded');await click(k);const b=k.getAttribute('aria-expanded');await click(k);return a==='false'&&b==='true'||'aria-expanded '+a+' -> '+b;});
add(30,'keyboard','home','Esc closes the open key menu',async()=>{await click($('key-label'));await key('Escape',27);const r=$('key-menu').hidden;if(!r)await click($('key-label'));return r||'menu still open';});
add(31,'keyboard','home','Esc cancels key capture without changing the key',async()=>{await click($('key-label'));await click($('custom-key'));const n=cmds().length;await key('Escape',27);return $('key-capture').hidden&&cmds().length===n||'capture not cancelled cleanly';});
add(32,'keyboard','home','after choosing a key, focus returns to the keycap',async()=>{await click($('key-label'));await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);return document.activeElement===$('key-label')||'focus on '+(document.activeElement?.id||document.activeElement?.tagName);});
add(33,'keyboard','setup','moving to a step puts focus inside it',async()=>{await show(1);const ok=steps().contains?.(document.activeElement)||document.querySelector('.step:not([hidden])').contains(document.activeElement);await show(0);return ok||'focus on '+document.activeElement?.tagName;});
const steps=()=>document.querySelector('.step:not([hidden])');
// Accessibility
add(34,'a11y','home','html lang matches the language',()=>document.documentElement.lang===lang||document.documentElement.lang);
add(35,'a11y','home','every input and select has a name',()=>{const bad=[...document.querySelectorAll('input,select')].filter(e=>!name(e));return !bad.length||bad.map(e=>e.id||e.type).join(',');});
add(36,'a11y','home','every button has a name',()=>{const bad=[...document.querySelectorAll('button')].filter(e=>!name(e));return !bad.length||bad.map(e=>e.id||e.className).join(',');});
add(37,'a11y','home','images are decorative (alt="") or described',()=>[...document.images].every(i=>i.hasAttribute('alt')));
add(38,'a11y','home','switches have role=switch and a name that is not just their state',()=>{const bad=[...document.querySelectorAll('[role=switch]')].filter(e=>{const n=name(e);return !n||[T('on'),T('paused')].includes(n);});return !bad.length||bad.map(e=>e.id+':"'+name(e)+'"').join(',');});
add(39,'a11y','home','status lines are live regions',()=>['status','ocr-state','anki-result'].every(id=>$(id).getAttribute('role')==='status'));
add(40,'a11y','home','headings do not skip levels',()=>{const h=[...document.querySelectorAll('h1,h2,h3,h4')].map(e=>+e.tagName[1]);return h.every((l,i)=>i===0||l<=h[i-1]+1)||h.join('');});
add(41,'a11y','home','exactly one h1',()=>document.querySelectorAll('h1').length===1);
add(42,'a11y','home','status is never shown by colour alone',()=>[...document.querySelectorAll('.perm-ok,.good,.bad')].filter(visible).every(e=>e.textContent.trim()));
add(43,'a11y','any','all visible text and field values have 4.5:1 contrast (translucent layers blended)',()=>{const bad=texts().concat(fieldTexts()).filter(([e])=>!e.closest('#key-label')&&opacityFrom(e)>0&&contrast(e)<4.5).map(([e,t])=>t.slice(0,20)+' '+contrast(e).toFixed(2));return !bad.length||bad.join(' | ');});
add(44,'a11y','home','reduced motion is honoured',()=>[...document.styleSheets].some(s=>[...s.cssRules].some(r=>r.conditionText?.includes('prefers-reduced-motion'))));
add(45,'a11y','setup','key choices are a radio group with a name',()=>{const g=document.querySelector('[role=radiogroup]');return !!g&&!!(g.getAttribute('aria-label')||g.getAttribute('aria-labelledby'))||'radiogroup has no name';});
add(46,'a11y','setup','every input and select has a name',()=>{const bad=[...document.querySelectorAll('input,select')].filter(e=>!name(e));return !bad.length||bad.map(e=>e.id||e.name||e.type).join(',');});
// Home flows
add(47,'flow','home','turning the switch off from on sends enabled:false and shows Paused',async()=>{await emit({enabled:true});const t=$('toggle');if(!t.checked||$('toggle-label').textContent!==T('on'))return 'did not start on';t.click();await wait(80);const c=last('toggle')?.[1];return c?.enabled===false&&$('toggle-label').textContent===T('paused')&&document.body.classList.contains('paused')&&!t.checked||'sent '+JSON.stringify(c)+', label '+$('toggle-label').textContent;});
add(48,'flow','home','turning the switch on from off sends enabled:true and shows On',async()=>{await emit({enabled:false});const t=$('toggle');if(t.checked||$('toggle-label').textContent!==T('paused'))return 'did not start paused';t.click();await wait(80);const c=last('toggle')?.[1];return c?.enabled===true&&$('toggle-label').textContent===T('on')&&!document.body.classList.contains('paused')&&t.checked||'sent '+JSON.stringify(c)+', label '+$('toggle-label').textContent;});
add(49,'flow','home','the key menu offers Shift, Control, Option and Other',async()=>{await click($('key-label'));const n=document.querySelectorAll('#key-menu button').length;await click($('key-label'));return n===4||n;});
add(50,'flow','home','choosing a key updates the keycap and closes the menu',async()=>{await click($('key-label'));await click(document.querySelector('#key-menu [data-key=alt]'));await wait(80);const ok=last('set-key')[1].key==='alt'&&$('key-menu').hidden&&$('key-label').textContent!=='Shift';await click($('key-label'));await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);return ok||'key not applied';});
add(51,'flow','home','Other shows the capture hint',async()=>{await click($('key-label'));await click($('custom-key'));const ok=!$('key-capture').hidden;await key('Escape',27);return ok;});
add(52,'flow','home','a captured key (F2) is saved with its label',async()=>{await click($('key-label'));await click($('custom-key'));await key('F2',113);await wait(80);const c=last('set-key')[1];return c.key==='custom'&&c.label==='F2'||JSON.stringify(c);});
add(53,'flow','home','a mouse side button can be captured',async()=>{await click($('key-label'));await click($('custom-key'));window.dispatchEvent(new MouseEvent('mousedown',{button:3,bubbles:true,cancelable:true}));await wait(80);const c=last('set-key')[1];return c.code===5||JSON.stringify(c);});
add(54,'flow','home','OCR switch sends its state',async()=>{const t=$('ocr-toggle');t.checked=false;t.dispatchEvent(new Event('change'));await wait(40);const ok=last('ocr-toggle')?.[1].enabled===false;t.checked=true;t.dispatchEvent(new Event('change'));return ok;});
add(55,'flow','home','OCR status is quiet when ready and speaks when off',async()=>{const a=$('ocr-state').hidden;window.__status.ocr=T('ocr.off');window.__emit();await wait(40);const b=!$('ocr-state').hidden&&$('ocr-state').textContent===T('ocr.off');window.__status.ocr=T('ocr.ready');window.__emit();await wait(40);return a&&b||'hidden '+a+' shown '+b;});
add(56,'flow','home','Anki test shows Connecting and then the answer',async()=>{$('anki-details').open=true;const p=$('anki-test');p.click();await wait(20);const mid=$('anki-result').textContent===T('anki.connecting')&&p.disabled;await wait(250);return mid&&$('anki-result').textContent===T('anki.answers')&&!p.disabled||'got '+$('anki-result').textContent;});
add(57,'flow','home','Anki prepare reports ready',async()=>{$('anki-prepare').click();await wait(250);return $('anki-result').textContent===T('anki.ready');});
add(58,'flow','home','All options opens settings',async()=>{await click($('settings'));return last('settings')!==undefined;});
add(59,'flow','home','Guided setup opens the wizard',async()=>{await click($('wizard'));return last('open-setup')!==undefined;});
add(60,'flow','home','the Pera Pera row opens its link',async()=>{await click($('perapera'));return last('open-link')?.[1].id==='perapera';});
add(61,'flow','home','Open at login sends its state',async()=>{const a=$('autostart');a.checked=!a.checked;a.dispatchEvent(new Event('change'));await wait(40);const ok=last('start-at-login')?.[1].enabled===a.checked;a.checked=!a.checked;a.dispatchEvent(new Event('change'));return ok;});
add(62,'flow','home','changing language asks the app and translates the page',async()=>{const other=lang==='it'?'en':'it';const s=$('language');s.value=other;s.dispatchEvent(new Event('change'));await wait(100);const ok=last('set-language')?.[1].language===other&&document.querySelector('[data-i18n=options]').textContent===I18N.strings[other].options;s.value=lang;s.dispatchEvent(new Event('change'));await wait(100);return ok||'not translated';});
add(63,'flow','home','the dictionary list matches the count',async()=>{const n=document.querySelectorAll('#dictionaries li').length;return n===window.__status.dictionaries.length&&(n===0||$('dictionary-count').textContent.includes(String(n)))||n;});
// state-specific home flows (run on their state page)
add(64,'flow','home:broken','a broken dictionary shows what happened and Install again',()=>!$('dict-repair').hidden&&$('dict-repair-text').textContent.includes('JPDB')&&visible($('dict-repair-button')));
add(65,'flow','home:broken','Install again starts the repair and hides the button',async()=>{await click($('dict-repair-button'));return last('repair-dictionaries')&&!visible($('dict-repair-button'))&&$('dict-repair-text').textContent.includes('JPDB')||'repair flow wrong';});
add(66,'flow','home:broken','a failed lookup shows its message (not the error style of a crash) and keeps the panel usable',()=>{const s=$('status');return s.textContent===T('phase.failed',{key:'Shift'})&&visible(s)&&!document.querySelector('main').inert||'status "'+s.textContent+'" class '+s.className;});
add(119,'flow','home:crashed','a startup crash shows the error, drops the loading cover and marks the line as an error',()=>{const s=$('status');return s.textContent===window.__status.phase&&s.classList.contains('error')&&$('loading').classList.contains('done')&&visible(s)||'status "'+s.textContent+'" class '+s.className+' loading '+$('loading').className;});
add(67,'flow','home:perms','a missing permission shows Allow and explains why',()=>{const b=[...document.querySelectorAll('#mac-perms button')];return b.length===1&&$('mac-perms').textContent.includes(T('perm.accessibilityWhy'))||b.length;});
add(68,'flow','home:perms','Allow asks for that permission',async()=>{await click(document.querySelector('#mac-perms button'));return last('request-permission')?.[1].pane==='accessibility';});
add(69,'flow','home:perms','browser import offers the copy as a secondary action',()=>{const b=document.querySelector('#browser-import button');return !!b&&b.classList.contains('secondary');});
add(70,'flow','home:perms','Copy dictionaries starts the import',async()=>{document.querySelector('#browser-import details').open=true;await click(document.querySelector('#browser-import button'));return last('browser-import')?.[1].id==='c';});
add(71,'flow','home:nodicts','no dictionaries says what to do next',()=>$('dict-description').textContent===T('dict.none')&&!$('dictionary-count').textContent);
add(72,'flow','home:loading','loading covers the panel with a progress bar and no spinner',()=>!$('loading').classList.contains('done')&&!$('progress').hidden&&getComputedStyle(document.querySelector('.spinner')).display==='none');
add(73,'flow','home:loading','the panel appears once dictionaries load',async()=>{Object.assign(window.__status,{dictionariesLoaded:true,ready:true,total:0,dictionaries:[{title:'Jitendex'}]});window.__emit();await wait(60);const ok=$('loading').classList.contains('done');Object.assign(window.__status,{dictionariesLoaded:false,ready:false,total:5,dictionaries:[]});window.__emit();await wait(60);return ok;});
add(74,'flow','home:paused','paused shows Paused and a grey icon',()=>$('toggle-label').textContent===T('paused')&&document.body.classList.contains('paused'));
// Setup flows
add(75,'flow','setup','step 0 has Next and no Back',async()=>{await show(0);return !visible($('back'))&&$('next').textContent===T('setup.next');});
add(76,'flow','setup','Next moves to the key step and marks it current',async()=>{await show(0);$('next').click();await wait(100);const ok=stepNow()===1&&document.querySelector('.steps li.current')?.textContent===T('setup.s1');return ok||'step '+stepNow();});
add(77,'flow','setup','Shift is chosen by default',async()=>{await show(1);return document.querySelector('input[name=key]:checked')?.value==='shift';});
add(78,'flow','setup','leaving the key step saves the key',async()=>{await show(1);document.querySelector('input[name=key][value=alt]').checked=true;$('next').click();await wait(150);const ok=last('set-key')?.[1].key==='alt';document.querySelector('input[name=key][value=shift]').checked=true;return ok||'no set-key';});
add(79,'flow','setup','dictionaries list every suggested one with the installed one locked',async()=>{await show(2);const boxes=[...document.querySelectorAll('#dict-list input')];return boxes.length===stub.suggestedCount&&boxes.filter(b=>b.disabled).length===1||boxes.length+' boxes';});
add(80,'flow','setup','installing sends the chosen ids and marks each installed',async()=>{await show(2);$('next').click();await wait(400);const c=last('install-dictionaries');return c?.[1].ids.length===stub.suggestedCount-1&&$('tag-jmnedict').textContent===T('setup.dictOk')||'ids '+c?.[1].ids.length+' tag '+$('tag-jmnedict')?.textContent;});
add(81,'flow','setup','navigation is locked while installing',async()=>{await show(2);$('next').click();await wait(20);const locked=$('next').disabled&&$('back').disabled;await wait(400);return locked;});
add(82,'flow','setup','Skip shows only on the Anki step',async()=>{const v=[];for(let s=0;s<5;s++){await show(s);v.push(visible($('skip')));}await show(0);return v.join()==='false,false,false,true,false'||v.join();});
add(83,'flow','setup','Check connection reports success',async()=>{await show(3);$('anki-check').click();await wait(300);return $('anki-check-result').textContent===T('setup.ankiOk')||$('anki-check-result').textContent;});
add(84,'flow','setup','Copy gives feedback',async()=>{await show(3);$('copy-code').click();await wait(150);return [T('setup.copied'),T('setup.copyFail')].includes($('copy-code').textContent)||$('copy-code').textContent;});
add(85,'flow','setup','the last step shows the chosen key',async()=>{await show(4);return $('final-key').textContent==='Shift'||$('final-key').textContent;});
add(86,'flow','setup','Finish sends the login choice',async()=>{await show(4);$('next').click();await wait(100);const ok=last('finish-setup')?.[1].startAtLogin===true;window.setBusy(false);return ok;});
add(87,'flow','setup','Back from dictionaries returns to the key step',async()=>{await show(2);$('back').click();await wait(80);return stepNow()===1;});
add(88,'flow','setup','switching language keeps the current step',async()=>{await show(3);const s=$('language');s.value='it';s.dispatchEvent(new Event('change'));await wait(200);const ok=stepNow()===3&&$('skip').textContent===I18N.strings.it['setup.skip'];s.value=lang;s.dispatchEvent(new Event('change'));await wait(200);await show(0);return ok||'step '+stepNow();});
add(89,'flow','setup','Close setup is on every step',async()=>{const v=[];for(let s=0;s<5;s++){await show(s);v.push(visible($('close-setup')));}await show(0);return v.every(Boolean)||v.join();});
// Copy
const allText=()=>texts().map(([,t])=>t).concat([...document.querySelectorAll('[title]')].map(e=>e.title));
add(90,'copy','any','no untranslated string keys on screen',()=>{const keys=Object.keys(I18N.strings.en);const bad=allText().filter(t=>keys.includes(t));return !bad.length||bad.join(',');});
add(91,'copy','any','no middle-dot chains on screen',()=>{const bad=allText().filter(t=>t.includes('·'));return !bad.length||bad.join(' | ');});
add(92,'copy','any','no emoji or check glyphs on screen',()=>{const bad=allText().filter(t=>/[\u{1F300}-\u{1FAFF}☀-➿✓✕]/u.test(t));return !bad.length||bad.join(' | ');});
add(93,'copy','any','buttons and headings use sentence case',()=>{const proper=/^(YomiDesktop|Yomitan|Anki|AnkiConnect|OCR|Shift|Control|Option|Ctrl|Alt|Esc|Chrome|Google|Play|Android|Pera|Windows|JMnedict|KANJIDIC|Jitendex|BCCWJ|JPDB|Jiten|API|macOS|Mac|Japanese|Mouse|English|Italiano|Dictionaries|Dizionari|Next|Avanti)$/;const bad=[...document.querySelectorAll('button,h1,h2,h3,summary')].filter(visible).map(e=>e.textContent.trim()).filter(t=>t.split(/\s+/).slice(1).some(w=>/^[A-Z][a-z]/.test(w)&&!proper.test(w.replace(/[^\w]/g,''))));return !bad.length||bad.join(' | ');});
add(94,'copy','any','no trailing period on buttons or headings',()=>{const bad=[...document.querySelectorAll('button,h1,h2,h3,summary')].filter(visible).map(e=>e.textContent.trim()).filter(t=>/[^.]\.$/.test(t));return !bad.length||bad.join(' | ');});
add(95,'copy','any','no exclamation marks',()=>{const bad=allText().filter(t=>t.includes('!'));return !bad.length||bad.join(' | ');});
add(96,'copy','any','no bare Submit, OK, Yes or Confirm buttons',()=>{const bad=[...document.querySelectorAll('button')].map(e=>e.textContent.trim()).filter(t=>/^(submit|ok|yes|confirm|continue)$/i.test(t));return !bad.length||bad.join(',');});
add(97,'copy','home','the Mac build never mentions Windows',()=>!/Windows/.test(document.body.innerText)||'Windows on screen');
// Visual floors
add(98,'visual','any','at most five type sizes',()=>sizes().size<=5||[...sizes()].join(','));
add(99,'visual','any','interface weights stay at 400 to 600',()=>{const w=new Set(texts().map(([e])=>getComputedStyle(e).fontWeight));return [...w].every(x=>+x>=400&&+x<=600)||[...w].join(',');});
add(100,'visual','any','every control has a 24x24 hit area',()=>{const bad=controls().filter(e=>!e.matches('.switch input,[type=checkbox],[type=radio],button.link')).filter(e=>{const r=e.getBoundingClientRect();return r.height<24||r.width<24;}).map(e=>(e.id||e.textContent.trim().slice(0,18))+' '+Math.round(e.getBoundingClientRect().height));return !bad.length||bad.join(' | ');});

// Regression cases from the persona walkthroughs (101-110)
add(101,'persona','home:perms','missing Accessibility says the key does nothing yet',()=>$('status').textContent===T('perm.first')&&$('status').classList.contains('warn'));
add(102,'persona','home:nodicts','an empty dictionary list is not offered',()=>$('dictionaries').closest('details').hidden);
add(103,'persona','setup:perms','the welcome text asks for Accessibility while it is off',async()=>{await show(0);const p=document.querySelector('[data-i18n-html^="setup.welcomeP2"]').innerHTML;return p===T('setup.welcomeP2.mac')||p;});
add(104,'persona','setup:perms','the last step repeats the Allow row while Accessibility is off',async()=>{await show(4);const ok=!$('done-perm-note').hidden&&!!document.querySelector('#done-perms button');await show(0);return ok||'no Allow row on the last step';});
add(105,'persona','setup','Skip leads on the Anki step until Anki answers',async()=>{ankiConnected=false;await show(3);const before=$('skip').classList.contains('secondary')===false&&$('next').classList.contains('secondary');$('anki-check').click();await wait(300);const after=$('next').classList.contains('secondary')===false&&$('skip').classList.contains('secondary');await show(0);return before&&after||'before '+before+' after '+after;});
add(106,'persona','setup','changing language keeps the chosen key and unticked dictionaries',async()=>{await show(1);document.querySelector('input[name=key][value=alt]').checked=true;await show(2);const b=document.querySelector('#dict-list input[value=jpdb]');b.checked=false;const s=$('language');s.value=lang==='it'?'en':'it';s.dispatchEvent(new Event('change'));await wait(250);const ok=document.querySelector('input[name=key]:checked').value==='alt'&&!document.querySelector('#dict-list input[value=jpdb]').checked;s.value=lang;s.dispatchEvent(new Event('change'));await wait(250);document.querySelector('input[name=key][value=shift]').checked=true;document.querySelector('#dict-list input[value=jpdb]').checked=true;await show(0);return ok||'reset by language change';});
add(107,'persona','home','key capture ignores a bare Shift press',async()=>{await click($('key-label'));await click($('custom-key'));const n=cmds().length;await key('Shift',16);const ok=cmds().length===n&&!$('key-capture').hidden;await key('Escape',27);return ok;});
add(108,'persona','home','key capture moves focus to its announced hint',async()=>{await click($('key-label'));await click($('custom-key'));const ok=document.activeElement===$('key-capture')&&$('key-capture').getAttribute('role')==='status';await key('Escape',27);return ok;});
add(109,'persona','home:loading','controls behind the loading screen are out of reach',()=>document.querySelector('main').inert&&document.querySelector('header').inert);
add(110,'persona','setup','a step change focuses its heading and marks the current step',async()=>{await show(2);const ok=document.activeElement===document.querySelector('.step:not([hidden]) h2')&&document.querySelectorAll('.steps li[aria-current=step]').length===1;await show(0);return ok;});

add(111,'persona','home','the key menu marks the key in use',async()=>{await click($('key-label'));await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);await click($('key-label'));const a=document.querySelector('#key-menu [data-key=shift]').getAttribute('aria-pressed');await click(document.querySelector('#key-menu [data-key=alt]'));await wait(80);await click($('key-label'));const b=document.querySelector('#key-menu [data-key=alt]').getAttribute('aria-pressed')==='true'&&document.querySelector('#key-menu [data-key=shift]').getAttribute('aria-pressed')==='false';await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);return a==='true'&&b||'pressed '+a+' '+b;});

// Keycap: dark text on a light gradient, so check the text against every stop (the darkest is the worst case).
add(112,'a11y','home','keycap text has 4.5:1 contrast against every stop of its gradient',()=>{const k=$('key-label');const cs=getComputedStyle(k);const stops=(cs.backgroundImage.match(/rgba?\([^)]+\)/g)||[]).map(rgba);if(!stops.length)return 'no gradient on the keycap: '+cs.backgroundImage;const under=bgOf(k);const fg=rgba(cs.color);const worst=Math.min(...stops.map(s=>{const bg=blend(s,s[3],under);return ratio(blend(fg,fg[3],bg),bg);}));return worst>=4.5||'keycap contrast '+worst.toFixed(2);});
// Host failures (fail=anki|repair|dict, engine=slow): the page must say what went wrong.
add(113,'flow','home','fail=anki: a failed Anki test shows the reason and Not connected',async()=>{$('anki-details').open=true;await click($('anki-test'));await wait(250);const want=T('anki.openHint')+'connect ECONNREFUSED 127.0.0.1:8765';return $('anki-result').textContent===want&&$('anki-state').textContent===T('anki.notConnected')&&!$('anki-test').disabled||'result \"'+$('anki-result').textContent+'\" state \"'+$('anki-state').textContent+'\"';},'anki');
add(114,'flow','setup','fail=anki: Check connection says Anki does not answer and Skip keeps the lead',async()=>{await show(3);$('anki-check').click();await wait(300);const r=$('anki-check-result');return r.textContent===T('setup.ankiNo')&&r.className==='bad'&&$('next').classList.contains('secondary')||'result \"'+r.textContent+'\" class '+r.className;},'anki');
add(115,'flow','home:broken','fail=repair (regression; was a known app bug: home.js swallowed the error): after a failed repair the user sees an error or gets the button back',async()=>{await click($('dict-repair-button'));await wait(100);const b=visible($('dict-repair-button')),txt=$('dict-repair-text').textContent;return b||txt.includes(T('err.starting'))||'button hidden, text \"'+txt+'\"';},'repair');
add(116,'flow','home:broken','after Install again completes the repair block goes away',async()=>{await click($('dict-repair-button'));await wait(300);return !!last('repair-dictionaries')&&$('dict-repair').hidden||'repair block still shown: \"'+$('dict-repair-text').textContent+'\"';});
add(117,'flow','setup','engine=slow: Install waits for the engine, says so, then installs',async()=>{await show(2);$('next').click();await wait(150);const waiting=$('dict-total').textContent===T('setup.dictWait')&&!last('install-dictionaries');await wait(2200);const c=last('install-dictionaries');return waiting&&!!c&&$('tag-jmnedict').textContent===T('setup.dictOk')&&stepNow()===3||'waiting '+waiting+' sent '+!!c+' step '+stepNow();},'slow');
add(118,'flow','setup','fail=dict: a failed install marks each dictionary, gives the reason and stays on the step',async()=>{await show(2);$('next').click();await wait(400);const tag=$('tag-jmnedict');return tag.textContent===T('setup.dictFail')&&!!tag.title&&$('dict-status').textContent===T('setup.dictSomeFailed',{n:stub.suggestedCount-1})&&stepNow()===2||'tag '+tag.textContent+' status '+$('dict-status').textContent+' step '+stepNow();},'dict');

add(120,'flow','home:crashed','after a startup crash the dictionary section does not keep saying it is loading',()=>{const d=$('dict-description');return !(visible(d)&&d.textContent===T('dict.loading'))||'shows "'+d.textContent+'" under a crash';});
// Spec 6 UI pieces (121-123)
add(121,'flow','setup','spec 6: Try a lookup in TextEdit is on the last step on a Mac and opens the sample',async()=>{await show(4);const b=$('try-sample');if(!/Macintosh/.test(navigator.userAgent))return !visible(b)||'shown without a Mac';if(!visible(b)||b.textContent!==T('setup.trySample'))return 'missing';if(b.disabled)return state==='perms'||'disabled while Accessibility is on';await click(b);return last('open-sample')!==undefined||'no open-sample';});
add(122,'flow','setup:perms','spec 6: the Try button waits for Accessibility',async()=>{await show(4);return !/Macintosh/.test(navigator.userAgent)||$('try-sample').disabled||'enabled while Accessibility is off';});
add(123,'flow','home','spec 6: only the cannot-read status offers Turn on OCR, and the switch follows ocrEnabled',async()=>{const b=$('turn-on-ocr');const before=visible(b);Object.assign(window.__status,{phase:T('phase.noDirectMac').replace('{source}','Preview'),phaseKey:'phase.noDirectMac',ready:false,error:false,ocrEnabled:false});window.__emit();await wait(60);const shown=visible(b)&&b.textContent===T('status.turnOnOcr')&&!$('ocr-toggle').checked;await click(b);const sent=last('ocr-toggle')?.[1].enabled===true;return !before&&shown&&sent||'before '+before+' shown '+shown+' sent '+sent;});
// Fix round 8 (F8-F11). F = fails today, G = guard (passes today). Cases add 'info'/'infohang' to stub.fail live and remove it in finally.
add(124,'flow','setup','F10: Next without setup info stays on step 0 and says why; a second Next moves on',()=>failing('info',async()=>{info=null;await show(0);const from=cmds().length;$('next').click();await wait(350);const n=$('nav-note'),asked=since(from,'setup-info').length;const first=stepNow()===0&&n.textContent===T('setup.infoFail')&&!$('next').disabled&&asked>=1;$('next').click();await wait(350);return first&&stepNow()===1||'first '+first+' asked '+asked+' step '+stepNow()+' note "'+n.textContent+'"';}));
add(125,'flow','setup','F10: a late first setup-info keeps the chosen key and a typed deck',async()=>{formFilled=false;document.querySelector('input[name=key][value=alt]').checked=true;const d=$('anki-deck');d.value='Mine';d.dispatchEvent(new Event('input'));await loadInfo();const k=document.querySelector('input[name=key]:checked')?.value,deck=d.value;d.value='Yomitan';return k==='alt'&&deck==='Mine'||'key '+k+' deck '+deck;});
add(126,'flow','setup','F10: start() retries a failed first setup-info; the late answer neither moves the step nor changes the key',async()=>{let early;await failing('info',async()=>{info=null;formFilled=false;await show(1);document.querySelector('input[name=key][value=alt]').checked=true;start();await wait(300);early=info;});await wait(1300);const k=document.querySelector('input[name=key]:checked')?.value;return early===null&&!!info&&k==='alt'&&stepNow()===1||'info while failing '+!!early+' info '+!!info+' key '+k+' step '+stepNow();});
add(127,'flow','setup','F10: a setup-info that never answers does not freeze Next',()=>failing('infohang',async()=>{info=null;await show(0);$('next').click();await wait(350);const prep=$('nav-note').textContent===T('setup.preparing');await wait(3950);const a=$('nav-note').textContent===T('setup.infoFail')&&!$('next').disabled&&stepNow()===0;$('next').click();await wait(350);return prep&&a&&stepNow()===1||'preparing '+prep+' note "'+$('nav-note').textContent+'" step '+stepNow();}));
add(128,'flow','setup','F10/F11: Install on step 2 without setup info waits (no error), shows the list when info arrives, and installs on the next press',async()=>{let rej=0;const on=()=>rej++;addEventListener('unhandledrejection',on);const from=cmds().length;stub.fail.add('info');try{info=null;await show(2);$('dict-list').replaceChildren();$('next').click();await wait(800);const waiting=$('dict-total').textContent===T('setup.dictWait')&&stepNow()===2&&!since(from,'install-dictionaries').length;stub.fail.delete('info');await wait(1500);const shown=stepNow()===2&&!since(from,'install-dictionaries').length&&$('dict-list').children.length>0;$('next').click();await wait(800);const c=since(from,'install-dictionaries');return waiting&&shown&&stepNow()===3&&c.length===1&&c[0][1].ids.length===stub.suggestedCount-1&&!rej||'waiting '+waiting+' shown '+shown+' step '+stepNow()+' installs '+c.length+' ids '+c[0]?.[1].ids.length+' rejections '+rej;}finally{stub.fail.delete('info');removeEventListener('unhandledrejection',on);}});
add(129,'a11y','setup','F10/F11: the wizard note and the dictionary line are announced',()=>$('nav-note').getAttribute('role')==='status'&&$('dict-total').getAttribute('aria-live')==='polite'||'nav-note role '+$('nav-note').getAttribute('role')+' dict-total live '+$('dict-total').getAttribute('aria-live'));
// F11 with engine=slow: setup-info says engineReady:false (and, with the stub change, nothing installed) until its third call.
add(130,'flow','setup','F11 engine=slow: step 2 says it waits, then locks what is installed, keeping focus and unticks',async()=>{await show(2);const w=$('dict-total').textContent===T('setup.dictWait');document.querySelector('#dict-list input[value=jmnedict]').checked=false;const jp=document.querySelector('#dict-list input[value=jpdb]');const usable=!jp.disabled;jp.focus();await wait(2500);const jit=document.querySelector('#dict-list input[value=jitendex]');const a=document.activeElement;const ok=w&&usable&&jit.disabled&&$('tag-jitendex').textContent===T('setup.dictHave')&&$('dict-total').textContent===T('setup.dictPick')&&a?.value==='jpdb'&&!document.querySelector('#dict-list input[value=jmnedict]').checked;await show(0);return ok||'wait '+w+' usable '+usable+' jitendex locked '+jit.disabled+' total "'+$('dict-total').textContent+'" focus '+(a?.value||a?.tagName);},'slow');
add(131,'flow','setup','F11 engine=slow: pressing Install twice while it waits sends one install',async()=>{await show(2);const from=cmds().length;$('next').click();await wait(60);$('next').click();await wait(1700);const c=since(from,'install-dictionaries');return c.length===1&&stepNow()===3||'installs '+c.length+' step '+stepNow();},'slow');
add(132,'flow','setup','F11 engine=slow: Back during a pending Install cancels it (no install, no jump, no more polling) and Next still works',async()=>{await show(2);const from=cmds().length;$('next').click();await wait(350);$('back').click();await wait(60);const mid=cmds().length;await wait(1600);const sent=since(from,'install-dictionaries').length,polls=since(mid,'setup-info').length,step=stepNow(),live=!$('next').disabled;$('next').click();await wait(350);return sent===0&&polls===0&&step===1&&live&&stepNow()===2||'installs '+sent+' polls after Back '+polls+' step '+step+' next enabled '+live+' then step '+stepNow();},'slow');
// F11 in the default contexts: info=null plus 'info' failing = an engine that never answers.
add(133,'flow','setup','F11: a language change on step 2 does not start a second engine wait, and the wait line follows the language',()=>failing('info',async()=>{info=null;await show(2);await flipLang(other);const from=cmds().length;await wait(1750);const n=since(from,'setup-info').length,line=$('dict-total').textContent;await flipLang(lang);return n>=2&&n<=3&&line===I18N.translator(other)('setup.dictWait')||'setup-info calls in 1750 ms '+n+' (one poll every 700 ms gives 2-3) line "'+line+'"';}));
add(134,'flow','setup','F11: with nothing ticked, Next on step 2 goes on without waiting for the engine',()=>failing('info',async()=>{await show(2);info={...info,engineReady:false};document.querySelectorAll('#dict-list input').forEach(b=>{b.checked=false;});const from=cmds().length;$('next').click();await wait(350);const sent=since(from,'install-dictionaries').length;return stepNow()===3&&!sent||'step '+stepNow()+' installs '+sent;}));
add(135,'flow','setup','F11: a startup error while Install waits says so, and a second Next goes on without installing',()=>failing('info',async()=>{info=null;await show(2);const from=cmds().length;$('next').click();await wait(350);await emit({error:true,phase:'Error: the dictionary engine did not start',phaseKey:null,ready:false});await wait(300);const note=$('nav-note').textContent,s1=stepNow();$('next').click();await wait(350);const sent=since(from,'install-dictionaries').length;return note===T('setup.infoFail')&&s1===2&&stepNow()===3&&!sent||'note "'+note+'" step '+s1+' -> '+stepNow()+' installs '+sent;}));
add(136,'flow','setup','F11: every visit to step 2 refreshes what is installed',async()=>{stub.flags.installed.push('jpdb');await show(2);await wait(350);return document.querySelector('#dict-list input[value=jpdb]').disabled||'jpdb still offered';});
// F8: focus kept when permission rows change (137-139 in setup state=perms, 140-141 in home state=perms).
add(137,'flow','setup:perms','F8: when the last Allow goes, focus lands on "Both permissions are on."',async()=>{await show(0);document.querySelector('#mac-perms button').focus();await emit({permissions:{accessibility:true,screen:true}});const a=document.activeElement,p=document.querySelector('#mac-perms p.hint');return a===p&&p.tabIndex===-1&&p.textContent===T('perm.done')||'focus on '+(a?.id||a?.tagName);});
add(138,'flow','setup:perms','F8: a partial grant moves focus to the remaining Allow, named for its permission',async()=>{await show(0);await emit({permissions:{accessibility:false,screen:false}});const bs=[...document.querySelectorAll('#mac-perms button')];const named=bs.map(b=>b.getAttribute('aria-label')).join('|')===T('tray.allowAx')+'|'+T('tray.allowScreen');bs[1].focus();await emit({permissions:{accessibility:false,screen:true}});const a=document.activeElement;return named&&a?.matches('#mac-perms button')&&a.getAttribute('aria-label')===T('tray.allowAx')||'named '+named+' focus '+a?.tagName;});
add(139,'flow','setup:perms','F8: granting Accessibility on the last step focuses the "All set" heading',async()=>{await show(4);const b=document.querySelector('#done-perms button');b?.focus();const pre=!!b&&document.activeElement===b;await emit({permissions:{accessibility:true,screen:true}});const h=$('done-heading'),a=document.activeElement;const ok=pre&&a===h&&h.textContent===T('setup.doneH');await show(0);return ok||'Allow focused first '+pre+' focus on '+(a?.id||a?.tagName)+' heading "'+h.textContent+'"';});
add(140,'flow','home:perms','F8: granting the last permission moves focus to the main switch',async()=>{document.querySelector('#mac-perms button').focus();await emit({permissions:{accessibility:true,screen:true}});return document.activeElement===$('toggle')||'focus on '+(document.activeElement?.id||document.activeElement?.tagName);});
add(141,'flow','home:perms','F8: a grant does not move focus that was elsewhere',async()=>{$('language').focus();await emit({permissions:{accessibility:true,screen:true}});return document.activeElement===$('language')||'focus moved to '+document.activeElement?.id;});
// F9: the browser import block follows the language (needs the stub's Chrome profile: mac=1&state=perms for 142/143).
add(142,'flow','setup:perms','F9: the browser import block follows a language change',async()=>{if(!/Macintosh/.test(navigator.userAgent))return true;await flipLang(other);const got=document.querySelector('#browser-import summary')?.textContent;await flipLang(lang);return got===I18N.strings[other]['bimport.title']||'summary "'+got+'"';});
add(143,'flow','home:perms','F9: the browser import block follows a language change',async()=>{if(!/Macintosh/.test(navigator.userAgent))return true;await flipLang(other);const got=document.querySelector('#browser-import summary')?.textContent;await flipLang(lang);return got===I18N.strings[other]['bimport.title']||'summary "'+got+'"';});
const keepsProfile=async()=>{browserList=[{id:'c',browser:'Chrome',profile:'Default',bytes:312e6,hasSettings:true},{id:'f',browser:'Edge',profile:'Work',bytes:90e6,hasSettings:false}];renderBrowserImport();const sel=$('bimport-source');sel.value='f';sel.dispatchEvent(new Event('change'));await flipLang(other);const v=$('bimport-source')?.value,note=document.querySelector('#browser-import p.hint')?.textContent;await flipLang(lang);await loadBrowserList();return v==='f'&&note===I18N.translator(other)('bimport.noteNoSettings',{browser:'Edge'})||'value '+v+' note "'+note+'"';};
add(144,'flow','setup','F9: a language change keeps the chosen profile and its note',keepsProfile);
add(145,'flow','home','F9: a language change keeps the chosen profile and its note',keepsProfile);
// Extra cases from design v6.1 "Tests" (146-151).
add(146,'flow','setup','F11 engine=slow: a second visit to step 2 refreshes what is installed',async()=>{await show(2);await wait(1200);await show(1);stub.flags.installed.push('jpdb');await show(2);await wait(350);const ok=document.querySelector('#dict-list input[value=jpdb]').disabled;await show(0);return ok||'jpdb still offered';},'slow');
const keepsSameAllow=async()=>{await emit({permissions:{accessibility:false,screen:false}});const b=[...document.querySelectorAll('#mac-perms button')][1];b?.focus();const pre=!!b&&document.activeElement===b;await flipLang(other);const a=document.activeElement;const ok=pre&&a?.matches('#mac-perms button')&&a.getAttribute('aria-label')===I18N.translator(other)('tray.allowScreen');await flipLang(lang);return ok||'Allow focused first '+pre+' focus on '+(a?.getAttribute('aria-label')||a?.id||a?.tagName);};
add(147,'flow','setup:perms','F8: a language change keeps focus on the same Allow button',async()=>{await show(0);return keepsSameAllow();});
add(148,'flow','home:perms','F8: a language change keeps focus on the same Allow button',keepsSameAllow);
add(149,'flow','setup','F10: a setup-info that answers after the 4 s timeout never sets the info',()=>failing('infolate',async()=>{info=null;const p=Promise.resolve(loadInfo()).catch(()=>{});await wait(5400);await p;return info===null||'the late answer set the info';}));
add(150,'flow','setup','F10: loading the setup info never changes Start at login',async()=>{formFilled=false;$('autostart').checked=false;await loadInfo();const on=$('autostart').checked;$('autostart').checked=true;return on===false||'loadInfo ticked Start at login';});
add(151,'flow','setup','F9: Next follows a language change while the setup info is missing',()=>failing('info',async()=>{info=null;await show(1);await flipLang(other);const got=$('next').textContent,want=I18N.translator(other)('setup.next');await flipLang(lang);return got===want||'Next says "'+got+'"';}));

add(152,'flow','setup','F11: Install with an empty list (setup info never arrived) does not skip every dictionary',async()=>{const from=cmds().length;stub.fail.add('info');try{info=null;await show(2);$('dict-list').replaceChildren();$('next').click();await wait(800);const held=stepNow()===2;stub.fail.delete('info');await wait(1500);const listed=$('dict-list').children.length>0;return held&&listed&&stepNow()===2&&!since(from,'install-dictionaries').length||'held '+held+' listed '+listed+' step '+stepNow()+' installs '+since(from,'install-dictionaries').length;}finally{stub.fail.delete('info');}});

add(153,'flow','setup','F11: Back during a pending Install stops its wait (no "not responding" note later on step 1)',()=>failing('info',async()=>{window.__setupGiveUpMs=600;try{await show(2);info={...info,engineReady:false};if(!document.querySelector('#dict-list input:checked:not(:disabled)'))document.querySelector('#dict-list input:not(:disabled)').checked=true;$('next').click();await wait(200);$('back').click();await wait(1200);const n=$('nav-note').textContent;return stepNow()===1&&n!==T('setup.infoFail')||'step '+stepNow()+' note "'+n+'"';}finally{delete window.__setupGiveUpMs;}}));
add(154,'flow','setup','F11: a rejected install shows the plain reason, not Electron\'s "Error invoking remote method" prefix',()=>failing('dictreject',async()=>{await show(2);if(!document.querySelector('#dict-list input:checked:not(:disabled)'))document.querySelector('#dict-list input:not(:disabled)').checked=true;$('next').click();await wait(600);const s=$('dict-status').textContent;return (!!s&&!/Error invoking/.test(s))||'status "'+s+'"';}));

window.__UX=C;
// Each case starts from the same host state and page: restore the stub, close menus, put back language and step.
async function resetHome(snap,open){
  if(!$('key-menu').hidden||!$('key-capture').hidden)closeKeyMenu(false);
  document.querySelectorAll('details').forEach((d,i)=>{if(i<open.length)d.open=open[i];});
  $('anki-result').textContent='';for(const id of ['anki-test','anki-prepare'])$(id).disabled=false;
  stub.restore(snap);await wait(30);if(document.documentElement.lang!==lang)setLanguage(lang);document.activeElement?.blur?.();
}
async function resetSetup(snap){
  if(busy)setBusy(false);ankiConnected=false;
  stub.restore(snap);await loadInfo().catch(()=>{});stub.restore(snap);
  touched.deck=touched.meaning=false;infoFailShown=false;nextPending=false;
  document.querySelectorAll('#dict-list input:not(:disabled)').forEach(b=>{b.checked=true;});
  const radio=document.querySelector('input[name=key][value="'+snap.prefs.scanKey+'"]');if(radio)radio.checked=true;
  if(document.documentElement.lang!==lang){$('language').value=lang;setLanguage(lang);}
  renderDictionaries();for(const id of ['dict-status','anki-check-result','anki-result','nav-note']){$(id).textContent='';$(id).className=id==='anki-result'?'hint':'';}
  $('dict-progress').hidden=true;await show(0);
}
const flowGroups=['flow','persona'];
function applies(c){
  const [w,st]=c.where.split(':');
  if(w!=='any'&&w!==page)return false;if(st&&st!==state)return false;
  if(c.needs)return flags.has(c.needs);
  if(flags.size&&flowGroups.includes(c.group))return false;// flows assume a host that answers
  if(state==='loading'&&!st&&['keyboard',...flowGroups].includes(c.group))return false;
  return true;
}
window.__runUX=async(ids,opts={})=>{
  const out=[];
  for(const c of C){
    if(ids&&!ids.includes(c.id))continue;if(!ids&&!opts.layout&&c.group==='layout')continue;if(!applies(c))continue;
    const snap=stub.snapshot(),open=[...document.querySelectorAll('details')].map(d=>d.open);
    let r;try{r=await c.run();}catch(e){r='threw '+e.message;}
    try{await (page==='setup'?resetSetup(snap):resetHome(snap,open));}catch(e){if(r===true)r='reset threw '+e.message;}
    const here=ctx();out.push({id:c.id,name:c.name,pass:r===true,detail:c.group==='layout'?JSON.stringify(here)+(r===true?'':' '+r):r===true?'':String(r),ctx:here});
  }
  return out;
};
window.__runLayout=async()=>({ctx:ctx(),results:await window.__runUX(C.filter(c=>c.group==='layout').map(c=>c.id))});
// Default sweep: every home state, three window sizes, Italian, the setup wizard, and each host failure.
const home=(query,w=460,h=830)=>({page:'home',query:'mac=1&'+query,w,h}),setup=(query,w=760,h=640)=>({page:'setup',query:'mac=1&'+query,w,h});
const SWEEP=[
  ...['ready','perms','broken','nodicts','loading','paused','repairing','crashed'].map(s=>home('state='+s)),
  home('state=ready',400,480),home('state=ready',720,900),home('state=perms',400,480),home('state=broken',400,480),
  home('state=ready&lang=it'),home('state=ready&lang=it',400,480),home('state=broken&lang=it'),home('state=perms&lang=it',400,480),
  home('state=ready&fail=anki'),home('state=broken&fail=repair'),
  setup('state=ready'),setup('state=ready',400,480),setup('state=ready',680,730),setup('state=perms'),
  setup('state=ready&lang=it'),setup('state=ready&lang=it',400,480),
  setup('state=ready&fail=anki'),setup('state=ready&fail=dict'),setup('state=ready&engine=slow'),
];
window.__sweep=async(contexts=SWEEP)=>{
  const out=[];
  for(const c of contexts){
    const tag={page:c.page,query:c.query||'',w:c.w,h:c.h};
    const f=document.createElement('iframe');f.style.cssText='position:fixed;left:0;top:0;border:0;z-index:2147483647;background:#1d2027;width:'+c.w+'px;height:'+c.h+'px';
    const loaded=new Promise(r=>{f.onload=r;});f.src='/ui/'+(c.page==='setup'?'setup':'index')+'.html?'+tag.query;document.body.append(f);await loaded;await wait(700);
    let rs;
    try{const cw=f.contentWindow;if(cw.innerWidth!==c.w||cw.innerHeight!==c.h)throw new Error('frame is '+cw.innerWidth+'x'+cw.innerHeight);rs=await cw.__runUX(c.ids,{layout:true});}
    catch(e){rs=[{id:0,name:'context loads',pass:false,detail:'context threw '+e.message}];}
    out.push(...rs.map(r=>({...r,sweep:tag})));f.remove();
  }
  return out;
};
})();
// ?step=N opens that wizard step (for screenshots); ?open=1 expands every disclosure.
setTimeout(()=>{const q=new URLSearchParams(location.search);if(q.get('step')&&window.show)window.show(+q.get('step'));if(q.get('open'))document.querySelectorAll('details').forEach(d=>d.open=true);},400);
