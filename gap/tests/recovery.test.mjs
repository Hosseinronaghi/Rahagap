import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createPublicKey,verify} from 'node:crypto';
import {createKeys,unlockKeys,createRecovery,openRecovery,recoveryAuth,recoveryProof,encryptMessage,decryptMessage,fromB64,canonical,fingerprint} from '../../public_html/gap/assets/crypto.js';
globalThis.crypto??=webcrypto;
const password='original password 12345',next='new password 67890';
const a={id:1,username:'alice',...await createKeys(password)},b={id:2,username:'bob',...await createKeys('another pass 12345')};
const keys=await unlockKeys(a,password),kb=await unlockKeys(b,'another pass 12345');
const recovery=await createRecovery(a,keys);
const packet=await encryptMessage('پیام قبل از بازیابی',a,b,keys.signingKey);
test('recovery code has 256-bit encoding and separate authentication token',async()=>{
 assert.equal(recovery.code.length,43);assert.equal(fromB64(recovery.bundle.recovery_auth_token).length,32);
 assert.equal(await recoveryAuth(recovery.code),recovery.bundle.recovery_auth_token);
 assert.ok(!JSON.stringify(recovery.bundle).includes(recovery.code));
});
test('reset preserves original identities and old messages in both directions',async()=>{
 const opened=await openRecovery({...a,...recovery.bundle},recovery.code,next);
 assert.equal(opened.bundle.public_key,a.public_key);assert.equal(opened.bundle.signing_public_key,a.signing_public_key);
 assert.equal(await fingerprint({...a,...opened.bundle}),await fingerprint(a));
 assert.equal(await decryptMessage(packet,a,b,opened.keys.privateKey,{trusted:true}),'پیام قبل از بازیابی');
 const fresh=await encryptMessage('پس از بازیابی',{...a,...opened.bundle},b,opened.keys.signingKey);
 assert.equal(await decryptMessage(fresh,b,a,kb.privateKey,{trusted:true}),'پس از بازیابی');
 await assert.rejects(unlockKeys({...a,...opened.bundle},password));
});
test('wrong code, account substitution and modified recovery vault are rejected',async()=>{
 const wrong=(await createRecovery(a,keys)).code;
 await assert.rejects(openRecovery({...a,...recovery.bundle},wrong,next));
 await assert.rejects(openRecovery({...a,...recovery.bundle,username:'mallory'},recovery.code,next));
 const raw=fromB64(recovery.bundle.recovery_cipher);raw[5]^=1;
 await assert.rejects(openRecovery({...a,...recovery.bundle,recovery_cipher:Buffer.from(raw).toString('base64')},recovery.code,next));
});
test('recovery set proof uses existing signing identity',async()=>{
 const signature=await recoveryProof('set',a,recovery.bundle,keys);
 const bytes=canonical(['raha-recovery-set-v1',a.username,recovery.bundle.recovery_auth_token,recovery.bundle.recovery_cipher,recovery.bundle.recovery_salt,recovery.bundle.recovery_iv]);
 assert.ok(verify('sha256',bytes,{key:createPublicKey({key:Buffer.from(fromB64(a.signing_public_key)),format:'der',type:'spki'}),dsaEncoding:'ieee-p1363'},Buffer.from(fromB64(signature))));
});
test('rotated recovery bundle has a new key and rejects former recovery code',async()=>{
 const opened=await openRecovery({...a,...recovery.bundle},recovery.code,next);
 const rotated=await createRecovery(a,opened.keys);
 assert.notEqual(rotated.code,recovery.code);assert.notEqual(rotated.bundle.recovery_auth_token,recovery.bundle.recovery_auth_token);
 await assert.rejects(openRecovery({...a,...rotated.bundle},recovery.code,next));
 assert.ok((await openRecovery({...a,...rotated.bundle},rotated.code,next)).keys.signingKey);
});
