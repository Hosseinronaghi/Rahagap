import {claimNotification,getBinding} from './assets/notification-store.79ed6e7148e1.js';
const PREFIX='raha-gap-static-'+new URL(self.registration.scope).pathname+'-',CACHE=PREFIX+'1fcfe26110fa';
const FILES=["assets/qrcode.c345e191768f.js","assets/compat.4bbc6ce36d18.js","assets/crypto.e5423390ab36.js","assets/qr.e75850445783.js","assets/trust.1285d9711912.js","assets/poll.3809ad54868e.js","assets/pwa.bfc3d1a5ada1.js","assets/rtc.2e5f654d02fb.js","assets/update-ui.33dd1651e763.js","assets/chat-view.e5bc71341fa2.js","assets/dialogs.8fc6b285a360.js","assets/ui-shell.e5edc1b66a9c.js","assets/notification-store.79ed6e7148e1.js","assets/notifications.645aa2e45ecc.js","assets/message-model.0592afcfc6fd.js","assets/message-ui.f31bb87adc28.js","assets/file-transfer.29acdf42b77c.js","assets/groups.7aff8c84b497.js","assets/experience.7f15f8927085.js","assets/voice.f48cb5355248.js","assets/offline-queue.ea3b9bb38458.js","assets/unlock-attempt.c38ea8f86321.js","assets/app.7b892af22022.js","assets/install.6c84d9029006.js","assets/upgrade.900df0e512e1.js","assets/config-builder.84239cd4d36f.js","assets/style.a8d2475b0c63.css","assets/fonts/Vazirmatn-FD-Regular.woff2","assets/fonts/Vazirmatn-FD-Bold.woff2","assets/icons/icon-192.png","assets/icons/icon-512.png","assets/icons/icon.svg","manifest.webmanifest","offline.html"],URLS=new Set(FILES.map(file=>new URL(file,self.registration.scope).href));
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
