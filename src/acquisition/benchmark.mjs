import {summarizeIntervals} from './LatestFrameBuffer.mjs';
const $=id=>document.getElementById(id),video=$('preview');
let active=null,lastResult=null;
const epoch=()=>performance.timeOrigin+performance.now();
function status(message){$('status').textContent=message;}
function controls(running){for(const id of ['backend','camera','hz','duration','consumer','capacity','service','busy','permission','start'])$(id).disabled=running;$('stop').disabled=!running;$('save').disabled=running||!lastResult;}
async function listCameras(){
  const cameras=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'),select=$('camera'),old=select.value;
  select.replaceChildren(new Option('Browser default',''));
  cameras.forEach((d,i)=>select.add(new Option(d.label||'Camera '+(i+1),d.deviceId)));
  if([...select.options].some(o=>o.value===old))select.value=old;
}
$('permission').onclick=async()=>{let stream;try{stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});await listCameras();status('Camera list available. Select your camera and start.');}catch(e){status(String(e));}finally{stream?.getTracks().forEach(t=>t.stop());}};
function settings(){return {backend:$('backend').value,deviceId:$('camera').value,hz:+$('hz').value,duration:+$('duration').value,consumer:$('consumer').value,capacity:+$('capacity').value,serviceMs:+$('service').value,busyMs:+$('busy').value};}
function makeRun(config){return {config,stream:null,worker:null,clone:null,rvfc:null,loadTimer:null,deadline:null,startEpochMs:null,stopEpochMs:null,records:[],received:[],presentation:[],queue:[],overflow:0,cancelled:0,maxWaiting:0,consumed:0,busy:false,finished:false,stopping:false,workerStats:null,route:null,error:null,hidden:false,consumerTimer:null};}
function readRate(records,key){if(records.length<2)return null;const span=records.at(-1)[key]-records[0][key];return span>0?(records.length-1)*1000/span:null;}
function metric(label,value){const box=document.createElement('div');box.className='metric';const strong=document.createElement('strong');strong.textContent=value==null?'—':value;box.append(strong,document.createTextNode(label));return box;}
function report(r){
  const source=r.records.map(x=>x.sourceTimestampUs/1000),intervals=source.slice(1).map((v,i)=>v-source[i]);
  const arrivals=r.records.map(x=>x.readEpochMs),arrivalIntervals=arrivals.slice(1).map((v,i)=>v-arrivals[i]);
  const summary={route:r.route,elapsedMs:r.stopEpochMs-r.startEpochMs,readFrames:r.records.length,readHz:readRate(r.records,'readEpochMs'),sourceHz:readRate(r.records.map(x=>({ms:x.sourceTimestampUs/1000})),'ms'),videoCallbacks:r.presentation.length,videoCallbackHz:readRate(r.presentation,'callbackEpochMs'),presentedGaps:r.presentation.reduce((n,x)=>n+x.gap,0),estimatedPresentedFrames:r.presentation.length+r.presentation.reduce((n,x)=>n+x.gap,0),sourceIntervalsMs:summarizeIntervals(intervals),workerOrCallbackArrivalIntervalsMs:summarizeIntervals(arrivalIntervals),consumed:r.consumed,overflow:r.workerStats?.overflow??r.overflow,cancelled:r.workerStats?.cancelled??r.cancelled,maxWaiting:r.workerStats?.maxWaiting??r.maxWaiting,workerReadToReceiveMs:summarizeIntervals(r.received.map(x=>x.receiveEpochMs-x.readEpochMs)),workerQueueToSendMs:summarizeIntervals(r.received.map(x=>x.workerSendEpochMs-x.readEpochMs)),workerSendToReceiveMs:summarizeIntervals(r.received.map(x=>x.receiveEpochMs-x.workerSendEpochMs)),workerStats:r.workerStats,hidden:r.hidden,error:r.error};
  const fmt=v=>Number.isFinite(v)?v.toFixed(2):null;
  $('metrics').replaceChildren(metric('Acquisition frames/s',fmt(summary.readHz)),metric('Video callbacks/s',fmt(summary.videoCallbackHz)),metric('Queue overflow',summary.overflow),metric('Consumed frames',summary.consumed));
  const config={...r.config};delete config.deviceId;
  lastResult={schemaVersion:1,config,camera:r.cameraSettings,summary,acquisition:r.records,presentation:r.presentation,consumer:r.received};
  $('detail').textContent=JSON.stringify(summary,null,2);
}
function finish(r){
  if(r.finished)return;r.finished=true;
  clearTimeout(r.deadline);clearTimeout(r.finishTimeout);clearTimeout(r.consumerTimer);clearInterval(r.loadTimer);
  if(r.rvfc!==null)video.cancelVideoFrameCallback(r.rvfc);
  r.worker?.terminate();r.clone?.stop();r.stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;
  document.removeEventListener('visibilitychange',r.visibility);
  r.cancelled+=r.queue.length;r.queue=[];
  r.stopEpochMs??=epoch();
  if(r.startEpochMs!==null)report(r);
  active=null;controls(false);status(r.error?'Run ended: '+r.error:'Benchmark complete. Export the JSON before starting another run.');
}
function stop(r,error=null){
  if(r.stopping||r.finished)return;r.stopping=true;r.error=error;r.stopEpochMs=epoch();
  clearInterval(r.loadTimer);clearTimeout(r.deadline);clearTimeout(r.consumerTimer);
  if(r.rvfc!==null){video.cancelVideoFrameCallback(r.rvfc);r.rvfc=null;}
  if(r.worker&&r.route){r.worker.postMessage({type:'stop'});r.finishTimeout=setTimeout(()=>{r.error??='Worker stop timed out; results incomplete';finish(r);},5000);}
  else finish(r);
}
function consumeCallback(r){
  if(r.stopping||r.busy||!r.queue.length)return;
  const item=r.queue.shift();r.busy=true;r.consumed++;r.received.push({...item,receiveEpochMs:epoch()});
  r.consumerTimer=setTimeout(()=>{r.busy=false;consumeCallback(r);},r.config.serviceMs);
}
function startPresentation(r){
  let previous=null;
  const onFrame=(now,m)=>{
    if(r.stopping)return;
    const callbackEpochMs=epoch(),gap=previous===null?0:Math.max(0,m.presentedFrames-previous-1);previous=m.presentedFrames;
    const item={id:r.presentation.length+1,callbackEpochMs,sourceTimestampUs:m.mediaTime*1e6,readEpochMs:callbackEpochMs,gap,presentedFrames:m.presentedFrames,callbackStampEpochMs:performance.timeOrigin+now};
    r.presentation.push(item);
    if(r.config.backend==='callback'){
      r.records.push({id:item.id,sourceTimestampUs:item.sourceTimestampUs,readEpochMs:item.readEpochMs});
      if(r.config.consumer==='pull'){
        if(r.queue.length===r.config.capacity){r.queue.shift();r.overflow++;}
        r.queue.push(item);r.maxWaiting=Math.max(r.maxWaiting,r.queue.length);consumeCallback(r);
      }
    }
    r.rvfc=video.requestVideoFrameCallback(onFrame);
  };
  r.rvfc=video.requestVideoFrameCallback(onFrame);
}
function begin(r){
  if(r.stopping)return;r.startEpochMs=epoch();startPresentation(r);
  if(r.config.busyMs)r.loadTimer=setInterval(()=>{const end=performance.now()+r.config.busyMs;while(performance.now()<end){}},25);
  r.deadline=setTimeout(()=>stop(r),r.config.duration*1000);
  status('Running '+r.route+' for '+r.config.duration+' seconds. Keep this tab visible.');
  if(r.worker&&r.config.consumer==='pull')r.worker.postMessage({type:'pull'});
}
async function startWorker(r,track){
  const worker=r.worker=new Worker(new URL('./stream-acquisition.worker.mjs',import.meta.url),{type:'module'});
  worker.onmessage=({data:m})=>{
    if(m.type==='ready'){clearTimeout(r.startTimeout);begin(r);}
    else if(m.type==='frame'){
      const receiveEpochMs=epoch();m.frame.close();
      if(r.finished)return;
      r.consumed++;r.received.push({id:m.id,sourceTimestampUs:m.sourceTimestampUs,readEpochMs:m.readEpochMs,workerSendEpochMs:m.workerSendEpochMs,receiveEpochMs});
      if(!r.stopping)r.consumerTimer=setTimeout(()=>{if(!r.stopping)worker.postMessage({type:'pull'});},r.config.serviceMs);
    }else if(m.type==='finished'){r.workerStats=m.stats;r.records=m.records;finish(r);}
    else if(m.type==='error')stop(r,m.message);
  };
  worker.onerror=e=>{r.error=e.message||'Worker error';finish(r);};
  r.clone=track.clone();
  // Chromium exposes the processor on Window; transfer the readable stream rather
  // than reading it on the main JS thread. Standards-style browsers transfer a track.
  if(typeof globalThis.MediaStreamTrackProcessor==='function'){
    r.route='window-processor / transferred readable / worker reader';
    const stream=new globalThis.MediaStreamTrackProcessor({track:r.clone,maxBufferSize:1}).readable;
    worker.postMessage({type:'start',stream,capacity:r.config.capacity,consumer:r.config.consumer},[stream]);
  }else{
    r.route='worker-processor / transferred track';
    worker.postMessage({type:'start',track:r.clone,capacity:r.config.capacity,consumer:r.config.consumer},[r.clone]);
  }
  r.startTimeout=setTimeout(()=>stop(r,'Worker initialisation timed out'),10000);
}
$('start').onclick=async()=>{
  if(active)return;const r=active=makeRun(settings());controls(true);status('Opening camera…');
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('HTTPS webcam access unavailable');
    if(typeof video.requestVideoFrameCallback!=='function')throw Error('Video callback API unavailable (required for comparison)');
    r.stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:r.config.hz},...(r.config.deviceId?{deviceId:{exact:r.config.deviceId}}:{})}});
    if(r.finished){r.stream.getTracks().forEach(t=>t.stop());return;}
    video.srcObject=r.stream;await video.play();
    if(r.finished)return;
    const track=r.stream.getVideoTracks()[0],{deviceId,groupId,...cameraSettings}=track.getSettings();r.cameraSettings=cameraSettings;
    r.visibility=()=>{if(document.hidden){r.hidden=true;stop(r,'Tab hidden; run invalid');}};
    document.addEventListener('visibilitychange',r.visibility);
    if(document.hidden){r.visibility();return;}
    if(r.config.backend==='stream')await startWorker(r,track);
    else {r.route='main-thread video callback';begin(r);}
  }catch(e){r.error=String(e);finish(r);}
};
$('stop').onclick=()=>{if(active)stop(active);};
$('save').onclick=()=>{
  if(!lastResult)return;const url=URL.createObjectURL(new Blob([JSON.stringify(lastResult,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='oet-acquisition-'+lastResult.config.backend+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
window.addEventListener('pagehide',()=>{if(active){active.stream?.getTracks().forEach(t=>t.stop());active.clone?.stop();active.worker?.terminate();}});
controls(false);
