// Run only on a trusted release machine. Never deploy the private publisher seed.
import {readFileSync,writeFileSync} from 'node:fs';import {createPrivateKey,sign} from 'node:crypto';
const [manifestPath,keyPath,outputPath]=process.argv.slice(2);if(!manifestPath||!keyPath||!outputPath)throw Error('Usage: node gap/tools/sign-release.mjs release.json PRIVATE_RAW32_KEY release.sig');
const seed=readFileSync(keyPath);if(seed.length!==32)throw Error('Expected a raw 32-byte Ed25519 private seed');
const key=createPrivateKey({format:'der',type:'pkcs8',key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed])});
const signature=sign(null,Buffer.concat([Buffer.from('raha-release-v1\0'),readFileSync(manifestPath)]),key).toString('base64');
writeFileSync(outputPath,JSON.stringify({key_id:'publisher-2026-01',signature})+'\n');seed.fill(0);console.log('Detached release signature written.');
