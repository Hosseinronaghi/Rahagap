const $=id=>document.getElementById(id);let csrf='';
async function api(action,payload={}){const response=await fetch('api.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Raha-Protocol':'1'},body:JSON.stringify({action,csrf,...payload})});
 let data;try{data=JSON.parse(await response.text());}catch{throw new Error('پاسخ PHP معتبر نیست؛ گزارش خطا را بررسی کنید.');}
 if(!response.ok)throw new Error(data.error||'ارتقا کامل نشد.');if((data.protocol!==1&&!(data.protocol==null&&data.version==='0.13.0')))throw new Error('فایل‌های نسخه جدید را کامل جایگزین کنید.');return data;}
$('upgradeForm').onsubmit=async event=>{event.preventDefault();if(!$('upgradeBackup').checked)return;const button=$('upgradeForm').querySelector('button');button.disabled=true;$('upgradeError').textContent='';
 try{await api('upgrade_prepare',{setup_token:$('upgradeToken').value.trim()});$('upgradeToken').value='';$('upgradeForm').hidden=true;$('upgradeDone').hidden=false;$('upgradeStatus').textContent='ارتقا کامل شد؛ setup_token را در تنظیمات خالی کنید.';}
 catch(e){$('upgradeError').textContent=e.message;}finally{button.disabled=false;}};
(async()=>{try{const data=await api('install_status');csrf=data.csrf;if(data.open){window.location.replace('install.php');return;}
 if(!data.upgrade_needed){$('upgradeStatus').textContent='دیتابیس به‌روز است.';$('upgradeDone').hidden=false;}else{$('upgradeStatus').textContent='دیتابیس آمادهٔ ارتقاست.';$('upgradeForm').hidden=false;}}
 catch(e){$('upgradeError').textContent=e.message;}})();
