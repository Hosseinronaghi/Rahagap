import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');const base=process.env.RAHA_TEST_URL;if(process.env.RAHA_E2E!=='1'||new URL(base).hostname!=='127.0.0.1')throw Error('Local isolated browser only');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true}),context=await browser.newContext(),page=await context.newPage();
try{
 await page.goto(new URL('offline.html',base).href);
 const tests=await page.evaluate(async()=>{
  const {OfflineQueue}=await import('./assets/offline-queue.js'),q=new OfflineQueue(),a={id:1,public_key:'synthetic-key-a'},b={id:2,public_key:'synthetic-key-b'},key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),other=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),results=[];
  const ok=(condition,name)=>{if(!condition)throw Error(name);results.push(name);};const item={text:'queue secret',encoded:'queue secret',peer:{id:9},row:null,ttl:3600,epoch:1,expires:Date.now()+3600000};
  await q.bind(a,key);q.configure(a.id,{enabled:true,retain:true});await q.save(item);const stored=await q.transaction('readonly',s=>s.getAll());ok(stored.length===1&&stored[0].cipher instanceof ArrayBuffer&&!('key'in stored[0])&&!('text'in stored[0]),'outbox persistence contains cipher and no key/plaintext');
  ok((await q.bind(b,other)).length===0,'another account cannot enumerate or decrypt the first account queue');
  let failed=false;try{await q.bind(a,other);}catch{failed=true;}ok(failed,'wrong vault key cannot decrypt stored queue');
  await q.bind(a,key);await q.transaction('readwrite',s=>{const raw=new Uint8Array(stored[0].cipher);raw[0]^=1;return s.put({...stored[0],cipher:raw.buffer});});failed=false;try{await q.bind(a,key);}catch{failed=true;}ok(failed,'tampered ciphertext fails authentication');await q.purge(a.id);
  await q.bind(a,key);await q.save(item);await q.lock();ok((await q.bind(a,key)).length===1,'explicit retain policy survives lock until unlock');q.configure(a.id,{enabled:true,retain:false});await q.lock();ok((await q.transaction('readonly',s=>s.getAll())).length===0,'default lock policy removes durable queue');
  await q.bind(a,key);await q.save({...item,expires:Date.now()-1});ok((await q.bind(a,key)).length===0&&(await q.transaction('readonly',s=>s.getAll())).length===0,'expired queue record is purged and never restored');
  await q.bind(a,key);const save=q.save(item),lock=q.lock();await Promise.all([save,lock]);ok((await q.transaction('readonly',s=>s.getAll())).length===0,'save racing a lock cannot recreate a purged queue');
  q.configure(a.id,{enabled:true,retain:true});await q.bind(a,key);
  for(const queueId of ['01','02','03'])await q.save({...item,queueId,text:queueId});
  await q.lock();ok((await q.bind(a,key)).map(i=>i.text).join(',')==='01,02,03','three encrypted drafts for one friend survive a retained lock in order');
  await q.remove(a.id,9,'02');ok((await q.bind(a,key)).map(i=>i.text).join(',')==='01,03','discarding one draft preserves its neighbors');
  await q.purge(a.id);
  q.configure(a.id,{enabled:false,retain:false});await q.bind(a,key);await q.save(item);ok((await q.transaction('readonly',s=>s.getAll())).length===0,'outbox remains opt-in');return results;
 });
 for(const label of tests)console.log('PASS: '+label);assert.equal(tests.length,11);console.log('Offline queue checks: 11 passed.');
}finally{await browser.close();}
