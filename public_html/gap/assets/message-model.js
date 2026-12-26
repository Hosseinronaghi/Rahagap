export const REACTIONS=Object.freeze(['👍','👎','❤️','😂','🤣','😊','😍','😢','😭','😮','😡','🤔','🙏','👏','🎉','🔥','💯','✅','❌','👀','😎','🤝','🌹','😴']);
const prefix='\u001eRAHA1:';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function packText(text,reply=null){if(typeof text!=='string'||(reply!==null&&!uuid.test(reply)))throw Error('پاسخ معتبر نیست.');return prefix+JSON.stringify({v:1,type:'text',text,reply});}
export function packControl(type,target,extra={}){if(!['reaction','delete','ack','edit'].includes(type)||!uuid.test(target))throw Error('عملیات پیام معتبر نیست.');return prefix+JSON.stringify({v:1,type,target,...extra});}
export function unpack(value){
 if(typeof value!=='string')throw Error('متن معتبر نیست.');
 if(!value.startsWith(prefix))return {type:'text',text:value,reply:null};
 const data=JSON.parse(value.slice(prefix.length));if(data?.v!==1)throw Error('نسخهٔ پیام پشتیبانی نمی‌شود.');
 if(data.type==='text'&&typeof data.text==='string'&&(data.reply===null||uuid.test(data.reply)))return {type:'text',text:data.text,reply:data.reply};
 if(['reaction','delete','ack','edit'].includes(data.type)&&uuid.test(data.target)){
  if(data.type==='edit'&&(typeof data.text!=='string'||[...data.text].length>12000))throw Error('متن ویرایش معتبر نیست.');
  if(data.type==='reaction'&&data.emoji!==''&&!REACTIONS.includes(data.emoji))throw Error('واکنش معتبر نیست.');
  if(data.type==='ack'&&typeof data.read!=='boolean')throw Error('رسید معتبر نیست.');
  return data;
 }
 throw Error('ساختار پیام معتبر نیست.');
}
export function replyText(target,now=Date.now()){
 if(!target||target.deleted||Date.parse(target.row.expires_at)<=now)return 'پیام اصلی در دسترس نیست';
 return target.file?'📎 '+target.file.name:target.content.text.slice(0,160);
}
