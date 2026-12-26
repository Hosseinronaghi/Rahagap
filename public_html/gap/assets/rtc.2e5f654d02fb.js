import {uuid as safeUUID} from './compat.4bbc6ce36d18.js';
'use strict';
import {encryptMessage,decryptMessage,encryptFile,decryptFile,toB64,fromB64} from './crypto.e5423390ab36.js';
import {requireVerifiedPeer,relayPreference,rtcPolicy} from './trust.1285d9711912.js';
// SDP is authenticated end-to-end. The PHP relay receives only encrypted offers/answers.
export class LiveLink {
 constructor({api,identity,accept,onText,onFile,onState,onEnd,onRoom,cancelIncoming,notice,onTyping}){Object.assign(this,{api,identity,accept,onText,onFile,onState,onEnd,onRoom,cancelIncoming,notice,onTyping});this.after=0;this.seen=new Set();this.active=null;this.polling=false;this.ended=new Set();this.iceInbox=new Map();}
 start(){if(!this.timer)this.timer=setInterval(()=>{const interval=this.active?2000:this.identity().peer?4000:8000;if(Date.now()-(this.lastPollAt||0)<interval)return;this.lastPollAt=Date.now();this.poll().catch(e=>this.notice(e.message));},2000);}
 stop(){clearInterval(this.timer);this.timer=null;this.cancelIncoming?.();this.pendingIncoming=null;this.end(false);this.seen.clear();this.ended.clear();this.after=0;this.iceInbox.clear();}
 async poll(){if(this.polling||document.hidden&&!this.active)return;this.polling=true;
  try{const {me}=this.identity();if(!me)return;for(const [id,file] of this.active?.received||[])if(Date.parse(file.row.expires_at)<=Date.now())this.active.received.delete(id);
   const result=await this.api('rtc_poll',{after:this.after,other:this.active?.peer.id||0,ready:!document.hidden,view_peer:this.identity().peer?.id||0});if(this.identity().me!==me)return;if(this.active?.kind!=='direct'&&Number(result.view_peer)>0&&Number(result.view_peer)===Number(this.identity().peer?.id))this.onTyping?.(Boolean(result.typing));if(result.allowed===false)this.end(false);if(this.active){try{await this.verifiedPeer(this.active.peer.id);}catch(e){this.end(false);
    if(e.name==='NotAllowedError'||e.name==='SecurityError')throw new Error('مجوز میکروفون داده نشده است؛ دسترسی میکروفون را در تنظیمات برنامه یا مرورگر بررسی کنید.');
    if(e.name==='NotFoundError'||!navigator.mediaDevices?.getUserMedia)throw new Error('میکروفون در دسترس نیست.');
    if(e.name==='NotReadableError')throw new Error('میکروفون در دسترس نیست یا برنامهٔ دیگری از آن استفاده می‌کند.');
    throw e;}}
   const decoded=[];for(const item of result.signals){if(this.identity().me!==me)return;this.after=Math.max(this.after,Number(item.id));try{const value=await this.decodeSignal(item);if(value)decoded.push(value);}catch(e){this.notice(e.message);}}
   // Inspect the entire fetched batch before prompting; a queued cancellation suppresses its old offer.
   for(const value of decoded)if(value.payload.type==='end')this.ended.add(value.peer.id+':'+value.payload.id);
   while(this.ended.size>300)this.ended.delete(this.ended.values().next().value);
   for(const value of decoded){if(value.payload.type==='offer'&&this.ended.has(value.peer.id+':'+value.payload.id))continue;
    this.signal(value).catch(e=>this.notice(e.message));
   }
  }finally{this.polling=false;}}
 async decodeSignal(item){
  const identity=this.identity();if(!identity.me||!identity.keys)return null;
  const peer=(await this.api('peer',{other:item.sender_id})).peer;await requireVerifiedPeer(identity.me,peer);
  const row=JSON.parse(item.envelope);if(String(row.sender_id)!==String(peer.id)||Number(row.protocol_version)!==3)return null;
  const payload=JSON.parse(await decryptMessage(row,identity.me,peer,identity.keys.privateKey,{trusted:true,purpose:'signal'}));
  if(this.identity().me!==identity.me||payload.v!==1||!['offer','answer','end','candidate'].includes(payload.type)||!['direct','voice'].includes(payload.kind)||typeof payload.id!=='string'||!/^[a-f0-9-]{36}$/.test(payload.id))return null;
  if(this.seen.has(row.message_uuid))return null;this.seen.add(row.message_uuid);if(this.seen.size>200)this.seen.delete(this.seen.values().next().value);
  return {peer,row,payload,identity};
 }
 async signal({peer,row,payload,identity}){
  const callKey=peer.id+':'+payload.id;
  if(payload.type==='candidate'){
   if(this.ended.has(callKey))return;
   if(!Array.isArray(payload.candidates)||payload.candidates.length>20)throw new Error('بستهٔ مسیر اتصال معتبر نیست.');
   const candidates=payload.candidates.filter(c=>c&&typeof c.candidate==='string'&&c.candidate.length<3000&&(c.sdpMid===null||typeof c.sdpMid==='string')&&(c.sdpMLineIndex===null||Number.isInteger(c.sdpMLineIndex)));
   if(this.active?.id===payload.id&&String(this.active.peer.id)===String(peer.id)&&this.active.epoch===Number(row.chat_epoch)&&this.active.pc.remoteDescription){for(const c of candidates)await this.active.pc.addIceCandidate(c);}
   else{const queued=this.iceInbox.get(callKey)||{at:Date.now(),epoch:Number(row.chat_epoch),items:[]};queued.items.push(...candidates);queued.items=queued.items.slice(-80);this.iceInbox.set(callKey,queued);for(const [k,v]of this.iceInbox)if(Date.now()-v.at>60000||this.iceInbox.size>20)this.iceInbox.delete(k);}
   return;
  }
  if(payload.type==='end'){
   this.ended.add(callKey);
   if(this.pendingIncoming?.key===callKey)this.cancelIncoming?.();
  }
  if(payload.type==='offer'){
   if(typeof payload.relay_only!=='boolean')throw new Error('سیاست حریم خصوصی اتصال معتبر نیست.');
   // Resolve simultaneous invitations deterministically; one offer survives.
   if(this.active&&String(this.active.peer.id)===String(peer.id)&&!this.active.ready&&this.active.kind===payload.kind){
    if(Number(identity.me.id)<Number(peer.id))return;this.end(false);
   }
   if(this.active||this.pendingIncoming){await this.sendSignal(peer,{...payload,type:'end',reason:'busy'},Number(row.chat_epoch));return;}
   const incoming={key:callKey};this.pendingIncoming=incoming;let accepted;try{accepted=await this.accept(peer,payload.kind,relayPreference()||payload.relay_only);}finally{if(this.pendingIncoming===incoming)this.pendingIncoming=null;}
   if(this.ended.has(callKey))return;if(!accepted){await this.sendSignal(peer,{...payload,type:'end',reason:'rejected'},Number(row.chat_epoch)).catch(()=>{});return;}
   const current=this.identity();if(!current.me||String(current.me.id)!==String(identity.me.id)||String(current.peer?.id)!==String(peer.id)||!current.trust?.canSend)return;
   const fresh=await this.verifiedPeer(peer.id);if(fresh.public_key!==peer.public_key||fresh.signing_public_key!==peer.signing_public_key)throw new Error('کلید مخاطب تغییر کرده است؛ اتصال متوقف شد.');
   const room=(await this.api('chat_state',{other:peer.id})).room;if(Number(room.generation)!==Number(row.chat_epoch)||this.ended.has(callKey))return;this.onRoom?.(room);
   const link=await this.create(peer,payload.kind,payload.id,Number(row.chat_epoch),payload.relay_only);
   try{await link.pc.setRemoteDescription({type:'offer',sdp:payload.sdp});await this.applyIce(link);await link.pc.setLocalDescription(await link.pc.createAnswer());await this.gather(link);
    if(this.active===link){link.candidates=[];link.sentDescription=true;await this.sendSignal(peer,{v:1,id:link.id,kind:link.kind,type:'answer',sdp:link.pc.localDescription.sdp},link.epoch);this.flushIce(link).catch(e=>this.notice(e.message));}
   }catch(e){if(this.active===link)this.end();throw e;}
  }else if(this.active&&this.active.id===payload.id&&String(this.active.peer.id)===String(peer.id)&&this.active.epoch===Number(row.chat_epoch)){
   if(payload.type==='end'){this.end(false);this.notice(payload.reason==='busy'?'مخاطب در ارتباط دیگری است.':payload.reason==='rejected'?'مخاطب درخواست اتصال را نپذیرفت.':'مخاطب ارتباط را پایان داد.');}else if(this.active.pc.signalingState==='have-local-offer'){await this.active.pc.setRemoteDescription({type:'answer',sdp:payload.sdp});await this.applyIce(this.active);}
  }
 }
 async verifiedPeer(id){const current=this.identity();const peer=(await this.api('peer',{other:id})).peer;if(this.identity().me!==current.me)throw new Error('نشست تغییر کرده است.');return requireVerifiedPeer(current.me,peer);}
 async sendSignal(peer,payload,epoch){
  const fresh=await this.verifiedPeer(peer.id);if(fresh.public_key!==peer.public_key||fresh.signing_public_key!==peer.signing_public_key)throw new Error('کلید مخاطب تغییر کرده است.');const {me,keys}=this.identity();if(!keys)throw new Error('صندوق بسته است.');
  const row=await encryptMessage(JSON.stringify(payload),me,peer,keys.signingKey,{ttl:60,epoch,purpose:'signal'});await this.api('rtc_signal',{other:peer.id,...row});}
 async create(peer,kind,id,epoch,remoteRelay=false){
  if(this.active||this.busy)throw new Error('ابتدا ارتباط فعلی را قطع کنید.');
  if(!globalThis.RTCPeerConnection)throw new Error('مرورگر از ارتباط مستقیم پشتیبانی نمی‌کند.');
  this.busy=true;const serial=this.serial||0;try{const identity=this.identity();
  const config=await this.api('rtc_config');if((this.serial||0)!==serial||this.identity().me!==identity.me)throw new Error('درخواست ارتباط لغو شد.');
  const fresh=await this.verifiedPeer(peer.id);if(fresh.public_key!==peer.public_key||fresh.signing_public_key!==peer.signing_public_key)throw new Error('کلید مخاطب تغییر کرده است.');
  const relayOnly=relayPreference()||remoteRelay,policy=rtcPolicy(config,relayOnly);
  const pc=new RTCPeerConnection(policy),link={relayOnly,pc,peer,kind,id,epoch,received:new Map(),files:new Map(),rows:new Set(),ready:false};
  link.candidates=[];link.sentDescription=false;
  pc.onicecandidate=event=>{if(!event.candidate||this.active!==link)return;link.candidates.push(event.candidate.toJSON());if(link.sentDescription&&!link.iceTimer)link.iceTimer=setTimeout(()=>{link.iceTimer=null;this.flushIce(link).catch(e=>this.notice(e.message));},400);};
  pc.onicecandidateerror=()=>{if(this.active===link)this.onState('یکی از سرویس‌های اتصال پاسخ نداد؛ مسیرهای دیگر بررسی می‌شوند');};
  this.active=link;this.onState('در حال اتصال'+(config.turn_configured?'':' · TURN تنظیم نشده'));
  link.timeout=setTimeout(()=>{if(this.active===link&&!link.ready){this.notice(config.turn_configured?'اتصال برقرار نشد؛ دسترسی شبکه و تنظیمات TURN باید بررسی شوند.':config.iceServers.length?'اتصال با مسیرهای فعلی برقرار نشد؛ این شبکه ممکن است TURN لازم داشته باشد.':'سرویس STUN یا TURN تنظیم نشده است؛ اتصال بین شبکه‌های متفاوت ممکن نیست. از مدیر بخواهید سرویس اتصال تنظیم کند.');this.end();}},45000);
  pc.onconnectionstatechange=()=>{if(this.active!==link)return;
   if(pc.connectionState==='connected'){link.ready=true;clearTimeout(link.timeout);this.onState(kind==='voice'?'تماس صوتی برقرار است':'چت مستقیم متصل است');}
   if(['failed','closed'].includes(pc.connectionState)){if(pc.connectionState==='failed')this.notice('مسیر مستقیم شبکه برقرار نشد؛ در برخی شبکه‌ها TURN لازم است.');this.end(false);}
   if(pc.connectionState==='disconnected'){this.onState('ارتباط مستقیم قطع شد');clearTimeout(link.disconnect);link.disconnect=setTimeout(()=>{if(this.active===link&&pc.connectionState==='disconnected')this.end(false);},10000);}else clearTimeout(link.disconnect);
  };
  pc.ondatachannel=event=>this.channel(link,event.channel);
  if(kind==='voice'){
   try{link.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
    if(this.active!==link){link.stream.getTracks().forEach(t=>t.stop());throw new Error('تماس پایان یافت.');}
    for(const track of link.stream.getTracks())pc.addTrack(track,link.stream);
    pc.ontrack=event=>{if(this.active!==link)return;const audio=document.getElementById('remoteAudio');audio.srcObject=event.streams[0]||new MediaStream([event.track]);audio.play().catch(()=>this.notice('برای شنیدن صدا دکمه پخش صدا را بزنید.'));};
   }catch(e){this.end(false);throw e;}
  }
  return link;}finally{this.busy=false;}
 }
 async call(peer,kind,epoch){const serial=this.serial||0;
  const stillSelected=()=>{if(String(this.identity().peer?.id)!==String(peer.id)||(this.serial||0)!==serial)throw new Error('گفتگو تغییر کرد؛ درخواست ارتباط لغو شد.');};
  peer=await this.verifiedPeer(peer.id);stillSelected();
  if(!Boolean(Number(peer.online)))throw new Error('مخاطب هنوز آمادهٔ ارتباط نیست؛ هر دو نفر باید آنلاین باشید و صندوق‌ها باز باشند.');
  const room=(await this.api('chat_state',{other:peer.id})).room;stillSelected();this.onRoom?.(room);stillSelected();epoch=Number(room.generation);const link=await this.create(peer,kind,safeUUID(),epoch);
  try{this.channel(link,link.pc.createDataChannel('raha-'+kind,{ordered:true}));await link.pc.setLocalDescription(await link.pc.createOffer());await this.gather(link);
   if(this.active===link){link.candidates=[];link.sentDescription=true;await this.sendSignal(peer,{v:1,id:link.id,kind,relay_only:link.relayOnly,type:'offer',sdp:link.pc.localDescription.sdp},epoch);this.onState('درخواست ارسال شد؛ منتظر پذیرش مخاطب');this.flushIce(link).catch(e=>this.notice(e.message));}
  }catch(e){if(this.active===link)this.end();throw e;}}
 async gather(link){if(link.pc.iceGatheringState==='complete')return;
  await new Promise(resolve=>{const end=()=>{clearTimeout(timer);link.pc.removeEventListener('icegatheringstatechange',change);resolve();},change=()=>{if(link.pc.iceGatheringState==='complete')end();};const timer=setTimeout(end,1000);link.pc.addEventListener('icegatheringstatechange',change);});}
 async flushIce(link){
  if(this.active!==link||!link.sentDescription||link.flushingIce)return;link.flushingIce=true;
  try{while(this.active===link&&link.candidates.length){const candidates=link.candidates.splice(0,20);await this.sendSignal(link.peer,{v:1,id:link.id,kind:link.kind,type:'candidate',candidates},link.epoch);}}
  finally{link.flushingIce=false;}
 }
 async applyIce(link){const key=link.peer.id+':'+link.id,queued=this.iceInbox.get(key);this.iceInbox.delete(key);if(queued&&queued.epoch===link.epoch&&Date.now()-queued.at<60000)for(const c of queued.items)if(this.active===link)await link.pc.addIceCandidate(c);}
 channel(link,channel){if(link.dc){channel.close();return;}link.dc=channel;channel.bufferedAmountLowThreshold=65536;
  channel.onopen=()=>{if(this.active===link)this.onState(link.kind==='direct'?'چت مستقیم متصل است':'تماس صوتی برقرار است');};
  channel.onclose=()=>{if(this.active===link)this.end(false);};
  channel.onmessage=event=>{link.queue=(link.queue||Promise.resolve()).then(()=>this.data(link,event.data)).catch(e=>{this.notice(e.message);if(this.active===link)this.end();});};
 }
 async data(link,raw){if(this.active!==link||typeof raw!=='string'||raw.length>90000)return;
  const packet=JSON.parse(raw);if(packet.call!==link.id)return;
  if(packet.type==='typing'){if(link.kind==='direct'&&typeof packet.active==='boolean')this.onTyping?.(packet.active);return;}
  if(packet.type==='row'){
   const {me,keys,trust,peer}=this.identity();if(!keys||!trust?.canDisplay||String(peer?.id)!==String(link.peer.id))return;
   const row=packet.row;if(row.protocol_version!==3||row.purpose!=='direct'||Number(row.chat_epoch)!==link.epoch||link.rows.has(row.message_uuid))return;
   const text=await decryptMessage(row,me,peer,keys.privateKey,{trusted:true,purpose:'direct'});if(this.active!==link)return;link.rows.add(row.message_uuid);
   if(link.rows.size>1000){this.end();throw new Error('برای ادامه، ارتباط تازه برقرار کنید.');}
   if(row.attachment_id){const info=JSON.parse(text);if(info.id!==row.attachment_id||info.size>20971520||info.size<1||info.type!=='file')throw new Error('فایل معتبر نیست.');
    if(link.received.size>=3)throw new Error('تعداد فایل هم‌زمان زیاد است.');
    link.received.set(info.id,{info,row,chunks:[],size:0});
   }else this.onText(row,text,false);
  }else if(packet.type==='chunk'){
   const entry=link.received.get(packet.id);if(!entry)return;
   if(Date.parse(entry.row.expires_at)<=Date.now()){link.received.delete(packet.id);return;}
   if(!Number.isInteger(packet.n)||packet.n!==entry.chunks.length||typeof packet.bytes!=='string'||packet.bytes.length>22000)throw new Error('بخش فایل معتبر نیست.');
   const bytes=fromB64(packet.bytes);entry.size+=bytes.length;if(entry.size>entry.info.size+16)throw new Error('حجم فایل معتبر نیست.');entry.chunks.push(bytes);
   if(entry.size===entry.info.size+16){const cipher=new Uint8Array(entry.size);let offset=0;for(const chunk of entry.chunks){cipher.set(chunk,offset);offset+=chunk.length;}
    link.received.delete(packet.id);const clear=await decryptFile(entry.info,cipher);if(this.active!==link)return;
    this.onFile(entry.row,entry.info,clear,false);
   }
  }
 }
 async write(packet){const link=this.active,dc=link?.dc;if(!dc||dc.readyState!=='open')throw new Error('ارتباط مستقیم هنوز آماده نیست.');
  if(dc.bufferedAmount>262144)await new Promise((resolve,reject)=>{const done=()=>{clearTimeout(timer);dc.removeEventListener('bufferedamountlow',done);dc.removeEventListener('close',closed);resolve();},closed=()=>{clearTimeout(timer);reject(new Error('ارتباط بسته شد.'));};const timer=setTimeout(()=>{dc.removeEventListener('bufferedamountlow',done);dc.removeEventListener('close',closed);reject(new Error('ارسال فایل متوقف شد.'));},10000);dc.addEventListener('bufferedamountlow',done,{once:true});dc.addEventListener('close',closed,{once:true});});
  if(this.active!==link||dc.readyState!=='open')throw new Error('ارتباط بسته شد.');dc.send(JSON.stringify({call:link.id,...packet}));
 }
 async sendTyping(active){if(this.active?.kind==='direct')await this.write({type:'typing',active:Boolean(active)});}
 async sendText(text,ttl,expiresAt=null){const link=this.active,{me,keys}=this.identity();if(link?.kind!=='direct')throw new Error('چت مستقیم متصل نیست.');
  const row=await encryptMessage(text,me,link.peer,keys.signingKey,{ttl,epoch:link.epoch,purpose:'direct',expiresAt});if(this.active!==link)throw new Error('ارتباط تغییر کرده است.');link.rows.add(row.message_uuid);await this.write({type:'row',row});this.onText(row,text,true);}
 async sendFile(file,ttl,{signal,onProgress}={}){const link=this.active,{me,keys}=this.identity();if(link?.kind!=='direct')throw new Error('چت مستقیم متصل نیست.');
  const {cipher,info}=await encryptFile(file),row=await encryptMessage(JSON.stringify(info),me,link.peer,keys.signingKey,{ttl,epoch:link.epoch,attachment:info.id,purpose:'direct'});
  if(this.active!==link)throw new Error('ارتباط تغییر کرده است.');link.rows.add(row.message_uuid);await this.write({type:'row',row});for(let offset=0,n=0;offset<cipher.length;offset+=16384,n++){if(signal?.aborted)throw new DOMException('ارسال لغو شد.','AbortError');if(this.active!==link)throw new Error('ارتباط تغییر کرده است.');await this.write({type:'chunk',id:info.id,n,bytes:toB64(cipher.subarray(offset,offset+16384))});onProgress?.(Math.min(100,Math.round((offset+16384)/cipher.length*100)));}
  if(this.active===link)this.onFile(row,info,await file.arrayBuffer(),true);
 }
 mute(){const track=this.active?.stream?.getAudioTracks()[0];if(!track)return false;track.enabled=!track.enabled;return !track.enabled;}
 end(notify=true){this.serial=(this.serial||0)+1;const link=this.active;if(!link)return;this.active=null;clearTimeout(link.timeout);clearTimeout(link.disconnect);clearTimeout(link.iceTimer);link.pc.onicecandidate=null;link.pc.onicecandidateerror=null;
  if(notify)this.sendSignal(link.peer,{v:1,id:link.id,kind:link.kind,type:'end'},link.epoch).catch(()=>{});
  link.pc.onconnectionstatechange=null;link.dc&&(link.dc.onclose=null);link.dc?.close();link.pc.close();link.stream?.getTracks().forEach(t=>t.stop());link.received.clear();link.files.clear();
  const audio=document.getElementById('remoteAudio');if(audio){audio.srcObject=null;audio.pause();}this.onEnd(link.kind);this.onState('ارتباط پایان یافت');
 }
}
