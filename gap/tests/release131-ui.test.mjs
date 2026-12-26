import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright'),base=process.env.RAHA_TEST_URL;
if(process.env.RAHA_E2E!=='1'||new URL(base).hostname!=='127.0.0.1')throw Error('Isolated localhost only');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']}),errors=[];
const desktop=await browser.newContext({viewport:{width:1280,height:900}}),native=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 Android 17 RahaGapAndroid/0.13.1-alpha'});
const a=await desktop.newPage(),b=await native.newPage();let n=0;const ok=(v,label)=>{assert.ok(v,label);n++;console.log('PASS: '+label);};for(const p of[a,b]){p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());}
const click=async(p,selector)=>{if(p===b)await p.locator(selector).tap();else await p.locator(selector).click();};
async function login(p,user,pass){await p.goto(base);await p.locator('#username').fill(user);await p.locator('#password').fill(pass);await click(p,'#authSubmit');await p.locator('#unlock').waitFor();await p.locator('#unlockPass').fill(pass);await click(p,'#unlockForm button');await p.locator('#chat').waitFor();}
async function category(p,id){await click(p,`[data-settings-tab=${id}]`);}
async function settings(p){await click(p,'#openSettings');await p.locator('#settingsDialog[open]').waitFor();}
async function fingerprint(p){await settings(p);await category(p,'privacy');await p.waitForFunction(()=>/^[A-Fa-f0-9\s]{60,}$/.test(document.getElementById('myFingerprint').textContent));const fp=(await p.locator('#myFingerprint').textContent()).replace(/\s/g,'');await click(p,'[data-close=settingsDialog]');return fp;}
try{
 await Promise.all([login(a,'test_admin','different vault password A'),login(b,'test_member','different vault password B')]);
 for(const p of[a,b]){
  const layout=await p.evaluate(()=>{const brand=document.querySelector('.brand'),title=brand.querySelector('strong'),actions=brand.querySelector('.icon-group');return{fits:brand.scrollWidth<=brand.clientWidth,title:title.getBoundingClientRect().height,line:parseFloat(getComputedStyle(title).lineHeight),same:Math.abs(title.getBoundingClientRect().y-actions.getBoundingClientRect().y)<25,noGroup:!brand.querySelector('#openGroups')};});
  ok(layout.fits&&layout.title<=layout.line+1&&layout.same&&layout.noGroup,'single-line header and groups removed from header '+(p===a?'desktop':'touch'));
  await click(p,'#openGroups');ok(await p.locator('#groupsPane').isVisible()&&!(await p.locator('#groupsDialog').isVisible()),'group tab opens the real list pane');
  await settings(p);ok(await p.evaluate(()=>document.activeElement===document.querySelector('#settingsDialog h2')),'account opens with heading focus, no input auto-focus');
  ok(await p.evaluate(()=>visualViewport.scale===1),'account modal does not change viewport scale');
  for(const id of ['profile','appearance','notifications','privacy','sessions']){await category(p,id);ok(await p.locator(`[data-settings-pane=${id}]`).isVisible(),'settings category '+id+' is reachable');}
  await click(p,'[data-close=settingsDialog]');
 }
 for(const width of[320,360,393,768,900,1280]){
  await a.setViewportSize({width,height:900});
  ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.brand').scrollWidth<=document.querySelector('.brand').clientWidth),'no horizontal overflow at '+width);
 }
 await a.setViewportSize({width:1280,height:900});
 await settings(b);await category(b,'appearance');await b.locator('#readingSize').selectOption('130');await b.locator('#themeSelect').selectOption('dark');await click(b,'[data-close=settingsDialog]');await settings(b);ok(await b.evaluate(()=>document.documentElement.dataset.theme==='dark'&&visualViewport.scale===1),'large text and dark mode keep native modal at scale one');await category(b,'appearance');await b.locator('#readingSize').selectOption('100');await click(b,'[data-close=settingsDialog]');
 // The account shell stays reachable even if fingerprint hashing is delayed.
 await b.evaluate(()=>{window.originalDigest=crypto.subtle.digest.bind(crypto.subtle);crypto.subtle.digest=(...args)=>new Promise(resolve=>setTimeout(()=>resolve(window.originalDigest(...args)),800));});
 await settings(b);ok(await b.locator('#profileForm').isVisible(),'account profile is shown before delayed crypto completes');await click(b,'[data-close=settingsDialog]');await b.evaluate(()=>crypto.subtle.digest=window.originalDigest);
 await click(a,'#newFriend');await a.locator('#searchUsername').fill('test_member');await click(a,'#searchForm button');await click(a,'#searchResult button');await click(b,'[data-tab=requests]');await b.locator('#requestsList button').filter({hasText:'پذیرش'}).tap();
 const fa=await fingerprint(a),fb=await fingerprint(b);ok(fa.length===64&&fb.length===64,'fingerprints remain reachable after category reorganization');
 for(const [p,fp]of[[a,fb],[b,fa]]){await click(p,'[data-tab=friends]');await click(p,'#friendsList .person');await click(p,'#standardChat');await click(p,'#trustButton');await p.locator('#expectedFingerprint').fill(fp);await click(p,'#verifyForm button');await p.locator('#trustLabel').filter({hasText:'تأییدشده'}).waitFor();}
 await a.locator('.connection-options').evaluate(e=>e.open=true);await a.locator('#clearOnLeave').uncheck();
 await a.locator('#messageInput').fill('آزمون چیدمان ۱۳.۱');await click(a,'#sendButton');await b.locator('#messages').getByText('آزمون چیدمان ۱۳.۱',{exact:true}).waitFor();ok(true,'a real encrypted message still reaches the touch client');
 await click(a,'#backToList');await click(b,'#backToList');await click(a,'#openGroups');await click(a,'#createGroup');await a.locator('#groupTitle').fill('جمع دوستان');await a.locator('#groupFriends input').check();await click(a,'#groupCreateForm button');await a.locator('#groupList').getByText('جمع دوستان',{exact:true}).waitFor();await click(a,'[data-close=groupsDialog]');ok(await a.locator('#sidebarGroupList').getByText('جمع دوستان',{exact:true}).isVisible(),'new group appears inside the group tab');
 await click(b,'#openGroups');await b.locator('#sidebarGroupList .person').waitFor();await click(b,'#sidebarGroupList .person');await b.locator('#groupList button').filter({hasText:'پذیرش دعوت'}).tap();await b.locator('#groupList button').filter({hasText:'بازکردن'}).tap();ok(await b.locator('#groupActiveTitle').textContent()==='جمع دوستان','touch client accepts and opens group from navigation pane');await click(b,'[data-close=groupsDialog]');
 await a.locator('#sidebarGroupList .person').click();await a.locator('#groupList button').filter({hasText:'بازکردن'}).click();await a.locator('#groupMessage').fill('پیام گروه پس از اصلاح ظاهر');await click(a,'#groupSendForm button.primary');await a.locator('#groupMessages').getByText('پیام گروه پس از اصلاح ظاهر',{exact:true}).waitFor();ok(true,'encrypted group sending survives list relocation');await click(a,'[data-close=groupsDialog]');
 await settings(a);await category(a,'profile');await a.locator('#displayName').fill('مدیر آزمایشی');await click(a,'#profileForm button');await a.locator('#myName').filter({hasText:'مدیر آزمایشی'}).waitFor();ok(true,'profile save works inside new account category');await click(a,'[data-close=settingsDialog]');
 await click(a,'#adminButton');await a.locator('#adminDialog[open]').waitFor();for(const tab of['users','invites','health','devices','connection','updates']){await click(a,`[data-admin-tab=${tab}]`);ok(await a.locator(`[data-admin-pane=${tab}]`).isVisible(),'admin category '+tab+' remains reachable');}await click(a,'[data-close=adminDialog]');
 await a.screenshot({path:process.env.RAHA_UI_SCREENSHOT||'/tmp/raha131-desktop.png'});await b.screenshot({path:'/tmp/raha131-touch.png'});
 const cleared=await b.evaluate(async()=>{
  const {Groups}=await import('./assets/groups.js');let current={me:{id:'race-test'},keys:{}},resume;
  const g=Object.create(Groups.prototype);Object.assign(g,{identity:()=>current,owner:'race-test',counts:new Map([['race-group',0]]),announce:()=>new Promise(resolve=>resume=resolve)});
  const pending=g.receive([{id:'race-group',last_post:1,unread:1,title:'must not reappear'}]);current={me:null,keys:null};document.getElementById('sidebarGroupList').replaceChildren();resume();await pending;return document.getElementById('sidebarGroupList').children.length===0;
 });ok(cleared,'a delayed group notification cannot restore group titles after vault lock');
 ok(errors.length===0,'no browser JavaScript exceptions: '+errors.join('; '));console.log('Release 0.13.1 UI checks passed: '+n);
}finally{await browser.close();}
