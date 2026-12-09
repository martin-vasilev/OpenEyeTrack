/** Bounded FIFO with explicit disposal. At most capacity waiting items, plus one in flight. */
export class BoundedFrameQueue<T> {
  private items:T[]=[];
  constructor(readonly capacity:number,readonly overflow:"drop-oldest"|"drop-newest",private dispose:(item:T)=>void){
    if(!Number.isInteger(capacity)||capacity<1||capacity>10)throw new Error("Frame buffer capacity must be 1–10");
    if(overflow!=="drop-oldest"&&overflow!=="drop-newest")throw new Error("Invalid frame buffer overflow policy");
  }
  get size(){return this.items.length;}
  push(item:T):boolean{
    if(this.items.length===this.capacity){
      if(this.overflow==="drop-newest"){this.dispose(item);return false;}
      this.dispose(this.items.shift()!);
      this.items.push(item);return false;
    }
    this.items.push(item);return true;
  }
  shift(){return this.items.shift();}
  clear(){const n=this.items.length;for(const item of this.items)this.dispose(item);this.items=[];return n;}
}
export interface BufferedFrameStats {
  callbacks:number; browserPresentedGaps:number; duplicateMediaFrames:number;
  captured:number; noFace:number; captureFailed:number; overflowDropped:number;
  started:number; completed:number; rejected:number; failed:number; cancelled:number;
  maxWaiting:number; waiting:number; inFlight:number; queueWaitSumMs:number; queueWaitMaxMs:number;
  captureSumMs:number; captureMaxMs:number; firstCallbackMs:number|null; lastCallbackMs:number|null;
}
export function newBufferedFrameStats():BufferedFrameStats{return {
  callbacks:0,browserPresentedGaps:0,duplicateMediaFrames:0,captured:0,noFace:0,captureFailed:0,overflowDropped:0,
  started:0,completed:0,rejected:0,failed:0,cancelled:0,maxWaiting:0,waiting:0,inFlight:0,
  queueWaitSumMs:0,queueWaitMaxMs:0,captureSumMs:0,captureMaxMs:0,firstCallbackMs:null,lastCallbackMs:null
};}
