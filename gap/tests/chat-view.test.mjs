import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ExpirySchedule,nearLatest,searchTerm,matchesSearch} from '../../public_html/gap/assets/chat-view.js';
test('preserve viewport when reading earlier messages',()=>{
 const view={scrollHeight:1200,clientHeight:320,scrollTop:110};
 assert.equal(nearLatest(view),false);
 view.scrollTop=850;assert.equal(nearLatest(view),true);
 assert.equal(nearLatest({scrollHeight:0,clientHeight:0,scrollTop:0}),true);
});
test('Persian history search matches Arabic keyboard variants',()=>{
 assert.equal(matchesSearch('پيام كوتاه',searchTerm('پیام کوتاه')),true);
 assert.equal(matchesSearch('گفتگو',searchTerm('تماس')),false);
});
test('expiry timer removes expired entries and resets at conversation change',t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const removed=[],expiry=new ExpirySchedule(node=>removed.push(node));
 expiry.track('later',new Date(5000).toISOString());
 expiry.track('soon',new Date(1200).toISOString());
 t.mock.timers.tick(201);assert.deepEqual(removed,['soon']);
 expiry.forget('later');expiry.track('new',new Date(2000).toISOString());expiry.clear();
 t.mock.timers.tick(5000);assert.deepEqual(removed,['soon']);
});
