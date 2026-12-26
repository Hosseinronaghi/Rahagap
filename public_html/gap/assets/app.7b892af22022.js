import {uuid as safeUUID} from './compat.4bbc6ce36d18.js';
import {ExpirySchedule,nearLatest,searchTerm,matchesSearch} from './chat-view.e5bc71341fa2.js';
import {openDialog,topDialog} from './dialogs.8fc6b285a360.js';
import {initShell} from './ui-shell.e5edc1b66a9c.js';
'use strict';
import {createKeys,unlockKeys,rewrapKeys,checkVaultPassword,vaultMigrationProof,createSigning,enrollmentProof,encryptMessage,decryptMessage,fingerprint,checkPasswords,checkText,createRecovery,encryptFile,decryptFile,toB64,fromB64,recoveryAuth,openRecovery,recoveryProof,signDeletion,verifyDeletion} from './crypto.e5423390ab36.js';
import {trustState,allowStandard,verifyPeer,normalizeFingerprint,rtcPolicy,relayPreference,setRelayPreference} from './trust.1285d9711912.js';
import {drawFingerprintQR} from './qr.e75850445783.js';
import {PollCoordinator} from './poll.3809ad54868e.js';
import {initPWA} from './pwa.bfc3d1a5ada1.js';
import {LiveLink} from './rtc.2e5f654d02fb.js';
import {initUpdater} from './update-ui.33dd1651e763.js';
import qrcode from './qrcode.c345e191768f.js';
import {Notifications} from './notifications.645aa2e45ecc.js';
import {MessageUI} from './message-ui.f31bb87adc28.js';
import {packText,packControl,unpack} from './message-model.0592afcfc6fd.js';
import {Groups} from './groups.7aff8c84b497.js';
import {uploadFile,fetchFile} from './file-transfer.29acdf42b77c.js';
import {initExperience,updateViewport} from './experience.7f15f8927085.js';
import {VoiceRecorder} from './voice.f48cb5355248.js';
import {OfflineQueue} from './offline-queue.ea3b9bb38458.js';
import {UnlockAttempt} from './unlock-attempt.c38ea8f86321.js';
const offlineQueue=new OfflineQueue();let historySearchSerial=0, historyController=null, historyCursor=null, historyDone=false, historyEntries=new Map(), failedCallTimer, historyExpiryTimer, calling=false;
let nativePushRequest=null, currentAppCodeID=null;
let fileController=null,mfaPending=false,reauthWait=null;
let notifications=null,vaultLocking=false,lastActivity=Date.now(),hiddenSince=0,typingSent=0,typingStopTimer=null,typingHideTimer=null,unreadBoundary=0,directUnread=0;
let unlockAttempt=null,deleteTarget=null,messageUI=null,previewFile=null,previewURL=null,lastServerAt=0;
const $=id=>document.getElementById(id),nf=new Intl.NumberFormat('fa-IR');
if(/RahaGapAndroid\//.test(navigator.userAgent))document.documentElement.classList.add('native-app');
let renderQueue=Promise.resolve();
let csrf='',me=null,keys=null,selected=null,trust=null,epoch=0,selection=0,registerMode=false,last=0,first=0,readSent=0;
let friendsState='loading';
let meta={friends:[],dialogs:[]},metaHash='',timer=null,delay=5000,fetching=false,coordinator=null,inviteCode='',recoveryCode='',recoveryAfter=null;
let roomSettingsBusy=false;let room=null,transport='stored',leaving=false,fileBusy=false,roomSetting=Promise.resolve(),selectRequest=0;
const objectURLs=new Set();
const requests=new Set(),seenIDs=new Set(),seenUUIDs=new Set(),pending=new Map();
const nameOf=user=>user.display_name||user.username;
const initial=user=>Array.from(nameOf(user).trim())[0]||'ر';
const fpText=fp=>fp.match(/.{1,4}/g).join(' ');
function notice(message){$('notice').textContent=message;clearTimeout(notice.timer);notice.timer=setTimeout(()=>$('notice').textContent='',12000);}
function nativeToolbarReady(){
 const supported=document.documentElement.classList.contains('native-app')&&typeof window.RahaUI?.postMessage==='function';
 document.documentElement.classList.toggle('native-fallback',!supported);
 $('nativeAppSettings').hidden=!supported;$('nativeChatAppSettings').hidden=!supported;
 return supported;
}
function openNativeSettings(){
 if(nativeToolbarReady())try{window.RahaUI.postMessage(JSON.stringify({action:'open_settings'}));}catch{}
}
$('nativeAppSettings').onclick=openNativeSettings;
$('nativeChatAppSettings').onclick=()=>{$('chatSettings').close();openNativeSettings();};
function show(name){
 const active=document.activeElement;
 if(active&&['auth','unlock'].some(id=>id!==name&&$(id).contains(active)))active.blur();
 for(const id of ['auth','unlock','chat'])$(id).hidden=id!==name;
 document.documentElement.dataset.screen=name;
 if(document.documentElement.classList.contains('native-app')){
  window.scrollTo(0,0);
  const ready=nativeToolbarReady();
  try{window.RahaUI?.postMessage(JSON.stringify({screen:name,toolbar:name==='chat'&&ready}));}catch{document.documentElement.classList.add('native-fallback');}
 }
}
function dialog(id){openDialog($(id));}
function ignore(error){if(error.name!=='AbortError')notice(error.message||'خطای ارتباط');}
function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function button(text,fn,className='subtle'){const node=el('button',className,text);node.type='button';node.onclick=async()=>{node.disabled=true;try{await fn();}catch(e){ignore(e);}finally{node.disabled=false;}};return node;}
function zeroKeys(){if(keys){for(const field of ['rsaEncoded','signingEncoded'])if(keys[field])new Uint8Array(keys[field]).fill(0);}keys=null;}
function clearAccount(){
 nativePushRequest=null;clearAppCode();$('appCodeList').replaceChildren();$('appDeviceList').replaceChildren();resetChatView();leavePolicySeen.clear();offlineQueue.lock().catch(()=>{});
 groups?.clear();$('sidebarGroupList').replaceChildren();$('groupCount').hidden=true;setConnectionState('auth');
 fileController?.abort();voice?.cancel();mfaPending=false;$('mfaLoginField').hidden=true;clearSecuritySecrets();
 stopTyping();if(!vaultLocking)notifications?.unbind().catch(()=>{});lastActivity=Date.now();hiddenSince=0;
 unlockAttempt?.cancel();unlockAttempt=null;deleteTarget=null;clearDeleteForm();
 selectRequest++;answerLive?.(false);live?.stop();clearHistory();room=null;transport='stored';$('transportMode').value='stored';epoch++;selection++;clearTimeout(timer);timer=null;for(const c of requests)c.abort();requests.clear();coordinator?.close();coordinator=null;zeroKeys();
 me=selected=trust=null;last=first=readSent=0;meta={friends:[],dialogs:[]};metaHash='';paintFriendsState('loading');seenIDs.clear();seenUUIDs.clear();pending.clear();inviteCode=recoveryCode='';recoveryAfter=null;
 for(const d of document.querySelectorAll('dialog'))if(d.open)d.close();
 for(const id of ['vaultPassword','vaultConfirm','resetVault','resetVaultConfirm','migrationLogin','migrationVault','migrationConfirm','password','passwordConfirm','unlockPass','recoveryCurrentPass','resetCode','resetPassword','resetConfirm','expectedFingerprint','messageInput'])$(id).value='';
 for(const id of ['messages','outbox','dialogsList','friendsList','requestsList','adminUsers','invitesList','searchResult','blockedList'])$(id).replaceChildren();
 for(const id of ['recoveryCode','inviteResult','myFingerprint','fingerprint','myName','myUsername'])$(id).textContent='';
 setAuthMode(false);$('invite').value='';$('sendButton').disabled=true;$('conversationBody').hidden=true;$('conversationEmpty').hidden=false;$('chat').classList.remove('chat-open');show('auth');
}
async function api(action,payload={},retried=false,options={}){
 const generation=epoch,controller=new AbortController();const abort=()=>controller.abort();if(options.signal?.aborted)controller.abort();else options.signal?.addEventListener('abort',abort,{once:true});requests.add(controller);const deadline=setTimeout(()=>controller.abort(new DOMException('پاسخ سرور طول کشید؛ دوباره تلاش کنید.','TimeoutError')),30000);
 try{
  const response=await fetch('api.php',{method:'POST',credentials:'same-origin',signal:controller.signal,headers:{'Content-Type':'application/json','X-Raha-Protocol':'1'},body:JSON.stringify({action,csrf,...payload})});
  let data;try{data=JSON.parse(await response.text());}catch{throw new Error('پاسخ سرور معتبر نیست؛ گزارش خطای هاست را بررسی کنید.');}
  if(response.status===403&&data.error?.startsWith('مجوز دستگاه:')){clearAccount();document.getElementById('authForm').hidden=true;document.getElementById('toggleAuth').hidden=true;}
  if(response.status===401){clearAccount();if(action!=='login')setTimeout(()=>refreshStatus().catch(()=>{}),0);}
  if(response.status===403&&data.error?.startsWith('نشست نامعتبر')&&!retried&&action!=='status'){
   const oldID=me?.id,status=await api('status',{},true);csrf=status.csrf;
   if(String(oldID||'')!==String(status.user?.id||'')){clearAccount();throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');}
   return await api(action,payload,true,options);
  }
  if(response.status===428&&!retried){await requestReauth();return api(action,payload,true,options);}
  if(!response.ok){const error=new Error(data.error||'ارتباط با سرور برقرار نشد.');error.status=response.status;throw error;}
  if(me)setConnectionState('connected');else setConnectionState('auth');
  if((data.protocol!==1&&!(data.protocol==null&&data.version==='0.13.0')))throw new Error('فایل‌های سرور و رابط هم‌نسخه نیستند؛ همهٔ فایل‌های بسته را جایگزین و صفحه را تازه کنید.');
  if(generation!==epoch)throw new DOMException('نشست تغییر کرده است.','AbortError');return data;
 }catch(error){if(!error.status&&error.name!=='AbortError')setConnectionState(navigator.onLine?'retry':'offline');throw error;}finally{clearTimeout(deadline);requests.delete(controller);options.signal?.removeEventListener('abort',abort);}
}
let queueSerial=0;
function queueFor(peer=selected){return peer?[...pending.values()].filter(i=>String(i.peer.id)===String(peer.id)):[];}
function queueKey(item){return item.queueId||String(item.peer.id);}
function discard(item){
 if(pending.get(queueKey(item))!==item)return;
 pending.delete(queueKey(item));
 if(me)offlineQueue.remove(me.id,item.peer.id,item.queueId).catch(ignore);
}
function updateComposer(){
 const count=queueFor().length;$('sendButton').disabled=!me||!keys||!trust?.canSend||(transport==="stored"&&count>=20)||fileBusy||(transport==='direct'&&(live.active?.kind!=='direct'||live.active?.dc?.readyState!=='open'));
 $('messageInput').disabled=!trust?.canSend;
 $('attachFile').disabled=!trust?.canSend||fileBusy||(transport==='direct'&&(live.active?.kind!=='direct'||live.active?.dc?.readyState!=='open'));
 $('voiceCall').disabled=trust?.mode!=='verified'||!trust?.canSend||(Boolean(live.active)||calling);$('startDirect').disabled=trust?.mode!=='verified'||!trust?.canSend||(Boolean(live.active)||calling);
 $('composerHint').textContent=!selected?'':!selected.can_send?'ارسال تازه فقط پس از پذیرش دوستی و رفع مسدودی ممکن است.':trust?.mode==='verified'?'هویت مخاطب روی این مرورگر تأیید شده است.':trust?.mode==='standard'?'پیام رمزگذاری و امضا می‌شود؛ برای تماس یا انتقال مستقیم، اثر انگشت کامل را تأیید کنید.':'برای شروع، اثر انگشت را تأیید کنید یا گفتگوی معمولی را انتخاب کنید.';
}
function paintTrust(){
 if(!trust)return;$('trustLabel').textContent=trust.mode==='verified'?'هویت تأییدشده':trust.mode==='changed'?'کلید تغییر کرده':'هویت تأییدنشده';
 $('trustButton').title=$('trustLabel').textContent;$('trustButton').setAttribute('aria-label',$('trustLabel').textContent+'؛ بررسی اثر انگشت');
 $('trustButton').className='trust-pill'+(trust.mode==='verified'?' verified':trust.mode==='changed'?' changed':'');
 $('trustBanner').className='trust-banner'+(trust.mode==='verified'?' verified':'');
 $('trustBanner').hidden=trust.mode==='verified'&&selected.can_send;
 $('trustStatus').textContent=trust.mode==='changed'?'کلید مخاطب تغییر کرده؛ ارسال و نمایش متن متوقف است. اثر انگشت تازه را مستقل تأیید کنید.':trust.mode==='legacy'?'مخاطب باید یک بار صندوق کلید خود را در نسخهٔ جدید باز کند.':trust.mode==='standard'?'برای اطمینان از هویت مخاطب و چت امن‌تر، اثر انگشت را تأیید کنید.':trust.mode==='verified'?'هویت تأیید شده؛ برای ارسال، دوستی باید پذیرفته شده باشد.':'گفتگو تا انتخاب وضعیت اعتماد قفل است. تأیید اثر انگشت، هویت مخاطب را بررسی می‌کند.';
 $('standardChat').hidden=trust.mode!=='locked';$('verifyPeer').hidden=trust.mode==='legacy';
 $('requestPeerFriend').hidden=selected.can_send||selected.blocked||selected.friend_status!=='none';updateComposer();
}
function timeOf(value,full=false){const date=new Date(value.endsWith('Z')?value:value.replace(' ','T')+'Z');if(Number.isNaN(date.getTime()))return '';
 return new Intl.DateTimeFormat('fa-IR',full?{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}:{hour:'2-digit',minute:'2-digit'}).format(date);}
function person(user,detail,unread=0){
 const row=el('button','person'+(String(selected?.id)===String(user.id)?' active':''));row.type='button';row.append(el('span','avatar',initial(user)));
 const text=el('span','person-content');text.append(el('strong','',(isPinned(user.id)?'📌 ':'')+nameOf(user)),el('small','',(detail||'@'+user.username)+(Boolean(Number(user.online))?' · آنلاین':'')));row.append(text);
 const side=el('span','person-side');if(user.last_at){const t=el('time','',timeOf(user.last_at));t.dateTime=user.last_at.replace(' ','T')+'Z';side.append(t);}if(unread)side.append(el('span','badge',unread>99?'۹۹+':nf.format(unread)));row.append(side);
 row.onclick=()=>selectPeer(user.id).catch(ignore);return row;
}
function paintFriendsState(state){
 friendsState=state;
 const ready=state==='ready', error=state==='error';
 for(const [text,retry,label] of [['friendsStatus','retryFriends','فهرست دوستان'],['requestsStatus','retryRequests','درخواست‌ها']]){
  $(text).hidden=ready;
  $(text).textContent=error?'دریافت '+label+' کامل نشد.':'در حال دریافت '+label+'…';
  $(retry).hidden=!error;
 }
 $('friendsEmpty').hidden=!ready||meta.friends.some(f=>f.status==='accepted');
 $('requestsEmpty').hidden=!ready||meta.friends.some(f=>f.status==='pending');
}
function renderMeta(){
 if(selected){const current=meta.friends.find(x=>String(x.id)===String(selected.id))||meta.dialogs.find(x=>String(x.id)===String(selected.id));if(current){selected.display_name=current.display_name;$('chatTitle').textContent=nameOf(selected);$('peerAvatar').textContent=initial(selected);}}
 $('dialogsList').replaceChildren();$('friendsList').replaceChildren();$('requestsList').replaceChildren();let unread=0,incoming=0;
 for(const item of meta.dialogs){unread+=Number(item.unread_count);$('dialogsList').append(person(item,item.unavailable?'حساب در دسترس نیست':(Number(item.unread_count)?'پیام تازه':'برای بازکردن گفتگو انتخاب کنید'),Number(item.unread_count)));}
 for(const friend of [...meta.friends].sort((a,b)=>Number(isPinned(b.id))-Number(isPinned(a.id)))){if(friend.status==='accepted')$('friendsList').append(person(friend,'@'+friend.username));else{
  const received=String(friend.requester_id)!==String(me.id);if(received)incoming++;
  const card=el('div','request-card');card.append(el('strong','',nameOf(friend)),el('small','',received?'@'+friend.username+' · درخواست ورودی':'@'+friend.username+' · در انتظار پذیرش'));
  const actions=el('div','inline-actions');if(received)actions.append(button('پذیرش',()=>contact('friend_accept',friend.id),'primary'));
  actions.append(button(received?'رد درخواست':'لغو درخواست',()=>contact('friend_remove',friend.id)));card.append(actions);$('requestsList').append(card);
 }}
 $('dialogsEmpty').hidden=meta.dialogs.length>0;paintFriendsState(friendsState);
 $('requestCount').textContent=nf.format(incoming);$('requestCount').hidden=!incoming;$('unreadTotal').textContent=nf.format(unread)+' خوانده‌نشده';$('unreadTotal').hidden=!unread;
 document.title=(unread?'('+nf.format(unread)+') ':'')+'رها گپ';
}
function applyMeta(data){if(data.meta&&(friendsState!=='ready'||data.meta_hash!==metaHash)){groups?.receive(data.meta.groups||[]).catch(ignore);notifications?.observe(data.meta).catch(ignore);meta=data.meta;metaHash=data.meta_hash;friendsState='ready';renderMeta();}}
function renderRows(rows,older=false){const generation=selection;renderQueue=renderQueue.catch(()=>{}).then(()=>{if(generation===selection)return renderRowsInner(rows,older);});return renderQueue;}
const list=()=> $('messages');
const expiry=new ExpirySchedule(bubble=>{
 if(bubble.dataset.url){URL.revokeObjectURL(bubble.dataset.url);objectURLs.delete(bubble.dataset.url);}
 const id=bubble.dataset.uuid;if(id&&messageUI?.items.get(id)?.bubble===bubble)messageUI.erase(id);else bubble.remove();
});
function resetChatView(keepOptions=false){
 expiry.clear();setCallStatus('');$('newMessages').hidden=true;resetChatSearch();$('leavePolicy').hidden=true;
 if(!keepOptions&&$('chatSettings').open)$('chatSettings').close();
}
function jumpLatest(){ list().scrollTop=list().scrollHeight;$('newMessages').hidden=true; }
function updateAfterAppend(stick,added){
 if(!added)return;if(stick)jumpLatest();else $('newMessages').hidden=false;
 if($('chatSearch').open)paintChatSearch();
}
$('newMessages').onclick=()=>{jumpLatest();markRead().catch(ignore);};
let readScheduled;
list().addEventListener('scroll',()=>{
 if(!nearLatest(list()))return;
 $('newMessages').hidden=true;clearTimeout(readScheduled);
 const generation=selection;readScheduled=setTimeout(()=>{if(generation===selection)markRead().catch(ignore);},150);
},{passive:true});
async function renderRowsInner(rows,older=false){
 const user=me,peer=selected,material=keys,generation=selection;if(!user||!peer||!material)return;
 const fragment=document.createDocumentFragment();
 for(const row of rows){const id=Number(row.id);if(!Number.isSafeInteger(id)||id<1)continue;
  if(Number(row.protocol_version)===3&&(Date.parse(row.expires_at)<=Date.now()||Number(row.chat_epoch)!==Number(room?.generation)))continue;
  if(seenIDs.has(String(id)))continue;
  if([2,3].includes(Number(row.protocol_version))&&seenUUIDs.has(row.message_uuid)){last=Math.max(last,id);first=first?Math.min(first,id):id;continue;}
  const mine=String(row.sender_id)===String(user.id),bubble=el('div','bubble'+(mine?' mine':''));let valid=false,content=null,fileInfo=null;
  if(!trust.canDisplay){bubble.textContent='برای نمایش پیام، وضعیت اعتماد گفتگو را انتخاب کنید.';bubble.classList.add('unverified');}
  else try{const text=await decryptMessage(row,user,peer,material.privateKey,{trusted:true,purpose:'message'});
   if(row.attachment_id){const info=JSON.parse(text);if(info.type!=='file'||info.id!==row.attachment_id)throw new Error('فایل معتبر نیست.');
    fileInfo=info;content={type:'text',text:info.name,reply:null};bubble.append(el('p','',info.name+' · '+nf.format(info.size)+' بایت'),button('دریافت فایل',async()=>{
     if(Date.parse(row.expires_at)<=Date.now())throw new Error('فایل منقضی شده است.');
     const cipher=await fetchFile(api,info,{onProgress:p=>notice('دریافت فایل: '+nf.format(p)+'٪')}),clear=await decryptFile(info,cipher);
     if(generation!==selection||Date.parse(row.expires_at)<=Date.now())return;downloadFile(info,clear);
    }));
    if(/^audio\/(webm|ogg|mp4)(?:;.*)?$/.test(info.mime||''))bubble.append(button('پخش پیام صوتی',async()=>{if(bubble.querySelector('audio'))return;const cipher=await fetchFile(api,info),clear=await decryptFile(info,cipher);if(generation!==selection||Date.parse(row.expires_at)<=Date.now())return;attachAudio(bubble,info,clear);}));
   }else{content=unpack(text);if(content.type!=='text')throw new Error('کاربرد پیام معتبر نیست.');bubble.append(linkedText(content.text));}
   bubble.dataset.expires=row.expires_at||'';valid=true;}

  catch(e){bubble.textContent='[پیام معتبر یا قابل رمزگشایی نیست؛ متن نمایش داده نشد]';bubble.classList.add('unverified');}
  if(generation!==selection||user!==me)return;
  const label=Number(row.protocol_version)===1?'پیام قدیمی؛ هویت فرستنده تأیید نشده':trust.mode==='verified'?'امضای معتبر · هویت تأییدشده':'امضای معتبر · هویت تأییدنشده';
  bubble.append(el('small','',valid?timeOf(row.client_sent_at||row.created_at)+' · '+label:'متن نمایش داده نشد'));if(valid)messageUI.decorate(bubble,row,content,fileInfo);fragment.append(bubble);expiry.track(bubble,row.expires_at);
  seenIDs.add(String(id));if([2,3].includes(Number(row.protocol_version)))seenUUIDs.add(row.message_uuid);last=Math.max(last,id);first=first?Math.min(first,id):id;
 }
 const stick=nearLatest(list()),added=fragment.childElementCount;
 if(older){const height=list().scrollHeight,top=list().scrollTop;list().prepend(fragment);list().scrollTop=top+list().scrollHeight-height;}
 else list().append(fragment);
 paintUnread();if(!older)updateAfterAppend(stick,added);
}
async function markRead(){if(!selected||!trust?.canDisplay||document.hidden||!nearLatest(list())||last<=readSent)return;const peer=selected,id=last;readSent=id;
 try{await api('read',{other:peer.id,id});const row=meta.dialogs.find(x=>String(x.id)===String(peer.id));if(row){row.unread_count=0;renderMeta();}}
 catch(e){if(selected===peer)readSent=0;ignore(e);}
}
async function consumeSync(data){if(!me)return;lastServerAt=Date.now();applyMeta(data);
 if(selected&&data.room&&Number(data.other)===Number(selected.id))applyRoom(data.room);
 if(selected&&data.peer&&String(data.peer.id)===String(selected.id)){
  const changed=selected.public_key!==data.peer.public_key||selected.signing_public_key!==data.peer.signing_public_key,oldMode=trust.mode;
  Object.assign(selected,data.peer);paintPresence();if(changed||!data.peer.can_send)live.end();trust=await trustState(me,selected);paintTrust();
  if(changed||oldMode!==trust.mode){selection++;last=first=readSent=0;seenIDs.clear();seenUUIDs.clear();resetChatView();messageUI?.clear();$('messages').replaceChildren();if(changed)notice('کلید مخاطب تغییر کرده است؛ هویت را دوباره مستقل تأیید کنید.');schedule(0);return;}
 }
 if(transport==='stored'&&selected&&Number(data.other)===Number(selected.id)&&Number(data.after??0)<=last){const initialLoad=last===0;if(initialLoad)unreadBoundary=Number(meta.dialogs.find(d=>String(d.id)===String(selected.id))?.read_id||0);await renderRows(data.messages||[]);if(initialLoad)$('olderButton').hidden=(data.messages||[]).length<25&&unreadBoundary===0;await markRead();}
 if(data.extras&&selected&&transport==='stored')await consumeExtras(data.extras);
 $('connectionStatus').textContent='متصل';$('retryConnection').hidden=true;
}
async function syncNow(force=false){if(!me||!keys||(fetching&&!force))return 0;const fetchToken={};fetching=fetchToken;const peer=selected,generation=selection,after=last;
 try{const data=await api('sync',{other:peer?.id||0,direct:transport==='direct',after,unread_from:after===0,meta_hash:force?'':metaHash,event_after:messageUI?.eventAfter||0,ready:!document.hidden});if(generation!==selection)return 0;
  data.after=after;await consumeSync(data);return data.messages?.length||0;
 }finally{if(fetching===fetchToken)fetching=false;}}
function schedule(wait=delay){clearTimeout(timer);if(!me||!keys||document.hidden||!navigator.onLine)return;
 timer=setTimeout(async()=>{try{const peer=selected,generation=selection,after=last,key=String(peer?.id||0)+':'+transport;
  await coordinator.run(key,async()=>{const data=await api('sync',{other:peer?.id||0,direct:transport==='direct',after,unread_from:after===0,meta_hash:metaHash,event_after:messageUI?.eventAfter||0,ready:!document.hidden});return {...data,meta:data.meta||meta,after};},async data=>{if(generation!==selection)return;await consumeSync(data);delay=data.messages?.length===25?700:5000;});
 }catch(e){if(friendsState==='loading')paintFriendsState('error');ignore(e);$('connectionStatus').textContent='ارتباط قطع شد؛ تلاش خودکار تا ۳۰ ثانیهٔ دیگر';$('retryConnection').hidden=false;delay=30000;}schedule();},wait);
}
async function startChat(){
 setTimeout(()=>loadSecurity().catch(ignore),0);
 const prefs=offlineQueue.preference(me.id);$('offlineEnabled').checked=Boolean(prefs.enabled);$('offlineRetain').checked=Boolean(prefs.retain);
 try{for(const item of await offlineQueue.bind(me,keys.vault)){item.status='failed';pending.set(queueKey(item),item);}if(pending.size)notice('پیام‌های صف آفلاین بازیابی شدند؛ پیش از ارسال، آن‌ها را بررسی کنید.');}catch(error){notice(error.message);}
 lastActivity=Date.now();hiddenSince=document.hidden?Date.now():0;await notifications.bind(me.id);if(notifications.options.push&&typeof Notification!=='undefined'&&Notification.permission==='granted')notifications.subscribe().catch(e=>notifications.status(e.message));
 try{if(localStorage.getItem('raha-native-push:'+new URL('.',location.href).pathname+':'+me.id)==='1'){nativePushRequest={nonce:safeUUID(),uid:String(me.id)};window.RahaNotice?.postMessage(JSON.stringify({type:'fcm_resume',nonce:nativePushRequest.nonce}));}}catch{}
 show('chat');$('unlockPass').value='';$('myName').textContent=nameOf(me);$('myUsername').textContent='@'+me.username;$('myAvatar').textContent=initial(me);$('adminButton').hidden=me.role!=='admin';
 coordinator?.close();coordinator=new PollCoordinator(me.id,async(key,data)=>{if(String(selected?.id||0)+':'+transport!==key)return;if(Number(data.after||0)>last)await syncNow(true);else await consumeSync(data);schedule();},clearAccount);
 const generation=epoch;try{if(!navigator.onLine)throw Error('اینترنت قطع است.');await syncNow(true);}catch(e){if(generation!==epoch)return;if(friendsState!=='ready')paintFriendsState('error');ignore(e);$('connectionStatus').textContent='دریافت فهرست کامل نشد؛ تلاش دوباره';}
 if(generation!==epoch||!keys)return;live.start();schedule();const destination=new URL(location.href).searchParams.get('chat');if(destination&&/^\d+$/.test(destination)){history.replaceState({},'',location.pathname);selectPeer(destination).catch(ignore);}
}
async function unlock(pass,attempt){
 if(!globalThis.isSecureContext||!globalThis.crypto?.subtle)throw new Error('رمزگشایی امن در دسترس نیست؛ HTTPS و نسخهٔ Android System WebView را بررسی کنید.');
 const generation=epoch,user=me;
 const step=async(label,fn)=>{const result=await attempt.step(label,fn);if(generation!==epoch)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');return result;};
 let material=null;
 try{
 material=await step('۱ از ۳ · بازکردن و بررسی کلیدهای صندوق…',()=>unlockKeys(user,pass));
 if(!user.signing_public_key){
  const bundle=await step('۲ از ۳ · آماده‌سازی امضای حساب قدیمی…',()=>createSigning(material.vault));
  const challenge=(await step('۲ از ۳ · دریافت مجوز ارتقای کلید…',()=>api('signing_challenge'))).challenge;
  const proof=await step('۲ از ۳ · تأیید مالکیت کلید…',()=>enrollmentProof(material.rsaEncoded,user.id,challenge,bundle));
  me=(await step('۲ از ۳ · ثبت کلید امضا…',()=>api('enroll_signing',{signing_public_key:bundle.signing_public_key,encrypted_signing_key:bundle.encrypted_signing_key,signing_iv:bundle.signing_iv,proof}))).user;
  for(const key of ['rsaEncoded','signingEncoded'])if(material[key])new Uint8Array(material[key]).fill(0);
  material=await step('۲ از ۳ · بررسی صندوق ارتقایافته…',()=>unlockKeys(me,pass));
 }
 attempt.assert();keys=material;$('unlockPass').value='';
 if(Number(me.vault_version)!==1){$('unlockStatus').textContent='صندوق باز شد؛ رمز صندوق جداگانه را در فرم جدید تعیین کنید.';show('unlock');dialog('vaultMigrationDialog');return;}
 // Do not keep the user on the unlock form while waiting for the first sync.
 attempt.progress('۳ از ۳ · صندوق باز شد؛ دریافت فهرست گفتگوها…');
 await startChat();
 }catch(e){if(keys!==material&&material)for(const key of ['rsaEncoded','signingEncoded'])if(material[key])new Uint8Array(material[key]).fill(0);throw e;}
}

async function selectPeer(id){
 const request=++selectRequest;await leaveConversation();if(request!==selectRequest)return;clearTimeout(timer);const generation=++selection;selected=null;trust=null;last=first=readSent=0;seenIDs.clear();seenUUIDs.clear();resetChatView();messageUI?.clear();$('messages').replaceChildren();$('outbox').replaceChildren();updateComposer();
 const result=await api('peer',{other:id});if(generation!==selection)return;selected=result.peer;paintPresence();trust=await trustState(me,selected);if(generation!==selection)return;
 $('conversationEmpty').hidden=true;$('conversationBody').hidden=false;$('chat').classList.add('chat-open');$('chatTitle').textContent=nameOf(selected);$('peerUsername').textContent='@'+selected.username;$('peerAvatar').textContent=initial(selected);
 const activePeer=selected,state=await api('chat_state',{other:activePeer.id});if(generation!==selection||selected!==activePeer)return;room=state.room;applyRoom(room);paintTrust();renderMeta();renderPending();await syncNow(true);schedule();
}
async function reloadTrust(){if(!selected)return;trust=await trustState(me,selected);paintTrust();last=first=readSent=0;seenIDs.clear();seenUUIDs.clear();resetChatView();messageUI?.clear();$('messages').replaceChildren();await syncNow();schedule();}
function openFingerprint(){if(!selected)return;$('fingerprint').textContent=fpText(trust.fp);$('expectedFingerprint').value='';$('fingerprintStatus').textContent='';dialog('fingerprintDialog');}
$('trustButton').onclick=$('verifyPeer').onclick=openFingerprint;
$('standardChat').onclick=async()=>{try{trust=await allowStandard(me,selected);await reloadTrust();}catch(e){ignore(e);}};
$('expectedFingerprint').addEventListener('input',event=>{$('fingerprintStatus').textContent='';const input=event.target,start=input.selectionStart,end=input.selectionEnd;const ascii=value=>value.replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)-(c>='۰'&&c<='۹'?0x6f0:0x660)));input.value=ascii(input.value);if(start!==null)input.setSelectionRange(start,end);});
$('verifyForm').onsubmit=async event=>{event.preventDefault();try{await verifyPeer(me,selected,normalizeFingerprint($('expectedFingerprint').value));$('fingerprintDialog').close();await reloadTrust();notice('هویت مخاطب روی این مرورگر تأیید شد.');}catch(e){$('fingerprintStatus').textContent=e.message;ignore(e);}};
$('olderButton').onclick=async()=>{if(!selected||!first)return;const peer=selected,generation=selection,before=first;$('olderButton').disabled=true;
 try{const rows=(await api('messages',{other:peer.id,before})).messages;if(generation!==selection)return;await renderRows(rows,true);if(generation!==selection)return;$('olderButton').hidden=rows.length<25;}
 catch(e){ignore(e);}finally{$('olderButton').disabled=false;}};
