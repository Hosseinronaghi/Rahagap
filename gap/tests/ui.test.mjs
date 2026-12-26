// Real HTTP/PHP/MySQL browser checks. Use only a fresh, isolated test installation.
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {mkdirSync} from 'node:fs';import {spawn} from 'node:child_process';import {once} from 'node:events';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.RAHA_TEST_URL||(process.env.RAHA_START_SERVER==='1'?'http://127.0.0.1:19389/gap/':'http://127.0.0.1:19388/gap/');
if(process.env.RAHA_E2E!=='1'||!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw new Error('Use RAHA_E2E=1 and a fresh local test installation; never run on production.');
let web=null;
if(process.env.RAHA_START_SERVER==='1'){web=spawn(process.env.PHP_BIN||'php',['-S',new URL(base).host,'-t',fileURLToPath(new URL('../../public_html/',import.meta.url))],{stdio:'ignore'});for(let i=0;i<50;i++){try{await fetch(base);break;}catch{await new Promise(r=>setTimeout(r,100));}}}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,headless:true}),errors=[];let checks=0;
const ok=(value,label)=>{assert.ok(value,label);checks++;console.log('PASS: '+label);};
const adminContext=await browser.newContext({viewport:{width:1280,height:900}}),bobContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const admin=await adminContext.newPage(),bob=await bobContext.newPage();
for(const page of [admin,bob]){page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(12000);}
const bump=page=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
const visible=async(page,id)=>{await page.locator('#'+id).waitFor({state:'visible'});if(id==='conversationBody')await page.locator('.connection-options').evaluate(e=>e.open=true);};
const fill=async(page,values)=>{for(const [id,text] of Object.entries(values))await page.locator('#'+id).fill(text);};
let adminRecovery='',bobRecovery='';
try{
 await admin.goto(base);await admin.waitForURL('**/install.php');ok(true,'fresh main page redirects to first-run installer');
 await visible(admin,'installForm');await fill(admin,{setupToken:process.env.RAHA_SETUP_TOKEN||'local-test-setup-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',adminUsername:'test_admin',adminPassword:'admin password 12345',adminConfirm:'admin password 12345',adminVault:'admin private vault 123',adminVaultConfirm:'admin private vault 123'});
 await admin.locator('#installSubmit').click();await visible(admin,'installRecovery');adminRecovery=await admin.locator('#installRecoveryCode').textContent();ok(adminRecovery.length===43,'installer creates administrator and encrypted recovery key');
 await admin.locator('#installSaved').check();await admin.locator('#enterApp').click();await visible(admin,'unlock');
 await fill(admin,{unlockPass:'admin private vault 123'});await admin.locator('#unlockForm button').click();await visible(admin,'chat');
 await admin.locator('#adminButton').click();await visible(admin,'adminDialog');await admin.locator('[data-admin-tab=invites]').click();await admin.locator('#makeInvite').click();await admin.locator('#copyInvite').waitFor({state:'visible'});
 const invitation=await admin.locator('#inviteResult').textContent();ok(/^[A-HJ-NP-Z2-9]{6}$/.test(invitation),'admin invitation is exactly six readable characters');await admin.locator('[data-close="adminDialog"]').click();
 await bob.goto(base);await visible(bob,'auth');await bob.locator('#toggleAuth').click();await fill(bob,{username:'test_bob',password:'bob password 123456',passwordConfirm:'bob password 123456',vaultPassword:'bob private vault 123',vaultConfirm:'bob private vault 123',registerName:'دوست فارسی',invite:invitation});
 await bob.locator('#authSubmit').click();await visible(bob,'recoveryDialog');bobRecovery=await bob.locator('#recoveryCode').textContent();await bob.locator('#recoverySaved').check();await bob.locator('#recoveryDone').click();
 ok(await bob.locator('#chat').isVisible(),'invited member signs up and automatically opens vault');ok(await bob.locator('#adminButton').isHidden(),'complete user list is not exposed to members');
 await bob.locator('#newFriend').click();await fill(bob,{searchUsername:'test_admin'});await bob.locator('#searchForm button').click();await bob.locator('#searchResult button').click();
 await bump(admin);await admin.locator('[data-tab="requests"]').click();await admin.locator('#requestsList button').filter({hasText:'پذیرش'}).click();
 await admin.locator('[data-tab="friends"]').click();await admin.locator('#friendsList .person').click();await visible(admin,'conversationBody');
 ok(await admin.locator('#sendButton').isDisabled(),'new conversation stays locked until trust choice');
 await admin.locator('#clearOnLeave').uncheck();await admin.locator('#standardChat').click();await admin.locator('#sendButton:not([disabled])').waitFor();
 await fill(admin,{messageInput:'سلام، پیام آزمایشی رمزگذاری‌شده'});await admin.locator('#sendButton').click();await admin.locator('#messages').getByText('سلام، پیام آزمایشی رمزگذاری‌شده',{exact:false}).waitFor();
 await bump(bob);await bob.locator('[data-tab="friends"]').click();await bob.locator('#friendsList .person').click();await visible(bob,'conversationBody');
 ok(!(await bob.locator('#messages').textContent()).includes('سلام، پیام'),'strict mode withholds signed plaintext before confirmation');
 await bob.locator('#standardChat').click();await bob.locator('#messages').getByText('سلام، پیام آزمایشی رمزگذاری‌شده',{exact:false}).waitFor();
 ok((await bob.locator('#trustStatus').textContent()).includes('هویت'),'ordinary chat decrypts while preserving identity warning');
 await admin.locator('#openSettings').click();const adminFP=(await admin.locator('#myFingerprint').textContent()).replace(/\s/g,'');await admin.locator('[data-close="settingsDialog"]').click();
 await bob.locator('#verifyPeer').click();await fill(bob,{expectedFingerprint:'A'.repeat(63)});await bob.locator('#verifyForm button').click();await bob.locator('#fingerprintStatus').filter({hasText:'یکسان نیست'}).waitFor();ok(await bob.locator('#fingerprintDialog').isVisible(),'invalid fingerprint error is visible inside the open dialog');ok((await bob.locator('#expectedFingerprint').evaluate(e=>getComputedStyle(e).fontFamily)).includes('monospace'),'fingerprint field uses Latin monospace digits');await fill(bob,{expectedFingerprint:adminFP.replace(/[02468]/g,c=>'۰۱۲۳۴۵۶۷۸۹'[Number(c)]).replace(/[13579]/g,c=>'٠١٢٣٤٥٦٧٨٩'[Number(c)])});ok((await bob.locator('#expectedFingerprint').inputValue())===adminFP,'localized pasted digits are converted to ASCII in the fingerprint field');await bob.locator('#verifyForm button').click();await bob.locator('#trustLabel').filter({hasText:'تأییدشده'}).waitFor();
 await bob.locator('#messages').getByText('سلام، پیام آزمایشی رمزگذاری‌شده',{exact:false}).waitFor();
 ok((await bob.locator('#messages').textContent()).includes('سلام، پیام'),'out-of-band fingerprint upgrades existing conversation without losing messages');
 await bob.locator('#backToList').click();await bob.locator('#openSettings').click();await fill(bob,{displayName:'نام نمایشی جدید'});await bob.locator('#profileForm button').click();
 await bob.locator('#myName').getByText('نام نمایشی جدید',{exact:true}).waitFor();
 ok((await bob.locator('#myName').textContent())==='نام نمایشی جدید','profile display name is separate from username');
 const bobFP=(await bob.locator('#myFingerprint').textContent()).replace(/\s/g,'');
 ok(await bob.locator('#myQR').evaluate(canvas=>canvas.width===246&&canvas.height===246),'full fingerprint is rendered as local QR');
 await bob.locator('[data-close="settingsDialog"]').click();await bob.locator('#themeToggle').click();
 ok(await bob.evaluate(()=>['dark','light'].includes(document.documentElement.dataset.theme)),'theme toggle works');
 ok(await bob.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile list has no horizontal overflow');
 await bob.locator('#friendsList .person').click();ok(await bob.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile conversation has no horizontal overflow');
 await bob.locator('#peerOptions').click();bob.once('dialog',d=>d.accept());await bob.locator('#blockPeer').click();await bob.locator('#peerDialog').waitFor({state:'hidden'});
 ok(await bob.locator('#sendButton').isDisabled(),'blocking disables fresh sends');
 await bob.locator('#openSettings').click();await bob.locator('#settingsDialog summary').filter({hasText:'کاربران مسدودشده'}).click();await bob.locator('#loadBlocked').click();await bob.locator('#blockedList button').click();await bob.locator('[data-close="settingsDialog"]').click();
 await bob.locator('#newFriend').click();await fill(bob,{searchUsername:'test_admin'});await bob.locator('#searchForm button').click();await bob.locator('#searchResult button').click();
 await bump(admin);await admin.locator('[data-tab="requests"]').click();await admin.locator('#requestsList button').filter({hasText:'پذیرش'}).click();
 if(await bob.locator('#backToList').isVisible())await bob.locator('#backToList').click();
 await bob.locator('#openSettings').click();await bob.locator('#logout').click();await visible(bob,'auth');
 await bob.locator('#forgotPassword').click();await fill(bob,{resetUsername:'test_bob',resetCode:bobRecovery,resetPassword:'new bob password 123456',resetConfirm:'new bob password 123456',resetVault:'new bob private vault 123',resetVaultConfirm:'new bob private vault 123'});await bob.locator('#resetForm button').click();await visible(bob,'recoveryDialog');
 const rotated=await bob.locator('#recoveryCode').textContent();ok(rotated.length===43&&rotated!==bobRecovery,'password recovery rotates recovery key');await bob.locator('#recoverySaved').check();await bob.locator('#recoveryDone').click();
 await fill(bob,{username:'test_bob',password:'new bob password 123456'});await bob.locator('#authSubmit').click();await visible(bob,'unlock');await fill(bob,{unlockPass:'new bob private vault 123'});await bob.locator('#unlockForm button').click();await visible(bob,'chat');
 await bob.locator('[data-tab="friends"]').click();await bob.locator('#friendsList .person').click();await bob.locator('#messages').getByText('سلام، پیام آزمایشی رمزگذاری‌شده',{exact:false}).waitFor();
 ok((await bob.locator('#trustLabel').textContent()).includes('تأییدشده'),'recovery preserves fingerprint trust and decrypts historical messages');
 await bob.locator('#backToList').click();await bob.locator('#openSettings').click();ok((await bob.locator('#myFingerprint').textContent()).replace(/\s/g,'')===bobFP,'recovery preserves original account fingerprint');await bob.locator('[data-close="settingsDialog"]').click();
 const manifest=await bob.evaluate(async()=>fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json()));ok(manifest.display==='standalone'&&manifest.icons.some(i=>i.sizes==='512x512'),'home-screen manifest and icons are present');
 await bob.evaluate(()=>navigator.serviceWorker.ready);const cached=await bob.evaluate(async()=>{const keys=await caches.keys(),urls=[];for(const k of keys)for(const r of await(await caches.open(k)).keys())urls.push(r.url);return urls;});
 ok(cached.length>5&&!cached.some(url=>/api\.php|index\.php|upgrade\.php|install\.php/.test(url)),'service worker caches only static assets, never API or account HTML');
 if(process.env.RAHA_QA_DIR){if(await bob.locator('#friendsList .person').isVisible())await bob.locator('#friendsList .person').click();mkdirSync(process.env.RAHA_QA_DIR,{recursive:true});await admin.screenshot({path:process.env.RAHA_QA_DIR+'/desktop.png'});await bob.screenshot({path:process.env.RAHA_QA_DIR+'/mobile.png'});}
 if(web){const stopped=once(web,'exit');web.kill('SIGTERM');await stopped;}else await bobContext.setOffline(true);await bob.reload();await bob.getByText('ارتباط اینترنت برقرار نیست',{exact:true}).waitFor();ok(true,'offline reload shows generic offline screen without account data');
 ok(errors.length===0,'no uncaught browser JavaScript errors: '+errors.join('; '));
 console.log('Real browser checks: '+checks+' passed.');
}catch(error){console.error('BROWSER FAILURE',error.message);if(process.env.RAHA_QA_DIR){mkdirSync(process.env.RAHA_QA_DIR,{recursive:true});await admin.screenshot({path:process.env.RAHA_QA_DIR+'/failed-desktop.png'});await bob.screenshot({path:process.env.RAHA_QA_DIR+'/failed-mobile.png'});}throw error;}
finally{web?.kill('SIGTERM');await browser.close();}
