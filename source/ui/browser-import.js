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
    const s=status||{};
    if(!list.length&&!['done','restored'].includes(s.state)){box.hidden=true;return;}
    const parts=[el('p',{className:'perm-title',textContent:t('bimport.title')})];
    if(s.state==='done'){
      parts.push(el('p',{className:'good',textContent:t('bimport.done',{browser:s.browser,profile:s.profile,n:s.dictionaries})}));
    }else if(s.state==='restored'){
      parts.push(el('p',{className:'bad',textContent:t('bimport.restored',{browser:s.browser,profile:s.profile})}));
    }else if(s.state==='copying'||s.state==='restarting'){
      parts.push(el('p',{textContent:t(s.state==='copying'?'bimport.copying':'bimport.restarting')}));
    }else{
      const select=el('select',{id:'bimport-source',ariaLabel:t('bimport.title')});
      for(const c of list)select.append(new Option(t('bimport.option',{browser:c.browser,profile:c.profile,size:mb(c.bytes)}),c.id));
      const chosen=()=>list.find(c=>c.id===select.value)||list[0];
      const note=el('p',{className:'hint'});
      const button=el('button',{type:'button',textContent:t('bimport.copy')});
      const update=()=>{
        const c=chosen();button.disabled=c.running;
        note.textContent=c.running?t('bimport.quit',{browser:c.browser}):t(c.hasSettings?'bimport.note':'bimport.noteNoSettings');
        note.classList.toggle('bad',c.running);
      };
      select.onchange=update;update();
      button.onclick=async()=>{
        button.disabled=true;
        const r=await host.command('browser-import',{id:chosen().id,from}).catch(()=>({ok:false,code:'failed'}));
        if(!r.ok){note.textContent=t('bimport.err.'+(['browser-running','no-space','changed','busy'].includes(r.code)?r.code:'failed'),{browser:chosen().browser});note.classList.add('bad');button.disabled=false;refresh?.();}
      };
      const row=el('div',{className:'bimport-row'});
      if(list.length>1)row.append(select);else row.append(el('span',{textContent:select.options[0].text}));
      row.append(button);parts.push(row,note);
    }
    box.replaceChildren(...parts);box.hidden=false;
  },
};
