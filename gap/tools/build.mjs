// Build content-addressed assets so old crypto modules cannot be reused by browser caches.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=join(dirname(fileURLToPath(import.meta.url)),'../../public_html/gap'),assets=join(root,'assets'),map={};
for(const name of readdirSync(assets))if(/\.[a-f0-9]{12}\.(js|css)$/.test(name))await import('node:fs').then(fs=>fs.unlinkSync(join(assets,name)));
const version=JSON.parse(readFileSync(join(root,'../../package.json'),'utf8')).version.split('-')[0];
const serverVersion=readFileSync(join(root,'../../gap/app/release.php'),'utf8').match(/RAHA_VERSION='([^']+)'/)[1];
if(version!==serverVersion)throw Error('Package and server versions differ');
const hash=text=>createHash('sha256').update(text).digest('hex').slice(0,12);
function module(name){if(map[name])return map[name];let source=readFileSync(join(assets,name),'utf8');
 source=source.replace(/from\s+(['"])\.\/([^'"]+\.js)\1/g,(whole,quote,dependency)=>`from ${quote}./${module(dependency)}${quote}`);
 const target=name.replace(/\.js$/,'.'+hash(source)+'.js');writeFileSync(join(assets,target),source);map[name]=target;return target;}
for(const name of ['qrcode.js','crypto.js','qr.js','trust.js','poll.js','pwa.js','rtc.js','update-ui.js','app.js','install.js','upgrade.js','config-builder.js'])module(name);
const css=readFileSync(join(assets,'style.css'),'utf8');map['style.css']='style.'+hash(css)+'.css';writeFileSync(join(assets,map['style.css']),css);
for(const entry of ['index.php','install.php','upgrade.php','offline.html','config-builder.html']){
 let text;try{text=readFileSync(join(root,entry),'utf8');}catch{continue;}
 text=text.replace(/assets\/(?:[A-Za-z-]+\.[a-f0-9]{12}\.(?:js|css)|[A-Za-z-]+\.(?:js|css))/g,value=>{
  const original=value.slice(7).replace(/\.[a-f0-9]{12}(?=\.(?:js|css)$)/,'');return 'assets/'+(map[original]||original);});writeFileSync(join(root,entry),text);
}
const files=[...Object.values(map).map(x=>'assets/'+x),'assets/fonts/Vazirmatn-FD-Regular.woff2','assets/fonts/Vazirmatn-FD-Bold.woff2','assets/icons/icon-192.png','assets/icons/icon-512.png','assets/icons/icon.svg','manifest.webmanifest','offline.html'];
const build=hash(JSON.stringify(map));writeFileSync(join(root,'asset-map.json'),JSON.stringify({version,build,files:map},null,2));
let worker=readFileSync(join(root,'../../gap/tools/sw.template.js'),'utf8').replace('__BUILD__',build).replace('__FILES__',JSON.stringify(files)).replace('./assets/notification-store.js','./assets/'+map['notification-store.js']);
writeFileSync(join(root,'sw.js'),worker);
console.log('Build '+build+'; '+Object.keys(map).length+' versioned assets; API and private HTML excluded from caches.');
