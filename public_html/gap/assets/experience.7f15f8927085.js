import {openDialog} from './dialogs.8fc6b285a360.js';
const $=id=>document.getElementById(id);
export function updateViewport(root,viewport){
 const layoutHeight=root.clientHeight;
 const usable=(root.classList.contains('native-app')||viewport?.scale===1)&&Number.isFinite(viewport?.height)&&viewport.height>0;
 const height=usable?Math.min(layoutHeight,viewport.height):layoutHeight;
 const top=usable?Math.max(0,Math.min(layoutHeight-height,viewport.offsetTop||0)):0;
 root.style.setProperty('--native-height',Math.round(height)+'px');
 root.style.setProperty('--visible-top',Math.round(top)+'px');
 root.style.setProperty('--visible-bottom',Math.max(0,Math.round(layoutHeight-top-height))+'px');
}
export function initExperience({notice}){
 const native=document.documentElement.classList.contains('native-app');
 if(native){const viewport=document.querySelector('meta[name=viewport]');viewport?.setAttribute('content','width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');}
 const key='raha-font-size:'+new URL('.',location.href).pathname;
 function font(value){const n=Number(value);const valid=[90,100,115,130].includes(n)?n:100;document.documentElement.style.setProperty('--reading-scale',String(valid/100));$('readingSize').value=String(valid);}
 try{font(localStorage.getItem(key)||100);}catch{font(100);}
 $('readingSize').onchange=()=>{font($('readingSize').value);try{localStorage.setItem(key,$('readingSize').value);}catch{}};
 // Keep external links explicit and routable in WebView, without allowing arbitrary schemes.
 document.addEventListener('click',e=>{const a=e.target.closest('a');if(!a||a.hasAttribute('download')||a.closest('#imageZoomDialog'))return;let url;try{url=new URL(a.href,location.href);}catch{return;}
  if(!['https:','http:','mailto:','tel:'].includes(url.protocol)){e.preventDefault();notice('این نوع پیوند مجاز نیست.');return;}
  if(native)a.removeAttribute('target');else if(url.origin!==location.origin){a.target='_blank';a.rel='noopener noreferrer';}
 });
 let scale=1;const paint=()=>{$('zoomImage').style.width=String(scale*100)+'%';$('imageScale').value=String(scale*100);};
 $('imageScale').oninput=()=>{scale=Number($('imageScale').value)/100;paint();};
 $('imageZoomDialog').addEventListener('close',()=>{$('zoomImage').removeAttribute('src');});
 document.addEventListener('click',e=>{const img=e.target.closest('#filePreviewImage');if(!img?.src)return;$('zoomImage').src=img.src;scale=1;paint();openDialog($('imageZoomDialog'));});
 const points=new Map();let distance=0,initial=1;
 const area=$('imageZoomArea');area.addEventListener('pointerdown',e=>{points.set(e.pointerId,{x:e.clientX,y:e.clientY});area.setPointerCapture(e.pointerId);if(points.size===2){const [a,b]=[...points.values()];distance=Math.hypot(a.x-b.x,a.y-b.y);initial=scale;}});
 area.addEventListener('pointermove',e=>{if(!points.has(e.pointerId))return;const previous=points.get(e.pointerId);if(points.size===1&&scale>1){area.scrollLeft-=e.clientX-previous.x;area.scrollTop-=e.clientY-previous.y;}points.set(e.pointerId,{x:e.clientX,y:e.clientY});if(points.size===2&&distance){const[a,b]=[...points.values()];scale=Math.min(3,Math.max(.5,initial*Math.hypot(a.x-b.x,a.y-b.y)/distance));paint();}});
 for(const name of ['pointerup','pointercancel'])area.addEventListener(name,e=>{points.delete(e.pointerId);if(points.size<2)distance=0;});
 const layout=()=>updateViewport(document.documentElement,window.visualViewport);
 window.visualViewport?.addEventListener('resize',layout);window.visualViewport?.addEventListener('scroll',layout);window.addEventListener('resize',layout);layout();
}
