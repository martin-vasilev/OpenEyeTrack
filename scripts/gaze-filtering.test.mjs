import assert from 'node:assert/strict';
import { offlineAdaptiveGazeFilter, MotionAdaptiveGazeFilter, resolveGazeFilteringOptions, gazeFilteringMetadata } from '../src/gaze/GazeFiltering.ts';

assert.deepEqual(resolveGazeFilteringOptions({}), {gazeFiltering:'offline-adaptive',elgSmoothing:false});
for (const mode of ['offline-adaptive','low-latency','balanced','none']) {
  assert.deepEqual(resolveGazeFilteringOptions({gazeFiltering:mode}), {gazeFiltering:mode,elgSmoothing:false});
}
for (const mode of [true,false]) assert.deepEqual(resolveGazeFilteringOptions({gazeFiltering:mode}), {gazeFiltering:mode,elgSmoothing:true});
assert.deepEqual(resolveGazeFilteringOptions({elgSmoothing:false}), {gazeFiltering:true,elgSmoothing:false});
assert.throws(()=>resolveGazeFilteringOptions({gazeFiltering:'typo'}), /gazeFiltering/);
assert.equal(gazeFilteringMetadata('offline-adaptive').application,'recording-finalization');
const sample=(t,x,extra={})=>({timestamp:t,frameId:t,mediaTimestampMs:t,gazePublicationTimestampMs:t+45,trial:'a',calibrationId:'c',validationId:1,calibrationRun:1,blink:false,gazeXRaw:x,gazeYRaw:100,gazeX:x,gazeY:100,event:'test',...extra});
const raw=Array.from({length:100},(_,i)=>sample(i*1000/30,(i<50?100:1000)+(i%2?20:-20)));
const filtered=offlineAdaptiveGazeFilter(raw);
assert.equal(filtered.length,raw.length);
for(let i=0;i<raw.length;i++){
  const {gazeX,gazeY,...other}=filtered[i],{gazeX:rx,gazeY:ry,...original}=raw[i];
  assert.deepEqual(other,original);
  assert.equal(raw[i].gazeX,raw[i].gazeXRaw);
  assert.ok(Number.isFinite(gazeX)&&Math.abs(gazeY-100)<1e-9);
  assert.ok(i<50?gazeX<300:gazeX>800);
}
const rms=(samples)=>Math.sqrt(samples.slice(5,45).reduce((s,r)=>s+(r.gazeX-100)**2,0)/40);
assert.ok(rms(filtered)<rms(raw)*.5);
const reverse=raw.map((s,i)=>({...raw[raw.length-1-i],timestamp:s.timestamp}));
const reverseFiltered=offlineAdaptiveGazeFilter(reverse).reverse();
for(let i=0;i<raw.length;i++)assert.ok(Math.abs(filtered[i].gazeX-reverseFiltered[i].gazeX)<1e-8);
assert.deepEqual(offlineAdaptiveGazeFilter(filtered),filtered);
assert.deepEqual(offlineAdaptiveGazeFilter([]),[]);
for (const boundary of [
  {trial:'b'}, {calibrationId:'other'}, {calibrationRun:2}, {validationId:2},
  {blink:true}, {gazeXRaw:null,gazeX:null}, {timestamp:200}, {timestamp:0}
]) {
  const samples=[sample(0,100),sample(33,100),sample(66,1000,boundary)];
  assert.ok(Math.abs(offlineAdaptiveGazeFilter(samples)[1].gazeX-100)<1e-9);
}
const missing=sample(33,null,{gazeX:null,gazeYRaw:null,gazeY:null});
assert.deepEqual(offlineAdaptiveGazeFilter([sample(0,100),missing,sample(66,1000)]),[sample(0,100),missing,sample(66,1000)]);
const impulse=[sample(0,100),sample(33,100),sample(66,1000),sample(99,100),sample(132,100)];
assert.ok(offlineAdaptiveGazeFilter(impulse)[2].gazeX<200);

// Causal mode: response to a large step is faster than to small jitter.
const point=(x)=>({x,y:100});
const low=new MotionAdaptiveGazeFilter(),balanced=new MotionAdaptiveGazeFilter();
low.filter(point(100),0,'a',false,'low-latency'); balanced.filter(point(100),0,'a',false,'balanced');
const a=low.filter(point(500),33,'a',false,'low-latency'),b=balanced.filter(point(500),33,'a',false,'balanced');
assert.ok(a.x>b.x&&b.x>100&&a.x<500);
assert.equal(low.filter(point(600),33,'a',false,'low-latency').x,a.x);
assert.equal(low.filter(point(20),1000,'a',false,'low-latency').x,20);
assert.equal(low.filter(point(500),1033,'new',false,'low-latency').x,500);
assert.equal(low.filter(point(600),1066,'new',true,'low-latency').x,600);
assert.equal(low.filter(point(100),1099,'new',false,'low-latency').x,100);
const f30=new MotionAdaptiveGazeFilter(),f60=new MotionAdaptiveGazeFilter();
for(const f of [f30,f60])f.filter(point(0),0,'a',false,'balanced');
const x30=f30.filter(point(1),1000/30,'a',false,'balanced').x;
f60.filter(point(1),1000/60,'a',false,'balanced');
const x60=f60.filter(point(1),1000/30,'a',false,'balanced').x;
assert.ok(Math.abs(x30-x60)<1e-8);
console.log('Gaze modes: defaults, raw/timestamp invariance, zero-phase symmetry, jitter reduction, movement preservation, segment boundaries, causal timing and resets passed.');
