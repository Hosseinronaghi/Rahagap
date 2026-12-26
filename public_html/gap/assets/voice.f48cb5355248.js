// Recording stays in this page until the user explicitly sends it.
export class VoiceRecorder {
 constructor({onReady,notice}){Object.assign(this,{onReady,notice});this.parts=[];}
 async start(){
  if(this.recorder)throw Error('ضبط در حال انجام است.');if(!globalThis.MediaRecorder||!navigator.mediaDevices?.getUserMedia)throw Error('ضبط صدا در این محیط پشتیبانی نمی‌شود.');
  this.cancelled=false;const token={};this.token=token;const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
  if(this.token!==token){stream.getTracks().forEach(t=>t.stop());return;}
  this.stream=stream;this.parts=[];this.size=0;
  const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(x=>MediaRecorder.isTypeSupported(x));
  const recorder=new MediaRecorder(stream,mime?{mimeType:mime,audioBitsPerSecond:48000}:undefined);this.recorder=recorder;
  recorder.ondataavailable=e=>{if(this.cancelled)return;if(e.data.size){this.size+=e.data.size;this.parts.push(e.data);}if(this.size>5*1024*1024){this.notice('حداکثر حجم پیام صوتی ۵ مگابایت است.');this.cancel();}};
  recorder.onerror=()=>{this.notice('ضبط صدا کامل نشد.');this.cancel();};
  recorder.onstop=()=>{clearTimeout(this.timer);stream.getTracks().forEach(t=>t.stop());this.recorder=null;this.stream=null;if(!this.cancelled&&this.size){const blob=new Blob(this.parts,{type:recorder.mimeType});const ext=blob.type.includes('mp4')?'m4a':blob.type.includes('ogg')?'ogg':'webm';this.onReady(new File([blob],'voice-'+Date.now()+'.'+ext,{type:blob.type}));}this.parts=[];};
  recorder.start(1000);this.timer=setTimeout(()=>this.stop(),120000);
 }
 stop(){if(this.recorder?.state==='recording')this.recorder.stop();}
 cancel(){this.token=null;this.cancelled=true;clearTimeout(this.timer);this.stop();this.stream?.getTracks().forEach(t=>t.stop());this.parts=[];}
}
