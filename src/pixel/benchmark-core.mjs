// Match the current ELG crop geometry and per-eye normalisation.
export const W=60,H=36,N=W*H;
export const METHODS=[
 {id:'dual',label:'Baseline: full copy + two readbacks'},
 {id:'paired',label:'Full copy + combined readback'},
 {id:'dual-cpu',label:'CPU-hinted full copy + two readbacks'},
 {id:'paired-cpu',label:'CPU-hinted full copy + combined readback'},
 {id:'direct-dual',label:'Direct VideoFrame crop + two readbacks'},
 {id:'direct-paired',label:'Direct VideoFrame crop + combined readback'},
 {id:'copyto-canvas',label:'copyTo RGBA + canvas crop/readback'},
 {id:'copyto-affine',label:'copyTo RGBA + CPU bilinear affine'},
 {id:'copyto-roi-affine',label:'copyTo RGBA binocular ROI + affine'},
 {id:'copyto-native-affine',label:'copyTo native YUV full frame + luminance affine'},
 {id:'copyto-native-roi-affine',label:'copyTo native YUV binocular ROI + luminance affine'}
];
export function geometry(corners,width,height){
 if(!Array.isArray(corners)||corners.length!==2)throw Error('Two eye corner pairs required');
 return corners.map(([a,b])=>{
  const ax=a.x*width,ay=a.y*height,bx=b.x*width,by=b.y*height,d=Math.hypot(ax-bx,ay-by);
  if(!Number.isFinite(d)||d<12)throw Error('Eye corners must be at least 12 source pixels apart');
  return {cx:(ax+bx)/2,cy:(ay+by)/2,angle:Math.atan2(by-ay,bx-ax),cw:d*1.8,ch:d*1.8*H/W};
 });
}
export function normalizeRGBA(rgba,stride,start,out,offset,gray=new Uint8Array(N),hist=new Uint32Array(256),cdf=new Uint32Array(256)){
 hist.fill(0);
 for(let y=0,i=0;y<H;y++)for(let x=0;x<W;x++,i++){
  const k=start+y*stride+x*4,g=Math.round(.299*rgba[k]+.587*rgba[k+1]+.114*rgba[k+2]);gray[i]=g;hist[g]++;
 }
 let total=0,cdfMin=0;
 for(let i=0;i<256;i++){total+=hist[i];cdf[i]=total;if(!cdfMin&&hist[i])cdfMin=total;}
 const den=Math.max(1,total-cdfMin);
 for(let i=0;i<N;i++)out[offset+i]=Math.round((cdf[gray[i]]-cdfMin)*255/den)/127.5-1;
}
export function affineCrop(rgba,width,height,stride,offset,g,out){
 const c=Math.cos(g.angle),s=Math.sin(g.angle);
 const sample=(x,y,k)=>x>=0&&x<width&&y>=0&&y<height?rgba[offset+y*stride+x*4+k]:0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const u=(x+.5-W/2)*g.cw/W,v=(y+.5-H/2)*g.ch/H;
  const sx=g.cx+c*u-s*v-.5,sy=g.cy+s*u+c*v-.5,ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy,i=(y*W+x)*4;
  for(let k=0;k<3;k++)out[i+k]=Math.round((1-fy)*((1-fx)*sample(ix,iy,k)+fx*sample(ix+1,iy,k))+fy*((1-fx)*sample(ix,iy+1,k)+fx*sample(ix+1,iy+1,k)));
  out[i+3]=255;
 }
}
// Bounding rectangle includes both rotated crop footprints and a bilinear halo.
// Align to 2 pixels for 4:2:0 chroma. Coordinates are relative to visibleRect.
export function binocularROI(geoms,width,height,originX=0,originY=0){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const g of geoms){const c=Math.cos(g.angle),s=Math.sin(g.angle),rx=Math.abs(c)*g.cw/2+Math.abs(s)*g.ch/2,ry=Math.abs(s)*g.cw/2+Math.abs(c)*g.ch/2;minX=Math.min(minX,g.cx-rx);maxX=Math.max(maxX,g.cx+rx);minY=Math.min(minY,g.cy-ry);maxY=Math.max(maxY,g.cy+ry);}
 const x=Math.max(0,2*Math.floor((originX+minX-2)/2)-originX),y=Math.max(0,2*Math.floor((originY+minY-2)/2)-originY);
 const right=Math.min(width,2*Math.ceil((originX+maxX+2)/2)-originX),bottom=Math.min(height,2*Math.ceil((originY+maxY+2)/2)-originY);
 if(right<=x||bottom<=y)throw Error('Eye ROI outside visible frame');
 return {x,y,width:right-x,height:bottom-y};
}
export function affineLuma(bytes,width,height,stride,offset,g,out){
 const c=Math.cos(g.angle),s=Math.sin(g.angle);
 const sample=(x,y)=>x>=0&&x<width&&y>=0&&y<height?bytes[offset+y*stride+x]:0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const u=(x+.5-W/2)*g.cw/W,v=(y+.5-H/2)*g.ch/H,sx=g.cx+c*u-s*v-.5,sy=g.cy+s*u+c*v-.5,ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy,i=(y*W+x)*4;
  const value=Math.round((1-fy)*((1-fx)*sample(ix,iy)+fx*sample(ix+1,iy))+fy*((1-fx)*sample(ix,iy+1)+fx*sample(ix+1,iy+1)));
  out[i]=out[i+1]=out[i+2]=value;out[i+3]=255;
 }
}
export function compare(a,b){
 if(a.length!==b.length)throw Error('Tensor length mismatch');
 let sum=0,sq=0,max=0,exact=0,within=0;
 for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;sq+=d*d;max=Math.max(max,d);exact+=Number(d===0);within+=Number(d<=2/255+1e-7);}
 return {n:a.length,mae:sum/a.length,rmse:Math.sqrt(sq/a.length),maxAbs:max,exactFraction:exact/a.length,withinOneLevel:within/a.length};
}
export function summary(values){
 const v=values.filter(Number.isFinite).slice().sort((a,b)=>a-b);if(!v.length)return null;
 const q=p=>v[Math.floor((v.length-1)*p)];
 return {n:v.length,mean:v.reduce((a,b)=>a+b,0)/v.length,p50:q(.5),p95:q(.95),max:v.at(-1)};
}
const tick=()=>performance.now();
function context(canvas,hint){const ctx=canvas.getContext('2d',hint?{willReadFrequently:true}:undefined);if(!ctx)throw Error('2D canvas unavailable');return ctx;}
function drawEye(ctx,source,g,offset){
 ctx.save();ctx.beginPath();ctx.rect(offset,0,W,H);ctx.clip();ctx.clearRect(offset,0,W,H);ctx.translate(offset+W/2,H/2);ctx.scale(W/g.cw,H/g.ch);ctx.rotate(-g.angle);ctx.translate(-g.cx,-g.cy);ctx.drawImage(source,0,0);ctx.restore();
}
export function makeMethod(method,makeCanvas,width,height){
 const paired=method.includes('paired'),direct=method.startsWith('direct'),cpu=method.endsWith('-cpu'),copy=method.startsWith('copyto'),affine=method.endsWith('-affine'),roi=method.includes('-roi-'),native=method.includes('-native-');
 const full=!direct&&!affine?makeCanvas(width,height):null,fullCtx=full?context(full,cpu||copy):null;
 const eye=affine?null:makeCanvas(paired?2*W:W,H),eyeCtx=eye?context(eye,true):null;
 const tensor=new Float32Array(2*N),gray=new Uint8Array(N),hist=new Uint32Array(256),cdf=new Uint32Array(256),cropped=new Uint8ClampedArray(N*4);
 let bytes=null,rgbaImage=null,layout=null;
 const info={fullCanvasHint:cpu||copy,eyeCanvasHint:true,fullAttributes:fullCtx?.getContextAttributes?.()??null,eyeAttributes:eyeCtx?.getContextAttributes?.()??null};
 async function run(frame,geoms,reverse=false){
  const t=tick();let copyMs=0,drawMs=0,readMs=0,normalizeMs=0,affineMs=0;
  let source=frame,region={x:0,y:0,width,height};
  if(copy){
   if(typeof frame.copyTo!=='function')throw Error('VideoFrame.copyTo unavailable');
   const rect=frame.visibleRect;
   if(!rect||rect.width!==width||rect.height!==height||frame.rotation||frame.flip)throw Error('copyTo comparison requires unrotated, unscaled visible frame');
   if(native&&!['NV12','I420','I420A','I422','I444'].includes(frame.format))throw Error('Native 8-bit YUV luminance method requires supported YUV format; got '+frame.format);
   if(roi)region=binocularROI(geoms,width,height,rect.x,rect.y);
   const opts={...(native?{}:{format:'RGBA'}),rect:{x:rect.x+region.x,y:rect.y+region.y,width:region.width,height:region.height}};
   info.sourceFormat=frame.format;info.copyRegion={width:region.width,height:region.height};info.copyFormat=native?frame.format:'RGBA';
   let q=tick();
   const size=frame.allocationSize(opts);if(!bytes||bytes.length!==size)bytes=new Uint8Array(size);info.copyBytes=size;
   layout=(await frame.copyTo(bytes,opts))[0];
   copyMs=tick()-q;
   if(!affine){
    q=tick();
    if(!rgbaImage)rgbaImage=fullCtx.createImageData(width,height);
    for(let y=0;y<height;y++)rgbaImage.data.set(bytes.subarray(layout.offset+y*layout.stride,layout.offset+y*layout.stride+width*4),y*width*4);
    fullCtx.putImageData(rgbaImage,0,0);source=full;drawMs+=tick()-q;
   }
  }else if(fullCtx){const q=tick();fullCtx.drawImage(frame,0,0,width,height);copyMs=tick()-q;source=full;}
  const order=reverse?[1,0]:[0,1];
  if(affine){
   for(const i of order){let q=tick();(native?affineLuma:affineCrop)(bytes,region.width,region.height,layout.stride,layout.offset,{...geoms[i],cx:geoms[i].cx-region.x,cy:geoms[i].cy-region.y},cropped);affineMs+=tick()-q;q=tick();normalizeRGBA(cropped,W*4,0,tensor,i*N,gray,hist,cdf);normalizeMs+=tick()-q;}
  }else if(paired){
   let q=tick();for(const i of order)drawEye(eyeCtx,source,geoms[i],i*W);drawMs+=tick()-q;
   q=tick();const pixels=eyeCtx.getImageData(0,0,2*W,H).data;readMs+=tick()-q;
   q=tick();for(const i of order)normalizeRGBA(pixels,2*W*4,i*W*4,tensor,i*N,gray,hist,cdf);normalizeMs+=tick()-q;
  }else{
   for(const i of order){let q=tick();drawEye(eyeCtx,source,geoms[i],0);drawMs+=tick()-q;q=tick();const pixels=eyeCtx.getImageData(0,0,W,H).data;readMs+=tick()-q;q=tick();normalizeRGBA(pixels,W*4,0,tensor,i*N,gray,hist,cdf);normalizeMs+=tick()-q;}
  }
  return {tensor, timing:{totalMs:tick()-t,copyMs,drawMs,readMs,normalizeMs,affineMs}};
 }
 return {run,info};
}
export async function runSuite({frame,corners,makeCanvas,iterations=100,warmup=10,reference=null,progress=()=>{},shouldStop=()=>false}){
 const width=frame.displayWidth,height=frame.displayHeight,geoms=geometry(corners,width,height);
 const items=METHODS.map(m=>({...m,engine:makeMethod(m.id,makeCanvas,width,height),samples:[],differences:[],error:null}));
 const baseline=items[0];
 const first=await baseline.engine.run(frame,geoms);
 const localReference=new Float32Array(first.tensor);
 const target=reference??localReference;
 // Interleave methods with deterministic rotating order to reduce drift confounds.
 for(let round=-warmup;round<iterations;round++){
  if(shouldStop())throw Error('Benchmark cancelled or tab hidden');
  const shift=((round%items.length)+items.length)%items.length;
  for(let k=0;k<items.length;k++){
   const m=items[(k+shift)%items.length];if(m.error)continue;
   try{
    const {tensor,timing}=await m.engine.run(frame,geoms,round%2!==0);
    if(round>=0){m.samples.push(timing);m.differences.push(compare(tensor,target));}
   }catch(error){m.error=String(error);}
  }
  if(round%5===0){progress(round,iterations);await new Promise(r=>setTimeout(r,0));}
 }
 return {width,height,reference:localReference,referenceVsMain:compare(localReference,target),methods:items.map(({id,label,engine,samples,differences,error})=>({
  id,label,error,attributes:engine.info,samples,differences,summary:Object.fromEntries(['totalMs','copyMs','drawMs','readMs','normalizeMs','affineMs'].map(k=>[k,summary(samples.map(s=>s[k]))])),
  equivalence:differences.length?{maxAbs:Math.max(...differences.map(d=>d.maxAbs)),meanMAE:differences.reduce((n,d)=>n+d.mae,0)/differences.length,minExactFraction:Math.min(...differences.map(d=>d.exactFraction)),minWithinOneLevel:Math.min(...differences.map(d=>d.withinOneLevel))}:null
 }))};
}
