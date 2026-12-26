import {uuid as safeUUID} from './compat.4bbc6ce36d18.js';
import {openDialog} from './dialogs.8fc6b285a360.js';
import {encryptMessage,decryptMessage,fingerprint,checkText,encryptFile,decryptFile} from './crypto.e5423390ab36.js';
import {uploadFile,fetchFile} from './file-transfer.29acdf42b77c.js';
import {trustState,verifyPeer,normalizeFingerprint} from './trust.1285d9711912.js';
async function verifiedMember(me,member){if(!Number(member.accepted)||member.unavailable||(await trustState(me,member)).mode!=='verified')throw Error('ابتدا هویت این عضو گروه را از مسیر مستقل تأیید کنید.');return member;}
const $=id=>document.getElementById(id);
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
export class Groups {
 constructor({api,identity,notice,download,announce}){Object.assign(this,{api,identity,notice,download,announce});this.serial=0;this.after=0;this.rows=new Map();this.counts=new Map();
  $('createGroup').onclick=$('emptyCreateGroup').onclick=()=>this.open(true).catch(error=>notice(error.message));
  $('groupCreateForm').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const members=[...$('groupFriends').querySelectorAll('input:checked')].map(x=>Number(x.value));await api('group_create',{title:$('groupTitle').value,members});$('groupTitle').value='';await this.open();}catch(error){notice(error.message);}finally{e.submitter.disabled=false;}};
  $('groupSendForm').onsubmit=e=>{e.preventDefault();this.send(e.submitter).catch(error=>notice(error.message));};
  $('groupsDialog').addEventListener('close',()=>this.clear());
  $('groupCancelReply').onclick=()=>this.reply(null);$('groupFileCancel').onclick=()=>this.uploadController?.abort();
  this.timer=setInterval(()=>{this.expire();if(this.current&&!document.hidden&&this.identity().keys&&Date.now()-(this.polledAt||0)>=5000)this.poll().catch(e=>notice(e.message));},1000);
 }
 button(text,fn){const b=node('button',text);b.type='button';b.className='subtle';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){this.notice(e.message);}finally{b.disabled=false;}};return b;}
 clear(){$('groupConversation').hidden=true;this.uploadController?.abort();this.rows.clear();this.reply(null);$('groupFile').value='';this.serial++;this.ackBlocked=false;this.delivered=0;this.read=0;this.current=null;this.members=[];this.after=0;this.pending=null;this.paintPending();$('groupMessages').replaceChildren();$('groupMemberList').replaceChildren();$('groupMessage').value='';$('groupTitle').value='';$('groupVerifyCode').value='';$('groupVerifyPanel').hidden=true;}
 async receive(list){const owner=this.identity().me,key=this.identity().keys;if(!key)return;if(this.owner!==String(this.identity().me?.id)){this.owner=String(this.identity().me?.id);this.counts.clear();}let total=0;for(const g of list){const unread=Number(g.unread||0),last=Number(g.last_post||0),old=this.counts.get(String(g.id));total+=unread;this.counts.set(String(g.id),last);if(old!==undefined&&last>old&&unread>0&&String(this.current?.id)!==String(g.id))await this.announce?.(g);}if(owner!==this.identity().me||key!==this.identity().keys)return;$('groupCount').textContent=new Intl.NumberFormat('fa-IR').format(total);$('groupCount').hidden=!total;this.paintList(list);}

 paintList(list){
  $('sidebarGroupList').replaceChildren();$('groupsEmpty').hidden=list.length>0;
  for(const g of list){const row=document.createElement('button');row.type='button';row.className='person group-person';
   const avatar=node('span','◇');avatar.className='avatar';const text=node('span','');text.className='person-content';
   text.append(node('strong',g.title),node('small',Number(g.accepted)?'گروه خصوصی':'دعوت به گروه'));
   row.append(avatar,text);if(Number(g.unread)){const badge=node('span',new Intl.NumberFormat('fa-IR').format(g.unread));badge.className='badge';row.append(badge);}
   row.onclick=async()=>{try{await this.open();if(Number(g.accepted)&&this.identity().keys)await this.select(g);}catch(error){this.notice(error.message);}};
   $('sidebarGroupList').append(row);
  }
 }
 reply(uuid){this.replyTo=uuid;$('groupReply').hidden=!uuid;$('groupReplyText').textContent=uuid?(this.rows.get(uuid)?.text||'پیام اصلی در دسترس نیست'):'';}
 async open(create=false){
  if(!this.identity().keys)throw Error('ابتدا صندوق را باز کنید.');this.clear();openDialog($('groupsDialog'));$('groupCreateSection').open=create;const serial=this.serial,data=await this.api('groups');if(serial!==this.serial)return;
  this.paintList(data.groups);$('groupList').replaceChildren();for(const g of data.groups){const row=node('div','');row.className='session-row';row.append(node('strong',g.title+(Number(g.unread)?' · '+g.unread+' خوانده‌نشده':'')));
   if(!Number(g.accepted)){row.append(this.button('پذیرش دعوت',async()=>{await this.api('group_join',{group_id:g.id});await this.open();}),this.button('رد دعوت',async()=>{await this.api('group_leave',{group_id:g.id});await this.open();}));}
   else row.append(this.button('بازکردن',()=>this.select(g)));$('groupList').append(row);
  }
  const friends=(await this.api('friends')).friends;if(serial!==this.serial)return;$('groupFriends').replaceChildren();for(const f of friends.filter(x=>x.status==='accepted')){const label=node('label','');label.className='check-label';const input=document.createElement('input');input.type='checkbox';input.value=f.id;label.append(input,document.createTextNode(f.display_name||f.username));$('groupFriends').append(label);}
  if(!$('groupsDialog').open)openDialog($('groupsDialog'));
 }
 async select(group){this.clear();this.current=group;$('groupConversation').hidden=false;$('groupActiveTitle').textContent=group.title;await this.poll();}
 expire(){for(const row of Array.from($('groupMessages').children))if(Date.parse(row.dataset.expiry)<=Date.now()){this.rows.delete(row.dataset.uuid);if(this.replyTo===row.dataset.uuid)this.reply(null);row.remove();
   for(const q of $('groupMessages').querySelectorAll('[data-quote-for]')){
    if(q.dataset.quoteFor===row.dataset.uuid)q.textContent='پیام اصلی در دسترس نیست';
   }}}
 async ackVisible(serial){
  if(this.ackBlocked||!this.current||!this.after||serial!==this.serial)return;
  const panel=$('groupMessages'),dialog=$('groupsDialog'),id=this.current.id;
  let visible=0,latest=0;
  const box=panel.getBoundingClientRect(),bounds=dialog.getBoundingClientRect();
  const top=Math.max(0,box.top,bounds.top),bottom=Math.min(innerHeight,box.bottom,bounds.bottom);
  const ready=!document.hidden&&document.hasFocus()&&dialog.open&&bottom>top;
  for(const {row} of this.rows.values()){
   const post=Number(row.dataset.post);latest=Math.max(latest,post);
   if(!ready||post<=this.read)continue;
   const r=row.getBoundingClientRect(),y=(Math.max(top,r.top)+Math.min(bottom,r.bottom))/2;
   if(r.width>0&&r.height>0&&Math.min(bottom,r.bottom)-Math.max(top,r.top)>=Math.min(24,r.height/2)
     &&row.contains(document.elementFromPoint((r.left+r.right)/2,y)))visible=Math.max(visible,post);
  }
  if(visible>this.read){
   await this.api('group_ack',{group_id:id,post_id:visible,read:true});
   if(serial!==this.serial)return;
   this.read=visible;this.delivered=Math.max(this.delivered,visible);
  }
  if(latest>this.delivered){
   await this.api('group_ack',{group_id:id,post_id:latest,read:false});
   if(serial===this.serial)this.delivered=latest;
  }
 }
 async poll(){this.polledAt=Date.now();if(this.polling||!this.current)return;this.polling=true;const serial=this.serial,g=this.current,{me,keys}=this.identity();
  try{const result=await this.api('group_poll',{group_id:g.id,after:this.after,known_generation:Number(g.generation)});if(serial!==this.serial||this.identity().keys!==keys)return;const changed=Number(this.current.generation)!==Number(result.group.generation)||this.members?.some(old=>{const m=result.members.find(x=>String(x.id)===String(old.id));return !m||m.public_key!==old.public_key||m.signing_public_key!==old.signing_public_key;});if(changed){const reload=this.after>0&&Number(g.generation)===Number(result.group.generation);this.after=this.read=this.delivered=0;this.ackBlocked=false;this.rows.clear();$('groupMessages').replaceChildren();this.reply(null);if(reload){this.members=[];this.polledAt=0;return;}}this.current=result.group;this.members=result.members;this.paintMembers();
   for(const item of result.messages){let text='',body=null,author=null;try{author=String(item.sender_id)===String(me.id)?me:this.members.find(m=>String(m.id)===String(item.sender_id));if(!author)throw Error('فرستنده دیگر عضو گروه نیست.');if(String(author.id)!==String(me.id))await verifiedMember(me,author);
    const row=JSON.parse(item.envelope);if(String(row.sender_id)!==String(item.sender_id)||String(row.recipient_id)!==String(me.id)||Number(row.chat_epoch)!==Number(item.generation))throw Error('نشانی بستهٔ گروه معتبر نیست.');
    body=JSON.parse(await decryptMessage(row,me,author,keys.privateKey,{trusted:true,purpose:'control'}));
    if(body.domain!=='raha-group-v1'||String(body.group)!==String(g.id)||body.uuid!==item.message_uuid||body.generation!==Number(item.generation)||typeof body.text!=='string')throw Error('بسته به این گروه تعلق ندارد.');
    text=(author.display_name||author.username)+': '+body.text;
   }catch(error){this.ackBlocked=true;body=null;text='نمایش پیام متوقف است: '+error.message;}
   if(serial!==this.serial||this.identity().keys!==keys)return;const row=node('div',text);row.className='bubble';row.dataset.expiry=item.expires_at.replace(' ','T')+'Z';row.dataset.post=item.id;row.dataset.uuid=item.message_uuid;
   if(body){this.rows.set(item.message_uuid,{text:body.text,row});row.replaceChildren(node('strong',author.display_name||author.username),node('p',body.text));
    if(body.reply){const q=this.button('پاسخ به: '+(this.rows.get(body.reply)?.text||'پیام اصلی در دسترس نیست'),()=>{const target=this.rows.get(body.reply)?.row;if(target)target.scrollIntoView({block:'center'});else this.notice('پیام اصلی هنوز بارگیری نشده، حذف یا منقضی شده است.');});q.dataset.quoteFor=body.reply;row.prepend(q);}
    if(body.file){const info=body.file;row.append(node('p',info.name+' · '+info.size+' بایت'),this.button('دریافت فایل',async()=>{if(!this.identity().keys||Date.parse(row.dataset.expiry)<=Date.now())throw Error('فایل منقضی است.');const generation=this.serial,key=this.identity().keys,bytes=await decryptFile(info,await fetchFile(this.api,info));if(generation===this.serial&&key===this.identity().keys&&Date.parse(row.dataset.expiry)>Date.now())this.download(info,bytes);}));}
    row.append(this.button('پاسخ',()=>this.reply(item.message_uuid)));if(String(item.sender_id)===String(me.id)){const label=node('small','ارسال شد');label.dataset.receipt=item.id;row.append(label);}
   }$('groupMessages').append(row);this.after=Math.max(this.after,Number(item.id));
  }
  this.expire();
  for(const label of $('groupMessages').querySelectorAll('[data-receipt]')){const n=Number(label.dataset.receipt),others=(result.receipts||[]).filter(x=>String(x.user_id)!==String(me.id));label.textContent='تحویل: '+others.filter(x=>Number(x.delivered_id)>=n).length+' · خوانده: '+others.filter(x=>Number(x.read_id)>=n).length;}
  await this.ackVisible(serial);

  }catch(error){if(serial===this.serial&&[401,403,404].includes(error.status))this.clear();throw error;}finally{this.polling=false;}
 }
 paintMembers(){const me=this.identity().me;$('groupMemberList').replaceChildren();
  for(const member of this.members){const row=node('div','');row.className='session-row';row.append(node('span',(member.display_name||member.username)+(Number(member.accepted)?'':' · دعوت در انتظار')));
   if(String(member.id)!==String(me.id))row.append(this.button('بررسی هویت',async()=>{const serial=this.serial,key=this.identity().keys;this.verifyTarget=member;$('groupVerifyName').textContent=member.display_name||member.username;const fp=await fingerprint(member);if(serial!==this.serial||key!==this.identity().keys)return;$('groupVerifyFingerprint').textContent=fp;$('groupVerifyCode').value='';$('groupVerifyPanel').hidden=false;}));
   if(String(this.current.owner_id)===String(me.id)&&String(member.id)!==String(me.id)&&Number(member.accepted)&&!member.unavailable)
    row.append(this.button('واگذاری مالکیت',async()=>{if(!confirm('مالکیت گروه به '+(member.display_name||member.username)+' منتقل شود؟ بعد از انتقال، دسترسی مالک را از دست می‌دهید.'))return;await this.api('group_transfer',{group_id:this.current.id,user_id:member.id});await this.poll();}));
   if(String(this.current.owner_id)===String(me.id)&&String(member.id)!==String(me.id))row.append(this.button('حذف عضو',async()=>{if(!confirm('این عضو از گروه حذف شود؟'))return;await this.api('group_kick',{group_id:this.current.id,user_id:member.id});await this.poll();}));$('groupMemberList').append(row);
  }
  $('groupLeave').onclick=async()=>{try{const owner=String(this.current.owner_id)===String(me.id);if(!confirm(owner?'گروه و پیام‌های سرور برای همه حذف شوند؟':'از گروه خارج شوید؟'))return;await this.api(owner?'group_close':'group_leave',{group_id:this.current.id});await this.open();}catch(e){this.notice(e.message);}};
  $('groupVerify').onclick=async()=>{try{if(!this.verifyTarget)return;await verifyPeer(me,this.verifyTarget,normalizeFingerprint($('groupVerifyCode').value));$('groupVerifyPanel').hidden=true;$('groupVerifyCode').value='';this.after=0;this.rows.clear();this.ackBlocked=false;$('groupMessages').replaceChildren();this.notice('هویت عضو تأیید شد؛ پیام‌ها دوباره بررسی می‌شوند.');}catch(e){this.notice(e.message);}};
 }
 async send(button){
  if(!this.current)throw Error('ابتدا گروه را باز کنید.');
  const {me,keys}=this.identity(),serial=this.serial;let uploaded=null;button.disabled=true;
  try{
   if(!this.pending){
    const text=$('groupMessage').value;if(!text.trim()&&!$('groupFile').files.length)throw Error('پیام یا فایل را انتخاب کنید.');checkText(text);
    await this.poll();if(serial!==this.serial||this.identity().keys!==keys)throw Error('گروه بسته شد.');
    const group=this.current,members=this.members.filter(x=>Number(x.accepted));for(const m of members)if(String(m.id)!==String(me.id))await verifiedMember(me,m);
    const uuid=safeUUID(),generation=Number(group.generation),expiresAt=new Date(Date.now()+Number($('groupTTL').value)*1000).toISOString(),envelopes={};let payload=null;const file=$('groupFile').files[0];
    if(file){this.uploadController=new AbortController();$('groupFileCancel').hidden=false;payload=await encryptFile(file);uploaded=payload.info.id;const wrapped=(action,data,...args)=>this.api(action,action==='file_begin'?{...data,group_id:group.id}:data,...args);await uploadFile(wrapped,payload,me.id,generation,{signal:this.uploadController.signal,onProgress:p=>{$('groupFileStatus').textContent='ارسال: '+p+'٪';}});}
    const body=JSON.stringify({domain:'raha-group-v1',group:String(group.id),generation,uuid,text,reply:this.replyTo||null,file:payload?.info||null});
    for(const member of members)envelopes[String(member.id)]=await encryptMessage(body,me,member,keys.signingKey,{ttl:86400,epoch:generation,purpose:'control',expiresAt});
    if(serial!==this.serial||this.identity().keys!==keys)throw Error('گروه بسته شد.');
    this.pending={payload:{group_id:group.id,generation,message_uuid:uuid,envelopes,...(payload?{file_id:payload.info.id}:{})},expires:Date.parse(expiresAt),created:Date.now()};
   }
   const pending=this.pending;
   const status=await this.api('group_send_status',{group_id:pending.payload.group_id,message_uuid:pending.payload.message_uuid});
   if(serial!==this.serial||this.identity().keys!==keys)return;
   if(!status.accepted){
    if(pending.expires<=Date.now()||Date.now()-pending.created>120000){this.pending=null;throw Error('بستهٔ قبلی ثبت نشده و منقضی شده است؛ متن را بررسی و دوباره ارسال کنید.');}
    await this.api('group_send',pending.payload);
   }
   if(serial!==this.serial||this.identity().keys!==keys)return;
   this.pending=null;$('groupMessage').value='';$('groupFile').value='';this.reply(null);await this.poll();
  }catch(error){
   if(serial===this.serial){
    if(error.status&&error.status<500)this.pending=null;
    if(uploaded&&!this.pending&&this.identity().keys===keys)await this.api('file_cancel',{file_id:uploaded}).catch(()=>{});
    if(this.pending)this.notice('ثبت پیام هنوز تأیید نشده است؛ «تلاش دوباره» نتیجهٔ همان پیام را بررسی می‌کند.');
   }
   throw error;
  }finally{
   button.disabled=false;
   if(serial===this.serial){this.uploadController=null;$('groupFileCancel').hidden=true;$('groupFileStatus').textContent='';this.paintPending();}
  }
 }
 paintPending(){const pending=Boolean(this.pending);$('groupMessage').readOnly=pending;$('groupFile').disabled=pending;$('groupTTL').disabled=pending;$('groupSendForm').querySelector('button.primary').textContent=pending?'تلاش دوباره برای همان پیام':'ارسال به اعضای تأییدشده';}
}
