import assert from 'node:assert/strict';
import {W,H,N,METHODS,geometry,normalizeRGBA,affineCrop,compare,summary} from '../src/pixel/benchmark-core.mjs';
assert.equal(METHODS.length,8);
const g=geometry([[{x:.2,y:.3},{x:.4,y:.3}],[{x:.8,y:.3},{x:.6,y:.3}]],100,100);
assert.equal(g[0].cx,30);assert.equal(g[0].cw,36);assert.equal(g[0].angle,0);assert.equal(g[1].angle,Math.PI);
assert.throws(()=>geometry([[{x:0,y:0},{x:.01,y:0}],[{x:.1,y:.1},{x:.3,y:.1}]],100,100),/12/);
const rgba=new Uint8ClampedArray(N*4),paired=new Uint8ClampedArray(N*8);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,v=(x*17+y*7)%256;rgba.set([v,255-v,v,255],i);paired.set(rgba.subarray(i,i+4),(y*2*W+x+W)*4);}
const a=new Float32Array(2*N),b=new Float32Array(2*N);
normalizeRGBA(rgba,W*4,0,a,N);normalizeRGBA(paired,2*W*4,W*4,b,N);
assert.deepEqual(a,b);assert.equal(compare(a,b).exactFraction,1);
const crop=new Uint8ClampedArray(N*4);affineCrop(rgba,W,H,W*4,0,{cx:W/2,cy:H/2,angle:0,cw:W,ch:H},crop);assert.deepEqual(crop,rgba);
assert.equal(compare([0,1],[0,0]).mae,.5);assert.equal(summary([3,1,2]).p50,2);
console.log('Pixel benchmark geometry, tensor normalisation, paired stride, affine identity and summary tests passed.');
