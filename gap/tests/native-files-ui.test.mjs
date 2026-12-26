// Exercises the exact JS bridge embedded by the Android client, against the real web app.
import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
if(process.env.RAHA_E2E!=='1')throw Error('Isolated local test only');const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),base='http://127.0.0.1:19394/gap/';
const web=spawn(process.env.PHP_BIN||'php',['-S','127.0.0.1:19394','-t',fileURLToPath(new URL('../../public_html/',import.meta.url))],{stdio:'ignore'});for(let i=0;i<50;i++){try{await fetch(base);break}catch{await new Promise(r=>setTimeout(r,100))}}
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});let checks=0;const ok=(v,l)=>{assert.ok(v,l);checks++;console.log('PASS: '+l)};
try{
 const ca=await browser.newContext(),cb=await browser.newContext(),a=await ca.newPage(),b=await cb.newPage();for(const p of[a,b])p.setDefaultTimeout(15000);
 for(const [p,name,password]of[[a,'test_admin','different vault password A'],[b,'test_member','different vault password B']]){await p.goto(base);await p.locator('#username').fill(name);await p.locator('#password').fill(password);await p.locator('#authSubmit').click();await p.locator('#unlock').waitFor();await p.locator('#unlockPass').fill(password);await p.locator('#unlockForm button').click();await p.locator('#chat').waitFor();await p.locator('[data-tab="friends"]').click();await p.locator('#friendsList .person').click();await p.locator('#standardChat').click();}
 await a.locator('.connection-options').evaluate(e=>e.open=true);await a.locator('#clearOnLeave').uncheck();
 const source=readFileSync(new URL('../../android/app/src/main/java/ir/raha/gap/MainActivity.kt',import.meta.url),'utf8');
 const js=source.match(/v\.evaluateJavascript\("""([\s\S]*?)"""\.trimIndent\(\),null\)/)[1].replaceAll('$webTheme','dark');
 await b.evaluate(()=>{window.__exports=[];window.RahaFiles={postMessage:m=>window.__exports.push(JSON.parse(m))}});await b.evaluate(js);
 const bytes=Buffer.alloc(2097152);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
 await a.locator('#fileInput').setInputFiles({name:'native-roundtrip.bin',mimeType:'application/octet-stream',buffer:bytes});await b.locator('#messages button').filter({hasText:'دریافت فایل'}).waitFor();await b.locator('#messages button').filter({hasText:'دریافت فایل'}).click();await b.waitForFunction(()=>__exports.length===1);
 const exported=await b.evaluate(()=>__exports[0]);ok(exported.name==='native-roundtrip.bin'&&Buffer.from(exported.data,'base64').equals(bytes),'stored encrypted file exports exactly 2 MiB through the real Android JS bridge');
 ok(await b.evaluate(()=>document.documentElement.dataset.theme==='dark'),'native theme event coordinates web appearance');
 await b.locator('#backToList').click();await b.locator('#openSettings').click();await b.locator('#recoveryCurrentPass').fill('different vault password B');await b.locator('#recoverySetupForm button').click();await b.locator('#recoveryDialog').waitFor();const code=await b.locator('#recoveryCode').textContent();await b.locator('#downloadRecovery').click();await b.waitForFunction(()=>__exports.length===2);
 const recovery=await b.evaluate(()=>__exports[1]);ok(recovery.name==='raha-gap-recovery.txt'&&Buffer.from(recovery.data,'base64').toString().includes(code),'recovery file reaches the same native export bridge without a detached-anchor failure');
 console.log('Native export bridge browser checks: '+checks+' passed.');
}finally{await browser.close();web.kill()}
