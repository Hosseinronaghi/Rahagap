'use strict';
import {checkPasswords,checkVaultPassword,createKeys,unlockKeys,createRecovery} from './crypto.e5423390ab36.js';
const $=id=>document.getElementById(id);
let csrf='',busy=false;
async function request(action,payload={}){
  const response=await fetch('api.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Raha-Protocol':'1'},
    body:JSON.stringify({action,csrf,...payload})});
  let data;try{data=JSON.parse(await response.text());}catch{throw new Error('پاسخ سرور معتبر نیست؛ نسخهٔ PHP و گزارش Errors هاست را بررسی کنید.');}
  if(!response.ok)throw new Error(data.error||'خطای نصب؛ تنظیمات و گزارش خطای هاست را بررسی کنید.');
  if((data.protocol!==1&&!(data.protocol==null&&data.version==='0.13.0')))throw new Error('فایل‌های نصب هم‌نسخه نیستند؛ همهٔ فایل‌های نسخهٔ جدید را جایگزین کنید.');
  return data;
}
async function inspect(){
  $('installError').textContent='';$('installRetry').hidden=true;$('installForm').hidden=true;
  try{
    if(!globalThis.isSecureContext||!globalThis.crypto?.subtle)throw new Error('برای نصب و رمزگذاری، سایت را با HTTPS باز کنید.');
    const data=await request('install_status');csrf=data.csrf;
    if(!data.open){$('upgradeInstallLink').hidden=!data.upgrade_needed;$('installStatus').textContent='نصب قبلاً انجام شده؛ ساخت مدیر جدید از این مسیر بسته است.';$('installSuccess').hidden=false;return;}
    $('installStatus').textContent='اتصال دیتابیس برقرار است. اطلاعات مدیر را وارد کنید تا جدول‌ها و حساب مدیر ساخته شوند.';
    $('installForm').hidden=false;
  }catch(e){$('installStatus').textContent='راه‌اندازی نیاز به بررسی دارد.';$('installError').textContent=e.message;$('installRetry').hidden=false;}
}
$('installRetry').onclick=inspect;
$('installForm').onsubmit=async event=>{
  event.preventDefault();if(busy)return;busy=true;$('installSubmit').disabled=true;$('installError').textContent='';
  try{
    const password=$('adminPassword').value;checkPasswords(password,$('adminConfirm').value);
    const vault=$('adminVault').value;checkVaultPassword(password,vault,$('adminVaultConfirm').value);
    const token=$('setupToken').value.trim();if(token.length<32)throw new Error('کد نصب حداقل ۳۲ کاراکتری config.php را وارد کنید.');
    const username=$('adminUsername').value.trim();
    if(!/^[A-Za-z0-9_.-]{3,40}$/.test(username))throw new Error('نام کاربری باید ۳ تا ۴۰ حرف انگلیسی، عدد یا _. - باشد.');
    $('installStatus').textContent='در حال بررسی کد نصب و آماده‌سازی جدول‌ها…';
    await request('install_prepare',{setup_token:token});
    $('installStatus').textContent='در حال ساخت کلیدهای رمزنگاری و حساب مدیر؛ صفحه را نبندید…';
    const {signingKey:unused,...bundle}=await createKeys(vault);
    const material=await unlockKeys({...bundle,username},vault),recovery=await createRecovery({...bundle,username},material);
    await request('install_admin',{setup_token:token,username,password,vault_version:1,...bundle,...recovery.bundle});
    $('installRecoveryCode').textContent=recovery.code;$('installRecovery').hidden=false;$('enterApp').hidden=true;
    for(const id of ['adminPassword','adminConfirm','adminVault','adminVaultConfirm','setupToken'])$(id).value='';
    $('installForm').hidden=true;$('installSuccess').hidden=false;$('installStatus').textContent='نصب کامل شد؛ حساب مدیر آماده است.';
  }catch(e){$('installStatus').textContent='نصب کامل نشد؛ خطای زیر را بررسی کنید.';$('installError').textContent=e.message;}
  finally{busy=false;$('installSubmit').disabled=false;}
};
inspect();

$('installSaved').onchange=()=>{$('enterApp').hidden=!$('installSaved').checked;};
$('copyInstallRecovery').onclick=async()=>{try{await navigator.clipboard.writeText($('installRecoveryCode').textContent);}catch{$('installError').textContent='کد را دستی انتخاب و کپی کنید.';}};
