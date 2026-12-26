import {claimNotification,getBinding} from './assets/notification-store.js';
const PREFIX='raha-gap-static-'+new URL(self.registration.scope).pathname+'-',CACHE=PREFIX+'__BUILD__';
const FILES=__FILES__,URLS=new Set(FILES.map(file=>new URL(file,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting();});
self.addEventListener('fetch',event=>{const request=event.request;if(request.method!=='GET')return;
 if(request.mode==='navigate'){event.respondWith(fetch(request).catch(()=>caches.match(new URL('offline.html',self.registration.scope).href)));return;}
 if(!URLS.has(request.url))return;
 event.respondWith(caches.open(CACHE).then(async cache=>{const hit=await cache.match(request);if(hit)return hit;const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response;}));
});
async function visiblePeer(client,uid,peer){return new Promise(resolve=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(false);},400);channel.port1.onmessage=e=>{clearTimeout(timer);const s=e.data;resolve(String(s.uid)===String(uid)&&s.unlocked&&s.visible&&String(s.peer)===String(peer));channel.port1.close();};client.postMessage({type:'WHO_IS_VISIBLE'},[channel.port2]);});}
async function receivePush(){
 const binding=await getBinding();if(!binding?.enabled||!binding.push)return;
 // userVisibleOnly requires an actual notification for every valid wake-up.
 // Use one inbox tag: retries update it silently instead of creating extra cards.
 let state;
 try{const response=await fetch(new URL('api.php',self.registration.scope),{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'push_status'})});if(response.status===401)return;if(!response.ok)throw Error('Push status unavailable');state=await response.json();if(String(state.uid)!==String(binding.uid))return;}
 catch{await self.registration.showNotification('رها گپ',{body:'برای بررسی پیام‌ها، برنامه را باز کنید.',tag:'raha:'+binding.uid+':inbox',silent:true,renotify:false,data:{peer:0,owner:binding.uid}});return;}
 let visible=false;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of windows)if(await visiblePeer(c,binding.uid,state.peer_id)){visible=true;break;}
 const fresh=Boolean(state.message_id)&&await claimNotification(binding.uid+':'+(state.notification_key||state.message_id));
 await self.registration.showNotification('رها گپ',{body:state.message_id?'پیام تازه دریافت شد؛ برای مشاهده صندوق را باز کنید.':'وضعیت پیام‌ها به‌روز شد؛ پیام خوانده‌نشده‌ای باقی نمانده است.',tag:'raha:'+binding.uid+':inbox',silent:!binding.sound||!fresh||visible,renotify:fresh&&!visible,icon:new URL('assets/icons/icon-192.png',self.registration.scope).href,data:{peer:state.peer_id,owner:binding.uid}});
}
self.addEventListener('push',event=>event.waitUntil(receivePush().catch(()=>{})));
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
 const binding=await getBinding(),data=event.notification.data;if(!binding||String(binding.uid)!==String(data?.owner))return;
 const url=new URL('./',self.registration.scope);if(Number(data.peer)>0)url.searchParams.set('chat',String(data.peer));const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 for(const c of windows)if(c.url.startsWith(self.registration.scope)){if(Number(data.peer)>0)c.postMessage({type:'OPEN_CHAT',peer:data.peer,owner:data.owner});await c.focus();return;}
 await self.clients.openWindow(url.href);
})());});
