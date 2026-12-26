import {uuid as safeUUID} from './compat.4bbc6ce36d18.js';
'use strict';
// Protocol v2. Standard primitives do not make this custom protocol audited.
export const MAX_TEXT_BYTES = 48000;
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
export const toB64 = bytes => {
  let value = ''; for (const b of new Uint8Array(bytes)) value += String.fromCharCode(b);
  return btoa(value);
};
export const fromB64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const random = n => crypto.getRandomValues(new Uint8Array(n));
export const canonical = value => enc.encode(JSON.stringify(value));
export const codepoints = value => Array.from(value).length;
export function checkPasswords(password, confirmation) {
  if (codepoints(password) < 8) throw new Error('گذرواژه حداقل ۸ نویسه داشته باشد.');
  if (enc.encode(password).length > 256) throw new Error('گذرواژه بیش از حد بلند است.');
  if (password !== confirmation) throw new Error('تکرار گذرواژه یکسان نیست.');
}
export function checkText(text) {
  if (enc.encode(text).length > MAX_TEXT_BYTES) throw new Error('پیام بیش از ۴۸٬۰۰۰ بایت است؛ متن را کوتاه‌تر کنید.');
}
export async function vaultKey(pass, salt) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2', salt, iterations:600000, hash:'SHA-256'}, raw,
    {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
}
const signingAlgorithm = {name:'ECDSA', namedCurve:'P-256'};
const signParameters = {name:'ECDSA', hash:'SHA-256'};
export async function createSigning(vault) {
  const pair = await crypto.subtle.generateKey(signingAlgorithm, true, ['sign','verify']);
  const publicKey = toB64(await crypto.subtle.exportKey('spki', pair.publicKey));
  const encoded = await crypto.subtle.exportKey('pkcs8', pair.privateKey), iv = random(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv,
    additionalData:canonical(['raha-gap-signing-v1', publicKey])}, vault, encoded);
  return { signing_public_key:publicKey, encrypted_signing_key:toB64(cipher), signing_iv:toB64(iv),
    signingKey:await crypto.subtle.importKey('pkcs8', encoded, signingAlgorithm, false, ['sign']) };
}
export async function createKeys(pass) {
  const pair = await crypto.subtle.generateKey({name:'RSA-OAEP', modulusLength:3072,
    publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256'}, true, ['encrypt','decrypt']);
  const publicKey = toB64(await crypto.subtle.exportKey('spki', pair.publicKey));
  const salt = random(16), iv = random(12), vault = await vaultKey(pass, salt);
  const encoded = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv}, vault, encoded);
  return { public_key:publicKey, encrypted_private_key:toB64(cipher), key_salt:toB64(salt), key_iv:toB64(iv),
    ...(await createSigning(vault)) };
}
export async function unlockKeys(user, pass) {
  const vault = await vaultKey(pass, fromB64(user.key_salt));
  const encoded = await crypto.subtle.decrypt({name:'AES-GCM', iv:fromB64(user.key_iv)}, vault,
    fromB64(user.encrypted_private_key));
  // Verify that the vault belongs to the public key returned by the server.
  const rsa = await crypto.subtle.importKey('pkcs8', encoded, {name:'RSA-OAEP',hash:'SHA-256'}, true, ['decrypt']);
  const jwk = await crypto.subtle.exportKey('jwk', rsa);
  const pub = await crypto.subtle.importKey('jwk', {kty:'RSA',n:jwk.n,e:jwk.e,ext:true},
    {name:'RSA-OAEP',hash:'SHA-256'}, true, ['encrypt']);
  if (toB64(await crypto.subtle.exportKey('spki',pub)) !== user.public_key) throw new Error('کلید عمومی حساب با صندوق کلید یکسان نیست.');
  const privateKey = await crypto.subtle.importKey('pkcs8', encoded, {name:'RSA-OAEP',hash:'SHA-256'}, false, ['decrypt']);
  let signingKey = null, signingEncoded = null;
  if (user.signing_public_key) {
    signingEncoded = await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(user.signing_iv),
      additionalData:canonical(['raha-gap-signing-v1',user.signing_public_key])},vault,fromB64(user.encrypted_signing_key));
    signingKey = await crypto.subtle.importKey('pkcs8',signingEncoded,signingAlgorithm,false,['sign']);
    const proof = canonical(['raha-gap-selftest',user.public_key]);
    const publicSign = await crypto.subtle.importKey('spki',fromB64(user.signing_public_key),signingAlgorithm,false,['verify']);
    if (!await crypto.subtle.verify(signParameters,publicSign,await crypto.subtle.sign(signParameters,signingKey,proof),proof))
      throw new Error('کلید امضا با صندوق کلید یکسان نیست.');
  }
  return {privateKey, signingKey, vault, rsaEncoded:encoded, signingEncoded};
}
export async function enrollmentProof(rsaEncoded, uid, challenge, bundle) {
  const rsaSigner = await crypto.subtle.importKey('pkcs8',rsaEncoded,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  return toB64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',rsaSigner,
    canonical(['raha-gap-enroll',String(uid),challenge,bundle.signing_public_key,bundle.encrypted_signing_key,bundle.signing_iv])));
}
export async function fingerprint(user) {
  const digest = await crypto.subtle.digest('SHA-256', canonical(['raha-gap-identity-v2',user.public_key,user.signing_public_key || '']));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
}
export const signedBytes = row => Number(row.protocol_version)===3 ? canonical(['raha-gap-msg',3,String(row.sender_id),String(row.recipient_id),row.message_uuid,row.client_sent_at,row.expires_at,Number(row.chat_epoch),row.purpose||'message',row.attachment_id||'',row.ciphertext,row.iv,row.sender_key,row.recipient_key]) : canonical(['raha-gap-msg',2,String(row.sender_id),String(row.recipient_id),row.message_uuid,row.client_sent_at,row.ciphertext,row.iv,row.sender_key,row.recipient_key]);
const aad = row => Number(row.protocol_version)===3 ? canonical(['raha-gap-aad',3,String(row.sender_id),String(row.recipient_id),row.message_uuid,row.client_sent_at,row.expires_at,Number(row.chat_epoch),row.purpose||'message',row.attachment_id||'']) : canonical(['raha-gap-aad',2,String(row.sender_id),String(row.recipient_id),row.message_uuid,row.client_sent_at]);
export async function encryptMessage(text,me,other,signingKey,options=null) {
  checkText(text);
  if (!signingKey || !me.signing_public_key || !other.signing_public_key) throw new Error('هر دو حساب باید کلید امضا داشته باشند.');
  const importRSA = key => crypto.subtle.importKey('spki',fromB64(key),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const raw = random(32), iv = random(12);
  const row = {protocol_version:2,sender_id:String(me.id),recipient_id:String(other.id),
    message_uuid:safeUUID(),client_sent_at:new Date().toISOString()};
  if(options){const ttl=Number(options.ttl||86400);if(![60,300,900,1800,3600,10800,21600,43200,86400].includes(ttl))throw new Error('زمان حذف معتبر نیست.');
    Object.assign(row,{protocol_version:3,purpose:options.purpose||'message',chat_epoch:Number(options.epoch),attachment_id:options.attachment||'',expires_at:new Date(Date.parse(row.client_sent_at)+ttl*1000).toISOString()});}
  if(options?.expiresAt){const end=Date.parse(options.expiresAt);if(!Number.isFinite(end)||end<=Date.now()||end>Date.parse(row.expires_at))throw new Error('مهلت بسته معتبر نیست.');row.expires_at=new Date(end).toISOString();}
  const aes = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
  row.ciphertext = toB64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(row)},aes,enc.encode(text)));
  row.iv = toB64(iv);
  row.sender_key = toB64(await crypto.subtle.encrypt({name:'RSA-OAEP'},await importRSA(me.public_key),raw));
  row.recipient_key = toB64(await crypto.subtle.encrypt({name:'RSA-OAEP'},await importRSA(other.public_key),raw));
  row.signature = toB64(await crypto.subtle.sign(signParameters,signingKey,signedBytes(row)));
  return row;
}
export async function decryptMessage(row,me,peer,privateKey,{trusted=false,purpose=null}={}) {
  const ownSender = String(row.sender_id)===String(me.id), otherSender = String(row.sender_id)===String(peer.id);
  if (!(ownSender && String(row.recipient_id)===String(peer.id)) &&
      !(otherSender && String(row.recipient_id)===String(me.id))) throw new Error('شرکت‌کنندگان پیام معتبر نیستند.');
  if(Number(row.protocol_version)===3&&purpose&&row.purpose!==purpose)throw new Error('کاربرد بسته معتبر نیست.');
  if ([2,3].includes(Number(row.protocol_version))) {
    if (!trusted) throw new Error('ابتدا اثر انگشت مخاطب را از مسیر مستقل تأیید کنید.');
    const author = ownSender ? me : peer;
    if (!author.signing_public_key) throw new Error('کلید امضای فرستنده موجود نیست.');
    const publicSign = await crypto.subtle.importKey('spki',fromB64(author.signing_public_key),signingAlgorithm,false,['verify']);
    if (!await crypto.subtle.verify(signParameters,publicSign,fromB64(row.signature),signedBytes(row)))
      throw new Error('امضای پیام معتبر نیست؛ متن نمایش داده نشد.');
  } else throw new Error('پیام قدیمیِ بدون امضای معتبر مسدود شد؛ از فرستنده بخواهید دوباره ارسال کند.');
  if(Number(row.protocol_version)===3&&(!Number.isFinite(Date.parse(row.expires_at))||Date.parse(row.expires_at)<=Date.now()))throw new Error('پیام منقضی شده است.');
  const raw = await crypto.subtle.decrypt({name:'RSA-OAEP'},privateKey,fromB64(ownSender?row.sender_key:row.recipient_key));
  const aes = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const associatedData = [2,3].includes(Number(row.protocol_version)) ? aad(row) : enc.encode('raha-v1:'+row.sender_id+':'+row.recipient_id);
  return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(row.iv),additionalData:associatedData},aes,fromB64(row.ciphertext)));
}

