import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {resolve,join} from 'node:path';
const root=fileURLToPath(new URL('../../public_html/gap/',import.meta.url));
const server=createServer((req,res)=>{try{const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!path.startsWith(root))throw Error();const content=readFileSync(path);res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(content);}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/',{chromium}=createRequire(import.meta.url)('playwright'),browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});let n=0;const ok=(v,s)=>{assert.ok(v,s);n++;console.log('PASS: '+s);};
try{
 const page=await browser.newPage();let staged=false,maintenance=false,delayed=false,releaseStage;
 await page.route('**/update.php',async route=>{const data=route.request().postData()||'',action=data.match(/name="action"\r\n\r\n([^\r]+)/)?.[1];let value;
  if(action==='status')value={version:'1.0.0',schema:'13',staged_version:staged?'1.0.1':null,maintenance,can_finish:maintenance,can_apply:staged&&!maintenance};
  else if(action==='stage'){if(delayed)await new Promise(resolve=>releaseStage=resolve);staged=true;value={version:'1.0.1',count:2};}
  else if(action==='apply'){maintenance=true;await route.abort('failed');return;}
  else if(action==='finish'){maintenance=false;staged=false;value={ok:true,version:'1.0.1'};}
  else throw Error('unexpected action '+action);
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
 });
 await page.goto(base+'offline.html');const html=readFileSync(join(root,'index.php'),'utf8').replace(/^[\s\S]*?\?>/,'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');await page.setContent(html);
 await page.evaluate(async()=>{const {initUpdater}=await import('./assets/update-ui.js');initUpdater(()=>'test-csrf',()=>{});document.querySelector('[data-admin-pane=updates]').hidden=false;document.getElementById('adminDialog').showModal();});
 await page.locator('[data-admin-tab=updates]').click();await page.locator('#installedVersion').filter({hasText:'1.0.0'}).waitFor();ok(true,'current version loads without uploading a package');
 const choose=async name=>page.locator('#updatePackage').setInputFiles({name,mimeType:'application/zip',buffer:Buffer.from('test fixture')});
 await choose('a.zip');await page.locator('#updateHash').fill('a'.repeat(64));await page.locator('#updatePassword').fill('test password');await page.locator('#updateBackup').check();await page.locator('#prepareUpdate').click();await page.locator('#applyUpdate').waitFor();ok(await page.locator('#candidateVersion').textContent()==='1.0.1','reviewed candidate version is shown separately');
 await choose('b.zip');ok(await page.locator('#applyUpdate').isHidden(),'changing ZIP invalidates install approval');await page.locator('#refreshUpdateStatus').click();await page.waitForTimeout(100);ok(await page.locator('#applyUpdate').isHidden(),'refresh cannot re-enable a superseded staged package');
 delayed=true;await page.locator('#updatePassword').fill('test password');await page.locator('#prepareUpdate').click();for(let i=0;i<50&&!releaseStage;i++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseStage);await page.locator('#updateHash').fill('b'.repeat(64));releaseStage();await page.locator('#prepareUpdate:not(:disabled)').waitFor();ok(await page.locator('#applyUpdate').isHidden(),'late stage response cannot approve a changed form');
 delayed=false;await page.locator('#updatePassword').fill('test password');await page.locator('#prepareUpdate').click();await page.locator('#applyUpdate').waitFor();await page.locator('#applyUpdate').click();await page.locator('#finishUpdate').waitFor();ok(await page.locator('#applyUpdate').isHidden(),'lost installation response offers finish after checking actual maintenance state');
 console.log('Update state UI checks passed: '+n);
}finally{await browser.close();await new Promise(r=>server.close(r));}
