import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.RAHA_TEST_URL;
if(process.env.RAHA_E2E!=='1'||new URL(base).hostname!=='127.0.0.1')throw Error('Local isolated test installation only');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});
try{
 const page=await browser.newPage();
 await page.goto(new URL('offline.html',base).href);
 const state=await page.evaluate(async()=>{
  const {Groups}=await import('./assets/groups.js');
  const dialog=document.createElement('dialog'),panel=document.createElement('div'),events=[];
  dialog.id='groupsDialog';panel.id='groupMessages';dialog.append(panel);document.body.replaceChildren(dialog);
  panel.style.width='300px';panel.style.height='80px';panel.style.overflow='auto';panel.style.display='block';dialog.showModal();
  const g=Object.create(Groups.prototype);Object.assign(g,{serial:1,current:{id:5},read:0,delivered:0,after:7,rows:new Map(),api:async(_,x)=>events.push([x.post_id,x.read])});
  for(let id=1;id<=7;id++){
   const row=document.createElement('div');row.style.height='80px';row.textContent='original '+id;
   Object.assign(row.dataset,{uuid:String(id),post:String(id),expiry:new Date(Date.now()+60000).toISOString()});
   panel.append(row);g.rows.set(String(id),{row});
  }
  const quote=document.createElement('button');quote.dataset.quoteFor='1';quote.textContent='original 1';panel.lastChild.append(quote);
  await g.ackVisible(1);await g.ackVisible(1);
  panel.scrollTop=panel.scrollHeight;await g.ackVisible(1);
  for(const row of [...panel.children].slice(0,6))row.dataset.expiry='2020-01-01T00:00:00Z';
  g.expire();
  return {events,count:panel.children.length,stored:g.rows.size,leaked:panel.textContent.includes('original 1')};
 });
 assert.deepEqual(state.events,[[1,true],[7,false],[7,true]]);
 assert.deepEqual([state.count,state.stored,state.leaked],[1,1,false]);
 console.log('PASS: visible group read, delivery and deduplication; six simultaneous expirations and quote redaction');
}finally{await browser.close();}