// Recovery keeps the original RSA/signing identity. Its high-entropy key never reaches the server.
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const recoveryAAD = user => canonical(['raha-recovery-v1',user.username,user.public_key,user.signing_public_key]);
export function normalizeRecoveryCode(value){
  const code=value.replace(/\s/g,'');
  if(!/^[A-Za-z0-9_-]{43}$/.test(code))throw new Error('کد بازیابی ۴۳ کاراکتری معتبر نیست.');
  const bytes=fromB64(code.replace(/-/g,'+').replace(/_/g,'/')+'=');
  if(toB64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==code)throw new Error('کد بازیابی معتبر نیست.');
  return code;
}
export async function recoveryAuth(value){
  const code=normalizeRecoveryCode(value);
  return toB64(await crypto.subtle.digest('SHA-256',canonical(['raha-recovery-auth-v1',code])));
}
async function recoveryKey(code,salt){
  const raw=fromB64(normalizeRecoveryCode(code).replace(/-/g,'+').replace(/_/g,'/')+'=');
  const base=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:canonical(['raha-recovery-key-v1'])},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function createRecovery(user,keys){
  if(!keys.signingEncoded)throw new Error('ابتدا صندوق کلید را ارتقا دهید.');
  const code=toB64(random(32)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const salt=random(16),iv=random(12);
  const payload=canonical({v:1,rsa:toB64(keys.rsaEncoded),signing:toB64(keys.signingEncoded)});
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:recoveryAAD(user)},await recoveryKey(code,salt),payload);
  return {code,bundle:{recovery_auth_token:await recoveryAuth(code),recovery_cipher:toB64(encrypted),recovery_salt:toB64(salt),recovery_iv:toB64(iv)}};
}
export async function rewrapKeys(user,encoded,password){
  const salt=random(16),iv=random(12),signIV=random(12),vault=await vaultKey(password,salt);
  const privateCipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},vault,encoded.rsaEncoded);
  const signCipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:signIV,additionalData:canonical(['raha-gap-signing-v1',user.signing_public_key])},vault,encoded.signingEncoded);
  const bundle={public_key:user.public_key,signing_public_key:user.signing_public_key,encrypted_private_key:toB64(privateCipher),key_salt:toB64(salt),key_iv:toB64(iv),encrypted_signing_key:toB64(signCipher),signing_iv:toB64(signIV)};
  // Checks both recovered private/public pairs before any reset is sent to the server.
  const keys=await unlockKeys({...user,...bundle},password);return {bundle,keys};
}
export async function openRecovery(user,code,newPassword){
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(user.recovery_iv),additionalData:recoveryAAD(user)},await recoveryKey(code,fromB64(user.recovery_salt)),fromB64(user.recovery_cipher));
  const parsed=JSON.parse(dec.decode(clear));if(parsed.v!==1)throw new Error('نسخهٔ بازیابی پشتیبانی نمی‌شود.');
  return rewrapKeys(user,{rsaEncoded:fromB64(parsed.rsa),signingEncoded:fromB64(parsed.signing)},newPassword);
}
export async function recoveryProof(mode,user,bundle,keys,password=''){
  const fields=mode==='set'?['raha-recovery-set-v1',user.username,bundle.recovery_auth_token,bundle.recovery_cipher,bundle.recovery_salt,bundle.recovery_iv]:
    ['raha-recovery-reset-v1',user.username,hex(await crypto.subtle.digest('SHA-256',enc.encode(password))),bundle.encrypted_private_key,bundle.key_salt,bundle.key_iv,bundle.encrypted_signing_key,bundle.signing_iv,bundle.recovery_auth_token,bundle.recovery_cipher,bundle.recovery_salt,bundle.recovery_iv];
  return toB64(await crypto.subtle.sign(signParameters,keys.signingKey,canonical(fields)));
}

