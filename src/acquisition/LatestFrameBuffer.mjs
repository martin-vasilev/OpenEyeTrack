/** Owns queued frames. A successful take transfers ownership to the caller. */
export class LatestFrameBuffer {
  constructor(capacity=1) {
    if(!Number.isInteger(capacity)||capacity<1||capacity>10)throw new Error('Invalid capacity');
    this.capacity=capacity;this.items=[];this.dropped=0;this.maxWaiting=0;
  }
  push(item) {
    if(this.items.length===this.capacity){this.items.shift().frame.close();this.dropped++;}
    this.items.push(item);this.maxWaiting=Math.max(this.maxWaiting,this.items.length);
  }
  take(){return this.items.shift();}
  clear(){const n=this.items.length;for(const item of this.items)item.frame.close();this.items=[];return n;}
}
export function summarizeIntervals(values) {
  const sorted=values.filter(Number.isFinite).slice().sort((a,b)=>a-b);
  if(!sorted.length)return {n:0,mean:null,p50:null,p95:null,max:null};
  const q=p=>sorted[Math.floor((sorted.length-1)*p)];
  return {n:sorted.length,mean:sorted.reduce((a,b)=>a+b,0)/sorted.length,p50:q(.5),p95:q(.95),max:sorted.at(-1)};
}
