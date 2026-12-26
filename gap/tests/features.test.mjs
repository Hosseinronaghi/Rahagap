import test from 'node:test';import assert from 'node:assert/strict';
import {createKeys,unlockKeys,encryptMessage,decryptMessage,encryptFile,decryptFile,checkPasswords} from '../../public_html/gap/assets/crypto.js';
const a={id:1,...await createKeys('eight888')},b={id:2,...await createKeys('eight999')};
const ka=await unlockKeys(a,'eight888'),kb=await unlockKeys(b,'eight999');
const row=await encryptMessage('سلام موقت',a,b,ka.signingKey,{ttl:60,epoch:3});
test('minimum password is eight Unicode code points',()=>{checkPasswords('فارسیفار','فارسیفار');checkPasswords('12345678','12345678');assert.throws(()=>checkPasswords('۱۲۳۴۵۶۷','۱۲۳۴۵۶۷'));});
test('v3 signed message decrypts for both parties',async()=>{for(const [me,peer,key] of [[a,b,ka],[b,a,kb]])assert.equal(await decryptMessage(row,me,peer,key.privateKey,{trusted:true}),'سلام موقت');});
test('expiry, generation and attachment reference reject tampering',async()=>{for(const field of ['expires_at','chat_epoch','attachment_id','purpose']){const bad={...row,[field]:field==='chat_epoch'?4:field==='expires_at'?new Date(Date.now()+3600000).toISOString():crypto.randomUUID()};await assert.rejects(()=>decryptMessage(bad,b,a,kb.privateKey,{trusted:true}));}});
test('invalid self-destruct intervals rejected',async()=>{await assert.rejects(()=>encryptMessage('bad',a,b,ka.signingKey,{ttl:0.5,epoch:1}));});
test('two-megabyte binary file encrypts and decrypts byte for byte',async()=>{
 const bytes=new Uint8Array(20971520);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
 const encrypted=await encryptFile(new File([bytes],'نمونه.bin'));
 assert.equal(encrypted.cipher.length,20971536);assert.deepEqual(new Uint8Array(await decryptFile(encrypted.info,encrypted.cipher)),bytes);
});
test('oversize and empty files rejected before transmission',async()=>{for(const n of [0,20971521])await assert.rejects(()=>encryptFile(new File([new Uint8Array(n)],'bad.bin')));});
test('modified bytes, file ID, key, size and digest are rejected',async()=>{
 const {cipher,info}=await encryptFile(new File(['سلام'],'test.txt'));
 const bad=cipher.slice();bad[0]^=1;await assert.rejects(()=>decryptFile(info,bad));
 for(const patch of [{id:crypto.randomUUID()},{size:info.size+1},{sha256:'0'.repeat(64)},{key:btoa('0'.repeat(32))}])await assert.rejects(()=>decryptFile({...info,...patch},cipher));
});
