// SPDX-License-Identifier: GPL-3.0-or-later
// macOS: "Use Yomitan from your browser" panel, shared by the setup wizard and the main window.
'use strict';
window.BrowserImport={
  /**
   * @param {HTMLElement} box
   * @param {{list:Array, status:object|undefined, from:'wizard'|'main'}} state list from 'browser-import-list', status.browserImport
   */
  render(box,{list,status,from},t,host,refresh){
    const el=(tag,props={})=>Object.assign(document.createElement(tag),props);
    const mb=bytes=>Math.max(1,Math.round(bytes/1e6)).toLocaleString();
    // Re-render only on a real change: a rebuild would destroy a focused control.
    const renderKey=JSON.stringify([list,status||null,from])+document.documentElement.lang;if(box.dataset.rendered===renderKey)return;box.dataset.rendered=renderKey;
    // The profile the user picked survives a rebuild (a language change re-renders).
    const picked=box.querySelector('#bimport-source')?.value;
    const s=status||{};
    if(!list.length&&!['done','restored'].includes(s.state)){box.hidden=true;return;}
    const parts=[];
    if(s.state==='done'){
      parts.push(el('p',{className:'good',textContent:t(s.hasSettings===false?'bimport.doneNoSettings':'bimport.done',{browser:s.browser,profile:s.profile,n:s.dictionaries})}));
    }else if(s.state==='restored'){
      parts.push(el('p',{className:'bad',textContent:t('bimport.restored',{browser:s.browser,profile:s.profile})}));
    }else if(s.state==='copying'||s.state==='restarting'){
      parts.push(el('p',{textContent:t(s.state==='copying'?'bimport.copying':'bimport.restarting')}));
    }else{
      const select=el('select',{id:'bimport-source',ariaLabel:t('bimport.title')});
      for(const c of list)select.append(new Option(t('bimport.option',{browser:c.browser,profile:c.profile,size:mb(c.bytes)}),c.id));
      const chosen=()=>list.find(c=>c.id===select.value)||list[0];
      const note=el('p',{className:'hint'});
      const button=el('button',{type:'button',className:'secondary',textContent:t('bimport.copy')});
      const update=()=>{const c=chosen();note.textContent=t(c.hasSettings?'bimport.note':'bimport.noteNoSettings',{browser:c.browser});note.classList.remove('bad');};
      if(list.some(c=>c.id===picked))select.value=picked;
      select.onchange=update;update();
      if(s.state==='error'){note.textContent=t('bimport.err.'+(['no-space','changed','busy'].includes(s.code)?s.code:'failed'),{browser:chosen().browser});note.classList.add('bad');}
      button.onclick=async()=>{
        button.disabled=true;
        const r=await host.command('browser-import',{id:chosen().id,from}).catch(()=>({ok:false,code:'failed'}));
        if(!r.ok){note.textContent=t('bimport.err.'+(['no-space','changed','busy'].includes(r.code)?r.code:'failed'),{browser:chosen().browser});note.classList.add('bad');button.disabled=false;refresh?.();}
      };
      const row=el('div',{className:'bimport-row'});
      if(list.length>1)row.append(select);else row.append(el('span',{textContent:select.options[0].text}));
      row.append(button);parts.push(row,note);
    }
    // A dropdown the user can close if they don't want it; open or closed is remembered per window
    // (open by default in the setup wizard, closed in the main window).
    const key='bimport-open-'+from;let open=from==='wizard';
    try{const saved=localStorage.getItem(key);if(saved!==null)open=saved==='1';}catch{}
    const details=el('details',{className:'bimport',open});
    details.append(el('summary',{className:'perm-title',textContent:t('bimport.title')}),...parts);
    details.addEventListener('toggle',()=>{try{localStorage.setItem(key,details.open?'1':'0');}catch{}});
    box.replaceChildren(details);box.hidden=false;
  },
};
