const $=id=>document.getElementById(id);
export function initShell({addFriend}){
 for(const id of ['listAddFriend','friendsAddFriend'])$(id).onclick=addFriend;
 const settings=$('settingsDialog');
 const nav=document.createElement('nav');nav.className='settings-nav';nav.setAttribute('aria-label','بخش‌های حساب من');
 const groups=[['profile','حساب',[]],['appearance','نمایش',[]],['notifications','اعلان',[]],['privacy','امنیت',[]],['sessions','دستگاه‌ها',[]]];
 const children=[...settings.children].filter(n=>!n.matches('.modal-header,.fine,.install-app,#logout'));
 for(const item of children){
  const text=item.querySelector('summary')?.textContent||'';
  const category=item.id==='profileForm'?'profile':item.querySelector('#readingSize,#themeSelect')?'appearance':item.querySelector('#notifyEnabled')?'notifications':text.includes('نشست')?'sessions':'privacy';
  groups.find(g=>g[0]===category)[2].push(item);
 }
 const panes=[];
 for(const [id,label,nodes] of groups){
  const pane=document.createElement('section');pane.dataset.settingsPane=id;pane.hidden=id!=='profile';
  const title=document.createElement('h3');title.textContent=label;pane.append(title,...nodes);panes.push(pane);
  // A category is already a disclosure: open its inner sections to avoid two levels of navigation.
  for(const details of pane.querySelectorAll(':scope > details'))details.open=true;
  const b=document.createElement('button');b.type='button';b.dataset.settingsTab=id;b.textContent=label;b.classList.toggle('active',id==='profile');b.setAttribute('aria-pressed',String(id==='profile'));
  b.onclick=()=>{for(const p of panes)p.hidden=p!==pane;for(const tab of nav.children){tab.classList.toggle('active',tab===b);tab.setAttribute('aria-pressed',String(tab===b));}settings.scrollTop=0;};nav.append(b);
 }
 settings.querySelector('.modal-header').after(nav,...panes);
 settings.addEventListener('raha-settings-open',()=>nav.querySelector('[data-settings-tab=profile]').click());
 // Preserve programmatic navigation to the account fingerprint.
 $('openOwnFingerprint').addEventListener('click',()=>nav.querySelector('[data-settings-tab="privacy"]').click());
 for(const tab of document.querySelectorAll('[data-tab]'))tab.setAttribute('aria-pressed',String(tab.classList.contains('active')));
}
