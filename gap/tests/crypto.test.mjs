import test from 'node:test';
import assert from 'node:assert/strict';
import {createKeys,unlockKeys,encryptMessage,decryptMessage,checkPasswords,checkText,
  fingerprint,enrollmentProof,createSigning,createRecovery,openRecovery,recoveryProof,canonical,signedBytes,fromB64,toB64} from '../../public_html/gap/assets/crypto.js';
import {webcrypto,createPublicKey,verify} from 'node:crypto';
import {writeFileSync} from 'node:fs';
globalThis.crypto ??= webcrypto;
const passA='different vault password A',passB='different vault password B';
const a={id:1,vault_version:1,username:'test_admin',...(await createKeys(passA))};
const b={id:2,vault_version:1,username:'test_member',...(await createKeys(passB))};
const ka=await unlockKeys(a,passA),kb=await unlockKeys(b,passB);
const text='سلام دنیا 🌱 '.repeat(1000);
const packet=await encryptMessage(text,a,b,ka.signingKey);
test('signed Persian message decrypts for sender and recipient',async()=>{
  assert.equal(await decryptMessage(packet,b,a,kb.privateKey,{trusted:true}),text);
  assert.equal(await decryptMessage(packet,a,b,ka.privateKey,{trusted:true}),text);
});
test('all signed envelope fields reject tampering',async()=>{
  for(const field of ['ciphertext','iv','sender_key','recipient_key','signature']){
    const raw=fromB64(packet[field]);raw[0]^=1;
    await assert.rejects(decryptMessage({...packet,[field]:toB64(raw)},b,a,kb.privateKey,{trusted:true}));
  }
  for(const [field,value] of [['message_uuid',crypto.randomUUID()],['client_sent_at','2026-10-10T00:00:00.000Z'],['sender_id','3'],['recipient_id','4'],['protocol_version',1]])
    await assert.rejects(decryptMessage({...packet,[field]:value},b,a,kb.privateKey,{trusted:true}));
});
test('public-key-only forger cannot authenticate as another sender',async()=>{
  const forged=await encryptMessage('forged message',a,b,kb.signingKey);
  await assert.rejects(decryptMessage(forged,b,a,kb.privateKey,{trusted:true}),/امضای/);
});
test('unverified peer key never displays signed plaintext',async()=>{
  await assert.rejects(decryptMessage(packet,b,a,kb.privateKey),/اثر انگشت/);
});
test('Unicode password and UTF-8 byte limits',()=>{
  assert.throws(()=>checkPasswords('رمزرمزرمزرمز','متفاوتمتفاوت'),/یکسان/);
  assert.throws(()=>checkPasswords('abcdef','abcdef'),/۸/);
  checkPasswords('رمزرمزرمزرمز','رمزرمزرمزرمز');
  checkText('س'.repeat(12000));checkText('س'.repeat(24000));checkText('a'.repeat(48000));
  assert.throws(()=>checkText('س'.repeat(24001)),/۴۸/);assert.throws(()=>checkText('🌱'.repeat(12001)),/۴۸/);
});
test('maximum ciphertext fits server and request limits',async()=>{
  const row=await encryptMessage('س'.repeat(24000),a,b,ka.signingKey);
  assert.ok(row.ciphertext.length<=65000);assert.ok(Buffer.byteLength(JSON.stringify(row))<90000);
  assert.equal(await decryptMessage(row,b,a,kb.privateKey,{trusted:true}),'س'.repeat(24000));
});
test('wrong vault password and swapped public key fail',async()=>{
  await assert.rejects(unlockKeys(a,'this is a wrong password'));
  await assert.rejects(unlockKeys({...a,public_key:b.public_key},passA),/کلید عمومی/);
});
test('identity fingerprint binds RSA and signing keys',async()=>{
  assert.notEqual(await fingerprint(a),await fingerprint({...a,signing_public_key:b.signing_public_key}));
  assert.notEqual(await fingerprint(a),await fingerprint({...a,public_key:b.public_key}));
});
test('legacy account enrollment proves possession of existing RSA private key',async()=>{
  const legacy={...a,signing_public_key:null,encrypted_signing_key:null,signing_iv:null};
  const keys=await unlockKeys(legacy,passA),bundle=await createSigning(keys.vault),challenge='a'.repeat(64);
  const proof=await enrollmentProof(keys.rsaEncoded,a.id,challenge,bundle);
  const payload=canonical(['raha-gap-enroll',String(a.id),challenge,bundle.signing_public_key,bundle.encrypted_signing_key,bundle.signing_iv]);
  const publicKey=createPublicKey({key:Buffer.from(a.public_key,'base64'),format:'der',type:'spki'});
  assert.ok(verify('sha256',payload,publicKey,Buffer.from(proof,'base64')));
  assert.equal(verify('sha256',canonical(['changed']),publicKey,Buffer.from(proof,'base64')),false);
});
test('OpenSSL-style verification accepts WebCrypto IEEE-P1363 signature',()=>{
  const publicKey=createPublicKey({key:Buffer.from(a.signing_public_key,'base64'),format:'der',type:'spki'});
  assert.ok(verify('sha256',signedBytes(packet),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(packet.signature,'base64')));
});
test('unsigned protocol v1 is rejected even with valid ciphertext',async()=>{
  const raw=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12));
  const aes=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
  const pub=await crypto.subtle.importKey('spki',fromB64(b.public_key),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('raha-v1:1:2')},aes,new TextEncoder().encode('old Persian message'));
  const wrapped=toB64(await crypto.subtle.encrypt({name:'RSA-OAEP'},pub,raw));
  await assert.rejects(()=>decryptMessage({protocol_version:1,sender_id:1,recipient_id:2,ciphertext:toB64(cipher),iv:toB64(iv),recipient_key:wrapped},b,a,kb.privateKey),/مسدود/);
});
test('server DER conversion matches OpenSSL verification',()=>{
  const raw=Buffer.from(packet.signature,'base64');
  const integer=v=>{while(v.length>1&&v[0]===0)v=v.subarray(1);if(v[0]&128)v=Buffer.concat([Buffer.from([0]),v]);return Buffer.concat([Buffer.from([2,v.length]),v]);};
  const parts=Buffer.concat([integer(raw.subarray(0,32)),integer(raw.subarray(32))]);
  const der=Buffer.concat([Buffer.from([48,parts.length]),parts]);
  const key=createPublicKey({key:Buffer.from(a.signing_public_key,'base64'),format:'der',type:'spki'});
  assert.ok(verify('sha256',signedBytes(packet),key,der));
});
// Public test fixture only: contains no real credentials or plaintext vault secrets.
const {signingKey:dropA,...fixtureA}=a,{signingKey:dropB,...fixtureB}=b;
const ra=await createRecovery(a,ka),rb=await createRecovery(b,kb);
const recovered=await openRecovery({...a,...ra.bundle},ra.code,'reset password A 12345');
const next=await createRecovery(a,recovered.keys),reset={...recovered.bundle,...next.bundle,password:'reset password A 12345'};
reset.recovery_proof=await recoveryProof('reset',a,reset,recovered.keys,reset.password);
reset.username=a.username;reset.auth_token=ra.bundle.recovery_auth_token;
const setBundle=(await createRecovery(a,ka)).bundle;
const recoverySet={...setBundle,recovery_proof:await recoveryProof('set',a,setBundle,ka),password:reset.password};
const packetV3=await encryptMessage('سلام، پیام نسخه سه',a,b,ka.signingKey,{ttl:86400,epoch:1});
const bulkMessages=[];for(let i=0;i<31;i++)bulkMessages.push(await encryptMessage('rate test '+i,a,b,ka.signingKey,{ttl:86400,epoch:1}));
writeFileSync(new URL('./fixture.json',import.meta.url),JSON.stringify({a:{...fixtureA,...ra.bundle},b:{...fixtureB,...rb.bundle},packet,packetV3,recoveryReset:reset,recoverySet,bulkMessages}));
