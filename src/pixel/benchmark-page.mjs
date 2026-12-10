import {runSuite,geometry} from './benchmark-core.mjs';
const $=id=>document.getElementById(id),video=$('video'),preview=$('preview');
let frame=null,source=null,stream=null,corners=[],active=null,lastResult=null;
const labels=['Left inner (near nose)','Left outer','Right inner (near nose)','Right outer'];
const status=s=>$('status').textContent=s;
const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
function stopCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;video.hidden=true;$('capture').disabled=true;}
function disposeFrame(){frame?.close();frame=null;corners=[];source=null;}
function redraw(){
 if(!frame)return;
 preview.hidden=false;preview.width=frame.displayWidth;preview.height=frame.displayHeight;
 const c=preview.getContext('2d');c.drawImage(frame,0,0);
 corners.forEach((p,i)=>{c.fillStyle='#14d89a';c.strokeStyle='#101827';c.lineWidth=2;c.beginPath();c.arc(p.x*preview.width,p.y*preview.height,7,0,2*Math.PI);c.fill();c.stroke();c.font='bold 18px system-ui';c.fillText(String(i+1),p.x*preview.width+9,p.y*preview.height-8);});
 $('sourceInfo').textContent=source.kind+' · '+frame.displayWidth+' × '+frame.displayHeight+' · '+(frame.format??'format not exposed');
 $('cornerInfo').textContent=corners.length===4?'Four eye corners set. Ready to benchmark.':'Next corner: '+labels[corners.length];
 controls();
}
function controls(){
 const running=!!active;
 for(const id of ['synthetic','permission','camera','open','iterations','warmup','contexts'])$(id).disabled=running;
 $('capture').disabled=running||!stream;$('reset').disabled=running||!frame;$('start').disabled=running||!frame||corners.length!==4;$('predict').disabled=running||!frame||corners.length!==4;$('predictionReps').disabled=running;$('stop').disabled=!running;$('save').disabled=running||!lastResult;
}
function useFrame(next,info,points=[]){disposeFrame();frame=next;source=info;corners=points;lastResult=null;$('results').replaceChildren();redraw();}
function synthetic(){
 stopCamera();
 const c=canvas(1280,720),ctx=c.getContext('2d'),im=ctx.createImageData(c.width,c.height);
 let seed=123456789;
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed>>>24)/255;const k=(y*c.width+x)*4;im.data[k]=Math.round(110+55*Math.sin(x/29)+24*noise);im.data[k+1]=Math.round(115+53*Math.cos(y/23)+35*noise);im.data[k+2]=Math.round(110+45*Math.sin((x+y)/17)+40*noise);im.data[k+3]=255;}
 ctx.putImageData(im,0,0);
 for(const [x,y] of [[790,315],[490,340]]){ctx.fillStyle='#e4d9ce';ctx.beginPath();ctx.ellipse(x,y,66,24,.12,0,2*Math.PI);ctx.fill();ctx.fillStyle='#504744';ctx.beginPath();ctx.arc(x+8,y,19,0,2*Math.PI);ctx.fill();ctx.fillStyle='#151b20';ctx.beginPath();ctx.arc(x+8,y,8,0,2*Math.PI);ctx.fill();}
 useFrame(new VideoFrame(c,{timestamp:0}),{kind:'Deterministic synthetic fixture',seed:123456789},[{x:725/1280,y:307/720},{x:855/1280,y:323/720},{x:555/1280,y:348/720},{x:425/1280,y:332/720}]);
}
async function listCameras(){const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'),s=$('camera'),old=s.value;s.replaceChildren(new Option('Browser default',''));devices.forEach((d,i)=>s.add(new Option(d.label||'Camera '+(i+1),d.deviceId)));if([...s.options].some(o=>o.value===old))s.value=old;}
$('permission').onclick=async()=>{let temp;try{temp=await navigator.mediaDevices.getUserMedia({video:true,audio:false});await listCameras();status('Select your camera.');}catch(e){status(String(e));}finally{temp?.getTracks().forEach(t=>t.stop());}};
$('open').onclick=async()=>{try{stopCamera();stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60},...($('camera').value?{deviceId:{exact:$('camera').value}}:{})}});video.srcObject=stream;video.hidden=false;await video.play();status('Position your face, then freeze one frame.');controls();}catch(e){stopCamera();status(String(e));}};
$('capture').onclick=async()=>{
 if(!stream)return;
 $('capture').disabled=true;let clone=null,reader=null,timer=null,next=null;
 try{
  const track=stream.getVideoTracks()[0],{deviceId,groupId,...settings}=track.getSettings();let route='video-element snapshot';
  // Prefer a native camera-backed frame when Window exposes the processor.
  if(typeof globalThis.MediaStreamTrackProcessor==='function'){
   clone=track.clone();reader=new globalThis.MediaStreamTrackProcessor({track:clone,maxBufferSize:1}).readable.getReader();
   const result=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Camera frame capture timed out')),5000);})]);
   if(result.done||!result.value)throw Error('Camera stream ended before capture');
   next=result.value;route='native MediaStreamTrackProcessor frame';
  }else next=new VideoFrame(video,{timestamp:Math.round(performance.now()*1000)});
  useFrame(next,{kind:'Frozen webcam image',route,settings},[]);next=null;status('Click the four eye corners in the frozen image.');
 }catch(e){next?.close();status(String(e));}
 finally{clearTimeout(timer);try{await reader?.cancel();}catch{}try{reader?.releaseLock();}catch{}clone?.stop();stopCamera();controls();}
};
$('synthetic').onclick=()=>{try{synthetic();status('Synthetic source ready.');}catch(e){status(String(e));}};
$('reset').onclick=()=>{corners=[];redraw();};
preview.onclick=e=>{if(active||!frame||corners.length>=4)return;const r=preview.getBoundingClientRect();corners.push({x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))});redraw();};
function workerSuite(run,reference,config,pairs){
 return new Promise((resolve,reject)=>{
  const w=run.worker=new Worker(new URL('./pixel-benchmark.worker.mjs',import.meta.url),{type:'module'});
  let timeout;const end=(error,result)=>{clearTimeout(timeout);w.terminate();run.worker=null;run.rejectWorker=null;error?reject(error):resolve(result);};
  run.rejectWorker=()=>end(Error('Benchmark cancelled or tab hidden'));
  w.onmessage=({data:m})=>{if(m.type==='progress')status('Worker OffscreenCanvas: '+Math.max(0,m.round)+' / '+m.total+' rounds');else if(m.type==='result')end(null,m.result);else if(m.type==='error')end(Error(m.message));};
  w.onerror=e=>end(Error(e.message||'Pixel worker error'));
  timeout=setTimeout(()=>end(Error('Worker benchmark timed out')),180000);
  const copy=frame.clone();try{w.postMessage({type:'run',frame:copy,corners:pairs,iterations:config.iterations,warmup:config.warmup,reference},[copy]);}catch(e){copy.close();end(e);}
 });
}
function render(result){
 const rows=$('results');rows.replaceChildren();const fmt=v=>Number.isFinite(v)?v.toFixed(3):'—';
 for(const suite of result.contexts){
  if(suite.error){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=11;td.className='error';td.textContent=suite.context+': '+suite.error;tr.append(td);rows.append(tr);continue;}
  for(const m of suite.methods){
   const tr=document.createElement('tr');const values=[suite.context,m.label,m.samples.length,fmt(m.summary.totalMs?.mean),fmt(m.summary.totalMs?.p95),fmt(m.summary.copyMs?.mean),fmt(m.summary.drawMs?.mean),fmt(m.summary.readMs?.mean),fmt(m.summary.affineMs?.mean),m.equivalence?(100*m.equivalence.minExactFraction).toFixed(2):'—',fmt(m.equivalence?.maxAbs)];
   values.forEach((v,i)=>{const td=document.createElement('td');td.textContent=i===1&&m.error?v+' ('+m.error+')':v;if(i===9)td.className=m.equivalence?.minExactFraction===1?'good':'warn';tr.append(td);});rows.append(tr);
  }
 }
}
function renderPrediction(result){
 const rows=$('predictionResults');rows.replaceChildren();const fmt=v=>Number.isFinite(v)?v.toFixed(5):'—';
 for(const m of result.methods){
  const s=m.summary,tr=document.createElement('tr');
  const vals=[m.label+(m.error?' ('+m.error+')':''),m.samples.length,fmt(s.tensorMAE?.mean),fmt(s.heatmapMAE?.mean),fmt(s.leftCropPx?.mean),fmt(s.rightCropPx?.mean),fmt(s.leftSourcePx?.mean),fmt(s.rightSourcePx?.mean),fmt(s.maxIrisPointCropPx?.max),fmt(s.leftConfidenceDelta?.mean),fmt(s.rightConfidenceDelta?.mean)];
  for(const v of vals){const td=document.createElement('td');td.textContent=v;tr.append(td);}rows.append(tr);
 }
}
$('predict').onclick=async()=>{
 if(active||!frame||corners.length!==4)return;
 const run=active={cancelled:false,worker:null,rejectWorker:null};lastResult=null;controls();$('predictionResults').replaceChildren();$('results').replaceChildren();
 const hidden=()=>{if(document.hidden)run.cancelled=true;};document.addEventListener('visibilitychange',hidden);
 try{
  if(document.hidden)throw Error('Keep benchmark tab visible');
  const {runPredictionSuite}=await import('./prediction-benchmark.mjs');
  const prediction=await runPredictionSuite({frame,corners:[corners.slice(0,2),corners.slice(2,4)],makeCanvas:canvas,iterations:+$('predictionReps').value,shouldStop:()=>run.cancelled,progress:status});
  if(run.cancelled)throw Error('Benchmark cancelled or tab hidden');
  lastResult={schemaVersion:1,benchmarkVersion:'elg-prediction-1',source:{...source,width:frame.displayWidth,height:frame.displayHeight,format:frame.format},environment:{userAgent:navigator.userAgent,crossOriginIsolated:globalThis.crossOriginIsolated,hardwareConcurrency:navigator.hardwareConcurrency},prediction};
  renderPrediction(prediction);status('Prediction comparison complete. Export JSON, then repeat with a new frozen frame and gaze position.');
 }catch(e){status(String(e));}
 finally{document.removeEventListener('visibilitychange',hidden);active=null;controls();}
};
$('start').onclick=async()=>{
 if(active||!frame||corners.length!==4)return;
 const run=active={cancelled:false,worker:null,rejectWorker:null};lastResult=null;controls();$('results').replaceChildren();
 const config={iterations:+$('iterations').value,warmup:+$('warmup').value,contexts:$('contexts').value};
 const pairs=[corners.slice(0,2),corners.slice(2,4)];
 const results=[];let reference=null;
 const cancel=()=>{run.cancelled=true;run.rejectWorker?.();};
 const hidden=()=>{if(document.hidden)cancel();};document.addEventListener('visibilitychange',hidden);
 try{
  if(document.hidden)throw Error('Keep benchmark tab visible');
  geometry(pairs,frame.displayWidth,frame.displayHeight);
  const local=async(name,makeCanvas)=>{status(name+' warming up…');const out=await runSuite({frame,corners:pairs,makeCanvas,iterations:config.iterations,warmup:config.warmup,reference,shouldStop:()=>run.cancelled,progress:(round,total)=>status(name+': '+Math.max(0,round)+' / '+total+' rounds')});if(!reference)reference=out.reference;delete out.reference;results.push({context:name,...out});};
  await local('Main HTMLCanvas',canvas);
  if(config.contexts==='all'&&!run.cancelled){try{if(typeof OffscreenCanvas==='undefined')throw Error('OffscreenCanvas unavailable');await local('Main OffscreenCanvas',(w,h)=>new OffscreenCanvas(w,h));}catch(e){if(run.cancelled)throw e;results.push({context:'Main OffscreenCanvas',error:String(e)});}}
  if(config.contexts!=='html'&&!run.cancelled){try{const out=await workerSuite(run,reference,config,pairs);results.push({context:'Worker OffscreenCanvas',...out});}catch(e){if(run.cancelled)throw e;results.push({context:'Worker OffscreenCanvas',error:String(e)});}}
  if(run.cancelled)throw Error('Benchmark cancelled or tab hidden');
  lastResult={schemaVersion:1,benchmarkVersion:'pixel-2',config,source:{...source,width:frame.displayWidth,height:frame.displayHeight,format:frame.format},environment:{userAgent:navigator.userAgent,crossOriginIsolated:globalThis.crossOriginIsolated,hardwareConcurrency:navigator.hardwareConcurrency},contexts:results};
  // Geometry and image/tensor values are intentionally not exported.
  render(lastResult);status('Complete. Export the JSON; repeat with a real frozen webcam frame.');
 }catch(e){status(String(e));}
 finally{document.removeEventListener('visibilitychange',hidden);run.worker?.terminate();active=null;controls();}
};
$('stop').onclick=()=>{if(active){active.cancelled=true;active.rejectWorker?.();status('Cancelling…');}};
$('save').onclick=()=>{if(!lastResult)return;const url=URL.createObjectURL(new Blob([JSON.stringify(lastResult,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=(lastResult.benchmarkVersion==='elg-prediction-1'?'oet-elg-prediction-':'oet-pixel-benchmark-')+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
window.addEventListener('pagehide',()=>{active?.worker?.terminate();stopCamera();disposeFrame();});
try{if(typeof VideoFrame==='undefined')throw Error('VideoFrame unavailable in this browser');synthetic();status('Synthetic source ready.');}catch(e){status(String(e));controls();}
