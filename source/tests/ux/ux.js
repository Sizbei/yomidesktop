// UX test battery: 100 cases run against the real ui/ pages with the stateful fake host.
// window.__runUX(ids?) runs the cases for this page and returns [{id,name,pass,detail}].
(function(){
const $=id=>document.getElementById(id);
const page=location.pathname.endsWith('setup.html')?'setup':'home';
const q=new URLSearchParams(location.search);const state=q.get('state')||'ready';const lang=q.get('lang')||'en';
const T=k=>I18N.strings[lang][k]??I18N.strings.en[k];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cmds=()=>window.__commands;const last=n=>[...cmds()].reverse().find(c=>c[0]===n);
const visible=e=>{if(!e)return false;const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&!e.closest('[hidden]');};
const controls=()=>[...document.querySelectorAll('button,input,select,summary,a[href]')].filter(visible);
const texts=()=>[...document.querySelectorAll('body *')].filter(e=>visible(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>[e,[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()]);
function lum(c){const m=c.match(/[\d.]+/g).map(Number);const [r,g,b]=m.slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b}
function bgOf(e){while(e){const b=getComputedStyle(e).backgroundColor;const a=b.match(/[\d.]+/g);if(a&&(a.length<4||+a[3]>.5))return b;e=e.parentElement;}return 'rgb(21,24,30)'}
const contrast=e=>{const L1=lum(getComputedStyle(e).color),L2=lum(bgOf(e));return (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05)};
const name=e=>(e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(' ').map(id=>$(id)?.textContent||'').join(' ')||(e.labels?.[0]?.textContent)||e.textContent||e.title||'').trim();
const noOverflow=()=>{const w=innerWidth;const bad=[...document.querySelectorAll('body *')].filter(e=>visible(e)&&e.getBoundingClientRect().right>w+1&&!e.closest('#loading.done')).map(e=>e.tagName+'#'+e.id+'.'+e.className);return document.documentElement.scrollWidth<=w&&!bad.length||'overflow: '+bad.slice(0,4).join(', ');};
// The pane's page has no window focus, so :focus-visible never matches here: check that a 2px+ :focus-visible outline rule covers the element.
const focusRing=e=>{const rules=[...document.styleSheets].flatMap(s=>[...s.cssRules]).filter(r=>r.selectorText?.includes(':focus-visible')&&r.style.outlineStyle!=='none'&&parseFloat(r.style.outlineWidth||r.style.outline)>=2);const ok=rules.some(r=>r.selectorText.split(',').some(sel=>{sel=sel.trim();if(sel.endsWith('+i'))return e.matches(sel.replace(':focus-visible','').replace(/\+i$/,''));return e.matches(sel.replace(/:focus-visible/g,''));}));return ok||'no :focus-visible rule for '+(e.id||e.tagName);};
const click=e=>{e.click();return wait(60);};
const key=(k,code)=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:k,keyCode:code||0,bubbles:true,cancelable:true}));return wait(60);};
const show=i=>{window.show(i);return wait(60);};
const stepNow=()=>[...document.querySelectorAll('.step')].findIndex(s=>!s.hidden);
const sizes=()=>new Set(texts().map(([e])=>getComputedStyle(e).fontSize));

