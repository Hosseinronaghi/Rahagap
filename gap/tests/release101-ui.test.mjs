import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright'),base=process.env.RAHA_TEST_URL;
if(process.env.RAHA_E2E!=='1'||new URL(base).hostname!=='127.0.0.1')throw Error('Isolated localhost only');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']}),errors=[];
const desktop=await browser.newContext({viewport:{width:1280,height:900}}),native=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 Android 17 RahaGapAndroid/1.0.1'});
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
 for(const [p,fp]of[[a,fb],[b,fa]]){await click(p,'[data-tab=friends]');await click(p,'#friendsList .person');await click(p,'#standardChat');await click(p,'#trustButton');await p.locator('#expectedFingerprint').fill(fp);await click(p,'#verifyForm button');await p.waitForFunction(()=>document.getElementById('trustLabel').textContent.includes('تأییدشده'));}
 await click(a,'#openChatSettings');await a.locator('#clearOnLeave').uncheck();await click(a,'[data-close=chatSettings]');
 await a.locator('#messageInput').fill('آزمون چیدمان ۱۳.۱');await click(a,'#sendButton');await b.locator('#messages').getByText('آزمون چیدمان ۱۳.۱',{exact:true}).waitFor();ok(true,'a real encrypted message still reaches the touch client');
 for(let i=0;i<25;i++){
  const text='تاریخچه خط '+i+' · '+'متن نمونه برای ارتفاع پیام. '.repeat(4);
  await b.locator('#messageInput').fill(text);await click(b,'#sendButton:not([disabled])');
 }
 await b.locator('#messages .bubble').filter({hasText:'تاریخچه خط 24 ·'}).waitFor({timeout:45000});
 await b.evaluate(()=>document.documentElement.style.setProperty('--reading-scale','1.3'));
 await b.setViewportSize({width:320,height:395});
 const narrow=await b.evaluate(()=>{const y=e=>e.getBoundingClientRect(),m=y(document.querySelector('#messages')),c=y(document.querySelector('#sendForm'));
  return m.height>115&&c.bottom<=innerHeight&&document.querySelector('.conversation-header').scrollWidth<=320&&visualViewport.scale===1;});
 ok(narrow,'short 320px Android-style viewport with 130% text leaves visible message area and composer');
 await b.locator('#messages').evaluate(e=>{e.scrollTop=140;});
 await a.locator('#messageInput').fill('پیام تازه هنگام مرور');await click(a,'#sendButton:not([disabled])');
 await b.locator('#newMessages').waitFor();ok(await b.locator('#messages').evaluate(e=>e.scrollTop<240),'new delivery preserves the older scroll position');
 await click(b,'#newMessages');ok(await b.locator('#messages').evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight<5),'new message control jumps to latest');
 await b.setViewportSize({width:393,height:852});
 await b.reload();await b.locator('#unlock').waitFor();await b.locator('#unlockPass').fill('different vault password B');await click(b,'#unlockForm button');await b.locator('#chat').waitFor();await click(b,'[data-tab=friends]');await click(b,'#friendsList .person');await b.locator('#messages .bubble').first().waitFor();
 const loaded=await b.locator('#messages .bubble').count();
 await click(b,'#openChatSearch');await b.locator('#messageSearch').fill('تاریخچه خط 0 ·');await click(b,'#searchHistory');await b.locator('#chatSearchResults button').filter({hasText:'تاریخچه خط 0 ·'}).waitFor();
 ok(await b.locator('#messages .bubble').count()===loaded,'history finds an older encrypted message without inserting it into chat');await click(b,'[data-close=chatSearch]');
 await desktop.setOffline(true);await a.locator('#messageInput').fill('صف بدون اینترنت');await click(a,'#sendButton:not([disabled])');await a.locator('#outbox').getByText('در صف · منتظر اتصال اینترنت').waitFor();ok(true,'offline draft shows explicit queued state');
 await desktop.setOffline(false);await click(a,'#outbox button:has-text("تلاش دوباره")');await b.locator('#messages').getByText('صف بدون اینترنت',{exact:true}).waitFor({timeout:30000});ok(true,'retry sends the same queued message');
 await click(a,'#backToList');await click(b,'#backToList');await click(a,'#openGroups');await click(a,'#createGroup');await a.locator('#groupTitle').fill('جمع دوستان');await a.locator('#groupFriends input').check();await click(a,'#groupCreateForm button');await a.locator('#groupList').getByText('جمع دوستان',{exact:true}).waitFor();await click(a,'[data-close=groupsDialog]');ok(await a.locator('#sidebarGroupList').getByText('جمع دوستان',{exact:true}).isVisible(),'new group appears inside the group tab');
 await click(b,'#openGroups');await b.locator('#sidebarGroupList .person').waitFor();await click(b,'#sidebarGroupList .person');await b.locator('#groupList button').filter({hasText:'پذیرش دعوت'}).tap();await b.locator('#groupList button').filter({hasText:'بازکردن'}).tap();ok(await b.locator('#groupActiveTitle').textContent()==='جمع دوستان','touch client accepts and opens group from navigation pane');await click(b,'[data-close=groupsDialog]');
 await a.locator('#sidebarGroupList .person').click();await a.locator('#groupList button').filter({hasText:'بازکردن'}).click();await a.locator('#groupMessage').fill('پیام گروه پس از اصلاح ظاهر');await click(a,'#groupSendForm button.primary');await a.locator('#groupMessages').getByText('پیام گروه پس از اصلاح ظاهر',{exact:true}).waitFor();ok(true,'encrypted group sending survives list relocation');let lost=false;await a.route('**/api.php',async route=>{const data=route.request().postDataJSON();if(!lost&&data.action==='group_send'){lost=true;await route.fetch();await route.abort('failed');}else await route.continue();});
 await a.locator('#groupMessage').fill('network response lost exactly once');await click(a,'#groupSendForm button.primary');await a.locator('#groupSendForm button.primary').filter({hasText:'تلاش دوباره'}).waitFor();ok(await a.locator('#groupMessage').evaluate(e=>e.readOnly),'ambiguous group submission freezes exact pending payload');await click(a,'#groupSendForm button.primary');await a.locator('#groupMessages').getByText('network response lost exactly once',{exact:true}).waitFor();ok(await a.locator('#groupMessages').getByText('network response lost exactly once',{exact:true}).count()===1,'retry after actual server acceptance shows exactly one group message');await a.unroute('**/api.php');const groupBytes=Buffer.alloc(20*1024*1024,55);await a.locator('#groupMessage').fill('group twenty megabyte verification');await a.locator('#groupFile').setInputFiles({name:'group-20mb.bin',mimeType:'application/octet-stream',buffer:groupBytes});await click(a,'#groupSendForm button.primary');await a.locator('#groupMessages').getByText('group twenty megabyte verification',{exact:true}).waitFor({timeout:60000});await click(b,'#sidebarGroupList .person');const groupRow=b.locator('#groupMessages .bubble').filter({hasText:'group twenty megabyte verification'});await groupRow.waitFor({timeout:30000});const groupDownload=b.waitForEvent('download',{timeout:60000});await groupRow.getByRole('button',{name:'دریافت فایل',exact:true}).tap();const saved=await groupDownload;ok(readFileSync(await saved.path()).equals(groupBytes),'twenty megabyte group attachment decrypts byte-identically for joined member');await click(b,'[data-close=groupsDialog]');

