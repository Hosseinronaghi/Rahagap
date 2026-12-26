// Bound each unlock attempt, including WebCrypto promises which cannot be aborted.
// A late result must never install keys after cancellation, timeout or logout.
export class UnlockAttempt {
 constructor(progress,timeout=60000){
  this.progress=progress;this.active=true;
  this.stopped=new Promise((_,reject)=>{this.reject=reject;});
  this.stopped.catch(()=>{});
  this.timer=setTimeout(()=>this.cancel('بازکردن صندوق بیش از حد طول کشید. دوباره تلاش کنید؛ در اپ، Android System WebView را به‌روز کنید.'),timeout);
 }
 cancel(message='بازکردن صندوق لغو شد.'){
  if(!this.active)return;this.active=false;clearTimeout(this.timer);this.reject(new Error(message));
 }
 assert(){if(!this.active)throw new Error('این تلاش پایان یافته است؛ دوباره صندوق را باز کنید.');}
 async step(label,work){
  this.assert();this.progress(label);
  const pending=Promise.resolve().then(()=>{this.assert();return work();});
  pending.then(value=>{if(!this.active&&value)for(const key of ['rsaEncoded','signingEncoded'])if(value[key])new Uint8Array(value[key]).fill(0);},()=>{});
  const value=await Promise.race([pending,this.stopped]);this.assert();return value;
 }
 finish(){this.active=false;clearTimeout(this.timer);}
}
