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