const C=[];const add=(id,group,where,nameText,run)=>C.push({id,group,where,name:nameText,run});
// Layout: 15 home contexts (5 states x 3 sizes) and 6 setup contexts share one check, run once per context.
for(let i=1;i<=15;i++)add(i,'layout','home','no horizontal overflow or clipping (context '+i+')',noOverflow);
for(let i=16;i<=21;i++)add(i,'layout','setup','no horizontal overflow or clipping, all steps (context '+(i-15)+')',async()=>{for(let s=0;s<5;s++){await show(s);const r=noOverflow();if(r!==true)return 'step '+s+' '+r;}await show(0);return true;});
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
add(43,'a11y','home','all visible text has 4.5:1 contrast',()=>{const bad=texts().filter(([e])=>e.id!=='key-label'&&!e.closest('#key-label')&&contrast(e)<4.5).map(([e,t])=>t.slice(0,20)+' '+contrast(e).toFixed(2));return !bad.length||bad.join(' | ');});
add(44,'a11y','home','reduced motion is honoured',()=>[...document.styleSheets].some(s=>[...s.cssRules].some(r=>r.conditionText?.includes('prefers-reduced-motion'))));
add(45,'a11y','setup','key choices are a radio group with a name',()=>{const g=document.querySelector('[role=radiogroup]');return !!g&&!!(g.getAttribute('aria-label')||g.getAttribute('aria-labelledby'))||'radiogroup has no name';});
add(46,'a11y','setup','every input and select has a name',()=>{const bad=[...document.querySelectorAll('input,select')].filter(e=>!name(e));return !bad.length||bad.map(e=>e.id||e.name||e.type).join(',');});
// Home flows
add(47,'flow','home','turning off sends toggle and shows Paused',async()=>{const t=$('toggle');t.checked=false;t.dispatchEvent(new Event('change'));await wait(80);const ok=last('toggle')?.[1].enabled===false&&$('toggle-label').textContent===T('paused')&&document.body.classList.contains('paused');t.checked=state!=='paused';t.dispatchEvent(new Event('change'));await wait(80);return ok||'paused state wrong';});
add(48,'flow','home','turning back on shows On',()=>state==='paused'||$('toggle-label').textContent===T('on'));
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
add(66,'flow','home:broken','a lookup error reads as an error',()=>$('status').classList.contains('error')&&!!$('status').textContent);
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
add(79,'flow','setup','dictionaries list all six with the installed one locked',async()=>{await show(2);const boxes=[...document.querySelectorAll('#dict-list input')];return boxes.length===6&&boxes.filter(b=>b.disabled).length===1;});
add(80,'flow','setup','installing sends the chosen ids and marks each installed',async()=>{await show(2);$('next').click();await wait(400);const c=last('install-dictionaries');return c?.[1].ids.length===5&&$('tag-jmnedict').textContent===T('setup.dictOk')||'tag '+$('tag-jmnedict')?.textContent;});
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
add(103,'persona','setup','the welcome text asks for Accessibility while it is off',async()=>{await show(0);const p=document.querySelector('[data-i18n-html^="setup.welcomeP2"]').innerHTML;return state!=='perms'||p===T('setup.welcomeP2.mac')||p;});
add(104,'persona','setup','the last step repeats the Allow row while Accessibility is off',async()=>{await show(4);const ok=state!=='perms'||(!$('done-perm-note').hidden&&!!document.querySelector('#done-perms button'));await show(0);return ok;});
add(105,'persona','setup','Skip leads on the Anki step until Anki answers',async()=>{ankiConnected=false;await show(3);const before=$('skip').classList.contains('secondary')===false&&$('next').classList.contains('secondary');$('anki-check').click();await wait(300);const after=$('next').classList.contains('secondary')===false&&$('skip').classList.contains('secondary');await show(0);return before&&after||'before '+before+' after '+after;});
add(106,'persona','setup','changing language keeps the chosen key and unticked dictionaries',async()=>{await show(1);document.querySelector('input[name=key][value=alt]').checked=true;await show(2);const b=document.querySelector('#dict-list input[value=jpdb]');b.checked=false;const s=$('language');s.value=lang==='it'?'en':'it';s.dispatchEvent(new Event('change'));await wait(250);const ok=document.querySelector('input[name=key]:checked').value==='alt'&&!document.querySelector('#dict-list input[value=jpdb]').checked;s.value=lang;s.dispatchEvent(new Event('change'));await wait(250);document.querySelector('input[name=key][value=shift]').checked=true;document.querySelector('#dict-list input[value=jpdb]').checked=true;await show(0);return ok||'reset by language change';});
add(107,'persona','home','key capture ignores a bare Shift press',async()=>{await click($('key-label'));await click($('custom-key'));const n=cmds().length;await key('Shift',16);const ok=cmds().length===n&&!$('key-capture').hidden;await key('Escape',27);return ok;});
add(108,'persona','home','key capture moves focus to its announced hint',async()=>{await click($('key-label'));await click($('custom-key'));const ok=document.activeElement===$('key-capture')&&$('key-capture').getAttribute('role')==='status';await key('Escape',27);return ok;});
add(109,'persona','home:loading','controls behind the loading screen are out of reach',()=>document.querySelector('main').inert&&document.querySelector('header').inert);
add(110,'persona','setup','a step change focuses its heading and marks the current step',async()=>{await show(2);const ok=document.activeElement===document.querySelector('.step:not([hidden]) h2')&&document.querySelectorAll('.steps li[aria-current=step]').length===1;await show(0);return ok;});

add(111,'persona','home','the key menu marks the key in use',async()=>{await click($('key-label'));await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);await click($('key-label'));const a=document.querySelector('#key-menu [data-key=shift]').getAttribute('aria-pressed');await click(document.querySelector('#key-menu [data-key=alt]'));await wait(80);await click($('key-label'));const b=document.querySelector('#key-menu [data-key=alt]').getAttribute('aria-pressed')==='true'&&document.querySelector('#key-menu [data-key=shift]').getAttribute('aria-pressed')==='false';await click(document.querySelector('#key-menu [data-key=shift]'));await wait(80);return a==='true'&&b||'pressed '+a+' '+b;});

window.__UX=C;
window.__runUX=async(ids)=>{const out=[];for(const c of C){if(ids&&!ids.includes(c.id))continue;const [w,st]=c.where.split(':');if(w!=='any'&&w!==page)continue;if(st&&st!==state)continue;if(!ids&&c.group==='layout')continue;if(state==='loading'&&!st&&['keyboard','flow','persona'].includes(c.group))continue;let r;try{r=await c.run();}catch(e){r='threw '+e.message;}out.push({id:c.id,pass:r===true,detail:r===true?'':String(r)});}return out;};
})();
// ?step=N opens that wizard step (for screenshots); ?open=1 expands every disclosure.
setTimeout(()=>{const q=new URLSearchParams(location.search);if(q.get('step')&&window.show)window.show(+q.get('step'));if(q.get('open'))document.querySelectorAll('details').forEach(d=>d.open=true);},400);
