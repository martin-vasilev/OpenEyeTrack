// VideoFrame timestamps are source-relative, not performance.now() timestamps.
// Map them into the main-thread monotonic clock without using inference completion.
export function callbackCaptureTime(metadata, readMs) {
  const capture = metadata?.captureTime;
  return Number.isFinite(capture) && capture >= 0 && capture <= readMs
    ? {timeMs:capture, source:"browser-capture"}
    : {timeMs:readMs, source:"callback-read"};
}

export class FrameCaptureClock {
  constructor(){ this.reset(); }
  reset(){
    this.offsets=[]; this.frames=[]; this.anchors=[]; this.lastAnchor=null;
    this.lastSource=-Infinity; this.lastTime=-Infinity; this.lastRead=-Infinity;
  }
  estimate(sourceMs, readMs, browserCaptureMs){
    const fallback={timeMs:readMs,source:"worker-read"};
    if(!Number.isFinite(sourceMs)||!Number.isFinite(readMs))return fallback;
    if(sourceMs<=this.lastSource || readMs<this.lastRead ||
       (Number.isFinite(this.lastSource) && Math.abs((sourceMs-this.lastSource)-(readMs-this.lastRead))>1000))this.reset();
    this.lastSource=sourceMs; this.lastRead=readMs;
    this.offsets.push(readMs-sourceMs);
    if(this.offsets.length>64)this.offsets.shift();
    this.frames.push({sourceMs,readMs});
    if(this.frames.length>16)this.frames.shift();
    if(this.offsets.length<8){this.lastTime=readMs;return fallback;}
    const sorted=[...this.offsets].sort((a,b)=>a-b);
    const floor=sorted[Math.floor((sorted.length-1)*0.1)];
    // Pair only near-coincident timestamps, never via the unrelated mediaTime origin.
    // A tight bound prevents a whole-frame shift at normal webcam frame rates.
    if(Number.isFinite(browserCaptureMs)&&browserCaptureMs!==this.lastAnchor){
      this.lastAnchor=browserCaptureMs;
      let closest=null, distance=Infinity;
      for(const frame of this.frames){
        const d=Math.abs(frame.sourceMs+floor-browserCaptureMs);
        if(d<distance){distance=d;closest=frame;}
      }
      if(closest && distance<=4 && browserCaptureMs<=closest.readMs){
        this.anchors.push(browserCaptureMs-closest.sourceMs);
        if(this.anchors.length>16)this.anchors.shift();
      }
    }
    let offset=floor, source="source-clock";
    const a=this.anchors.filter(v=>v>=floor-4&&v<=floor+0.25).sort((x,y)=>x-y);
    if(a.length>=6 && a[a.length-1]-a[0]<=1.5){
      offset=a[Math.floor(a.length/2)];source="source-clock+browser-capture";
    }
    const timeMs=Math.min(readMs,Math.max(this.lastTime,sourceMs+offset));
    this.lastTime=timeMs;
    return {timeMs,source};
  }
}
