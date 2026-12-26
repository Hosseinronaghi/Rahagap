import {fingerprint,fromB64} from './crypto.e5423390ab36.js';
const key=(me,peer,kind)=>`raha-gap-${kind}:${me.id}:${peer.id}`;
const get=k=>{try{return localStorage.getItem(k);}catch{return null;}};
const put=(k,v)=>{try{localStorage.setItem(k,v);}catch{throw new Error('ذخیرهٔ تأیید در مرورگر ممکن نیست؛ تنظیمات حریم خصوصی را بررسی کنید.');}};
async function rsaFP(peer){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',fromB64(peer.public_key))),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();}
export async function trustState(me,peer){
 const fp=await fingerprint(peer),verified=get('raha-gap-identity-v2:'+me.id+':'+peer.id),observed=get(key(me,peer,'observed')),old=get('raha-key-'+me.id+'-'+peer.id);
 const changed=Boolean((verified&&verified!==fp)||(observed&&observed!==fp)||(old&&old!==await rsaFP(peer)));
 if(!observed&&peer.signing_public_key)put(key(me,peer,'observed'),fp);
 const mode=changed?'changed':!peer.signing_public_key?'legacy':verified===fp?'verified':get(key(me,peer,'mode'))==='standard'?'standard':'locked';
 return {fp,mode,canDisplay:mode==='verified'||mode==='standard',canSend:Boolean(peer.can_send)&&(mode==='verified'||mode==='standard')};
}
export async function allowStandard(me,peer){const state=await trustState(me,peer);if(state.mode==='changed'||state.mode==='legacy')throw new Error('کلید تغییر کرده یا آماده نیست؛ ابتدا هویت را مستقل تأیید کنید.');put(key(me,peer,'mode'),'standard');return trustState(me,peer);}
export function normalizeFingerprint(value){
 return String(value||'').replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)-(c>='۰'&&c<='۹'?0x6f0:0x660)))
  .replace(/[\s:\-\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').toUpperCase();
}
export async function verifyPeer(me,peer,value){const fp=normalizeFingerprint(value),actual=await fingerprint(peer);
 if(!/^[0-9A-F]{64}$/.test(fp)||fp!==actual)throw new Error('اثر انگشت واردشده با مخاطب یکسان نیست.');
 if(!peer.signing_public_key)throw new Error('مخاطب هنوز کلید امضا ندارد.');
 put('raha-gap-identity-v2:'+me.id+':'+peer.id,fp);put(key(me,peer,'observed'),fp);put(key(me,peer,'mode'),'verified');put('raha-key-'+me.id+'-'+peer.id,await rsaFP(peer));return trustState(me,peer);
}
export async function requireVerifiedPeer(me,peer){
 const state=await trustState(me,peer);
 if(state.mode!=='verified'||!state.canSend)throw new Error('تماس و ارتباط مستقیم فقط پس از تأیید اثر انگشت کامل مخاطب مجاز است.');
 return peer;
}
let relayOverride=null;
export function relayPreference(){if(relayOverride!==null)return relayOverride;try{return localStorage.getItem('raha-gap-rtc-policy')==='relay';}catch{return true;}}
export function setRelayPreference(value){relayOverride=Boolean(value);try{localStorage.setItem('raha-gap-rtc-policy',value?'relay':'allow-direct');}catch(e){relayOverride=true;throw new Error('ذخیره انتخاب ممکن نیست؛ TURN-only فعال باقی ماند.');}}
export function rtcPolicy(config,relayOnly){
 if(relayOnly&&!config.turn_configured)throw new Error('TURN-only فعال است؛ ابتدا TURN را در تنظیمات خصوصی هاست راه‌اندازی کنید.');
 const servers=relayOnly?config.iceServers.filter(s=>[s.urls].flat().some(u=>/^turns?:/.test(u))):config.iceServers;
 return {iceServers:servers,iceTransportPolicy:relayOnly?'relay':'all'};
}
