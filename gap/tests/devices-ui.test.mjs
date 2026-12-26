// Run after ui.test.mjs on the same isolated local database.
import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.RAHA_TEST_URL||'http://127.0.0.1:19388/gap/';
if(process.env.RAHA_E2E!=='1'||!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('Local isolated tests only');
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});let checks=0;const errors=[];
const ok=(value,label)=>{assert.ok(value,label);checks++;console.log('PASS: '+label)};
try{
 const owner=await browser.newContext(),app=await browser.newContext(),plain=await browser.newContext();const page=await owner.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('#username').fill('test_admin');await page.locator('#password').fill('admin password 12345');await page.locator('#authSubmit').click();await page.locator('#unlock').waitFor({state:'visible'});await page.locator('#unlockPass').fill('admin private vault 123');await page.locator('#unlockForm button').click();await page.locator('#chat').waitFor({state:'visible'});
 await page.locator('#adminButton').click();await page.locator('#adminDialog summary').filter({hasText:'دسترسی اپ اندروید'}).click();ok(!await page.locator('#androidEnabled').isChecked(),'app access is opt-in by server owner');
 const endpoint=new URL('app.php',base).href;
 let response=await app.request.post(endpoint,{data:{action:'activate',code:'A'.repeat(32),label:'test'}});ok(response.status()===403,'activation denied before owner enables access');
 const enabled=page.waitForResponse(r=>r.url().endsWith('api.php')&&r.request().postDataJSON()?.action==='app_toggle');await page.locator('#androidEnabled').check();await enabled;
 await page.locator('#makeAppCode').click();await page.waitForFunction(()=>/^[A-F0-9]{32}$/.test(document.getElementById('appCode').textContent));const code=await page.locator('#appCode').textContent();ok(code.length===32,'owner generates an independent 128-bit activation code');ok(await page.locator('#appCodeQR').isVisible(),'activation QR generated locally');
 response=await app.request.post(endpoint,{data:{action:'activate',code,label:'اندروید آزمایشی'}});assert.equal(response.status(),200);const device=await response.json();ok(device.token.length===64&&device.device.id.length===32,'stateless activation returns device authorization');
 response=await plain.request.post(endpoint,{data:{action:'activate',code,label:'replay'}});ok(response.status()===403,'used activation code rejected over HTTP');
 response=await app.request.post(endpoint,{data:{action:'status'},headers:{Authorization:'Bearer '+device.token}});ok(response.status()===200,'device status authenticates independently of user login');
 response=await app.request.post(endpoint,{data:{action:'status'}});ok(response.status()===403,'device status rejects a missing bearer');
 await app.addCookies([{name:'raha_device',value:device.token,url:base,httpOnly:true,sameSite:'Strict'}]);response=await app.request.post(new URL('api.php',base).href,{data:{action:'status'}});ok(response.status()===200,'authorized app can reach normal account API');
 await page.locator('#androidEnabled').uncheck();await page.waitForTimeout(400);response=await app.request.post(endpoint,{data:{action:'status'},headers:{Authorization:'Bearer '+device.token}});ok(response.status()===403,'global off switch blocks registered devices');
 await page.locator('#androidEnabled').check();await page.waitForTimeout(400);await page.locator('#appDeviceList .admin-user').filter({hasText:'اندروید آزمایشی'}).waitFor();page.once('dialog',d=>d.accept());await page.locator('#appDeviceList .admin-user').filter({hasText:'اندروید آزمایشی'}).getByRole('button',{name:'لغو دسترسی'}).click();await page.waitForFunction(()=>document.getElementById('appDeviceList').textContent.includes('لغوشده'));
 response=await app.request.post(new URL('api.php',base).href,{data:{action:'status'}});ok(response.status()===403,'revoked device cookie is rejected at account API boundary');response=await plain.request.post(new URL('api.php',base).href,{data:{action:'status'}});ok(response.status()===200,'separate web access stays available after app revocation');
 await page.locator('[data-close="adminDialog"]').click();await page.locator('#openSettings').click();await page.locator('#themeSelect').selectOption('dark');ok(await page.evaluate(()=>document.documentElement.dataset.theme==='dark'),'dark theme selection applies');await page.locator('#themeSelect').selectOption('light');ok(await page.evaluate(()=>document.documentElement.dataset.theme==='light'),'light theme selection applies');await page.locator('#themeSelect').selectOption('system');ok(await page.locator('#themeSelect').inputValue()==='system','system theme preference available');
 ok(!await page.locator('#relayOnly').isChecked(),'new installs default to optional direct connectivity');
 ok(!await page.locator('body').textContent().then(t=>t.includes('اتصال ممکن است IP را به مخاطب نشان دهد.')),'requested IP sentence removed from interface');
 ok(errors.length===0,'device management produces no uncaught JS errors');
 console.log('Device browser checks: '+checks+' passed.');
}finally{await browser.close()}
