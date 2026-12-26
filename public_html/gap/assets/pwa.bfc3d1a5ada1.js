export function initPWA(notice,canReload=()=>true){
 let prompt=null,registration=null,reload=false;
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;});
 window.addEventListener('appinstalled',()=>{prompt=null;notice('رها گپ به برنامه‌های شما اضافه شد.');});
 for(const button of document.querySelectorAll('.install-app'))button.onclick=async()=>{
  if(matchMedia('(display-mode: standalone)').matches||navigator.standalone){notice('رها گپ به‌صورت برنامه باز شده است.');return;}
  if(prompt){const request=prompt;prompt=null;await request.prompt();await request.userChoice;}
  else document.getElementById('installHelp').showModal();
 };
 if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(reload)window.location.reload();});
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none',type:'module'}).then(reg=>{
   registration=reg;const showUpdate=()=>{if(reg.waiting&&reg.active&&navigator.serviceWorker.controller)document.getElementById('updateApp').hidden=false;};showUpdate();
   reg.addEventListener('updatefound',()=>{reg.installing?.addEventListener('statechange',showUpdate);});
  }).catch(()=>notice('افزودن قابلیت آفلاین در این مرورگر ممکن نشد؛ گفتگوی آنلاین در دسترس است.'));
 }
 document.getElementById('updateApp').onclick=()=>{if(!canReload()){notice('ابتدا پیام در انتظار ارسال را تعیین تکلیف و کد بازیابی را ذخیره کنید.');return;}
  reload=true;if(registration?.waiting)registration.waiting.postMessage({type:'SKIP_WAITING'});else window.location.reload();};
}
