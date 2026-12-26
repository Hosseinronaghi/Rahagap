import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require('playwright'),base=process.env.RAHA_TEST_URL;
if(process.env.RAHA_E2E!=='1'||!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Fresh isolated local test installation required');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true}),context=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 Android 17 RahaGapAndroid/0.9.3'}),page=await context.newPage();
let checks=0;const errors=[],ok=(v,l)=>{assert.ok(v,l);checks++;console.log('PASS: '+l);};page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
await page.addInitScript(()=>{window.uiPackets=[];window.RahaUI={postMessage:raw=>uiPackets.push(JSON.parse(raw))};});
const fill=async(values)=>{for(const [id,v]of Object.entries(values))await page.locator('#'+id).fill(v);};
try{
 await page.goto(base);await page.waitForURL('**/install.php');await fill({setupToken:process.env.RAHA_SETUP_TOKEN,adminUsername:'test_admin',adminPassword:'admin password 12345',adminConfirm:'admin password 12345',adminVault:'admin private vault 123',adminVaultConfirm:'admin private vault 123'});await page.locator('#installSubmit').click();await page.locator('#installRecovery').waitFor();await page.locator('#installSaved').check();await page.locator('#enterApp').click();await page.locator('#unlock').waitFor();
 ok(await page.evaluate(()=>document.documentElement.classList.contains('native-app')),'native viewport rules activate from Android user-agent before native injection');
 await page.setViewportSize({width:393,height:360});await fill({unlockPass:'admin private vault 123'});await page.locator('#unlockPass').focus();await page.keyboard.press('Enter');await page.locator('#chat').waitFor();
 ok(await page.evaluate(()=>document.activeElement.id!=='unlockPass'),'hidden vault password field loses focus at chat transition');
 ok(await page.evaluate(()=>uiPackets.some(p=>p.screen==='chat')),'chat transition signals the native renderer');
 ok(await page.evaluate(()=>uiPackets.every(p=>Object.keys(p).length===1&&['auth','unlock','chat'].includes(p.screen))),'UI bridge sends only screen identifiers, no passwords or keys');
 for(const size of [{width:393,height:360},{width:393,height:852},{width:320,height:640},{width:900,height:600}]){
  await page.setViewportSize(size);await page.waitForTimeout(50);
  const bounds=await page.evaluate(()=>{const r=document.querySelector('#chat').getBoundingClientRect(),side=document.querySelector('.sidebar').getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:r.height,width:r.width,viewHeight:innerHeight,viewWidth:innerWidth,sideTop:side.top,sideHeight:side.height,scroll:scrollY};});
  ok(bounds.height>0&&Math.abs(bounds.top)<2&&Math.abs(bounds.bottom-bounds.viewHeight)<2&&bounds.width<=bounds.viewWidth+1&&bounds.scroll===0,'chat stays inside native viewport '+size.width+'x'+size.height);
  ok(bounds.sideHeight>0&&bounds.sideTop>=0,'friends sidebar remains visible '+size.width+'x'+size.height);
 }
 await page.setViewportSize({width:393,height:852});await page.locator('#adminButton').click();ok(await page.locator('#adminDialog').isVisible(),'management remains available after the vault transition');await page.locator('[data-close=adminDialog]').click();
 await page.locator('#openSettings').click();await page.locator('#logout').click();await page.locator('#auth').waitFor();ok(await page.locator('#authSubmit').isVisible(),'logout returns to a visible login screen');
 await fill({username:'test_admin',password:'admin password 12345'});await page.locator('#authSubmit').click();await page.locator('#unlock').waitFor();await fill({unlockPass:'admin private vault 123'});await page.locator('#unlockForm button').click();await page.locator('#chat').waitFor();ok(true,'second login and vault unlock still show chat');
 ok(errors.length===0,'no uncaught native-layout JavaScript errors');console.log('Native layout browser checks: '+checks+' passed.');
}finally{await browser.close();}
