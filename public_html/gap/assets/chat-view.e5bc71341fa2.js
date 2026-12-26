export const nearLatest = (node, threshold=64) =>
 node.scrollHeight - node.clientHeight - node.scrollTop <= threshold;
export const searchTerm = value => String(value).trim().normalize('NFKC').toLocaleLowerCase('fa').replace(/[يك]/g,c=>c==='ي'?'ی':'ک');
export const matchesSearch = (value,term) => searchTerm(value).includes(term);

export class ExpirySchedule {
 constructor(remove){this.remove=remove;this.entries=new Map();this.deadline=Infinity;}
 track(node,timestamp){
  const at=Date.parse(timestamp);
  if(!Number.isFinite(at))return;
  this.entries.set(node,at);
  if(at<this.deadline)this.schedule(at);
 }
 forget(node){this.entries.delete(node);}
 clear(){clearTimeout(this.timer);this.entries.clear();this.deadline=Infinity;}
 schedule(at){
  clearTimeout(this.timer);this.deadline=at;
  if(Number.isFinite(at))this.timer=setTimeout(()=>this.flush(),Math.min(2147483647,Math.max(0,at-Date.now())));
 }
 flush(){
  const now=Date.now();let next=Infinity;
  for(const [node,at] of this.entries){
   if(at<=now){this.entries.delete(node);this.remove(node);}
   else next=Math.min(next,at);
  }
  this.schedule(next);
 }
}