export const MAX_FILE_BYTES=20971520;
export async function encryptFile(file){
 if(!file.size||file.size>MAX_FILE_BYTES)throw new Error('حجم فایل باید بین ۱ بایت و ۲۰ مگابایت باشد.');
 const raw=random(32),iv=random(12),id=safeUUID();
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:canonical(['raha-file-v1',id])},key,await file.arrayBuffer());
 return {cipher:new Uint8Array(cipher),info:{v:1,type:'file',id,name:file.name.slice(0,200),size:file.size,mime:/^audio\/(webm|ogg|mp4)(?:;.*)?$/.test(file.type)?file.type:'application/octet-stream',key:toB64(raw),iv:toB64(iv),sha256:hex(await crypto.subtle.digest('SHA-256',cipher))}};
}
export async function decryptFile(info,cipher){
 if(info.v!==1||info.type!=='file'||!Number.isInteger(info.size)||info.size<1||info.size>MAX_FILE_BYTES||cipher.byteLength!==info.size+16)throw new Error('اندازه فایل معتبر نیست.');
 if(hex(await crypto.subtle.digest('SHA-256',cipher))!==info.sha256)throw new Error('فایل تغییر کرده است.');
 const key=await crypto.subtle.importKey('raw',fromB64(info.key),'AES-GCM',false,['decrypt']);
 return crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(info.iv),additionalData:canonical(['raha-file-v1',info.id])},key,cipher);
}