for(const node of document.querySelectorAll('[data-tab]'))node.onclick=()=>{const tab=node.dataset.tab;if(!node.classList.contains('active'))document.querySelector('.list-area').scrollTop=0;for(const name of ['dialogs','groups','friends','requests'])$(name+'Pane').hidden=name!==tab;for(const button of document.querySelectorAll('[data-tab]')){button.classList.toggle('active',button===node);button.setAttribute('aria-pressed',String(button===node));}};
$('retryRequests').onclick=$('retryFriends').onclick=async()=>{
 const generation=epoch;
 paintFriendsState('loading');
 try{await syncNow(true);}catch(e){if(generation===epoch)ignore(e);}
 finally{if(generation===epoch&&friendsState!=='ready')paintFriendsState('error');}
};
$('backToList').onclick=async()=>{selectRequest++;try{await leaveConversation();selected=trust=room=null;clearHistory();$('conversationBody').hidden=true;$('conversationEmpty').hidden=false;$('chat').classList.remove('chat-open');renderMeta();schedule(0);}catch(e){ignore(e);}};
async function contact(action,id){const removing=['friend_remove','block'].includes(action),current=selected&&String(selected.id)===String(id);if(current&&removing)await leaveConversation();await api(action,{other:id});
 if(current&&removing){selected=trust=room=null;clearHistory();$('conversationBody').hidden=true;$('conversationEmpty').hidden=false;$('chat').classList.remove('chat-open');updateComposer();}
 meta.friends=(await api('friends')).friends;metaHash='';renderMeta();await syncNow(true);if(current&&!removing)await selectPeer(id);notice(action==='friend_request'?'درخواست دوستی ارسال شد.':action==='friend_accept'?'به دوستان شما اضافه شد.':'تغییر ذخیره شد.');}
