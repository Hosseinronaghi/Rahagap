// RFC 9562 UUIDv4; no time-based or Math.random fallback.
export function uuid(){
 if(typeof globalThis.crypto?.randomUUID==='function')return crypto.randomUUID();
 if(typeof globalThis.crypto?.getRandomValues!=='function')throw Error('این مرورگر امکان تولید شناسهٔ امن ندارد؛ مرورگر یا WebView را به‌روز کنید.');
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 return Array.from(b,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');
}
