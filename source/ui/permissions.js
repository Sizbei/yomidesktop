// SPDX-License-Identifier: GPL-3.0-or-later
// macOS permissions panel, shared by the main window and the setup wizard.
'use strict';
window.MacPermissions={
  // perms: {accessibility, screen} from the reader, or undefined on Windows.
  render(box,perms,t,host){
    // Re-render only on a real change: a rebuild would destroy a focused Allow button.
    const renderKey=JSON.stringify(perms||null)+document.documentElement.lang;if(box.dataset.rendered===renderKey)return;box.dataset.rendered=renderKey;
    if(!perms){box.hidden=true;return;}
    const el=(tag,props)=>Object.assign(document.createElement(tag),props);
    const row=(pane,granted)=>{
      const text=el('div',{});text.append(el('b',{textContent:t(`perm.${pane}`)}),el('small',{textContent:t(`perm.${pane}Why`)}));
      const action=granted?el('span',{className:'perm-ok',textContent:t('perm.allowed')})
        :el('button',{type:'button',className:'secondary',textContent:t('perm.allow'),onclick:()=>host.command('request-permission',{pane}).catch(()=>{})});
      const r=el('div',{className:'perm-row'});r.append(text,action);return r;
    };
    box.replaceChildren(el('p',{className:'perm-title',textContent:t('perm.title')}),row('accessibility',perms.accessibility),row('screen',perms.screen),
      el('p',{className:'hint',textContent:t(perms.accessibility&&perms.screen?'perm.done':'perm.hint')}));
    box.hidden=false;
  },
};
