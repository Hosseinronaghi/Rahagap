import {openDialog} from './dialogs.8fc6b285a360.js';
import {REACTIONS,unpack,replyText} from './message-model.0592afcfc6fd.js';
const $=id=>document.getElementById(id),nf=new Intl.NumberFormat('fa-IR');
export class MessageUI {
 constructor({identity,react,remove,notice,ack,onChange,edit}){
  Object.assign(this,{identity,react,remove,notice,ack,onChange,edit});this.items=new Map();this.quotes=new Map();this.reactionStates=new Map();this.replyTo=null;this.eventAfter=0;
  $('messages').addEventListener('scroll',()=>this.cancelLongPress?.(),{passive:true});
  $('messageMenu').addEventListener('close',()=>{this.menuTarget=null;$('messageMenuActions').replaceChildren();});
  $('cancelReply').onclick=()=>this.reply(null);$('messageSearch').oninput=()=>this.search();
  $('reactionDialog').addEventListener('close',()=>{this.reactionTarget=null;$('reactionStatus').textContent='';});
  for(const emoji of REACTIONS){const b=document.createElement('button');b.type='button';b.textContent=emoji;b.setAttribute('aria-label','واکنش '+emoji);b.onclick=async()=>{const target=this.items.get(this.reactionTarget);if(!this.available(target))return;for(const button of $('reactionGrid').children)button.disabled=true;
   try{const own=this.reactionStates.get(target.row.message_uuid)?.get(String(this.identity().me.id)),value=own===emoji?'':emoji;await this.react(target.row,value);$('reactionDialog').close();}catch(e){$('reactionStatus').textContent=e.message;}finally{for(const button of $('reactionGrid').children)button.disabled=false;}};$('reactionGrid').append(b);}
 }
 available(item){return Boolean(item&&!item.deleted&&(!item.row.expires_at||Date.parse(item.row.expires_at)>Date.now()));}
 clear(){this.items.clear();this.quotes.clear();this.reactionStates.clear();this.replyTo=null;this.eventAfter=0;if($('messageMenu').open)$('messageMenu').close();$('jumpUnread').hidden=true;$('replyComposer').hidden=true;$('replyComposerText').textContent='';$('messageSearch').value='';$('searchCount').textContent='';if($('reactionDialog').open)$('reactionDialog').close();}
 reply(uuid){const item=uuid&&this.items.get(uuid);this.replyTo=this.available(item)?uuid:null;$('replyComposer').hidden=!this.replyTo;$('replyComposerText').textContent=this.replyTo?replyText(item):'';if(this.replyTo)$('messageInput').focus();}
 selectedReply(){if(!this.available(this.items.get(this.replyTo))){this.reply(null);return null;}return this.replyTo;}
 decorate(bubble,row,content,file=null){
  const id=row.message_uuid;if(!id)return;const mine=String(row.sender_id)===String(this.identity().me.id),item={row,content,file,bubble,deleted:false};this.items.set(id,item);bubble.dataset.uuid=id;
  if(content.reply){const quote=document.createElement('button');quote.type='button';quote.className='reply-quote';quote.dataset.reply=content.reply;quote.onclick=()=>{const original=this.items.get(content.reply);if(this.available(original)){original.bubble.hidden=false;original.bubble.scrollIntoView({block:'center',behavior:'smooth'});original.bubble.classList.add('highlight');setTimeout(()=>original.bubble.classList.remove('highlight'),1500);}else this.notice('پیام اصلی حذف یا منقضی شده یا هنوز بارگیری نشده است.');};bubble.prepend(quote);item.quote=quote;
   if(!this.quotes.has(content.reply))this.quotes.set(content.reply,new Set());
   this.quotes.get(content.reply).add(quote);this.refreshQuote(content.reply);}
  const actions=document.createElement('div');actions.className='message-actions';const action=(text,fn,className='')=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.className=className;b.onclick=fn;actions.append(b);return b;};
  action('کپی',async()=>{try{await navigator.clipboard.writeText(file?file.name:content.text);}catch{this.notice('کپی ممکن نشد؛ متن پیام را انتخاب و کپی کنید.');}});
  action('پاسخ',()=>this.reply(id));action('واکنش',()=>{this.reactionTarget=id;$('reactionStatus').textContent='';openDialog($('reactionDialog'));});
  if(mine&&!file&&Date.now()-Date.parse(row.client_sent_at)<900000)action('ویرایش',()=>this.edit(row,content.text));
  if(mine)action('حذف',async()=>{if(!confirm('این پیام برای هر دو نفر حذف شود؟'))return;try{await this.remove(row);}catch(e){this.notice(e.message);}},'danger');
  const state=document.createElement('small');state.className='message-state';state.textContent=mine?'ارسال شد':'';item.state=state;actions.append(state);bubble.append(actions);
  const reactions=document.createElement('div');reactions.className='reaction-list';item.reactions=reactions;bubble.append(reactions);this.paintReactions(id);this.refreshQuote(id);this.attachMenu(item);
 }
 refreshQuote(id){const item=this.items.get(id);const text=replyText(this.available(item)?item:null);for(const quote of this.quotes.get(id)||[])if(quote.textContent!==text)quote.textContent=text;}
 reaction(id,author,emoji){if(emoji!==''&&!REACTIONS.includes(emoji))return;let state=this.reactionStates.get(id);if(!state){state=new Map();this.reactionStates.set(id,state);}if(emoji)state.set(String(author),emoji);else state.delete(String(author));this.paintReactions(id);}
 paintReactions(id){const item=this.items.get(id);if(!item?.reactions)return;item.reactions.replaceChildren();const counts=new Map(),own=String(this.identity().me?.id);for(const [author,emoji]of this.reactionStates.get(id)||[]) {const state=counts.get(emoji)||{count:0,mine:false};state.count++;state.mine ||= author===own;counts.set(emoji,state);}
  for(const [emoji,state]of counts){const b=document.createElement('button');b.type='button';b.textContent=emoji+' '+nf.format(state.count);b.className=state.mine?'mine-reaction':'';b.title=state.mine?'واکنش شما؛ برای تغییر لمس کنید':'واکنش مخاطب';b.onclick=()=>{this.reactionTarget=id;openDialog($('reactionDialog'));};item.reactions.append(b);}
 }
 attachMenu(item){const b=item.bubble;b.tabIndex=0;b.setAttribute('aria-label','پیام؛ برای منو Shift و F10 را بزنید');b.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();this.openMenu(item);}});let timer=null,start=null;const cancel=()=>{clearTimeout(timer);timer=null;};
  b.addEventListener('contextmenu',e=>{if(e.target.closest('button,a')||String(getSelection()).trim())return;e.preventDefault();this.openMenu(item);});
  b.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'||!e.isPrimary||e.target.closest('button,a'))return;this.cancelLongPress?.();this.cancelLongPress=cancel;start={x:e.clientX,y:e.clientY};timer=setTimeout(()=>this.openMenu(item),550);});
  b.addEventListener('pointerup',e=>{if(start&&e.pointerType==='touch'&&Math.abs(e.clientX-start.x)>70&&Math.abs(e.clientY-start.y)<30&&this.available(item)){cancel();this.reply(item.row.message_uuid);}start=null;});
  b.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)cancel();});for(const name of ['pointerup','pointercancel','pointerleave'])b.addEventListener(name,cancel);
 }
 openMenu(item){if(!this.available(item))return;this.menuTarget=item.row.message_uuid;$('messageMenuActions').replaceChildren();for(const action of item.bubble.querySelectorAll('.message-actions button')){const b=document.createElement('button');b.type='button';b.className=action.className||'subtle';b.textContent=action.textContent;b.onclick=()=>{const live=this.items.get(this.menuTarget);$('messageMenu').close();if(this.available(live))action.click();};$('messageMenuActions').append(b);}if(!$('messageMenu').open)openDialog($('messageMenu'));}
 erase(id){const item=this.items.get(id);if(!item)return;if(this.menuTarget===id&&$('messageMenu').open)$('messageMenu').close();if(item.bubble.dataset.url)URL.revokeObjectURL(item.bubble.dataset.url);item.bubble.remove();this.items.delete(id);this.reactionStates.delete(id);
 if(item.quote){const quotes=this.quotes.get(item.content.reply);quotes?.delete(item.quote);if(!quotes?.size)this.quotes.delete(item.content.reply);}
 if(this.replyTo===id)this.reply(null);if(this.reactionTarget===id&&$('reactionDialog').open)$('reactionDialog').close();this.refreshQuote(id);this.search();this.onChange?.(item.bubble);}
 receipts(receipt){for(const item of this.items.values())if(String(item.row.sender_id)===String(this.identity().me?.id)&&Number(item.row.id)>0)item.state.textContent=(item.state.dataset.edited?'ویرایش‌شده · ':'')+(Number(item.row.id)<=Number(receipt.read_id)?'خوانده شد':Number(item.row.id)<=Number(receipt.delivered_id)?'تحویل شد':'ارسال شد');}
 async control(row,packet){const target=this.items.get(packet.target);if(!this.available(target))return;const own=String(this.identity().me?.id),sender=String(row.sender_id);if(Date.parse(row.expires_at)>Date.parse(target.row.expires_at))return;
  if(packet.type==='edit'&&!target.file&&sender===String(target.row.sender_id)&&Date.parse(row.client_sent_at)-Date.parse(target.row.client_sent_at)<=900000&&(!target.editedAt||row.client_sent_at>target.editedAt)){target.editedAt=row.client_sent_at;target.content.text=packet.text;const text=target.bubble.querySelector('.message-text');if(text)text.textContent=packet.text;target.state.dataset.edited='1';this.refreshQuote(packet.target);this.search();}
  else if(packet.type==='reaction')this.reaction(packet.target,sender,packet.emoji);
  else if(packet.type==='delete'&&sender===String(target.row.sender_id))this.erase(packet.target);
  else if(packet.type==='ack'&&String(target.row.sender_id)===own&&sender!==own)target.state.textContent=packet.read?'خوانده شد':'تحویل شد';
 }
 search(){this.onSearch?.();}
}
