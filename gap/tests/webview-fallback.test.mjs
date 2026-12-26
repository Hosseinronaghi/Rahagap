import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.RAHA_TEST_URL;
if(process.env.RAHA_E2E!=='1'||new URL(base).hostname!=='127.0.0.1')throw Error('Local isolated installation only');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});
try{
 const p=await browser.newPage({viewport:{width:320,height:590},userAgent:'Mozilla/5.0 Android RahaGapAndroid/1.1.0',hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>Object.defineProperty(crypto,'randomUUID',{value:undefined}));
 await p.goto(base);
 const password='different vault password B';
 await p.locator('#username').fill('test_member');await p.locator('#password').fill(password);await p.locator('#authSubmit').tap();
 await p.locator('#unlockPass').fill(password);await p.locator('#unlockForm button').tap();await p.locator('#chat').waitFor();
 assert(await p.locator('html.native-app.native-fallback').count());
 assert(!await p.locator('#nativeAppSettings').isVisible());
 assert(!await p.locator('.brand-title').first().isVisible());
 for(const key of ['friends','requests','friends']){
  const tab=p.locator('[data-tab='+key+']');await tab.tap();assert.equal(await tab.getAttribute('aria-pressed'),'true');
 }
 await p.locator('#openSettings').tap();await p.locator('#settingsDialog[open]').waitFor();
 const back=()=>p.evaluate(()=>window.dispatchEvent(new Event('raha-native-back',{cancelable:true})));
 assert.equal(await back(),false);await p.locator('#settingsDialog').waitFor({state:'hidden'});
 assert.equal(await back(),true);assert.deepEqual(errors,[]);
 console.log('PASS: narrow Android simulation, missing bridge and randomUUID, single brand, friend and request taps, modal and root back');
}finally{await browser.close();}