$('newFriend').onclick=$('emptyAddFriend').onclick=()=>{$('searchResult').replaceChildren();dialog('searchDialog');};
$('searchForm').onsubmit=async event=>{event.preventDefault();const submit=$('searchForm').querySelector('button');submit.disabled=true;
 try{const user=(await api('user_search',{username:$('searchUsername').value.trim()})).user;$('searchResult').replaceChildren();if(!user){$('searchResult').append(el('p','muted','کاربری با این نام در دسترس نیست.'));return;}
  $('searchResult').append(el('strong','',nameOf(user)),el('p','muted','@'+user.username));
  if(user.friend_status==='accepted')$('searchResult').append(button('بازکردن گفتگو',async()=>{$('searchDialog').close();await selectPeer(user.id);},'primary'));
  else if(user.friend_status==='pending')$('searchResult').append(el('p','hint','درخواست دوستی موجود است؛ بخش درخواست‌ها را بررسی کنید.'));
  else $('searchResult').append(button('ارسال درخواست دوستی',async()=>{await contact('friend_request',user.id);$('searchDialog').close();},'primary'));
 }catch(e){ignore(e);}finally{submit.disabled=false;}};
$('requestPeerFriend').onclick=()=>contact('friend_request',selected.id).catch(ignore);
$('peerOptions').onclick=()=>{paintChatMute();$('peerOptionsTitle').textContent=nameOf(selected);$('removeFriend').hidden=selected.friend_status==='none';$('pinPeer').textContent=isPinned(selected.id)?'برداشتن سنجاق مخاطب':'سنجاق‌کردن مخاطب';dialog('peerDialog');};
$('removeFriend').onclick=async()=>{if(!selected||!confirm('دوستی یا درخواست دوستی حذف شود؟'))return;try{await contact('friend_remove',selected.id);$('peerDialog').close();}catch(e){ignore(e);}};
$('blockPeer').onclick=async()=>{if(!selected||!confirm('این کاربر مسدود شود؟ ارسال تازه در هر دو جهت متوقف می‌شود.'))return;try{await contact('block',selected.id);$('peerDialog').close();}catch(e){ignore(e);}};
function renderPending(){
 $('outbox').replaceChildren();const list=queueFor();if(!list.length){updateComposer();return;}
 if(list.length>1)$('outbox').append(el('small','',list.length.toLocaleString('fa-IR')+' از ۲۰ پیام در صف'));
 for(const item of list){
 const box=el('div','pending-message');box.setAttribute('role','status');box.append(el('p','',item.text),el('small','',item.status==='sending'?'در حال ارسال…':item.status==='queued'?'در صف · منتظر اتصال اینترنت':'ارسال تأیید نشد؛ تلاش دوباره'));
 if(item.status==='failed'||item.status==='queued'){if(item===list[0])box.append(button('تلاش دوباره',()=>sendPending(item)));box.append(button('کنارگذاشتن',()=>{discard(item);renderPending();}));}
 $('outbox').append(box);}updateComposer();
}
async function sendPending(item){
 if(item.busy||!me||!keys||!trust?.canSend||queueFor()[0]!==item||transport!=='stored')return;if(!navigator.onLine){item.status='queued';renderPending();return;}item.busy=true;const account=me,material=keys,generation=epoch;item.status='sending';renderPending();
 try{
  if(item.expires&&item.expires<=Date.now())throw Error('پیام صف منقضی شده است؛ آن را کنار بگذارید.');
  if(item.row){const status=await api('send_status',{other:item.peer.id,message_uuid:item.row.message_uuid,signature:item.row.signature});if(generation!==epoch||me!==account)return;if(status.accepted||status.deleted){item.status="sent";discard(item);renderPending();await syncNow(true);return;}if(Date.parse(item.row.expires_at)<=Date.now()||Date.now()-Date.parse(item.row.client_sent_at)>120000)throw Error('بستهٔ پیام منقضی شده است؛ آن را کنار بگذارید و پیام تازه بفرستید.');}
  const current=(await api('peer',{other:item.peer.id})).peer;
  if(generation!==epoch||me!==account||pending.get(queueKey(item))!==item)return;
  if(current.public_key!==item.peer.public_key||current.signing_public_key!==item.peer.signing_public_key||!current.can_send)throw new Error('کلید یا وضعیت دوستی تغییر کرده است؛ ارسال متوقف شد.');
  if(!item.row)item.row=await encryptMessage(item.encoded||packText(item.text),account,item.peer,material.signingKey,{ttl:item.ttl,epoch:item.epoch,...(item.expires?{expiresAt:new Date(item.expires).toISOString()}:{})});
  if(generation!==epoch||me!==account||pending.get(queueKey(item))!==item)return;
  await offlineQueue.save(item);
  if(generation!==epoch||me!==account||pending.get(queueKey(item))!==item)return;
  await api('send',{other:item.peer.id,...item.row});if(generation!==epoch||me!==account)return;item.status='sent';discard(item);renderPending();
  try{await syncNow(true);}catch(e){ignore(e);}delay=5000;schedule();
 }catch(e){if(generation!==epoch)return;item.status=navigator.onLine?'failed':'queued';renderPending();ignore(e);}finally{item.busy=false;
  if(generation===epoch&&me===account&&item.status==='sent'&&String(selected?.id)===String(item.peer.id)){
   const next=queueFor()[0];if(next&&next.status==='queued')void sendPending(next);
  }
 }
}
$('sendForm').onsubmit=async event=>{event.preventDefault();if(!selected||!trust?.canSend||!keys||(transport==='stored'&&queueFor().length>=20))return;
 const text=$('messageInput').value.trim();if(!text)return;stopTyping();try{checkText(text);}catch(e){ignore(e);return;}
 if(transport==='direct'){const generation=selection,input=$('messageInput'),draft=input.value;try{$('sendButton').disabled=true;await live.sendText(packText(text,messageUI.selectedReply()),Number($('messageTTL').value));if(generation!==selection)return;messageUI.reply(null);if(input.value===draft)input.value='';}catch(e){if(generation===selection)ignore(e);}finally{updateComposer();}return;}
 const item={queueId:Date.now()+"-"+String(queueSerial++).padStart(8,"0")+"-"+safeUUID(),text,encoded:packText(text,messageUI.selectedReply()),peer:selected,row:null,status:'queued',ttl:Number($('messageTTL').value),epoch:Number(room.generation),expires:Date.now()+Number($('messageTTL').value)*1000};pending.set(queueKey(item),item);renderPending();jumpLatest();messageUI.reply(null);$('messageInput').value='';$('messageInput').rows=1;try{await offlineQueue.save(item);}catch(error){notice('ذخیرهٔ آفلاین کامل نشد: '+error.message);}await sendPending(item);
};
$('messageInput').addEventListener('input',()=>{$('messageInput').rows=Math.min(4,Math.max(1,$('messageInput').value.split('\n').length));});
function setAuthMode(mode){mfaPending=false;$('username').disabled=false;$('password').required=true;$('username').disabled=false;$('mfaLoginField').hidden=true;registerMode=mode;$('registerFields').hidden=!registerMode;
 $('authSubmit').textContent=registerMode?'ساخت حساب':'ورود به حساب';$('toggleAuth').textContent=registerMode?'قبلاً حساب ساخته‌ام':'ثبت‌نام با دعوت';
 $('password').autocomplete=registerMode?'new-password':'current-password';
 for(const id of ['passwordConfirm','vaultPassword','vaultConfirm','invite']){$(id).required=registerMode;$(id).disabled=!registerMode;}
}
$('toggleAuth').onclick=()=>setAuthMode(!registerMode);
$('invite').addEventListener('input',e=>{e.target.value=normalizeFingerprint(e.target.value);});
$('authForm').onsubmit=async event=>{
 event.preventDefault();const submit=$('authSubmit'),label=submit.textContent;submit.disabled=true;submit.textContent=registerMode?'در حال ساخت حساب و کلیدها…':'در حال ورود و بازکردن صندوق…';
 try{
  const password=$('password').value,username=$('username').value.trim();
  if(registerMode){checkPasswords(password,$('passwordConfirm').value);const vault=$('vaultPassword').value;checkVaultPassword(password,vault,$('vaultConfirm').value);const invite=normalizeFingerprint($('invite').value);
   if(!/^[A-Z2-9]{6}$/.test(invite))throw new Error('کد دعوت ۶ کاراکتری مدیر را وارد کنید.');
   const {signingKey:unused,...bundle}=await createKeys(vault),material=await unlockKeys({...bundle,username},vault),recovery=await createRecovery({...bundle,username},material);
   me=(await api('register',{username,display_name:$('registerName').value,password,invite,vault_version:1,...bundle,...recovery.bundle})).user;keys=material;
   $('password').value=$('passwordConfirm').value=$('vaultPassword').value=$('vaultConfirm').value='';
   try{await startChat();}finally{showRecovery(recovery.code);}
  }else{
   const result=mfaPending?await api('login_mfa',{code:$('mfaLoginCode').value}):await api('login',{username,password});$('password').value='';
   if(result.mfa_required){mfaPending=true;$('username').disabled=true;$('password').required=false;$('mfaLoginField').hidden=false;$('mfaLoginCode').focus();notice('کد برنامهٔ رمزساز یا یکی از کدهای بازیابی دومرحله‌ای را وارد کنید.');return;}
   me=result.user;mfaPending=false;$('username').disabled=false;$('password').required=true;$('mfaLoginField').hidden=true;$('mfaLoginCode').value='';show('unlock');
  }
 }catch(e){ignore(e);}finally{submit.disabled=false;submit.textContent=label;}
};
$('unlockForm').onsubmit=async event=>{
 event.preventDefault();if(unlockAttempt)return;
 const submit=$('unlockForm').querySelector('button'),attempt=new UnlockAttempt(text=>{$('unlockStatus').textContent=text;});
 unlockAttempt=attempt;submit.disabled=true;$('cancelUnlock').hidden=false;$('unlockForm').setAttribute('aria-busy','true');
 try{await unlock($('unlockPass').value,attempt);}
 catch(e){const text=e.name==='OperationError'?'گذرواژهٔ صندوق نادرست است یا صندوق قابل بازشدن نیست.':e.message||'بازکردن صندوق کامل نشد.';$('unlockStatus').textContent=text;notice(text);}
 finally{attempt.finish();if(unlockAttempt===attempt)unlockAttempt=null;submit.disabled=false;$('cancelUnlock').hidden=true;$('unlockForm').removeAttribute('aria-busy');}
};
$('cancelUnlock').onclick=()=>unlockAttempt?.cancel();
async function logout(){await leaveConversation().catch(ignore);coordinator?.logout();try{const result=await api('logout');csrf=result.csrf;}catch(e){ignore(e);}finally{clearAccount();}}
$('logout').onclick=$('logoutUnlock').onclick=logout;
function showRecovery(code,after=null){recoveryCode=code;recoveryAfter=after;$('recoveryCode').textContent=code;$('recoverySaved').checked=false;$('recoveryDone').disabled=true;dialog('recoveryDialog');}
$('recoveryDialog').addEventListener('cancel',event=>event.preventDefault());
$('recoverySaved').onchange=()=>{$('recoveryDone').disabled=!$('recoverySaved').checked;};
$('recoveryDone').onclick=()=>{if(!$('recoverySaved').checked)return;const after=recoveryAfter;recoveryCode='';recoveryAfter=null;$('recoveryCode').textContent='';$('recoveryDialog').close();after?.();};
async function copy(text){if(!text)return;try{await navigator.clipboard.writeText(text);notice('کپی شد.');}catch{notice('کپی خودکار ممکن نیست؛ متن را انتخاب و کپی کنید.');}}
$('copyRecovery').onclick=()=>copy(recoveryCode);
$('downloadRecovery').onclick=()=>{if(!recoveryCode)return;const content='Raha Gap recovery key\nUsername: '+(me?.username||$('resetUsername').value.trim())+'\nRecovery key: '+recoveryCode+'\nKeep this file private. A new key invalidates this one.\n';
 const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'})),link=el('a');link.href=url;link.download='raha-gap-recovery.txt';link.hidden=true;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('forgotPassword').onclick=()=>{$('resetUsername').value=$('username').value;dialog('resetDialog');};
$('resetForm').onsubmit=async event=>{event.preventDefault();const submit=$('resetForm').querySelector('button');submit.disabled=true;
 try{
  const password=$('resetPassword').value;checkPasswords(password,$('resetConfirm').value);const username=$('resetUsername').value.trim(),code=$('resetCode').value,auth=await recoveryAuth(code);
  const user=(await api('recovery_fetch',{username,auth_token:auth})).recovery;
  const vault=$('resetVault').value;checkVaultPassword(password,vault,$('resetVaultConfirm').value);
  const opened=await openRecovery(user,code,vault),fresh=await createRecovery(user,opened.keys),bundle={...opened.bundle,...fresh.bundle};
  const proof=await recoveryProof('reset',user,bundle,opened.keys,password);
  await api('recovery_reset',{mfa_code:$('resetMfa').value,username,auth_token:auth,password,...bundle,recovery_proof:proof});
  for(const id of ['resetCode','resetPassword','resetConfirm','resetVault','resetVaultConfirm'])$(id).value='';$('resetDialog').close();
  setAuthMode(false);$('username').value=username;showRecovery(fresh.code,()=>notice('گذرواژه تغییر کرد؛ با گذرواژهٔ تازه وارد شوید.'));
 }catch(e){notice(e.name==='OperationError'?'کد بازیابی معتبر نیست یا بستهٔ بازیابی تغییر کرده است.':e.message);}finally{submit.disabled=false;}
};
$('openSettings').onclick=async()=>{
 if(!me||!keys)return;const owner=me,generation=epoch;
 $('displayName').value=me.display_name||'';$('settingsUsername').textContent='@'+me.username;
 $('relayOnly').checked=relayPreference();$('showReadReceipts').checked=Number(me.show_read_receipts)!==0;
 $('recoveryStatus').textContent=Number(me.recovery_enabled)?'بازیابی فعال است. ساخت کد تازه، کد قبلی را باطل می‌کند.':'هنوز بازیابی فعال نشده؛ اکنون کد محرمانه بسازید و ذخیره کنید.';
 $('myFingerprint').textContent='در حال آماده‌سازی کد…';$('myQR').hidden=true;
 $('settingsDialog').dispatchEvent(new Event('raha-settings-open'));dialog('settingsDialog');
 try{const fp=await fingerprint(owner);if(owner!==me||generation!==epoch)return;
  $('myFingerprint').textContent=fpText(fp);drawFingerprintQR($('myQR'),fp);$('myQR').hidden=false;
 }catch(e){if(owner===me&&generation===epoch){$('myFingerprint').textContent='کد حساب آماده نشد؛ دوباره تلاش کنید.';ignore(e);}}
};
$('copyMyFingerprint').onclick=async()=>{if(me)await copy(await fingerprint(me));};
$('profileForm').onsubmit=async event=>{event.preventDefault();try{const result=await api('profile',{display_name:$('displayName').value});me.display_name=result.display_name;$('myName').textContent=nameOf(me);$('myAvatar').textContent=initial(me);notice('نام نمایشی ذخیره شد.');}catch(e){ignore(e);}};
$('recoverySetupForm').onsubmit=async event=>{event.preventDefault();if(!me||!keys)return;const submit=$('recoverySetupForm').querySelector('button');submit.disabled=true;const generation=epoch;
 try{const recovery=await createRecovery(me,keys),proof=await recoveryProof('set',me,recovery.bundle,keys);if(generation!==epoch)return;
  await api('recovery_set',{password:$('recoveryCurrentPass').value,...recovery.bundle,recovery_proof:proof});$('recoveryCurrentPass').value='';me.recovery_enabled=1;$('settingsDialog').close();showRecovery(recovery.code);
 }catch(e){ignore(e);}finally{submit.disabled=false;}};
$('loadBlocked').onclick=async()=>{try{const rows=(await api('blocked_users')).users;$('blockedList').replaceChildren();if(!rows.length)$('blockedList').append(el('p','hint','کاربر مسدودشده‌ای ندارید.'));
 for(const row of rows){const item=el('div','blocked-row');item.append(el('span','',nameOf(row)),button('رفع مسدودی',async()=>{await api('unblock',{other:row.id});item.remove();await syncNow(true);}));$('blockedList').append(item);}}catch(e){ignore(e);}};
async function loadAdmin(){
 const [users,invites]=await Promise.all([api('admin_users'),api('invites')]);$('adminUsers').replaceChildren();$('invitesList').replaceChildren();
 for(const row of users.users){const item=el('div','admin-user'),label=el('span');label.append(el('strong','',nameOf(row)),el('small','', '@'+row.username+' · شناسه '+nf.format(row.id)+' · '+(row.role==='admin'?'مدیر':row.disabled_at?'غیرفعال':'فعال')));item.append(label);
 item.dataset.search=(nameOf(row)+' '+row.username).toLocaleLowerCase();
 if(row.role!=='admin'){const mark=document.createElement('input');mark.type='checkbox';mark.dataset.bulkId=row.id;mark.dataset.bulkLabel=row.username;mark.setAttribute('aria-label','انتخاب '+row.username);item.prepend(mark);const actions=el('div','admin-actions');actions.append(button(row.disabled_at?'فعال‌سازی':'غیرفعال‌سازی',async()=>{await api('admin_toggle_user',{user_id:row.id});await loadAdmin();}),button('حذف کامل',()=>openAdminDelete('user',row),'danger'));item.append(actions);}$('adminUsers').append(item);}
 for(const row of invites.invites){const item=el('div','invite-row'),expired=new Date(row.expires_at.replace(' ','T')+'Z')<new Date(),status=Number(row.use_count)>=Number(row.use_limit)?'مصرف‌شده':row.revoked_at?'لغوشده':expired?'منقضی':'فعال';
 const mark=document.createElement('input');mark.type='checkbox';mark.dataset.bulkId=row.id;mark.dataset.bulkLabel='دعوت '+row.id;mark.setAttribute('aria-label','انتخاب دعوت '+row.id);item.append(mark);
 item.dataset.status=Number(row.use_count)>=Number(row.use_limit)?'used':row.revoked_at?'revoked':expired?'expired':'active';
 item.append(el('span','', 'دعوت '+nf.format(row.id)+' · '+nf.format(row.use_count)+' از '+nf.format(row.use_limit)+' · '+status+' · '+timeOf(row.expires_at,true)));
 if(Number(row.use_count)<Number(row.use_limit)&&!row.revoked_at&&!expired)item.append(button('لغو',async()=>{await api('revoke_invite',{invite_id:row.id});await loadAdmin();}));item.append(button('حذف کامل',()=>openAdminDelete('invite',row),'danger'));$('invitesList').append(item);}
 filterAdminUsers();filterInvites();
}
function filterAdminUsers(){const term=$('adminUserSearch').value.trim().toLocaleLowerCase();let count=0;for(const item of $('adminUsers').children){item.hidden=!item.dataset.search.includes(term);if(!item.hidden)count++;}$('adminUserCount').textContent=nf.format(count)+' کاربر';}
$('adminUserSearch').oninput=filterAdminUsers;
for(const node of document.querySelectorAll('[data-admin-tab]'))node.onclick=()=>{for(const pane of document.querySelectorAll('[data-admin-pane]'))pane.hidden=pane.dataset.adminPane!==node.dataset.adminTab;for(const tab of document.querySelectorAll('[data-admin-tab]')){const active=tab===node;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));}};
function clearDeleteForm(){for(const id of ['adminDeleteConfirm','adminDeletePassword'])$(id).value='';$('adminDeleteStatus').textContent='';}
function openAdminDelete(kind,row){deleteTarget={kind,row};clearDeleteForm();$('adminDeleteTitle').textContent=kind==='user'?'حذف دائمی کاربر':'حذف دائمی کد دعوت';$('adminDeleteDescription').textContent=kind==='user'?'حساب @'+row.username+' و پیام‌ها، فایل‌ها و ارتباطات وابسته از سرور حذف و نشست‌های حساب باطل می‌شوند. نسخه‌های ذخیره‌شده روی دستگاه دیگران یا پشتیبان‌ها حذف نمی‌شوند. برای تأیید بنویسید: '+row.username:'دعوت با شناسهٔ '+row.id+' از دیتابیس حذف می‌شود. حسابی که قبلاً با این دعوت ساخته شده، باقی می‌ماند. برای تأیید بنویسید: '+row.id;dialog('adminDeleteDialog');}
$('adminDeleteDialog').addEventListener('close',()=>{deleteTarget=null;clearDeleteForm();});
$('adminDeleteForm').onsubmit=async e=>{e.preventDefault();const target=deleteTarget;if(!target)return;const submit=e.submitter;submit.disabled=true;
 try{await api(target.kind==='user'?'admin_delete_user':'admin_delete_invite',{[target.kind==='user'?'user_id':'invite_id']:target.row.id,confirm:$('adminDeleteConfirm').value,password:$('adminDeletePassword').value});$('adminDeleteDialog').close();await loadAdmin();await syncNow(true);notice('حذف کامل انجام شد.');}
 catch(error){$('adminDeleteStatus').textContent=error.message;}
 finally{$('adminDeletePassword').value='';submit.disabled=false;}
};
$('adminButton').onclick=async()=>{dialog('adminDialog');try{await Promise.all([loadAdmin(),loadDevices(),loadConnectionConfig()]);}catch(e){ignore(e);}};
$('makeInvite').onclick=async()=>{const label=$('makeInvite').textContent;$('makeInvite').disabled=true;$('makeInvite').textContent='در حال ساخت…';try{inviteCode=(await api('invite',{hours:Number($('inviteHours').value),uses:Number($('inviteUses').value)})).invite;$('inviteResult').textContent=inviteCode;$('copyInvite').hidden=false;loadAdmin().catch(ignore);}catch(e){ignore(e);}finally{$('makeInvite').disabled=false;$('makeInvite').textContent=label;}};
$('copyInvite').onclick=()=>copy(inviteCode);
for(const node of document.querySelectorAll('[data-close]'))node.onclick=()=>{$(node.dataset.close).close();if(node.dataset.close==='settingsDialog')$('recoveryCurrentPass').value='';if(node.dataset.close==='resetDialog')for(const id of ['resetCode','resetPassword','resetConfirm','resetVault','resetVaultConfirm'])$(id).value='';};

