// Small fixed QR encoder: version 4, byte mode, level L, mask 0.
// Encodes the complete 64-character fingerprint; no truncation or external service.
function multiply(a,b){let n=0;for(let i=7;i>=0;i--){n=(n<<1)^((n>>>7)*0x11d);n^=((b>>>i)&1)*a;}return n;}
function parity(data){let generator=[1],root=1;
 for(let i=0;i<20;i++){const next=new Array(generator.length+1).fill(0);for(let j=0;j<generator.length;j++){next[j]^=generator[j];next[j+1]^=multiply(generator[j],root);}generator=next;root=multiply(root,2);}
 const remainder=new Array(20).fill(0);for(const byte of data){const factor=byte^remainder.shift();remainder.push(0);for(let j=0;j<20;j++)remainder[j]^=multiply(generator[j+1],factor);}return remainder;
}
export function fingerprintQR(text){
 if(!/^[0-9A-F]{64}$/i.test(text))throw new Error('اثر انگشت کامل لازم است.');
 const bits=[],push=(value,count)=>{for(let i=count-1;i>=0;i--)bits.push((value>>>i)&1);};
 push(4,4);push(64,8);for(const c of text)push(c.charCodeAt(0),8);push(0,4);while(bits.length%8)bits.push(0);
 const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));
 for(let i=0;data.length<80;i++)data.push(i%2?0x11:0xec);
 const codewords=[...data,...parity(data)],n=33,m=Array.from({length:n},()=>Array(n).fill(false)),fixed=Array.from({length:n},()=>Array(n).fill(false));
 const set=(x,y,value)=>{if(x>=0&&x<n&&y>=0&&y<n){m[y][x]=Boolean(value);fixed[y][x]=true;}};
 for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);}
 for(let i=8;i<n-8;i++){set(i,6,i%2===0);set(6,i,i%2===0);}
 for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)set(26+x,26+y,Math.max(Math.abs(x),Math.abs(y))!==1);
 const drawFormat=()=>{const d=8;let rem=d;for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);const f=((d<<10)|rem)^0x5412,b=i=>((f>>>i)&1)!==0;
   for(let i=0;i<=5;i++)set(8,i,b(i));set(8,7,b(6));set(8,8,b(7));set(7,8,b(8));for(let i=9;i<15;i++)set(14-i,8,b(i));
   for(let i=0;i<8;i++)set(n-1-i,8,b(i));for(let i=8;i<15;i++)set(8,n-15+i,b(i));set(8,n-8,true);
 };drawFormat();let index=0;
 for(let right=n-1;right>=1;right-=2){if(right===6)right=5;for(let vert=0;vert<n;vert++)for(let j=0;j<2;j++){
   const x=right-j,y=((right+1)&2)===0?n-1-vert:vert;if(fixed[y][x])continue;
   const bit=index<codewords.length*8?((codewords[index>>>3]>>>(7-(index&7)))&1):0;index++;
   m[y][x]=Boolean(bit)^((x+y)%2===0);
 }}return m.map(row=>row.map(Boolean));
}
export function drawFingerprintQR(canvas,text){const modules=fingerprintQR(text),scale=6,quiet=4;canvas.width=canvas.height=(modules.length+quiet*2)*scale;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#111';modules.forEach((row,y)=>row.forEach((on,x)=>{if(on)ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);}));}
