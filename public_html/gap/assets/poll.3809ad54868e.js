// Share only metadata and encrypted envelopes. Private keys/passwords never cross tabs.
export class PollCoordinator{
 constructor(uid,onPacket,onLogout){this.uid=uid;this.onPacket=onPacket;this.closed=false;
  try{this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('raha-gap-sync:'+new URL('.',location.href).pathname+':'+uid):null;}catch{this.channel=null;}
  if(this.channel)this.channel.onmessage=event=>{const p=event.data;if(!p||this.closed)return;if(p.type==='logout')onLogout();
   else if(p.type==='sync'&&Date.now()-p.at<10000)Promise.resolve(onPacket(p.key,p.data)).catch(()=>{});};
 }
 async run(key,work,consume){
  const perform=async()=>{const data=await work();if(this.closed)return;await consume(data);this.channel?.postMessage({type:'sync',key,data,at:Date.now()});};
  if(!this.channel||!globalThis.navigator?.locks){await perform();return;}
  await navigator.locks.request('raha-gap-sync:'+new URL('.',location.href).pathname+':'+this.uid+':'+key,{ifAvailable:true},async lock=>{if(!lock||this.closed)return;await perform();await new Promise(resolve=>setTimeout(resolve,1200));});
 }
 logout(){this.channel?.postMessage({type:'logout'});}
 close(){this.closed=true;this.channel?.close();}
}