function clearHistory(keepOptions=false){
 fileController?.abort();voice?.cancel();resetVoiceUI();
 directUnread=0;
 clearPreview();
 $('messageInput').value='';$('messageInput').rows=1;$('fileInput').value='';
 for(const url of objectURLs)URL.revokeObjectURL(url);objectURLs.clear();
 resetChatView(keepOptions);messageUI?.clear();$('messages').replaceChildren();$('outbox').replaceChildren();seenIDs.clear();seenUUIDs.clear();if(!me||!offlineQueue.preference(me.id).enabled)pending.clear();last=first=readSent=0;
}
function applyRoom(next){
 if(room&&(Number(next.generation)<Number(room.generation)||Number(next.generation)===Number(room.generation)&&Number(next.settings_version||0)<Number(room.settings_version||0)))return;
 if(room&&Number(room.generation)!==Number(next.generation)){if(selected){queueFor().forEach(discard);}selection++;live.end(false);clearHistory();notice('پیام‌های این گفتگو برای هر دو طرف پاک شدند.');}
 room=next;paintLeavePolicy();if(!roomSettingsBusy)$('clearOnLeave').checked=Boolean(Number(room.clear_on_leave));if(transport==='stored')$('storageHint').textContent=Number(room.clear_on_leave)?'با خروج هر یک از دو نفر یا بسته‌شدن صفحه، پیام‌های این گفتگو برای هر دو پاک می‌شوند. این تنظیم مشترک را از تنظیمات گفتگو تغییر دهید.':'پیام‌های رمز‌شده تا زمان حذف خودکار باقی می‌مانند؛ حذف با خروج برای هر دو خاموش است.';
}
const leavePolicySeen=new Set();
function paintLeavePolicy(){
 $('leavePolicy').hidden=transport!=='stored'||!selected||!Number(room?.clear_on_leave)||leavePolicySeen.has(String(selected.id));
}
$('leavePolicy').onclick=()=>{$('openChatSettings').click();};
$('openChatSettings').onclick=()=>{if(!selected)return;leavePolicySeen.add(String(selected.id));paintLeavePolicy();
 if(document.documentElement.classList.contains('native-app')){
  if(document.activeElement?.matches('input,textarea,select,[contenteditable]'))document.activeElement.blur();
  try{window.RahaUI?.postMessage(JSON.stringify({action:'hide_chat_keyboard'}));}catch{}
  updateViewport(document.documentElement,window.visualViewport);
 }
 dialog('chatSettings');
};
$('peerOptions').addEventListener('click',()=>{$('chatSettings').close();},{capture:true});
function storageHint(){
 paintLeavePolicy();
 $('startDirect').hidden=transport!=='direct';$('clearOnLeave').disabled=transport==='direct';$('olderButton').hidden=transport==='direct';
 $('storageHint').textContent=transport==='direct'?'مستقیم: تأیید اثر انگشت لازم است و هر دو نفر باید آنلاین باشید. پیام و فایل روی سرور ذخیره نمی‌شوند.':'ذخیرهٔ موقت رمز‌شده: زمان حذف از لحظهٔ ارسال محاسبه می‌شود.';updateComposer();
}
async function leaveConversation(keepOptions=false){
 if(selected&&queueFor().length&&!confirm('پیام تأییدنشده دارید. با خروج از این گفتگو، متن در انتظار از این صفحه پاک می‌شود؛ اگر صف رمز‌شده را فعال کرده باشید نسخهٔ ذخیره‌شده طبق سیاست انتخابی باقی می‌ماند. ادامه می‌دهید؟'))throw new DOMException('خروج لغو شد.','AbortError');
 stopTyping();showPeerTyping(false);
 if(leaving)return leaving;if(!selected)return;
 const peer=selected,wasStored=transport==='stored';
 leaving=(async()=>{try{await roomSetting;const current=room;live.end();
  if(wasStored&&Number(current?.clear_on_leave))await api('chat_leave',{other:peer.id,chat_epoch:Number(current.generation)});clearHistory(keepOptions);
 }finally{leaving=false;}})();return leaving;
}

