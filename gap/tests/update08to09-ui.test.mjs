import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {spawn} from 'node:child_process';import {readFileSync,existsSync} from 'node:fs';import {createHash} from 'node:crypto';
if(process.env.RAHA_E2E!=='1'||!process.env.RAHA_UPGRADE_ROOT)throw Error('Explicit isolated upgrade root required');
const root=process.env.RAHA_UPGRADE_ROOT,base='http://127.0.0.1:19397/gap/',zip=process.env.RAHA_UPGRADE_ZIP;
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const web=spawn(process.env.PHP_BIN||'php',['-S','127.0.0.1:19397','-t',root+'/public_html'],{stdio:'ignore'});
for(let i=0;i<50;i++){try{await fetch(base);break}catch{await new Promise(r=>setTimeout(r,100))}}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,headless:true});let checks=0;const ok=(v,l)=>{assert.ok(v,l);checks++;console.log('PASS: '+l)};
try{
 const context=await browser.newContext(),api=async(action,data={})=>{const r=await context.request.post(base+'api.php',{data:{action,...data}});assert.equal(r.status(),200,await r.text());return r.json()};
 const status=await api('status'),login=await api('login',{csrf:status.csrf,username:'test_admin',password:'migration login 123'}),before=login.user;
 const old=(await api('status'));ok(old.version==='0.8.0','test starts with actual 0.8 server code');
 const config=readFileSync(root+'/gap/config.php'),secret=readFileSync(root+'/gap/secrets.json');
 const response=await context.request.post(base+'update.php',{multipart:{action:'stage',csrf:old.csrf,password:'migration login 123',backup_ack:'yes',sha256:createHash('sha256').update(readFileSync(zip)).digest('hex'),package:{name:'Raha-Gap-Update-0.9.0.zip',mimeType:'application/zip',buffer:readFileSync(zip)}}});assert.equal(response.status(),200,await response.text());ok(true,'0.8 updater validates genuine 0.9 ZIP and SHA-256');
 for(const action of ['apply','finish']){const r=await context.request.post(base+'update.php',{form:{action,csrf:old.csrf}});assert.equal(r.status(),200,await r.text())}
 const current=await api('status');ok(current.version==='0.9.0','new code finishes migration and responds as 0.9');
 ok(current.user.public_key===before.public_key&&current.user.signing_public_key===before.signing_public_key&&current.user.encrypted_private_key===before.encrypted_private_key,'upgrade preserves encryption/signing identity and encrypted vault');ok(config.equals(readFileSync(root+'/gap/config.php'))&&secret.equals(readFileSync(root+'/gap/secrets.json')),'existing private config and HMAC secrets preserved byte-for-byte');ok(!existsSync(root+'/gap/maintenance.lock'),'maintenance lock cleared after successful migration');
 const devices=await api('app_admin',{csrf:current.csrf});ok(devices.enabled===false&&devices.devices.length===0,'new device authorization is disabled until owner opts in');
 const page=await context.newPage();await page.goto(base);await page.locator('#unlock').waitFor();await page.locator('#unlockPass').fill('different vault password A');await page.locator('#unlockForm button').click();await page.locator('#chat').waitFor();ok(true,'existing account unlocks unchanged vault in the updated web UI');
 console.log('0.8-to-0.9 upgrade browser checks: '+checks+' passed.');
}finally{await browser.close();web.kill()}