export function checkVaultPassword(login,vault,confirmation){
 checkPasswords(vault,confirmation);
 if(login===vault)throw new Error('رمز ورود و رمز صندوق باید متفاوت باشند.');
}
export async function vaultMigrationProof(user,bundle,keys,password){
 return toB64(await crypto.subtle.sign(signParameters,keys.signingKey,canonical(['raha-vault-migrate-v1',String(user.id),Number(user.auth_version),hex(await crypto.subtle.digest('SHA-256',enc.encode(password))),bundle.encrypted_private_key,bundle.key_salt,bundle.key_iv,bundle.encrypted_signing_key,bundle.signing_iv,bundle.recovery_auth_token,bundle.recovery_cipher,bundle.recovery_salt,bundle.recovery_iv])));
}

export const mutationBytes=(action,me,peer,uuid,epoch)=>canonical(['raha-gap-action-v1',action,String(me.id),String(peer.id),uuid,String(epoch)]);
export async function signDeletion(me,peer,uuid,epoch,key){return toB64(await crypto.subtle.sign(signParameters,key,mutationBytes('delete',me,peer,uuid,epoch)));}
export async function verifyDeletion(proof,author,recipient,uuid,epoch){const key=await crypto.subtle.importKey('spki',fromB64(author.signing_public_key),signingAlgorithm,false,['verify']);return crypto.subtle.verify(signParameters,key,fromB64(proof),mutationBytes('delete',author,recipient,uuid,epoch));}