function downloadFile(info,bytes){
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'})),link=el('a');objectURLs.add(url);link.href=url;
 link.download=String(info.name||'file').replace(/[\/\\\x00-\x1f]/g,'_');link.hidden=true;document.body.append(link);link.click();link.remove();setTimeout(()=>{URL.revokeObjectURL(url);objectURLs.delete(url);},1000);
}
function liveBubble(row,text,mine,info=null,bytes=null){
 if(!selected||transport!=='direct'||Date.parse(row.expires_at)<=Date.now())return;
 let content=info?{type:'text',text:info.name,reply:null}:unpack(text);
 if(content.type!=='text'){messageUI.control(row,content).catch(ignore);return;}
 const bubble=el('div','bubble'+(mine?' mine':''));bubble.dataset.expires=row.expires_at;if(!mine&&document.hidden){row.unread=true;directUnread++;notifications.badge((notifications.meta?.dialogs||[]).reduce((n,d)=>n+Number(d.unread_count),0)+directUnread);}
 if(info){const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));objectURLs.add(url);bubble.dataset.url=url;
  bubble.append(el('p','',info.name+' · '+nf.format(info.size)+' بایت'));const a=el('a','file-download','دریافت فایل');a.href=url;a.download=String(info.name||'file').replace(/[\/\\\x00-\x1f]/g,'_');bubble.append(a);if(/^audio\/(webm|ogg|mp4)(?:;.*)?$/.test(info.mime||''))attachAudio(bubble,info,bytes);
 }else bubble.append(linkedText(content.text));
 bubble.append(el('small','',timeOf(row.client_sent_at)+' · مستقیم · حذف '+timeOf(row.expires_at)));messageUI.decorate(bubble,row,content,info);const stick=mine||nearLatest(list());list().append(bubble);expiry.track(bubble,row.expires_at);paintUnread();updateAfterAppend(stick,1);
 if(!mine){sendDirectAck(row).catch(ignore);notifications.announce({...selected,last_message_id:row.message_uuid},info?'فایل تازه دریافت شد':content.text,true).catch(ignore);}
}

const live=new LiveLink({api,onRoom:applyRoom,cancelIncoming:()=>answerLive?.(false),identity:()=>({me,keys,peer:selected,trust}),notice,
 accept:async(peer,kind,relay)=>{
  if(!await askLive(peer,kind,relay))return false;
  if(String(selected?.id)!==String(peer.id))await selectPeer(peer.id);
  if(trust?.mode!=='verified'||!trust?.canSend){notice('ابتدا اثر انگشت کامل مخاطب را تأیید کنید و از او بخواهید دوباره تماس بگیرد.');return false;}
  if(kind==='direct'){clearHistory();transport='direct';$('transportMode').value=transport;storageHint();}
  return true;
 },onTyping:active=>showPeerTyping(active),onText:liveBubble,onFile:(row,info,bytes,mine)=>liveBubble(row,'',mine,info,bytes),
 onState:state=>{setCallStatus(state,Boolean(live.active));$('endLive').hidden=!live.active;$('muteMic').hidden=live.active?.kind!=='voice';$('playAudio').hidden=live.active?.kind!=='voice';updateComposer();},
 onEnd:kind=>{if(kind==='direct'){clearHistory();notice('ارتباط مستقیم پایان یافت؛ محتوای چت پاک شد.');}updateComposer();}
});
let answerLive=null;
function askLive(peer,kind,relay){
 if(answerLive)return Promise.resolve(false);
 $('incomingDialog').querySelector('p').textContent=relay?'هویت مخاطب تأیید شده است. اجازهٔ اتصال از طریق TURN می‌دهید؟':'هویت مخاطب تأیید شده است. اجازهٔ اتصال مستقیم می‌دهید؟';
 $('incomingTitle').textContent=(kind==='voice'?'تماس صوتی از ':'درخواست چت مستقیم از ')+nameOf(peer);dialog('incomingDialog');
 return new Promise(resolve=>{const timeout=setTimeout(()=>finish(false),25000);const finish=value=>{clearTimeout(timeout);answerLive=null;$('incomingDialog').close();resolve(value);};answerLive=finish;});
}
$('acceptLive').onclick=()=>answerLive?.(true);$('rejectLive').onclick=()=>answerLive?.(false);$('incomingDialog').addEventListener('cancel',e=>{e.preventDefault();answerLive?.(false);});
$('transportMode').onchange=async()=>{const next=$('transportMode').value;try{await leaveConversation(true);transport=next;storageHint();if(selected){room=(await api('chat_state',{other:selected.id})).room;if(next==='stored')await syncNow(true);}}catch(e){$('transportMode').value=transport;ignore(e);}};
$('clearOnLeave').onchange=()=>{if(!selected)return;const peer=selected,generation=selection,enabled=$('clearOnLeave').checked;if(!confirm(enabled?'با خروج هر یک از شما، پیام‌های این گفتگو برای هر دو نفر حذف می‌شوند. این تنظیم مشترک فعال شود؟':'حذف با خروج برای هر دو نفر متوقف شود؟ زمان حذف خودکار پیام‌ها همچنان برقرار است.')){$('clearOnLeave').checked=!enabled;return;}roomSettingsBusy=true;$('clearOnLeave').disabled=true;
 roomSetting=api('chat_settings',{other:peer.id,clear_on_leave:enabled}).then(data=>{if(generation===selection){roomSettingsBusy=false;applyRoom(data.room);}}).catch(error=>{if(generation===selection)$('clearOnLeave').checked=Boolean(Number(room?.clear_on_leave));ignore(error);}).finally(()=>{roomSettingsBusy=false;$('clearOnLeave').disabled=transport==='direct';});};
function setCallStatus(state,active=false){
 clearTimeout(failedCallTimer);$('liveState').textContent=state;$('callStrip').hidden=!state;
 if(!active&&state)failedCallTimer=setTimeout(()=>{$('callStrip').hidden=true;},12000);
}
async function placeCall(kind){
 if(!selected||!room||calling||live.active)return;
 if(!connectionConsent())return;
 const peer=selected,generation=selection;
 calling=true;updateComposer();setCallStatus('در حال بررسی آمادگی مخاطب…',true);
 try{await live.call(peer,kind,Number(room.generation));}
 catch(e){if(generation===selection){setCallStatus(e.message||'ارتباط برقرار نشد.');ignore(e);}}
 finally{calling=false;updateComposer();}
}
$('startDirect').onclick=()=>{$('chatSettings').close();return placeCall('direct');};
$('voiceCall').onclick=()=>placeCall('voice');
$('endLive').onclick=()=>live.end();$('muteMic').onclick=()=>{$('muteMic').textContent=live.mute()?'وصل میکروفون':'قطع میکروفون';};$('playAudio').onclick=()=>$('remoteAudio').play().catch(ignore);
$('attachFile').onclick=()=>$('fileInput').click();
$('fileInput').onchange=()=>{const file=$('fileInput').files[0];$('fileInput').value='';if(file)previewAttachment(file);};
function previewAttachment(file){if(!selected||!trust?.canSend||fileBusy)return;
 if(file.size<1||file.size>20971520){notice('حجم فایل باید بین یک بایت و ۲۰ مگابایت باشد.');return;}
 clearPreview();previewFile={file,peer:String(selected.id),generation:selection};$('filePreviewName').textContent=file.name;$('filePreviewSize').textContent=nf.format(file.size)+' بایت';
 if(/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)){previewURL=URL.createObjectURL(file);$('filePreviewImage').src=previewURL;$('filePreviewImage').hidden=false;}else $('filePreviewImage').hidden=true;
 if(file.type.startsWith('audio/')){previewURL=URL.createObjectURL(file);$('voicePreviewAudio').src=previewURL;$('voicePreviewAudio').hidden=false;}else $('voicePreviewAudio').hidden=true;
 dialog('filePreviewDialog');
}
function clearPreview(){$('voicePreviewAudio').pause();$('voicePreviewAudio').removeAttribute('src');$('voicePreviewAudio').hidden=true;previewFile=null;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$('filePreviewImage').removeAttribute('src');$('filePreviewImage').hidden=true;if($('filePreviewDialog').open)$('filePreviewDialog').close();}
$('filePreviewDialog').addEventListener('close',()=>{$('voicePreviewAudio').pause();$('voicePreviewAudio').removeAttribute('src');$('voicePreviewAudio').hidden=true;previewFile=null;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$('filePreviewImage').removeAttribute('src');$('filePreviewImage').hidden=true;});
$('sendPreviewFile').onclick=async()=>{
 const preview=previewFile;if(!preview||!selected||preview.peer!==String(selected.id)||preview.generation!==selection||fileBusy){clearPreview();return;}
 const file=preview.file,user=me,peer=selected,generation=selection,ttl=Number($('messageTTL').value),current=room;clearPreview();fileBusy=true;fileController=new AbortController();const signal=fileController.signal;updateComposer();$('fileTransfer').hidden=false;$('fileProgress').value=0;$('fileProgressText').textContent='در حال رمزگذاری…';
 const progress=p=>{$('fileProgress').value=p;$('fileProgressText').textContent='ارسال: '+nf.format(p)+'٪';};let fileId=null;
 try{
  if(transport==='direct')await live.sendFile(file,ttl,{signal,onProgress:progress});
  else{const payload=await encryptFile(file);fileId=payload.info.id;if(generation!==selection||me!==user||signal.aborted)throw new DOMException('لغو شد.','AbortError');await uploadFile(api,payload,peer.id,Number(current.generation),{signal,onProgress:progress});
   if(generation!==selection||me!==user||signal.aborted)throw new DOMException('لغو شد.','AbortError');
   const row=await encryptMessage(JSON.stringify(payload.info),user,peer,keys.signingKey,{ttl,epoch:Number(current.generation),attachment:payload.info.id});await api('send',{other:peer.id,...row});await syncNow(true);}
  notice('فایل ارسال شد.');
 }catch(e){if(fileId&&me===user)await api('file_cancel',{file_id:fileId}).catch(()=>{});if(e.name!=='AbortError')ignore(e);notice(e.name==='AbortError'?'ارسال لغو شد.':'ارسال فایل کامل نشد.');if(signal.aborted&&transport==='direct')live.end();}
 finally{fileBusy=false;fileController=null;$('fileTransfer').hidden=true;updateComposer();}
};
$('cancelFile').onclick=()=>fileController?.abort();

setInterval(()=>{
 paintPresence();
 let removed=false;for(const [id,item] of pending)if(item.expires&&item.expires<=Date.now()||item.row&&Date.parse(item.row.expires_at)<=Date.now()){discard(item);removed=true;}if(removed)renderPending();
},1000);

window.addEventListener('pagehide',()=>{
 answerLive?.(false);live.end(false);
 if(me)navigator.sendBeacon('api.php',new Blob([JSON.stringify({action:'presence_leave',csrf})],{type:'application/json'}));
 if(me&&selected&&room&&transport==='stored'&&Number(room.clear_on_leave))navigator.sendBeacon('api.php',new Blob([JSON.stringify({action:'chat_leave',csrf,other:selected.id,chat_epoch:Number(room.generation)})],{type:'application/json'}));
 clearHistory();
});

function connectionConsent(){return confirm(relayPreference()?'اجازهٔ اتصال از طریق TURN به مخاطب تأییدشده می‌دهید؟':'اجازهٔ اتصال مستقیم به مخاطب تأییدشده می‌دهید؟');}
$('relayOnly').onchange=()=>{live.end();try{setRelayPreference($('relayOnly').checked);}catch{ $('relayOnly').checked=true;notice('ذخیره انتخاب ممکن نیست؛ TURN-only باقی ماند.');}};
$('vaultMigrationDialog').addEventListener('cancel',e=>e.preventDefault());$('migrationLogout').onclick=logout;
$('vaultMigrationForm').onsubmit=async e=>{e.preventDefault();const button=$('vaultMigrationForm').querySelector('button');button.disabled=true;const user=me,material=keys,generation=epoch;
 try{const login=$('migrationLogin').value,vault=$('migrationVault').value;checkVaultPassword(login,vault,$('migrationConfirm').value);
  const wrapped=await rewrapKeys(user,material,vault),recovery=await createRecovery(user,wrapped.keys),bundle={...wrapped.bundle,...recovery.bundle},proof=await vaultMigrationProof(user,bundle,material,login);
  if(generation!==epoch)return;const response=await api('vault_migrate',{password:login,...bundle,proof});
  me=response.user;zeroKeys();keys=wrapped.keys;for(const id of ['migrationLogin','migrationVault','migrationConfirm'])$(id).value='';$('vaultMigrationDialog').close();
  await startChat();showRecovery(recovery.code);notice('رمز صندوق جدا شد؛ نشست‌های قبلی باطل شدند.');
 }catch(e){ignore(e);}finally{button.disabled=false;}
};

initUpdater(()=>csrf,notice);storageHint();
let theme='system';try{theme=localStorage.getItem('raha-gap-theme')||'system';}catch{}
function applyTheme(){if(!['system','light','dark'].includes(theme))theme='system';document.documentElement.dataset.theme=theme==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):theme;$('themeSelect').value=theme;}
applyTheme();
function chooseTheme(value){theme=value;applyTheme();try{localStorage.setItem('raha-gap-theme',theme);}catch{}}
$('themeToggle').onclick=()=>chooseTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
$('themeSelect').onchange=()=>chooseTheme($('themeSelect').value);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyTheme);
let lastTouch=Date.now();function activity(){if(me&&Date.now()-lastTouch>300000){lastTouch=Date.now();api('touch').catch(ignore);}}
for(const name of ['pointerdown','keydown'])document.addEventListener(name,activity,{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else{expiry.flush();markRead().catch(ignore);schedule(0);}});
window.addEventListener('offline',()=>{clearTimeout(timer);if(friendsState==='loading')paintFriendsState('error');$('connectionStatus').textContent='آفلاین؛ پیام تازه ارسال نمی‌شود';});

