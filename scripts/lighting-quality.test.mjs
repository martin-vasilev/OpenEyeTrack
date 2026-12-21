import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createRequire } from 'node:module';
import { dirname, join, basename } from 'node:path';
import { resolveLightingTesterFileset } from '../src/qc/LightingTesterMediaPipe.ts';
import { lightingAdvice } from '../src/qc/LightingAdvice.ts';
import { patchStats, scoreLighting, summarizeLighting, LightingWindows, LightingSampler } from '../src/qc/LightingQuality.ts';
const hist=new Uint32Array(256);hist[50]=10;hist[100]=60;hist[180]=30;
assert.deepEqual(patchStats(hist),{p10:50,median:100,p90:180,dark:0,bright:0});
assert.equal(patchStats(new Uint32Array(256)),null);
const eye={p10:45,median:100,p90:160,dark:0,bright:0}, cheek={p10:70,median:110,p90:150,dark:0,bright:0};
const good=scoreLighting(eye,eye,cheek,cheek);
assert.equal(good.lqi,100);
const dim={p10:0,median:5,p90:10,dark:.8,bright:0};
const saturated={p10:250,median:255,p90:255,dark:0,bright:1};
assert.ok(scoreLighting(dim,dim,dim,dim).lqi<60);
assert.ok(scoreLighting(saturated,saturated,saturated,saturated).lqi<60);
const uneven=scoreLighting(eye,eye,cheek,{...cheek,median:30});
assert.ok(uneven.uniformity<good.uniformity);
assert.ok(uneven.lqi<good.lqi);
const darkerButDetailed={p10:18,median:50,p90:88,dark:0,bright:0};
assert.equal(scoreLighting(darkerButDetailed,darkerButDetailed,{...cheek,median:60},{...cheek,median:60}).lqi,100);
assert.ok(lightingAdvice(summarizeLighting([dimScore()],1,1)).join(' ').includes('soft lamp'));
function dimScore(){return scoreLighting(dim,dim,dim,dim);}
assert.ok(lightingAdvice(summarizeLighting([scoreLighting(saturated,saturated,saturated,saturated)],1,1)).join(' ').includes('too bright'));
assert.ok(lightingAdvice(summarizeLighting([uneven],1,1)).join(' ').includes('One side'));
assert.ok(lightingAdvice(summarizeLighting([],10,10)).join(' ').includes('both eyes'));
assert.equal(summarizeLighting([],10,10).meanLqi,null);
assert.equal(summarizeLighting([],10,10).coverage,0);
assert.equal(summarizeLighting([good],2,2,90).baselineDeviation,10/255);
const w=new LightingWindows(1000,good.eyeMedian);
w.observe(1500,good);
w.observe(1600,good); // duplicate slot
w.observe(2500,null);
w.observe(21500,uneven); // interrupted/hidden interval
w.finish(23500);
assert.equal(w.recording.windows.length,3);
assert.deepEqual(w.recording.windows.map(x=>x.expected),[10,10,3]);
assert.deepEqual(w.recording.windows.map(x=>x.valid),[1,0,1]);
assert.equal(w.recording.windows[1].meanLqi,null);
assert.equal(w.recording.summary.valid,2);
assert.equal(w.recording.summary.expected,23);
assert.equal(w.recording.summary.coverage,2/23);
assert.equal(w.recording.summary.meanLqi,(good.lqi+uneven.lqi)/2);
assert.ok(!JSON.stringify(w.recording).includes('pixels'));
const n=w.recording.windows.length;w.finish(30000);w.observe(30000,good);assert.equal(w.recording.windows.length,n);
// Canvas mock: one readback of tiny atlas, no new frame for duplicate media time,
// no readback for pose/invalid geometry, clear the scratch pixels after use.
let reads=0,clears=0,draws=0;
const ctx={drawImage(){draws++},getImageData(){reads++;const data=new Uint8ClampedArray(64*40*4);for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=100;data[i+3]=255;}return {data}},clearRect(){clears++}};
globalThis.document={createElement(){return {getContext(){return ctx}}}};
const face=Array.from({length:478},()=>({x:.5,y:.5}));
for(const [i,x,y] of [[362,.60,.45],[263,.68,.45],[280,.64,.57],[133,.40,.45],[33,.32,.45],[50,.36,.57]])face[i]={x,y};
const sampler=new LightingSampler(),v={readyState:2,videoWidth:640,videoHeight:480,currentTime:1};
let patches;
const reading=sampler.sample(v,face,0,0,0,p=>{patches=p});
assert.ok(reading);assert.equal(patches.length,4);
assert.equal(patches[0].median,100);
assert.deepEqual(reading,scoreLighting(...patches));
assert.equal(reads,1);assert.equal(draws,4);assert.equal(clears,1);
assert.equal(sampler.sample(v,face,0,0,0),null);
v.currentTime=2;assert.equal(sampler.sample(v,face,45,0,0),null);
assert.equal(reads,1);
console.log('Lighting statistics, score, coverage, missing observations, recording windows and local sampler passed.');

// Reproduce the document-loader contract: MediaPipe inserts a classic script,
// not an ES module. The selected installed loader must define ModuleFactory.
const fileset=await resolveLightingTesterFileset('https://example.test/OpenEyeTrack/dev/lighting-tester.html?v=fixed');
assert.match(fileset.wasmLoaderPath,/^https:\/\/example\.test\/OpenEyeTrack\/dev\/mediapipe\/wasm\/vision_wasm(?:_nosimd)?_internal\.js$/);
const require=createRequire(import.meta.url);
const wasmDir=join(dirname(require.resolve('@mediapipe/tasks-vision')),'wasm');
const browserGlobal=createContext({});
runInContext(readFileSync(join(wasmDir,basename(fileset.wasmLoaderPath)),'utf8'),browserGlobal);
assert.equal(typeof browserGlobal.ModuleFactory,'function');
assert.ok(existsSync(join(wasmDir,basename(fileset.wasmBinaryPath))));
console.log('Standalone lighting tester classic-script loader exposes ModuleFactory.');
