export const phpQuote=value=>"'"+String(value).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
export function makeConfig({host,database,user,password,token,basePath}){
 if(!/^[A-Za-z0-9._-]+$/.test(host)||!/^[A-Za-z0-9_-]+$/.test(database))throw new Error('نام هاست یا دیتابیس معتبر نیست.');
 if(!user||!password||token.length<32||!/^\/[A-Za-z0-9_/-]*$/.test(basePath))throw new Error('اطلاعات را کامل وارد کنید.');
 return '<?php\ndeclare(strict_types=1);\nreturn [\n'+[
 ['db_dsn',`mysql:host=${host};dbname=${database};charset=utf8mb4`],['db_user',user],['db_password',password],['base_path',basePath],['setup_token',token]
 ].map(([k,v])=>'    '+phpQuote(k)+' => '+phpQuote(v)+',').join('\n')+'\n    \'session_idle_seconds\' => 86400,\n    \'session_absolute_seconds\' => 604800,\n];\n';
}
if(typeof document!=='undefined'&&document.getElementById('configForm')){
 const $=id=>document.getElementById(id),bytes=crypto.getRandomValues(new Uint8Array(32));
 const token=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');$('generatedToken').textContent=token;
 $('configForm').onsubmit=event=>{event.preventDefault();try{
  const text=makeConfig({host:$('dbHost').value.trim(),database:$('dbName').value.trim(),user:$('dbUser').value.trim(),password:$('dbPassword').value,token,basePath:location.pathname.slice(0,location.pathname.lastIndexOf('/'))||'/'});
  const url=URL.createObjectURL(new Blob([text],{type:'application/x-httpd-php'})),a=document.createElement('a');a.href=url;a.download='config.php';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('configResult').textContent='فایل را فقط در پوشهٔ خصوصی gap بیرون public_html بارگذاری کنید. کد نصب بالا را نگه دارید.';$('dbPassword').value='';
 }catch(e){$('configResult').textContent=e.message;}};
}