function pinKey(){return 'raha-gap-pinned:'+me?.id;}
function pinned(){try{const values=JSON.parse(localStorage.getItem(pinKey())||'[]');return new Set(Array.isArray(values)?values.map(String):[]);}catch{return new Set();}}
function isPinned(id){return me&&pinned().has(String(id));}
$('pinPeer').onclick=()=>{if(!selected)return;const values=pinned(),id=String(selected.id);values.has(id)?values.delete(id):values.add(id);try{localStorage.setItem(pinKey(),JSON.stringify([...values]));renderMeta();$('peerDialog').close();}catch{notice('ذخیرهٔ سنجاق روی این دستگاه ممکن نیست.');}};
function paintPresence(){if(!selected||!keys)return;if(transport==='stored')showPeerTyping(Boolean(selected.typing));const fresh=Date.now()-lastServerAt<15000&&navigator.onLine,online=fresh&&Boolean(selected.online);$('peerPresence').textContent=!fresh?'وضعیت اتصال در دسترس نیست':online?(selected.in_chat?'هر دو آنلاین و همین گفتگو باز است':'مخاطب آنلاین است؛ منتظر پذیرش اتصال'):'مخاطب آفلاین است یا صندوقش بسته است';$('peerPresence').classList.toggle('online',online);}
async function consumeExtras(extras){
 const user=me,peer=selected,generation=selection;if(!user||!peer||!keys||!trust?.canDisplay)return;
 for(const deletion of extras.deleted||[]){try{if(Number(deletion.chat_epoch)!==Number(room?.generation))continue;const mine=String(deletion.sender_id)===String(user.id),author=mine?user:peer,recipient=mine?peer:user;
  if(String(deletion.sender_id)!==String(author.id)||String(deletion.recipient_id)!==String(recipient.id))continue;
  if(await verifyDeletion(deletion.proof,author,recipient,deletion.message_uuid,deletion.chat_epoch)&&generation===selection){messageUI.erase(deletion.message_uuid);if(historyEntries.delete(deletion.message_uuid))paintChatSearch();}
 }catch{}}
 for(const item of extras.reactions||[]){try{const row=JSON.parse(item.envelope),text=await decryptMessage(row,user,peer,keys.privateKey,{trusted:true,purpose:'control'}),packet=unpack(text);if(generation!==selection)return;
  if(packet.type!=='reaction'||packet.target!==item.target_uuid||String(row.sender_id)!==String(item.sender_id)||String(row.recipient_id)!==String(item.recipient_id))continue;
  messageUI.reaction(packet.target,row.sender_id,packet.emoji);
 }catch{}messageUI.eventAfter=Math.max(messageUI.eventAfter,Number(item.id));}
 for(const item of extras.edits||[]){try{const row=JSON.parse(item.envelope),packet=unpack(await decryptMessage(row,user,peer,keys.privateKey,{trusted:true,purpose:'control'}));if(generation!==selection)return;if(Number(row.chat_epoch)!==Number(room?.generation)||packet.type!=='edit'||packet.target!==item.target_uuid||String(row.sender_id)!==String(item.sender_id)||String(row.recipient_id)!==String(item.recipient_id))continue;await messageUI.control(row,packet);}catch{}}
 if(generation!==selection)return;messageUI.receipts(extras.receipt||{});
}
async function sendDirectAck(row){if(!live.active||String(row.sender_id)===String(me?.id))return;await live.sendText(packControl('ack',row.message_uuid,{read:!document.hidden&&nearLatest(list())&&Number(me.show_read_receipts)!==0}),86400,row.expires_at);}
messageUI=new MessageUI({edit:(row,text)=>{editingRow=row;$('editMessageText').value=text;dialog('editMessageDialog');},onChange:bubble=>{expiry.forget(bubble);if(historyEntries.delete(bubble.dataset.uuid))paintChatSearch();paintUnread();},identity:()=>({me,peer:selected}),notice,
 react:async(row,emoji)=>{const user=me,peer=selected,generation=selection;if(!user||!peer)throw new Error('گفتگو بسته است.');const payload=packControl('reaction',row.message_uuid,{emoji});
  if(transport==='direct')await live.sendText(payload,86400,row.expires_at);
  else{const envelope=await encryptMessage(payload,user,peer,keys.signingKey,{ttl:86400,epoch:Number(room.generation),purpose:'control',expiresAt:row.expires_at});await api('reaction_set',{other:peer.id,target_uuid:row.message_uuid,...envelope});}
  if(generation===selection)messageUI.reaction(row.message_uuid,user.id,emoji);
 },remove:async(row)=>{if(String(row.sender_id)!==String(me?.id))throw new Error('فقط پیام خودتان قابل حذف است.');const peer=selected,generation=selection;
  if(transport==='direct')await live.sendText(packControl('delete',row.message_uuid),86400,row.expires_at);
  else{const proof=await signDeletion(me,peer,row.message_uuid,Number(room.generation),keys.signingKey);await api('message_delete',{other:peer.id,target_uuid:row.message_uuid,chat_epoch:Number(room.generation),proof});}
  if(generation===selection)messageUI.erase(row.message_uuid);
 }});
$('showReadReceipts').onchange=async()=>{try{const enabled=$('showReadReceipts').checked;await api('receipt_settings',{enabled});me.show_read_receipts=enabled?1:0;}catch(e){$('showReadReceipts').checked=Number(me.show_read_receipts)!==0;ignore(e);}};
$('openOwnFingerprint').onclick=()=>{$('fingerprintDialog').close();$('openSettings').click();const details=$('myFingerprint').closest('details');if(details)details.open=true;};
$('clearChat').onclick=async()=>{if(!selected||!confirm('تمام پیام‌ها و فایل‌های این گفتگو برای هر دو نفر پاک شوند؟'))return;try{if(transport==='direct'){live.end();clearHistory();}else{const result=await api('chat_clear',{other:selected.id});applyRoom(result.room);clearHistory();await syncNow(true);}$('peerDialog').close();}catch(e){ignore(e);}};
async function loadSessions(){const data=await api('sessions');$('sessionsList').replaceChildren();for(const row of data.sessions){const item=el('div','session-row');item.append(el('strong','',row.label+(row.id===data.current?' · این نشست':'')),el('small','',timeOf(row.last_seen,true)));item.append(button('تغییر نام',()=>{renamingSession=row.id;$('sessionLabelValue').value=row.label;dialog('sessionLabelDialog');}));item.append(button('خروج از نشست',async()=>{await api('session_revoke',{session_id:row.id});if(row.id===data.current){clearAccount();await refreshStatus();}else await loadSessions();},'danger'));$('sessionsList').append(item);}}
$('loadSessions').onclick=()=>loadSessions().catch(ignore);$('revokeOtherSessions').onclick=async()=>{if(!confirm('از همهٔ نشست‌های دیگر این حساب خارج شوید؟'))return;try{await api('session_revoke_others');await loadSessions();notice('نشست‌های دیگر باطل شدند.');}catch(e){ignore(e);}};
async function loadConnectionConfig(){const push=await api('push_admin');$('pushSubject').value=(push.subject||'').replace(/^mailto:/,'');$('pushAdminStatus').textContent=push.configured?(push.curl?'Web Push آماده است؛ cron هر دقیقه لازم است.':'افزونهٔ cURL هاست فعال نیست.'):'Web Push هنوز راه‌اندازی نشده است.';const result=await api('connection_admin');$('stunURLs').value=result.stun_urls.join('\n');$('connectionConfigStatus').textContent=result.turn_configured?'TURN در تنظیمات خصوصی فعال است.':'TURN تنظیم نشده؛ بعضی شبکه‌ها اتصال مستقیم را نمی‌پذیرند.';}
$('connectionForm').onsubmit=async e=>{e.preventDefault();try{const stun_urls=$('stunURLs').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);await api('connection_admin',{stun_urls});await loadConnectionConfig();notice('تنظیم سرویس اتصال ذخیره شد.');}catch(error){$('connectionConfigStatus').textContent=error.message;}};
$('testConnection').onclick=async()=>{const button=$('testConnection');button.disabled=true;let pc;try{if(!globalThis.RTCPeerConnection)throw new Error('این مرورگر ارتباط مستقیم را پشتیبانی نمی‌کند.');const config=await api('rtc_config'),policy=rtcPolicy(config,relayPreference()),types=new Set();pc=new RTCPeerConnection(policy);pc.createDataChannel('probe');pc.onicecandidate=e=>{if(e.candidate)types.add(e.candidate.type||'host');};await pc.setLocalDescription(await pc.createOffer());await new Promise(resolve=>{const timer=setTimeout(resolve,8000);pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve();}};});$('liveState').textContent='بررسی مسیرها: میزبان '+(types.has('host')?'✓':'—')+' · STUN '+(types.has('srflx')?'✓':'—')+' · TURN '+(types.has('relay')?'✓':'—')+(types.size===1&&types.has('host')?'؛ فقط مسیر محلی پیدا شد.':'');}catch(error){$('liveState').textContent=error.message;}finally{pc?.close();button.disabled=false;}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&me&&keys&&transport==='direct'){directUnread=0;notifications.badge((meta.dialogs||[]).reduce((n,d)=>n+Number(d.unread_count),0));}if(!document.hidden&&me&&keys&&transport==='direct')for(const item of messageUI.items.values())if(String(item.row.sender_id)!==String(me.id))sendDirectAck(item.row).catch(()=>{});});
notifications=new Notifications({identity:()=>({me,keys,peer:selected}),api,notice,onLock:()=>lockVault(false),select:id=>selectPeer(id).catch(ignore),preview:async d=>{if(!keys)return null;const user=me,material=keys,peer=(await api('peer',{other:d.id})).peer,state=await trustState(user,peer);if(!state.canDisplay)return null;const rows=(await api('messages',{other:peer.id,after:Number(d.last_message_id)-1})).messages,row=rows.find(r=>Number(r.id)===Number(d.last_message_id));if(!row)return null;const clear=await decryptMessage(row,user,peer,material.privateKey,{trusted:true,purpose:'message'});if(keys!==material)return null;return row.attachment_id?'فایل تازه دریافت شد':unpack(clear).text;}});
initPWA(notice,()=>pending.size===0&&!$('recoveryDialog').open);
async function refreshStatus(){const data=await api('status');csrf=data.csrf;
 if(data.needs_setup){window.location.replace('install.php');return;}
 if(data.requires_upgrade){$('upgradeLink').hidden=false;notice('دیتابیس به ارتقا نیاز دارد؛ راهنمای ارتقا را باز کنید.');return;}
 if(data.user){me=data.user;show('unlock');}else show('auth');
}
(async()=>{try{if(!globalThis.isSecureContext||!globalThis.crypto?.subtle)throw new Error('برای رمزگذاری و ورود، HTTPS لازم است.');await refreshStatus();}catch(e){ignore(e);}})();

function clearAppCode(){
 currentAppCodeID=null;$('appCode').textContent='';$('copyAppCode').hidden=true;
 const canvas=$('appCodeQR');canvas.hidden=true;canvas.width=canvas.height=0;
}
async function loadDevices(){
 const data=await api('app_admin');$('androidEnabled').checked=data.enabled;$('appDeviceList').replaceChildren();
 const target=$('appCodeList'),codes=data.codes||[];target.replaceChildren();
 if(currentAppCodeID&&!codes.some(code=>code.id===currentAppCodeID&&code.state==='active'))clearAppCode();
 if(!codes.length)target.append(el('p','hint','کد فعال‌سازی ثبت نشده است.'));
 for(const code of codes){
  const row=el('div','admin-user'),info=el('span');
  info.append(el('strong','',code.id.slice(0,8)),el('small','',timeOf(code.created_at,true)+' · '+({used:'مصرف‌شده',inactive:'لغوشده یا منقضی',active:'فعال'})[code.state]));
  const remove=button('حذف کد',async()=>{
   if(!confirm('این کد فعال‌سازی برای همیشه حذف شود؟ دسترسی دستگاه‌های فعال‌شده باقی می‌ماند.'))return;
   try{await api('app_delete_code',{code_id:code.id});if(code.id===currentAppCodeID)clearAppCode();notice('کد فعال‌سازی حذف شد.');}
   catch(e){if(e.status!==404)throw e;notice(e.message);}
   await loadDevices();
  },'danger');
  row.append(info);
  if(code.state==='active')row.append(button('غیرفعال‌سازی',async()=>{
   if(!confirm('فقط همین کد فعال‌سازی غیرفعال شود؟'))return;
   await api('app_disable_code',{code_id:code.id});await loadDevices();notice('کد غیرفعال شد.');
  }));
  row.append(remove);target.append(row);
 }
 if(!data.devices.length)$('appDeviceList').append(el('p','hint','دستگاهی فعال نشده است.'));
 for(const d of data.devices){const row=el('div','admin-user'),info=el('span');info.append(el('strong','',d.label),el('small','',timeOf(d.created_at,true)+' · '+(d.revoked_at?'لغوشده':'مجاز')));row.append(info);
 if(!d.revoked_at)row.append(button('لغو دسترسی',async()=>{if(!confirm('دسترسی این دستگاه لغو شود؟'))return;await api('app_revoke',{device_id:d.id});await loadDevices();},'danger'));$('appDeviceList').append(row);}
}
$('androidEnabled').onchange=async()=>{try{await api('app_toggle',{enabled:$('androidEnabled').checked});}catch(e){ignore(e);}await loadDevices().catch(ignore);};
$('makeAppCode').onclick=async()=>{try{const data=await api('app_code');currentAppCodeID=data.code_id??null;$('appCode').textContent=data.code;$('copyAppCode').hidden=false;
 const qr=qrcode(0,'M'),uri=new URL('raha-gap://activate');uri.searchParams.set('server',new URL('./',location.href).href);uri.searchParams.set('code',data.code);qr.addData(uri.href);qr.make();
 const canvas=$('appCodeQR'),n=qr.getModuleCount(),scale=5,ctx=canvas.getContext('2d');canvas.width=canvas.height=(n+8)*scale;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#111';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);canvas.hidden=false;await loadDevices();
 }catch(e){ignore(e);}};
$('copyAppCode').onclick=()=>copy($('appCode').textContent).catch(ignore);
$('revokeAppCodes').onclick=async()=>{try{if(!confirm('همهٔ کدهای فعال‌سازی مصرف‌نشده لغو شوند؟'))return;await api('app_revoke_codes');clearAppCode();await loadDevices();notice('کدهای مصرف‌نشده لغو شدند.');}catch(e){ignore(e);}};
window.addEventListener('raha-native-background',()=>{
 // Send the leave event while credentials still exist; then discard all unlocked material.
 window.dispatchEvent(new Event('pagehide'));clearAccount();refreshStatus().catch(()=>{});
});
window.addEventListener('raha-native-lock',()=>{window.dispatchEvent(new Event('pagehide'));clearAccount();refreshStatus().catch(()=>{});});
window.addEventListener('raha-native-back',event=>{const open=topDialog();if(open||selected)event.preventDefault();if(open){if(open.id==='incomingDialog')answerLive?.(false);else if(!['recoveryDialog','vaultMigrationDialog'].includes(open.id))open.close();return;}if(selected)$('backToList').click();});

