'use strict';
export function initUpdater(csrf,notice){
 const $=id=>document.getElementById(id);let busy=false,revision=0,prepared=false;
 const request=async(action,body=new FormData())=>{
  body.set('action',action);body.set('csrf',csrf());const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
  try{const response=await fetch('update.php',{method:'POST',credentials:'same-origin',body,signal:controller.signal});let result;
   try{result=await response.json();}catch{throw new Error('پاسخ ارتقا معتبر نیست؛ وضعیت نسخه و سقف بارگذاری هاست را بررسی کنید.');}
   if(!response.ok)throw new Error(result.error||'ارتقا انجام نشد.');return result;
  }catch(error){if(error.name==='AbortError')throw new Error('پاسخ سرور نرسید؛ پیش از تکرار نصب، وضعیت نسخه را بررسی کنید.');throw error;}finally{clearTimeout(timer);}
 };
 const refresh=async()=>{
  const result=await request('status');$('installedVersion').textContent=result.version;$('installedSchema').textContent=result.schema;
  $('candidateVersion').textContent=result.staged_version||'انتخاب نشده';$('finishUpdate').hidden=!(result.maintenance&&result.can_finish);
  $('updateRecoveryHint').hidden=!result.maintenance;$('updateRecoveryHint').textContent=result.maintenance?'ارتقا ناتمام است؛ تکمیل ارتقا یا بازیابی کد را انتخاب کنید.':'';
  if(!result.maintenance&&result.can_apply&&(prepared||revision===0)){prepared=true;$('applyUpdate').hidden=false;}else{prepared=false;$('applyUpdate').hidden=true;}
  return result;
 };
 const report=error=>{notice(error.message);$('updateStatus').textContent=error.message;};
 for(const tab of document.querySelectorAll('[data-admin-tab=updates]'))tab.addEventListener('click',()=>refresh().catch(report));
 $('refreshUpdateStatus').onclick=()=>{if(!busy)refresh().catch(report);};
 const invalidate=()=>{revision++;prepared=false;$('applyUpdate').hidden=true;$('candidateVersion').textContent='نیازمند بررسی بسته';};
 for(const id of ['updatePackage','updateHash','updateBackup'])$(id).addEventListener('change',invalidate);
 $('updateHash').addEventListener('input',invalidate);
 $('updateForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;prepared=false;const generation=revision;$('prepareUpdate').disabled=true;$('applyUpdate').hidden=true;
  try{const data=new FormData();data.set('package',$('updatePackage').files[0]);data.set('password',$('updatePassword').value);data.set('code',$('updateCode').value);data.set('sha256',$('updateHash').value.trim());data.set('backup_ack',$('updateBackup').checked?'yes':'no');
   $('updateStatus').textContent='در حال بررسی امضای ناشر، مسیرها، نسخه و هش فایل‌ها…';const result=await request('stage',data);
   if(generation!==revision){$('updateStatus').textContent='انتخاب بسته تغییر کرده است؛ بستهٔ فعلی را دوباره بررسی کنید.';return;}
   $('candidateVersion').textContent=result.version;$('updateStatus').textContent='نسخهٔ '+result.version+' با '+result.count+' فایل تأیید شد؛ آمادهٔ نصب است.';prepared=true;$('applyUpdate').hidden=false;
  }catch(e){report(e);}finally{busy=false;$('prepareUpdate').disabled=false;$('updatePassword').value=$('updateCode').value='';}
 };
 const finish=async()=>{await request('finish');location.reload();};
 $('applyUpdate').onclick=async()=>{if(busy||!prepared||!$('updateBackup').checked)return;busy=true;$('applyUpdate').disabled=true;
  try{$('updateStatus').textContent='در حال نصب؛ صفحه را نبندید…';await request('apply');prepared=false;$('updateStatus').textContent='در حال تکمیل ارتقای دیتابیس…';await finish();}
  catch(e){report(e);await refresh().catch(()=>{});}finally{busy=false;$('applyUpdate').disabled=false;}
 };
 $('finishUpdate').onclick=async()=>{if(busy)return;busy=true;try{await finish();}catch(e){report(e);await refresh().catch(()=>{});}finally{busy=false;}};
 $('rollbackUpdate').onclick=async()=>{if(busy||!confirm('کد نسخهٔ قبل بازیابی شود؟ این کار دیتابیس را به نسخهٔ قبل برنمی‌گرداند.'))return;busy=true;try{await request('rollback');location.reload();}catch(e){report(e);}finally{busy=false;}};
}
