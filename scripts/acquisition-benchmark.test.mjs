import assert from 'node:assert/strict';
import {LatestFrameBuffer,summarizeIntervals} from '../src/acquisition/LatestFrameBuffer.mjs';
const make=id=>({id,frame:{closed:0,close(){this.closed++;}}});
for(const capacity of [1,3,10]){
 const q=new LatestFrameBuffer(capacity),items=Array.from({length:capacity+4},(_,i)=>make(i));
 items.forEach(x=>q.push(x));assert.equal(q.dropped,4);assert.equal(q.maxWaiting,capacity);
 assert.ok(items.slice(0,4).every(x=>x.frame.closed===1));assert.ok(items.slice(4).every(x=>x.frame.closed===0));
 const first=q.take();assert.equal(first.id,4);assert.equal(first.frame.closed,0);first.frame.close();
 assert.equal(q.clear(),capacity-1);assert.ok(items.every(x=>x.frame.closed===1));assert.equal(q.clear(),0);
}
assert.throws(()=>new LatestFrameBuffer(0));assert.throws(()=>new LatestFrameBuffer(11));
assert.deepEqual(summarizeIntervals([2,1,3]),{n:3,mean:2,p50:2,p95:2,max:3});
assert.equal(summarizeIntervals([]).n,0);
console.log('Independent acquisition bounded queue ownership, overflow, disposal and statistics tests passed.');


// The boot signal must be emitted before receiving any transferable source,
// then transfer acknowledgment must precede ready and frame delivery.
const events=[];
globalThis.self={postMessage(message){events.push(message);}};
await import('../src/acquisition/stream-acquisition.worker.mjs');
assert.equal(events[0].type,'booted');
let controller;
const stream=new ReadableStream({start(c){controller=c;}});
self.onmessage({data:{type:'start',stream,capacity:1,consumer:'pull'}});
assert.deepEqual(events.map(e=>e.type),['booted','start-received','ready']);
self.onmessage({data:{type:'pull'}});
const frame={timestamp:1000,close(){}};
controller.enqueue(frame);
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(events.at(-1).type,'frame');
assert.equal(events.at(-1).sourceTimestampUs,1000);
self.onmessage({data:{type:'stop'}});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(events.at(-1).type,'finished');
assert.equal(events.at(-1).stats.transferred,1);
delete globalThis.self;
console.log('Acquisition worker boot, transfer, ready and frame protocol passed.');


// Capture timestamps must remain tied to the frame, not inference or variable worker-read delays.
const {FrameCaptureClock,callbackCaptureTime}=await import('../src/acquisition/FrameCaptureClock.mjs');
assert.deepEqual(callbackCaptureTime({captureTime:90},100),{timeMs:90,source:"browser-capture"});
assert.deepEqual(callbackCaptureTime({captureTime:101},100),{timeMs:100,source:"callback-read"});
assert.deepEqual(callbackCaptureTime({},100),{timeMs:100,source:"callback-read"});
const clock=new FrameCaptureClock();
for(let i=0;i<100;i++){
 const source=10000+i*33, capture=source-9000, read=capture+2+i%3;
 const estimate=clock.estimate(source,read,i?capture-33:null);
 assert.ok(estimate.timeMs<=read);
 if(i>30){assert.equal(estimate.source,"source-clock+browser-capture");assert.equal(estimate.timeMs,capture);}
}
clock.reset();
assert.equal(clock.estimate(3,10,null).source,"worker-read");
for(let i=1;i<=20;i++){
 const estimate=clock.estimate(3+i*33,10+i*33+(i%2)*4,null);
 if(i>8){assert.equal(estimate.source,"source-clock");assert.equal(estimate.timeMs,10+i*33);}
}
console.log("Frame capture clock mapping, browser anchor and fallback passed.");
