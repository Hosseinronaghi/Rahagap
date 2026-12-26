import test from 'node:test';import assert from 'node:assert/strict';
import {createKeys,unlockKeys,encryptMessage} from '../../public_html/gap/assets/crypto.js';import {verifyPeer} from '../../public_html/gap/assets/trust.js';import {fingerprint} from '../../public_html/gap/assets/crypto.js';
import {LiveLink} from '../../public_html/gap/assets/rtc.js';
const local=new Map();globalThis.localStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)};globalThis.document={hidden:false};const a={id:1,...await createKeys('password A')},b={id:2,...await createKeys('password B')};const ka=await unlockKeys(a,'password A'),kb=await unlockKeys(b,'password B');const peer={...a,can_send:true},identity={me:b,keys:kb,peer,trust:{canSend:true}},call=crypto.randomUUID();
const entry=async(type,id)=>({id,sender_id:1,envelope:JSON.stringify(await encryptMessage(JSON.stringify({v:1,type,kind:'voice',relay_only:false,id:call,sdp:'synthetic authenticated offer'}),a,b,ka.signingKey,{ttl:60,epoch:1,purpose:'signal'}))});
await verifyPeer(b,peer,await fingerprint(peer));
const offer=await entry('offer',1),end=await entry('end',2);
test('queued cancellation suppresses its older authentic offer before prompting',async()=>{
 let prompts=0;const link=new LiveLink({identity:()=>identity,api:async action=>action==='peer'?{peer}:action==='rtc_poll'?{signals:[offer,end],allowed:true}:{},accept:async()=>{prompts++;return false;},notice:e=>{throw new Error(e);}});await link.poll();await new Promise(r=>setTimeout(r,5));assert.equal(prompts,0);assert.equal(link.active,null);
});
test('a later cancellation closes a pending prompt without waiting for its timeout',async()=>{
 let rows=[offer],prompts=0,resolve;const link=new LiveLink({identity:()=>identity,api:async action=>action==='peer'?{peer}:action==='rtc_poll'?{signals:rows,allowed:true}:{},accept:()=>{prompts++;return new Promise(r=>resolve=r);},cancelIncoming:()=>resolve(false),notice:e=>{throw new Error(e);}});
 await link.poll();await new Promise(r=>setTimeout(r,5));assert.equal(prompts,1);rows=[end];await link.poll();await new Promise(r=>setTimeout(r,5));assert.equal(link.pendingIncoming,null);assert.equal(link.active,null);
});
test('a signed chat message cannot be interpreted as a signaling offer',async()=>{
 const wrong={...offer,envelope:JSON.stringify(await encryptMessage(JSON.stringify({v:1,type:'offer',kind:'voice',relay_only:false,id:call}),a,b,ka.signingKey,{ttl:60,epoch:1,purpose:'message'}))};let prompts=0,errors=0;
 const link=new LiveLink({identity:()=>identity,api:async action=>action==='peer'?{peer}:{signals:[wrong],allowed:true},accept:async()=>{prompts++;return false;},notice:()=>errors++});await link.poll();assert.equal(prompts,0);assert.equal(errors,1);
});
test('authenticated trickle candidates wait for remote SDP and apply only to matching generation',async()=>{
 const c={candidate:'candidate:1 1 UDP 2122260223 127.0.0.1 50000 typ host',sdpMid:'0',sdpMLineIndex:0},added=[];
 const payload={v:1,type:'candidate',kind:'direct',id:call,candidates:[c]},row=await encryptMessage(JSON.stringify(payload),a,b,ka.signingKey,{ttl:60,epoch:1,purpose:'signal'});
 const link=new LiveLink({identity:()=>identity,api:async()=>({peer}),notice:()=>{}});const decoded=await link.decodeSignal({sender_id:1,envelope:JSON.stringify(row)});await link.signal(decoded);assert.equal(link.iceInbox.size,1);
 const active={id:call,peer,epoch:1,pc:{remoteDescription:{type:'offer'},addIceCandidate:async c=>added.push(c)}};link.active=active;await link.applyIce(active);assert.deepEqual(added,[c]);assert.equal(link.iceInbox.size,0);
 await link.signal(decoded);assert.equal(added.length,2);
 link.active=null;await link.signal(decoded);link.active={...active,epoch:2};await link.applyIce(link.active);assert.equal(added.length,2);
});
test('ended calls and oversized candidate batches cannot populate ICE inbox',async()=>{
 const link=new LiveLink({identity:()=>identity,api:async()=>({peer}),notice:()=>{}}),base={peer,row:{chat_epoch:1},identity,payload:{v:1,type:'candidate',kind:'direct',id:call,candidates:Array(21).fill({candidate:'x'})}};
 await assert.rejects(()=>link.signal(base));assert.equal(link.iceInbox.size,0);link.ended.add(peer.id+':'+call);await link.signal(base);assert.equal(link.iceInbox.size,0);
});
test('simultaneous offers keep lower account offer and retire higher account offer before consent',async()=>{
 let ended=0,prompts=0;const payload={v:1,type:'offer',kind:'direct',id:call,relay_only:false};
 const low=new LiveLink({identity:()=>({me:a}),notice:()=>{}});low.active={peer:b,ready:false,kind:'direct'};await low.signal({peer:b,row:{chat_epoch:1},payload,identity:{me:a}});assert.ok(low.active);
 const high=new LiveLink({identity:()=>identity,accept:async()=>{prompts++;return false;},notice:()=>{}});high.active={peer:a,ready:false,kind:'direct'};high.end=()=>{ended++;high.active=null;};high.sendSignal=async()=>{};await high.signal({peer:a,row:{chat_epoch:1},payload,identity});assert.equal(ended,1);assert.equal(prompts,1);assert.equal(high.active,null);
});