window.addEventListener('raha-native-theme',e=>{if(['system','light','dark'].includes(e.detail))chooseTheme(e.detail);});

function paintUnread(){
 for(const node of $('messages').querySelectorAll('.unread-divider'))node.remove();const incoming=[...messageUI.items.values()].filter(x=>String(x.row.sender_id)!==String(me?.id)&&(transport==='direct'?x.row.unread:Number(x.row.id)>unreadBoundary)).sort((a,b)=>Number(a.row.id)-Number(b.row.id));
 $('jumpUnread').hidden=!incoming.length;if(incoming.length){const divider=el('div','unread-divider','پیام‌های جدید');incoming[0].bubble.before(divider);}
}
messageUI.onSearch=paintChatSearch;
$('jumpUnread').onclick=()=>{$('messages').querySelector('.unread-divider')?.scrollIntoView({block:'start',behavior:'smooth'});};
$('retryConnection').onclick=async()=>{try{await syncNow(true);schedule();await live.poll();}catch(e){ignore(e);}};
function paintChatMute(){const pref=meta.preferences?.find(p=>String(p.peer_id)===String(selected?.id)),active=pref?.muted_until&&Date.parse(pref.muted_until.replace(' ','T')+'Z')>Date.now();$('chatMute').value=active?'-1':'0';$('chatMuteStatus').textContent=active?'اعلان این گفتگو بی‌صداست؛ برای فعال‌کردن «روشن» را انتخاب کنید.':'اعلان این گفتگو روشن است.';}
$('chatMute').onchange=async()=>{if(!selected)return;try{await api('chat_notify',{other:selected.id,minutes:Number($('chatMute').value)});await syncNow(true);paintChatMute();}catch(e){ignore(e);}};
for(const id of ['notifyEnabled','notifySound','notifyPreview','notifyTone','notifyPush','idleLock','hiddenLock','showTyping'])$(id).addEventListener('change',async()=>{try{await notifications.save();if(id==='showTyping'&&!notifications.options.typing)stopTyping();if(['notifyEnabled','notifyPush'].includes(id)&&notifications.options.enabled&&notifications.options.push)await notifications.subscribe();}catch(e){notifications.status(e.message);}});
$('enableNotifications').onclick=()=>notifications.activate().catch(e=>notifications.status(e.message));
$('pushAdminForm').onsubmit=async e=>{e.preventDefault();try{await api('push_admin',{subject:'mailto:'+$('pushSubject').value.trim()});await loadConnectionConfig();notice('اعلان پس‌زمینه راه‌اندازی شد؛ cron را هم تنظیم کنید.');}catch(e){$('pushAdminStatus').textContent=e.message;}};
function showPeerTyping(active){clearTimeout(typingHideTimer);$('peerTyping').hidden=!active;if(active)typingHideTimer=setTimeout(()=>{$('peerTyping').hidden=true;},5200);}
function sendTyping(active){if(active&&!$('serverTyping').checked)return;if(!me||!keys||!selected||!trust?.canSend)return;if(transport==='direct'){live.sendTyping(active).catch(()=>{});return;}api('typing',{other:selected.id,active}).catch(()=>{});}
function stopTyping(){clearTimeout(typingStopTimer);if(typingSent)sendTyping(false);typingSent=0;}
$('messageInput').addEventListener('input',()=>{if(!notifications.options?.typing||!$('messageInput').value.trim()){stopTyping();return;}if(Date.now()-typingSent>3000){typingSent=Date.now();sendTyping(true);}clearTimeout(typingStopTimer);typingStopTimer=setTimeout(stopTyping,3000);});
function lockVault(broadcast=true){if(!me||!keys||vaultLocking)return;const user=me;if(broadcast)notifications.lockOthers();vaultLocking=true;notifications.hidePreviews();stopTyping();window.dispatchEvent(new Event('pagehide'));clearAccount();vaultLocking=false;me=user;show('unlock');$('unlockStatus').textContent='صندوق قفل شد؛ متن‌های تأییدنشده از این صفحه پاک شدند.';}
$('lockVault').onclick=()=>{if(pending.size&&!confirm('صندوق قفل شود؟ متن پیام‌های تأییدنشده از این صفحه پاک می‌شود.'))return;lockVault();};
for(const name of ['pointerdown','keydown','touchstart'])document.addEventListener(name,()=>{if(keys)lastActivity=Date.now();},{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden){hiddenSince=Date.now();stopTyping();}else{const o=notifications.options;if(keys&&o?.hidden&&hiddenSince&&Date.now()-hiddenSince>=o.hidden*60000)lockVault();hiddenSince=0;}});
setInterval(()=>{if(!keys)return;const o=notifications.options;if(o?.idle&&Date.now()-lastActivity>=o.idle*60000||document.hidden&&o?.hidden&&hiddenSince&&Date.now()-hiddenSince>=o.hidden*60000)lockVault();},1000);
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='OPEN_CHAT'&&String(e.data.owner)===String(me?.id)){if(keys)selectPeer(e.data.peer).catch(ignore);else history.replaceState({},'',location.pathname+'?chat='+e.data.peer);}});

window.addEventListener('raha-notification-permission',e=>notifications.status(e.detail?'اجازهٔ اعلان اندروید داده شد.':'اجازهٔ اعلان اندروید داده نشد؛ تنظیمات برنامه را بررسی کنید.'));

window.addEventListener('beforeunload',event=>{if(keys&&pending.size){event.preventDefault();event.returnValue='';}});

