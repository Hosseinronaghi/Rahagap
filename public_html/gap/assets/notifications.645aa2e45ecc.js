import {uuid as safeUUID} from './compat.4bbc6ce36d18.js';
import {claimNotification,putBinding,incomingChanges,isMuted} from './notification-store.79ed6e7148e1.js';
const defaults={enabled:false,sound:true,tone:'soft',preview:false,push:false,idle:15,hidden:0,typing:true};
export function readPreferences(uid){try{return {...defaults,...JSON.parse(localStorage.getItem('raha-gap-preferences:'+uid)||'{}')};}catch{return {...defaults};}}
export class Notifications {
 constructor({identity,api,notice,preview,onLock,select}){Object.assign(this,{identity,api,notice,preview,onLock,select});this.uid=null;this.previous=new Map();this.ready=false;this.audio=null;this.tab=safeUUID();this.peers=new Map();this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('raha-gap-notifications:'+new URL('./',location.href).pathname):null;
  this.channel&&(this.channel.onmessage=e=>{const p=e.data;if(!p||String(p.uid)!==String(this.uid))return;if(p.type==='visible')this.peers.set(p.tab,{peer:p.peer,audio:p.audio,at:Date.now()});if(p.type==='sound')this.playOnce(p.id).catch(()=>{});if(p.type==='lock')this.onLock(false);if(p.type==='preferences'){this.options=readPreferences(this.uid);this.paint();}});
  this.beat=setInterval(()=>this.heartbeat(),2000);document.addEventListener('visibilitychange',()=>this.heartbeat());navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='WHO_IS_VISIBLE')e.ports[0]?.postMessage(this.visible());});
 }
 visible(){const s=this.identity();return {uid:this.uid,unlocked:Boolean(s.keys),visible:!document.hidden,peer:s.keys&&!document.hidden?s.peer?.id||0:0};}
 heartbeat(){if(this.uid===null)return;this.channel?.postMessage({type:'visible',uid:this.uid,tab:this.tab,peer:this.visible().peer,audio:this.audio?.state==='running'});}
 async bind(uid){if(String(this.uid)!==String(uid)){this.uid=uid;this.options=readPreferences(uid);this.previous.clear();this.ready=false;}this.paint();this.heartbeat();await this.persist();}
 async persist(){if(this.uid!==null)await putBinding({uid:this.uid,enabled:this.options.enabled,sound:this.options.sound,push:this.options.push}).catch(()=>{});}
 async hidePreviews(){try{globalThis.RahaNotice?.postMessage(JSON.stringify({type:'clear'}));const r=await navigator.serviceWorker?.getRegistration();for(const n of await r?.getNotifications()||[])n.close();}catch{}}
 async unbind(){this.hidePreviews();this.uid=null;this.previous.clear();this.ready=false;await putBinding(null).catch(()=>{});if(this.uid!==null)return;try{const r=await navigator.serviceWorker?.getRegistration();for(const n of await r?.getNotifications()||[])n.close();await (await r?.pushManager?.getSubscription())?.unsubscribe();}catch{}this.badge(0);}
 paint(){const o=this.options;if(!o)return;for(const [id,key]of [['notifyEnabled','enabled'],['notifySound','sound'],['notifyPreview','preview'],['notifyPush','push'],['showTyping','typing']])document.getElementById(id).checked=o[key];for(const [id,key]of [['notifyTone','tone'],['idleLock','idle'],['hiddenLock','hidden']])document.getElementById(id).value=String(o[key]);}
 async save(){const o=this.options;if(!o)return;for(const [id,key]of [['notifyEnabled','enabled'],['notifySound','sound'],['notifyPreview','preview'],['notifyPush','push'],['showTyping','typing']])o[key]=document.getElementById(id).checked;for(const [id,key]of [['notifyTone','tone'],['idleLock','idle'],['hiddenLock','hidden']])o[key]=document.getElementById(id).value;
  o.idle=[0,1,5,15,30].includes(Number(o.idle))?Number(o.idle):15;o.hidden=[0,1,5].includes(Number(o.hidden))?Number(o.hidden):0;
  if(!['soft','bell','short'].includes(o.tone))o.tone='soft';localStorage.setItem('raha-gap-preferences:'+this.uid,JSON.stringify(o));await this.persist();this.channel?.postMessage({type:'preferences',uid:this.uid});
  if(!o.enabled||!o.push){try{await this.api('push_unsubscribe');const r=await navigator.serviceWorker?.getRegistration();await(await r?.pushManager?.getSubscription())?.unsubscribe();}catch{}}
 }
 async activate(){
  globalThis.RahaNotice?.postMessage(JSON.stringify({type:'permission'}));
  // Both browser permission and audio unlocking originate from this explicit click.
  const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;if(Audio){this.audio??=new Audio();await this.audio.resume();}
  const permission=typeof Notification!=='undefined'?await Notification.requestPermission():'unsupported';document.getElementById('notifyEnabled').checked=true;await this.save();
  if(permission==='granted'){await this.tone();this.status('اعلان فعال است؛ صدای این صفحه هم آماده است.');if(this.options.push)await this.subscribe();}
  else this.status(permission==='unsupported'?'صدای این صفحه فعال است؛ این محیط اعلان سیستمی وب را پشتیبانی نمی‌کند.':'صدای این صفحه فعال است؛ برای اعلان سیستمی، مجوز سایت را در مرورگر بدهید.');
 }
 status(s){document.getElementById('notifyStatus').textContent=s;}
 async subscribe(){if(!this.options?.enabled||!this.options.push)return;if(!('serviceWorker'in navigator)||!('PushManager'in globalThis))throw Error('Web Push در این محیط پشتیبانی نمی‌شود؛ در iPhone وب‌اپ را به صفحهٔ اصلی اضافه کنید.');
  const config=await this.api('push_config');if(!config.enabled)throw Error('مدیر باید Web Push و cron هاست را فعال کند.');
  const r=await navigator.serviceWorker.ready;let sub=await r.pushManager.getSubscription();const bytes=Uint8Array.from(atob(config.public_key.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));
  if(sub?.options.applicationServerKey&&new Uint8Array(sub.options.applicationServerKey).some((v,i)=>v!==bytes[i])){await sub.unsubscribe();sub=null;}
  sub??=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});await this.api('push_subscribe',{endpoint:sub.endpoint,sound:this.options.sound});this.status('اعلان پس‌زمینه ثبت شد؛ دریافت آن به cron و سرویس Push مرورگر وابسته است.');
 }
 async playOnce(id){if(this.options?.sound&&this.audio?.state==='running'&&await claimNotification('sound:'+this.uid+':'+id))await this.tone();}
 async tone(){if(!this.options.sound||!this.audio||this.audio.state!=='running')return;const now=this.audio.currentTime,frequencies=this.options.tone==='bell'?[660,880]:this.options.tone==='short'?[700]:[520,650];frequencies.forEach((frequency,i)=>{const o=this.audio.createOscillator(),g=this.audio.createGain();o.type='sine';o.frequency.value=frequency;g.gain.setValueAtTime(.0001,now+i*.12);g.gain.exponentialRampToValueAtTime(.12,now+i*.12+.015);g.gain.exponentialRampToValueAtTime(.0001,now+i*.12+.18);o.connect(g);g.connect(this.audio.destination);o.start(now+i*.12);o.stop(now+i*.12+.2);});}
 badge(count){try{if(count)navigator.setAppBadge?.(count)?.catch(()=>{});else navigator.clearAppBadge?.()?.catch(()=>{});}catch{}}
 async observe(meta){if(this.uid===null)return;this.meta=meta;const changes=this.ready?incomingChanges(this.previous,meta.dialogs,this.uid):[];this.previous=new Map(meta.dialogs.map(d=>[String(d.id),Number(d.last_message_id)]));this.ready=true;this.badge(meta.dialogs.reduce((n,d)=>n+Number(d.unread_count),0));for(const d of changes)await this.announce(d);}
 async announce(d,text=null,direct=false){const s=this.identity(),uid=this.uid;if(!this.options?.enabled||!s.keys||isMuted(this.meta?.preferences,d.id))return;const open=this.visible();if(open.visible&&String(open.peer)===String(d.id))return;
  for(const p of this.peers.values())if(Date.now()-p.at<5000&&String(p.peer)===String(d.id))return;
  const id=direct?'direct:'+d.last_message_id:'message:'+d.last_message_id;if(!await claimNotification(uid+':'+id))return;
  let title='رها گپ',body='پیام تازه دریافت شد';if(this.options.preview){try{const preview=text??await this.preview(d);if(preview&&this.identity().keys&&String(this.uid)===String(uid)){title=d.display_name||d.username||'رها گپ';body=preview.slice(0,160);}}catch{}}
  if(!this.identity().keys||String(this.uid)!==String(uid)){title='رها گپ';body='پیام تازه دریافت شد';}
  this.channel?.postMessage({type:'sound',uid,id});await this.playOnce(id);if(globalThis.RahaNotice){globalThis.RahaNotice.postMessage(JSON.stringify({type:'message',id:uid+':'+id,title,body}));}else if(typeof Notification!=='undefined'&&Notification.permission==='granted'){const r=await navigator.serviceWorker?.getRegistration();const options={body,tag:direct?'raha:'+uid+':'+id:'raha:'+uid+':inbox',silent:true,icon:'assets/icons/icon-192.png',data:{peer:d.id,owner:uid}};if(r)await r.showNotification(title,options);else{const n=new Notification(title,options);n.onclick=()=>{window.focus();this.select(d.id);n.close();};}}else this.notice(body);
 }
 async announceGroup(g){if(!this.options?.enabled||!this.identity().keys)return;const id='group:'+g.last_post;if(!await claimNotification(this.uid+':'+id))return;this.channel?.postMessage({type:'sound',uid:this.uid,id});await this.playOnce(id);const body='پیام تازه در یکی از گروه‌ها دریافت شد';if(globalThis.RahaNotice)globalThis.RahaNotice.postMessage(JSON.stringify({type:'message',id,title:'رها گپ',body}));else if(typeof Notification!=='undefined'&&Notification.permission==='granted'){const r=await navigator.serviceWorker?.getRegistration();if(r)await r.showNotification('رها گپ',{body,tag:'raha:'+this.uid+':inbox',silent:true,data:{peer:0,owner:this.uid}});}else this.notice(body);}
 lockOthers(){this.channel?.postMessage({type:'lock',uid:this.uid});}
}