await click(a,'[data-close=groupsDialog]');
 await settings(a);await category(a,'profile');await a.locator('#displayName').fill('مدیر آزمایشی');await click(a,'#profileForm button');await a.locator('#myName').filter({hasText:'مدیر آزمایشی'}).waitFor();ok(true,'profile save works inside new account category');await click(a,'[data-close=settingsDialog]');
 await click(a,'#adminButton');await a.locator('#adminDialog[open]').waitFor();for(const tab of['users','invites','health','devices','connection','updates']){await click(a,`[data-admin-tab=${tab}]`);ok(await a.locator(`[data-admin-pane=${tab}]`).isVisible(),'admin category '+tab+' remains reachable');if(tab==='updates'){await a.waitForFunction(()=>document.getElementById('installedVersion').textContent==='1.0.1');ok(await a.locator('#installedSchema').textContent()==='13','updates show actual current backend version and schema');}}await click(a,'[data-close=adminDialog]');
 await a.screenshot({path:process.env.RAHA_UI_SCREENSHOT||'/tmp/raha131-desktop.png'});await b.screenshot({path:'/tmp/raha131-touch.png'});
 const cleared=await b.evaluate(async()=>{
  const {Groups}=await import('./assets/groups.js');let current={me:{id:'race-test'},keys:{}},resume;
  const g=Object.create(Groups.prototype);Object.assign(g,{identity:()=>current,owner:'race-test',counts:new Map([['race-group',0]]),announce:()=>new Promise(resolve=>resume=resolve)});
  const pending=g.receive([{id:'race-group',last_post:1,unread:1,title:'must not reappear'}]);current={me:null,keys:null};document.getElementById('sidebarGroupList').replaceChildren();resume();await pending;return document.getElementById('sidebarGroupList').children.length===0;
 });ok(cleared,'a delayed group notification cannot restore group titles after vault lock');
 ok(errors.length===0,'no browser JavaScript exceptions: '+errors.join('; '));console.log('Release 1.0.1 UI checks passed: '+n);
}finally{await browser.close();}
