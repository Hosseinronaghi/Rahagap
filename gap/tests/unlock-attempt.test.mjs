import test from 'node:test';
import assert from 'node:assert/strict';
import {UnlockAttempt} from '../../public_html/gap/assets/unlock-attempt.js';
test('reports the current stage and returns the completed value',async()=>{const labels=[],a=new UnlockAttempt(x=>labels.push(x));assert.equal(await a.step('crypto',()=>42),42);a.finish();assert.deepEqual(labels,['crypto']);});
test('hanging crypto rejects on deadline instead of freezing the form',async()=>{const a=new UnlockAttempt(()=>{},15);await assert.rejects(a.step('crypto',()=>new Promise(()=>{})),/بیش از حد/);assert.throws(()=>a.assert());});
test('cancelled attempt cannot run enrollment or install keys',async()=>{const a=new UnlockAttempt(()=>{});let late,installed=false;const work=(async()=>{await a.step('crypto',()=>new Promise(r=>late=r));await a.step('install',()=>installed=true);})();await Promise.resolve();a.cancel();late({});await assert.rejects(work);assert.equal(installed,false);});
test('late decrypted buffers are erased after cancellation',async()=>{const a=new UnlockAttempt(()=>{});let late;const buffer=new Uint8Array([3,4]).buffer;const work=a.step('crypto',()=>new Promise(r=>late=r));await Promise.resolve();a.cancel();await assert.rejects(work);late({rsaEncoded:buffer});await new Promise(r=>setTimeout(r,0));assert.deepEqual([...new Uint8Array(buffer)],[0,0]);});
test('cryptographic errors propagate without a second operation',async()=>{const a=new UnlockAttempt(()=>{});await assert.rejects(a.step('crypto',()=>{throw new Error('wrong vault');}),/wrong vault/);a.finish();});
