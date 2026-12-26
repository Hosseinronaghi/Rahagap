import {toB64,fromB64,MAX_FILE_BYTES} from './crypto.e5423390ab36.js';
export const PART_BYTES=262144;
export async function digest(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
function check(signal){if(signal?.aborted)throw new DOMException('ارسال لغو شد.','AbortError');}
export async function uploadFile(api,payload,other,epoch,{signal,onProgress}={}){
 const {cipher,info}=payload;if(cipher.length>MAX_FILE_BYTES+16)throw Error('حداکثر حجم فایل ۲۰ مگابایت است.');check(signal);
 const request=(action,payload)=>api(action,payload,false,{signal});
 try{
  await request('file_begin',{other,file_id:info.id,size:cipher.length,digest:await digest(cipher),chat_epoch:epoch});
  for(let offset=0,part=0;offset<cipher.length;offset+=PART_BYTES,part++){
   check(signal);await request('file_part',{file_id:info.id,part,cipher:toB64(cipher.subarray(offset,offset+PART_BYTES))});check(signal);onProgress?.(Math.min(100,Math.round((offset+PART_BYTES)/cipher.length*100)));
  }
  check(signal);await request('file_finish',{file_id:info.id});check(signal);
 }catch(error){await api('file_cancel',{file_id:info.id}).catch(()=>{});throw error;}
}
export async function fetchFile(api,info,{signal,onProgress}={}){
 if(!Number.isInteger(info.size)||info.size<1||info.size>MAX_FILE_BYTES)throw Error('اندازه فایل معتبر نیست.');
 let m;try{m=await api('file_manifest',{file_id:info.id});}catch(error){if(error.status!==404)throw error;return fromB64((await api('file_get',{file_id:info.id})).cipher);}
 if(m.size!==info.size+16||m.parts!==Math.ceil(m.size/PART_BYTES)||!/^[a-f0-9]{64}$/.test(m.digest))throw Error('اطلاعات فایل معتبر نیست.');
 const cipher=new Uint8Array(m.size);for(let part=0;part<m.parts;part++){check(signal);const b=fromB64((await api('file_chunk',{file_id:info.id,part})).cipher);const length=Math.min(PART_BYTES,m.size-part*PART_BYTES);if(b.length!==length)throw Error('فایل ناقص است.');cipher.set(b,part*PART_BYTES);onProgress?.(Math.round((part+1)/m.parts*100));}
 if(await digest(cipher)!==m.digest)throw Error('اثر فایل دریافتی یکسان نیست.');return cipher;
}