function requestReauth(){
 if(reauthWait)return reauthWait.promise;
 let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});reauthWait={promise,resolve,reject};$('reauthError').textContent='';$('reauthPassword').value=$('reauthCode').value='';dialog('reauthDialog');return promise;
}
$('reauthForm').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;try{await api('reauth',{password:$('reauthPassword').value,code:$('reauthCode').value});const wait=reauthWait;reauthWait=null;$('reauthDialog').close();wait?.resolve();}catch(error){$('reauthError').textContent=error.message;}finally{submit.disabled=false;$('reauthPassword').value=$('reauthCode').value='';}};
$('reauthDialog').addEventListener('close',()=>{const wait=reauthWait;reauthWait=null;wait?.reject(new DOMException('تأیید هویت لغو شد.','AbortError'));$('reauthPassword').value=$('reauthCode').value='';});
const eventNames={recovery_reset:'حساب با کد بازیابی بازنشانی شد',recovery_rotated:'کد بازیابی تازه ساخته شد',recovery_revoked:'کد بازیابی باطل شد',admin_transferred:'مدیریت واگذار شد',admin_received:'مدیریت دریافت شد',invite_created:'دعوت ساخته شد',invite_revoked:'دعوت لغو شد',new_session:'ورود از نشست تازه',mfa_enabled:'ورود دومرحله‌ای فعال شد',mfa_disabled:'ورود دومرحله‌ای غیرفعال شد',session_revoked:'نشست لغو شد',admin_delete_user:'حذف حساب کاربر',admin_delete_invite:'حذف دعوت',admin_toggle_user:'تغییر وضعیت کاربر',app_toggle:'تغییر دسترسی اپ',app_revoke:'لغو دستگاه',connection_admin:'تغییر سرویس اتصال'};
function clearSecuritySecrets(){for(const id of ['mfaPassword','mfaDisablePassword','mfaDisableCode','mfaConfirm','mfaLoginCode','resetMfa','reauthPassword','reauthCode'])$(id).value='';for(const id of ['mfaSecret','mfaRecoveryCodes'])$(id).textContent='';$('mfaQR').getContext('2d').clearRect(0,0,$('mfaQR').width,$('mfaQR').height);$('mfaSetupPanel').hidden=true;}
async function loadSecurity(){const status=await api('security_status');$('securityState').textContent=status.mfa?'ورود دومرحله‌ای فعال است.':'ورود دومرحله‌ای فعال نیست.';$('mfaSetupForm').hidden=status.mfa;$('mfaDisableForm').hidden=!status.mfa;$('showOnline').checked=status.show_online;$('serverTyping').checked=status.show_typing;$('securityEvents').replaceChildren();
 const previous=Number(localStorage.getItem('raha-security-event:'+me.id)||0),fresh=status.events.filter(x=>(['recovery_reset','recovery_revoked','recovery_rotated','admin_received'].includes(x.action)||x.action==='new_session'&&x.target_id!==status.current)&&Number(x.id)>previous);if(fresh.length)notice('رویداد امنیتی تازه ثبت شده است؛ بخش امنیت حساب و نشست‌ها را بررسی کنید.');
 for(const row of status.events){$('securityEvents').append(el('p','hint',timeOf(row.created_at,true)+' · '+(eventNames[row.action]||row.action)));}
 if(status.events[0])localStorage.setItem('raha-security-event:'+me.id,String(status.events[0].id));return status;
}
$('loadSecurity').onclick=()=>loadSecurity().catch(ignore);
$('settingsDialog').addEventListener('close',clearSecuritySecrets);
$('mfaCodesDialog').addEventListener('close',()=>{$('mfaRecoveryCodes').textContent='';});
$('mfaSetupForm').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const result=await api('mfa_setup',{password:$('mfaPassword').value});$('mfaSecret').textContent=result.secret;const qr=qrcode(0,'M');qr.addData(result.uri);qr.make();const canvas=$('mfaQR'),n=qr.getModuleCount(),unit=4,ctx=canvas.getContext('2d');canvas.width=canvas.height=(n+8)*unit;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#111';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);$('mfaSetupPanel').hidden=false;}catch(error){notice(error.message);}finally{e.submitter.disabled=false;$('mfaPassword').value='';}};
$('mfaConfirmForm').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const result=await api('mfa_enable',{code:$('mfaConfirm').value});me=result.user;clearSecuritySecrets();$('mfaRecoveryCodes').textContent=result.codes.join('\n');openDialog($('mfaCodesDialog'));await loadSecurity();}catch(error){notice(error.message);}finally{e.submitter.disabled=false;$('mfaConfirm').value='';}};
$('copyMfaCodes').onclick=()=>copy($('mfaRecoveryCodes').textContent);
$('mfaDisableForm').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const result=await api('mfa_disable',{password:$('mfaDisablePassword').value,code:$('mfaDisableCode').value});me=result.user;await loadSecurity();notice('دومرحله‌ای غیرفعال شد؛ نشست‌های دیگر خارج شدند.');}catch(error){notice(error.message);}finally{e.submitter.disabled=false;$('mfaDisablePassword').value=$('mfaDisableCode').value='';}};
$('savePrivacy').onclick=async()=>{try{await api('privacy_settings',{show_online:$('showOnline').checked,show_typing:$('serverTyping').checked});if(!$('serverTyping').checked)stopTyping();notice('حریم خصوصی حساب ذخیره شد.');}catch(error){ignore(error);}};
function filterInvites(){const value=$('inviteFilter').value;for(const row of $('invitesList').children)row.hidden=value!=='all'&&row.dataset.status!==value;}
$('inviteFilter').onchange=filterInvites;
$('refreshHealth').onclick=async()=>{const result=$('healthResult');result.textContent='در حال بررسی…';try{const h=await api('admin_health');result.replaceChildren();for(const [key,value]of [['نسخه',h.version],['ساختار دیتابیس',h.schema],['PHP',h.php],['کاربران',nf.format(h.users)],['فایل‌های موقت',nf.format(h.file_bytes)+' بایت'],['آپلودهای ناتمام',nf.format(h.pending_files)],['اعلان‌های در صف',nf.format(h.push_jobs)],['آخرین اجرای موفق cron',h.cron_at?timeOf(h.cron_at,true):'هنوز ثبت نشده'],['ZIP',h.zip?'فعال':'غیرفعال'],['cURL',h.curl?'فعال':'غیرفعال']])result.append(el('p','health-row',key+': '+value));for(const row of h.events)result.append(el('p','hint',timeOf(row.created_at,true)+' · '+(eventNames[row.action]||row.action)+' · '+(row.user_id?nf.format(row.user_id):'حساب حذف‌شده')));}catch(error){result.textContent=error.message;}};
function setConnectionState(state){const node=$('networkStatus');if(node){node.textContent=({connected:'متصل',retry:'در حال اتصال مجدد…',offline:'آفلاین؛ اتصال اینترنت را بررسی کنید',auth:'نیاز به ورود'})[state];node.dataset.state=state;}}
window.addEventListener('online',()=>{setConnectionState('retry');if(me&&keys){$('connectionStatus').textContent='در حال اتصال…';syncNow(true).catch(ignore).finally(()=>schedule());}else refreshStatus().catch(ignore);});
window.addEventListener('offline',()=>setConnectionState('offline'));
function linkedText(text){const span=el('span','message-text');const pattern=/https?:\/\/[^\s<>"\u0000-\u001f]+/gu;let offset=0,count=0;for(const match of text.matchAll(pattern)){if(count++>=30)break;span.append(document.createTextNode(text.slice(offset,match.index)));const a=el('a','message-link',match[0]);a.href=match[0];a.rel='noopener noreferrer';span.append(a);offset=match.index+match[0].length;}span.append(document.createTextNode(text.slice(offset)));return span;}
const voice=new VoiceRecorder({notice,onReady:file=>{resetVoiceUI();previewAttachment(file);}});
function resetVoiceUI(){$('voiceActivity').hidden=true;$('recordVoice').hidden=false;$('stopVoice').hidden=$('cancelVoice').hidden=true;$('voiceStatus').textContent='';}
$('recordVoice').onclick=async()=>{if(!selected||!trust?.canSend||fileBusy){notice('ابتدا یک گفتگوی مجاز انتخاب کنید.');return;}$('recordVoice').disabled=true;try{await voice.start();if(voice.recorder){$('voiceActivity').hidden=false;$('recordVoice').hidden=true;$('stopVoice').hidden=$('cancelVoice').hidden=false;$('voiceStatus').textContent='در حال ضبط؛ حداکثر دو دقیقه';}}catch(error){ignore(error);}finally{$('recordVoice').disabled=false;}};
$('stopVoice').onclick=()=>{voice.stop();resetVoiceUI();};$('cancelVoice').onclick=()=>{voice.cancel();resetVoiceUI();};
document.addEventListener('visibilitychange',()=>{if(document.hidden){voice.cancel();resetVoiceUI();}});
initExperience({notice});

let editingRow=null;
$('editMessageDialog').addEventListener('close',()=>{editingRow=null;$('editMessageText').value='';});
$('editMessageForm').onsubmit=async e=>{e.preventDefault();const original=editingRow;if(!original||!selected)return;e.submitter.disabled=true;
 try{const text=$('editMessageText').value;checkText(text);const content=packControl('edit',original.message_uuid,{text});
  if(transport==='direct'){if(Date.now()-Date.parse(original.client_sent_at)>900000)throw Error('مهلت ویرایش تمام شده است.');await live.sendText(content,86400,original.expires_at);}
  else{const row=await encryptMessage(content,me,selected,keys.signingKey,{ttl:86400,epoch:Number(room.generation),purpose:'control',expiresAt:original.expires_at});await api('message_edit',{other:selected.id,target:original.message_uuid,...row});await messageUI.control(row,unpack(content));}
  $('editMessageDialog').close();
 }catch(error){ignore(error);}finally{e.submitter.disabled=false;}
};

const groups=new Groups({api,identity:()=>({me,keys}),notice,download:downloadFile,announce:g=>notifications.announceGroup(g)});

$('nativePushOptions').hidden=!document.documentElement.classList.contains('native-app');
async function registerNativePush(){const result=await api('native_push_config');if(!result.configured)throw Error('مدیر باید تنظیمات Firebase و فایل خصوصی سرویس را روی هاست قرار دهد.');window.RahaNotice?.postMessage(JSON.stringify({type:'permission'}));nativePushRequest={nonce:safeUUID(),uid:String(me.id)};window.RahaNotice?.postMessage(JSON.stringify({type:'fcm_config',config:result.config,nonce:nativePushRequest.nonce}));}
$('enableNativePush').onclick=()=>registerNativePush().catch(e=>{$('nativePushStatus').textContent=e.message;});
$('disableNativePush').onclick=async()=>{try{await api('native_push_remove');nativePushRequest=null;localStorage.removeItem('raha-native-push:'+new URL('.',location.href).pathname+':'+me.id);window.RahaNotice?.postMessage(JSON.stringify({type:'fcm_disable'}));$('nativePushStatus').textContent='اعلان پس‌زمینهٔ این نشست خاموش شد.';}catch(e){ignore(e);}};
window.addEventListener('raha-native-push-token',async e=>{if(!me||!keys||!nativePushRequest||nativePushRequest.uid!==String(me.id)||e.detail?.nonce!==nativePushRequest.nonce)return;if(!e.detail?.ok){$('nativePushStatus').textContent='دریافت توکن اعلان کامل نشد؛ دسترسی Google Play Services را بررسی کنید.';return;}try{await api('native_push_register',{token:e.detail.token,sound:Boolean(notifications.options?.sound)});localStorage.setItem('raha-native-push:'+new URL('.',location.href).pathname+':'+me.id,'1');$('nativePushStatus').textContent='دستگاه ثبت شد؛ تحویل واقعی اعلان باید پس از تنظیم cron روی گوشی آزموده شود.';}catch(error){$('nativePushStatus').textContent=error.message;}});

function attachAudio(bubble,info,bytes){const url=URL.createObjectURL(new Blob([bytes],{type:info.mime}));objectURLs.add(url);bubble.dataset.url=url;const audio=document.createElement('audio');audio.controls=true;audio.preload='metadata';audio.src=url;audio.style.maxWidth='100%';bubble.append(audio);audio.play().catch(()=>{});}

let bulkSelection=null;
function openBulk(kind){const root=kind==='user'?$('adminUsers'):$('invitesList'),items=[...root.querySelectorAll('input[data-bulk-id]:checked')].filter(e=>!e.closest('[hidden]')).map(e=>({id:Number(e.dataset.bulkId),label:e.dataset.bulkLabel}));if(!items.length||items.length>20){notice('یک تا بیست مورد را انتخاب کنید.');return;}bulkSelection={kind,items};$('adminBulkItems').textContent=items.map(x=>x.label).join('\n');$('adminBulkConfirm').value=$('adminBulkPassword').value='';$('adminBulkResult').textContent='';dialog('adminBulkDialog');}
$('bulkUsers').onclick=()=>openBulk('user');$('bulkInvites').onclick=()=>openBulk('invite');
$('adminBulkDialog').addEventListener('close',()=>{bulkSelection=null;$('adminBulkPassword').value=$('adminBulkConfirm').value='';$('adminBulkItems').textContent='';});
$('adminBulkForm').onsubmit=async e=>{e.preventDefault();if(!bulkSelection)return;e.submitter.disabled=true;try{const result=await api('admin_bulk_delete',{kind:bulkSelection.kind,ids:bulkSelection.items.map(x=>x.id),confirm:$('adminBulkConfirm').value,password:$('adminBulkPassword').value});$('adminBulkResult').textContent=result.results.map(x=>nf.format(x.id)+': '+(x.ok?'حذف شد':x.error)).join('\n');await loadAdmin();}catch(error){$('adminBulkResult').textContent=error.message;}finally{e.submitter.disabled=false;$('adminBulkPassword').value='';}};

let renamingSession=null;
$('sessionLabelDialog').addEventListener('close',()=>{renamingSession=null;$('sessionLabelValue').value='';});
$('sessionLabelForm').onsubmit=async e=>{e.preventDefault();if(!renamingSession)return;try{await api('session_label',{session_id:renamingSession,label:$('sessionLabelValue').value});$('sessionLabelDialog').close();await loadSessions();}catch(error){ignore(error);}};

$('offlineEnabled').onchange=$('offlineRetain').onchange=async()=>{if(!me)return;offlineQueue.configure(me.id,{enabled:$('offlineEnabled').checked,retain:$('offlineRetain').checked});if(!$('offlineEnabled').checked)await offlineQueue.purge(me.id);else for(const item of pending.values())await offlineQueue.save(item);notice('سیاست صف آفلاین ذخیره شد.');};
$('clearOfflineQueue').onclick=async()=>{if(!me||!confirm('همهٔ پیام‌های ذخیره‌شده در صف این حساب پاک شوند؟'))return;await offlineQueue.purge(me.id);pending.clear();renderPending();notice('صف آفلاین پاک شد.');};
function abortHistorySearch(){
 historySearchSerial++;historyController?.abort();historyController=null;
 $('searchHistory').disabled=false;$('cancelHistorySearch').hidden=true;
}
function resetChatSearch(){
 abortHistorySearch();clearTimeout(historyExpiryTimer);historyEntries.clear();historyCursor=null;historyDone=false;
 $('historySearchStatus').textContent='';$('chatSearchResults').replaceChildren();$('chatSearchPreview').textContent='';$('chatSearchPreview').hidden=true;
 if($('chatSearch').open)$('chatSearch').close();
}
function paintChatSearch(){
 clearTimeout(historyExpiryTimer);
 if(!$('chatSearch').open)return;
 const now=Date.now();
 for(const [id,entry] of historyEntries)if(Date.parse(entry.row.expires_at)<=now)historyEntries.delete(id);
 const term=searchTerm($('messageSearch').value),entries=new Map(historyEntries);
 for(const [id,item] of messageUI?.items||[])if(messageUI.available(item))entries.set(id,{id,text:item.file?.name||item.content.text,row:item.row});
 const rows=term?[...entries.values()].filter(x=>Date.parse(x.row.expires_at)>now&&matchesSearch(x.text,term)).sort((a,b)=>Date.parse(b.row.client_sent_at||b.row.created_at)-Date.parse(a.row.client_sent_at||a.row.created_at)):[];
 $('searchCount').textContent=term?nf.format(rows.length)+' نتیجه':'';
 const results=$('chatSearchResults');results.replaceChildren();
 const preview=$('chatSearchPreview'),next=Math.min(...Array.from(entries.values(),x=>Date.parse(x.row.expires_at)).filter(x=>x>now));
 if(preview.dataset.expires&&Date.parse(preview.dataset.expires)<=now){preview.hidden=true;preview.textContent='';}
 if(Number.isFinite(next))historyExpiryTimer=setTimeout(paintChatSearch,Math.min(2147483647,Math.max(1,next-now)));
 for(const row of rows.slice(0,60)){
  const entry=button(row.text.length>150?row.text.slice(0,150)+'…':row.text,()=>{
   if(Date.parse(row.row.expires_at)<=Date.now()){paintChatSearch();return;}
   const item=messageUI.items.get(row.id);
   if(messageUI.available(item)){ $('chatSearch').close();item.bubble.scrollIntoView({block:'center'});item.bubble.classList.add('highlight');setTimeout(()=>item.bubble.classList.remove('highlight'),1500);return;}
   const preview=$('chatSearchPreview');preview.textContent=row.text;preview.dataset.expires=row.row.expires_at;preview.hidden=false;preview.scrollIntoView({block:'nearest'});
  });results.append(entry);
 }
 if(rows.length>60)results.append(el('p','hint','۶۰ نتیجهٔ تازه‌تر نمایش داده می‌شود؛ برای محدود کردن نتیجه‌ها، متن دقیق‌تری وارد کنید.'));
}
$('openChatSearch').onclick=()=>{
 if(!selected)return;
 $('searchHistory').hidden=transport!=='stored'||!trust?.canDisplay;
 dialog('chatSearch');paintChatSearch();
};
$('chatSearch').addEventListener('close',()=>{
 abortHistorySearch();clearTimeout(historyExpiryTimer);historyEntries.clear();historyCursor=null;historyDone=false;
 $('messageSearch').value='';$('searchCount').textContent='';$('historySearchStatus').textContent='';
 $('chatSearchPreview').hidden=true;$('chatSearchPreview').textContent='';$('chatSearchResults').replaceChildren();
});
$('messageSearch').addEventListener('input',()=>{ $('chatSearchPreview').hidden=true;$('chatSearchPreview').textContent=''; });
$('cancelHistorySearch').onclick=()=>{abortHistorySearch();$('historySearchStatus').textContent='جستجو متوقف شد.';};
$('searchHistory').onclick=async()=>{
 if(!selected||!keys||transport!=='stored'||!trust?.canDisplay||historyController)return;
 if(!searchTerm($('messageSearch').value)){$('historySearchStatus').textContent='ابتدا عبارت جستجو را وارد کنید.';return;}
 if(historyDone||!first){$('historySearchStatus').textContent='پیام قدیمی‌تری برای بررسی وجود ندارد.';return;}
 const token=++historySearchSerial,generation=selection,peer=selected,material=keys,account=me,controller=new AbortController();
 const current=()=>token===historySearchSerial&&generation===selection&&keys===material&&$('chatSearch').open;
 historyController=controller;$('searchHistory').disabled=true;$('cancelHistorySearch').hidden=false;
 $('historySearchStatus').textContent='در حال بررسی تاریخچه…';let checked=0;
 try{
  for(let page=0;page<3&&current()&&!historyDone;page++){
   const before=historyCursor??first,rows=(await api('messages',{other:peer.id,before},false,{signal:controller.signal})).messages;
   if(!current())return;
   for(const row of rows){
    if(!current())return;
    if(!row.message_uuid||Date.parse(row.expires_at)<=Date.now()||Number(row.protocol_version)===3&&Number(row.chat_epoch)!==Number(room?.generation))continue;
    try{
     const text=await decryptMessage(row,account,peer,material.privateKey,{trusted:true,purpose:'message'});
     if(!current())return;
     const content=row.attachment_id?JSON.parse(text):unpack(text);
     if(row.attachment_id?(content.type!=='file'||content.id!==row.attachment_id):content.type!=='text')continue;
     historyEntries.set(row.message_uuid,{id:row.message_uuid,row,text:row.attachment_id?content.name:content.text});
     if(historyEntries.size>300)historyEntries.delete(historyEntries.keys().next().value);
    }catch{}
   }
   checked+=rows.length;
   if(rows.length<25){historyDone=true;break;}
   const next=Math.min(...rows.map(x=>Number(x.id)));if(!Number.isFinite(next)||next>=before){historyDone=true;break;}
   historyCursor=next;
  }
  if(current()){$('historySearchStatus').textContent=historyDone?'به ابتدای تاریخچهٔ موجود رسیدید.':nf.format(checked)+' پیام در این نوبت بررسی شد؛ برای ادامه دوباره جستجو کنید.';paintChatSearch();}
 }catch(error){if(current()&&error.name!=='AbortError'){$('historySearchStatus').textContent=error.message;ignore(error);}}
 finally{if(historyController===controller){historyController=null;$('searchHistory').disabled=false;$('cancelHistorySearch').hidden=true;}}
};
$('jumpDateButton').onclick=()=>{const date=$('jumpDate').value;if(!date||!selected)return;const target=Date.parse(date+'T00:00:00Z');const candidates=[...messageUI.items.values()].filter(x=>Date.parse(x.row.client_sent_at||x.row.created_at)>=target).sort((a,b)=>Number(a.row.id)-Number(b.row.id));const item=candidates[0];if(item){$('chatSearch').close();item.bubble.scrollIntoView({block:'center'});item.bubble.classList.add('highlight');setTimeout(()=>item.bubble.classList.remove('highlight'),1500);}else notice('در پیام‌های بارگیری‌شده موردی در این تاریخ پیدا نشد؛ جستجوی تاریخچه را ادامه دهید.');};
$('revokeRecovery').onclick=async()=>{if(!confirm('کد بازیابی فعلی باطل شود؟ تا ساخت کد تازه، بازیابی حساب ممکن نیست.'))return;try{await api('recovery_revoke');me.recovery_enabled=0;$('recoveryStatus').textContent='بازیابی غیرفعال شد؛ می‌توانید کد تازه بسازید.';await loadSecurity();}catch(error){ignore(error);}};
$('transferAdminForm').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const id=Number($('transferUserId').value);await api('admin_transfer',{user_id:id,username:$('transferUsername').value,confirm:$('transferConfirm').value});clearAccount();notice('مدیریت منتقل شد؛ هر دو حساب باید دوباره وارد شوند.');}catch(error){ignore(error);}finally{e.submitter.disabled=false;$('transferConfirm').value='';}};
$('checkNotifications').onclick=async()=>{try{const d=await api('notify_diagnostics');const lines=['مجوز مرورگر: '+(typeof Notification==='undefined'?'پشتیبانی نمی‌شود':Notification.permission),'Service Worker: '+(navigator.serviceWorker?.controller?'فعال':'هنوز کنترل صفحه را نگرفته'),'صدای این صفحه: '+(notifications.audio?.state||'فعال نشده'),'ثبت Web Push: '+(d.web_registered?'بله':'خیر'),'پیکربندی Web Push: '+(d.web_configured?'آماده':'ناقص'),'ثبت FCM این نشست: '+(d.native_registered?'بله':'خیر'),'پیکربندی FCM: '+(d.native_configured?'آماده':'ناقص'),'آخرین cron موفق: '+(d.cron_at||'اجرا نشده'),'آخرین تلاش cron: '+(d.cron_attempt_at||'اجرا نشده')];for(const p of ['web','native'])if(d['last_'+p])lines.push('آخرین پاسخ '+p+': '+d['last_'+p].http+' · '+d['last_'+p].at);$('notificationDiagnostics').textContent=lines.join('\n');}catch(error){ignore(error);}};
$('testBackgroundPush').onclick=async()=>{try{await api('push_test');notice('اعلان آزمایشی برای cron بعدی صف شد؛ این نتیجه هنوز تأیید تحویل نیست.');}catch(error){ignore(error);}};

initShell({addFriend:()=>$('newFriend').click()});
