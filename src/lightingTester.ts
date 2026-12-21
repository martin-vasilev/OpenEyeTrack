import { FaceLandmarker } from "@mediapipe/tasks-vision";
import { resolveLightingTesterFileset } from "./qc/LightingTesterMediaPipe";
import { extractEyeHeadFeatures } from "./features/EyeHeadFeatures";
import { computeEyeAspectRatios } from "./qc/EarBlinkDetector";
import { LIGHTING_QUALITY_VERSION, LightingSampler, summarizeLighting, type LightingReading, type LightingPatchStats } from "./qc/LightingQuality";
import { lightingAdvice } from "./qc/LightingAdvice";

import { TESTER_INTERVAL_MS as INTERVAL, PROTOCOLS, durationMs, phaseIndex, comparisonScores, median, ScoreWindow, PersistentAdvice, referencePose, poseChange, POSE_KEYS, POSE_THRESHOLDS, CANDIDATE_WEIGHTS, MEDIAN_WINDOW_MS, ADVICE_PERSISTENCE_MS, type ProtocolId, type Pose } from "./qc/LightingTesterProtocol";

let protocolId:ProtocolId="lighting", DURATION=durationMs(protocolId), EXPECTED=DURATION/INTERVAL;
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const video=el<HTMLVideoElement>("video"), camera=el<HTMLSelectElement>("camera");
const connect=el<HTMLButtonElement>("connect"), disconnect=el<HTMLButtonElement>("disconnect");
const start=el<HTMLButtonElement>("start"), stop=el<HTMLButtonElement>("stop"), mark=el<HTMLButtonElement>("mark");
const capture=el<HTMLInputElement>("capture-video"), markerText=el<HTMLInputElement>("marker-text");
const csv=el<HTMLButtonElement>("csv"), json=el<HTMLButtonElement>("json"), videoDownload=el<HTMLButtonElement>("video-download");
const chart=el<HTMLCanvasElement>("chart"), protocolSelect=el<HTMLSelectElement>("protocol");
const set=(id:string,value:string)=>{el(id).textContent=value;};
type Scalar=string|number|boolean|null;
type Row=Record<string,Scalar>;
const scoreKeys=["lqi","exposure","uniformity","contrastQuality","clippingQuality"] as const;
const chartKeys=["lqi","lqiCandidate","eyeImageQuality","uniformity"] as const;
const colors=["#17283a","#14816e","#3476ac","#8766ba"];
const readingKeys=["lqi","exposure","uniformity","contrastQuality","clippingQuality","eyeMedian","eyeContrast","asymmetry","darkClipping","brightClipping"] as const;
const phases=()=>PROTOCOLS[protocolId];
const patchNames=["leftEye","rightEye","leftCheek","rightCheek"];
const patchKeys=["p10","median","p90","dark","bright"] as const;
const phase=(ms:number)=>phases()[phaseIndex(protocolId,ms)].id;
const num=(x:Scalar|undefined):number|null=>typeof x==="number"&&Number.isFinite(x)?x:null;
const fmt=(x:number|null|undefined,dp=1)=>x==null?"—":x.toFixed(dp);
const mean=(x:number[])=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;

const sd=(x:number[])=>x.length>1?Math.sqrt(x.reduce((a,b)=>a+(b-mean(x)!)**2,0)/(x.length-1)):null;
let stream:MediaStream|null=null, model:FaceLandmarker|null=null, loop:number|null=null, connecting=false;
let sampler=new LightingSampler(), lastMedia=-1, lastDetectionTs=-1;
let recording=false, finishing=false, started=0, ended=0, rows:Row[]=[], markers:{elapsedMs:number;label:string}[]=[];
let runId="", cameraSettings:MediaTrackSettings|null=null;
const scoreWindow=new ScoreWindow(), adviceState=new PersistentAdvice(), poseAdviceState=new PersistentAdvice();
let baselinePose:Pose|null=null, baselinePoseComputed=false;
const asPose=(row:Row)=>Object.fromEntries(POSE_KEYS.map(k=>[k,num(row[k])])) as Pose;
let recorder:MediaRecorder|null=null, chunks:Blob[] = [], videoBlob:Blob|null=null, videoStartMs:number|null=null, videoEndMs:number|null=null, videoStopRequestedMs:number|null=null, videoError:string|null=null, videoFormat:string|null=null, captureRequested=false;
let lastPreviewSample=-Infinity;

function controls(){
  connect.disabled=connecting||!!stream; disconnect.disabled=!stream||connecting;
  camera.disabled=!!stream||connecting; start.disabled=!stream||!model||recording||finishing;
  stop.disabled=!recording; mark.disabled=!recording; capture.disabled=recording||finishing;protocolSelect.disabled=recording||finishing;
  csv.disabled=recording||finishing||!rows.length; json.disabled=csv.disabled; videoDownload.disabled=recording||finishing||!videoBlob;
}
function baseRow(slot:number, elapsed:number, reason:string):Row {
  const row:Row={slot,scheduledMs:slot*INTERVAL,elapsedMs:elapsed,unixMs:performance.timeOrigin+started+elapsed,phase:phase(slot*INTERVAL),protocol:protocolId,valid:false,invalidReason:reason,videoTimeMs:null,detectMs:null,faceDetected:null,cameraExposureTime:null,cameraExposureCompensation:null,cameraExposureMode:null,cameraBrightness:null,headX:null,headY:null,headZ:null,headYaw:null,headPitch:null,headRoll:null,earLeft:null,earRight:null};
  for(const k of [...readingKeys,"lqiCandidate","eyeImageQuality","lqiMedian2s","lqiCandidateMedian2s","eyeImageQualityMedian2s","poseDeltaYaw","poseDeltaPitch","poseDeltaRoll","poseDeltaX","poseDeltaY","poseChanged","lightingAdvice","poseAdvice"])row[k]=null;
  for(const n of patchNames)for(const k of patchKeys)row[n+"_"+k]=null;
  return row;
}
function take(now:number,slot:number,elapsed:number):{row:Row;reading:LightingReading|null}{
  const row=baseRow(slot,elapsed,"camera_unavailable");
  if(document.hidden){row.invalidReason="page_hidden";return {row,reading:null};}
  if(!model||video.readyState<2||!video.videoWidth)return {row,reading:null};
  const media=video.currentTime;row.videoTimeMs=media*1000;
  if(media===lastMedia){row.invalidReason="duplicate_camera_frame";return {row,reading:null};}
  lastMedia=media;
  const settings=stream?.getVideoTracks()[0]?.getSettings() as (MediaTrackSettings & Record<string,unknown>)|undefined;
  if(settings){for(const [dst,src] of [["cameraExposureTime","exposureTime"],["cameraExposureCompensation","exposureCompensation"],["cameraExposureMode","exposureMode"],["cameraBrightness","brightness"]]){const value=settings[src];if(typeof value==="number"||typeof value==="string")row[dst]=value;}}
  const begin=performance.now();
  try{
    const timestamp=Math.max(now,lastDetectionTs+.01);lastDetectionTs=timestamp;
    const result=model.detectForVideo(video,timestamp);
    row.detectMs=performance.now()-begin;
    row.faceDetected=result.faceLandmarks.length===1;
    if(!row.faceDetected){row.invalidReason="no_face";return {row,reading:null};}
    const face=result.faceLandmarks[0], features=extractEyeHeadFeatures(face,result.facialTransformationMatrixes?.[0]?.data);
    if(!features){row.invalidReason="incomplete_landmarks";return {row,reading:null};}
    for(const k of ["headX","headY","headZ","headYaw","headPitch","headRoll"] as const)row[k]=features[k];
    const [earLeft,earRight]=computeEyeAspectRatios(face,video.videoWidth,video.videoHeight);row.earLeft=earLeft;row.earRight=earRight;
    const {headYaw:yaw,headPitch:pitch,headRoll:roll}=features;
    if(Math.abs(yaw??0)>30||Math.abs(pitch??0)>25||Math.abs(roll??0)>25){row.invalidReason="outside_pose_limits";return {row,reading:null};}
    const reading=sampler.sample(video,face,yaw,pitch,roll,(patches:LightingPatchStats)=>{
      for(let i=0;i<4;i++)for(const k of patchKeys)row[patchNames[i]+"_"+k]=patches[i][k];
    });
    if(!reading){row.invalidReason="patch_geometry_or_readback";return {row,reading:null};}
    row.valid=true;row.invalidReason="";Object.assign(row,reading,comparisonScores(reading));
    return {row,reading};
  }catch(err){row.invalidReason="detection_error";console.warn(err);return {row,reading:null};}
}
function resetLive(){
  scoreWindow.reset();adviceState.reset();poseAdviceState.reset();
  set("lqi","—");set("candidate","—");set("eye-quality","—");
  set("raw-lqi","—");set("raw-candidate","—");
  for(const k of scoreKeys.slice(1)){set(k,"—");el(k+"-bar").style.width="0%";}
  set("pose","Yaw / pitch / roll: —");set("pose-change","Pose comparison available after baseline.");
  const li=document.createElement("li");li.textContent="Assessing lighting. Hold still for a few seconds.";el("advice").replaceChildren(li);
}
function renderLive(reading:LightingReading|null,row:Row,now:number){
  const scores=scoreWindow.observe(now,reading);
  const {valid,attempted,lqiMedian2s,lqiCandidateMedian2s,eyeImageQualityMedian2s}=scores;
  Object.assign(row,{lqiMedian2s,lqiCandidateMedian2s,eyeImageQualityMedian2s});
  set("lqi",fmt(lqiMedian2s));set("candidate",fmt(lqiCandidateMedian2s));set("eye-quality",fmt(eyeImageQualityMedian2s));
  set("raw-lqi",fmt(num(row.lqi)));set("raw-candidate",fmt(num(row.lqiCandidate)));
  for(const k of scoreKeys.slice(1)){
    set(k,reading?String(Math.round(reading[k])):"—");el(k+"-bar").style.width=(reading?.[k]??0)+"%";
  }
  const pose=["headYaw","headPitch","headRoll"].map(k=>fmt(num(row[k]),0)).join(" / ");
  set("pose","Yaw / pitch / roll: "+pose+"°");
  set("camera-state",reading?"Face tracked":row.invalidReason==="outside_pose_limits"?"Face the camera more directly":row.invalidReason==="no_face"?"Face not detected":"Waiting for usable frame");
  const summary=summarizeLighting(valid,Math.max(1,attempted),attempted);
  const shown=adviceState.update(now,lightingAdvice(summary));
  row.lightingAdvice=shown.length?shown.join(" | "):null;
  const advice=el("advice");advice.replaceChildren(...(shown.length?shown:["Assessing lighting. Hold still for a few seconds."]).map(a=>{const li=document.createElement("li");li.textContent=a;return li;}));
  if(recording&&row.phase!=="baseline"&&!baselinePoseComputed){
    baselinePose=referencePose(rows.filter(r=>r.phase==="baseline"&&r.valid).map(asPose));
    baselinePoseComputed=true;
  }
  const change=recording?poseChange(baselinePose,asPose(row)):null;
  if(change)Object.assign(row,{poseDeltaYaw:change.yaw,poseDeltaPitch:change.pitch,poseDeltaRoll:change.roll,poseDeltaX:change.dx,poseDeltaY:change.dy,poseChanged:change.changed});
  const nextPose=change?(change.changed?[protocolId==="movement"&&row.phase==="movement"?"Pose changed during the intentional movement phase.":"Head or camera orientation changed from baseline. Return to the original position if possible."]:["Head/camera pose close to baseline."]):baselinePoseComputed&&recording?["Pose comparison unavailable: insufficient baseline or current face data."]:["Pose comparison available after baseline."];
  const displayed=poseAdviceState.update(now,nextPose);
  row.poseAdvice=displayed[0]??null;
  set("pose-change",displayed[0]??"Assessing pose…");
}
function configureProtocol(){
  DURATION=durationMs(protocolId);EXPECTED=DURATION/INTERVAL;
  set("test-title",protocolId==="lighting"?"60-second guided lighting test":"30-second camera movement test");
  set("prompt",protocolId==="lighting"?"Prepare your lights. Keep the camera and head stationary throughout.":"Keep lighting unchanged throughout.");
  set("prep",protocolId==="lighting"?"Prepare a lamp or lighting controls within reach. Change lighting at each transition, then hold it steady. If a condition cannot be reproduced, add an event marker.":"Keep room lighting unchanged. Move the camera slowly only during the middle phase.");
  let offset=0;
  el("phases").replaceChildren(...phases().map((p,i)=>{
    const div=document.createElement("div");div.className="phase";div.id="phase"+i;
    const strong=document.createElement("strong");strong.textContent=(offset/1000)+"–"+((offset+p.durationMs)/1000)+" s · "+p.label;offset+=p.durationMs;
    div.append(strong,document.createTextNode(p.instruction));return div;
  }));
  progress(0);
}
protocolSelect.onchange=()=>{
  const selected=protocolSelect.value as ProtocolId;
  set("start","Start "+durationMs(selected)/1000+" s recording");
  if(!rows.length){protocolId=selected;configureProtocol();draw();summarize();}
  else set("record-status","Next recording: "+durationMs(selected)/1000+" s. Previous results remain available.");
};
function draw(){
  const rect=chart.getBoundingClientRect(), ratio=window.devicePixelRatio||1;
  const w=Math.max(240,rect.width),h=220;
  chart.width=Math.round(w*ratio);chart.height=Math.round(h*ratio);
  const ctx=chart.getContext("2d");if(!ctx)return;ctx.scale(ratio,ratio);
  const L=39,R=w-14,T=10,B=h-30, plot=R-L;
  let phaseOffset=0;for(const [i,p] of phases().entries()){ctx.fillStyle=i%2===0?"#f1f8f5":"#f5f7fb";ctx.fillRect(L+plot*phaseOffset/DURATION,T,plot*p.durationMs/DURATION,B-T);phaseOffset+=p.durationMs;}
  ctx.font="11px system-ui";ctx.textAlign="right";ctx.textBaseline="middle";
  for(let i=0;i<=4;i++){const value=i*25,y=B-(B-T)*value/100;ctx.strokeStyle="#dce5eb";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(R,y);ctx.stroke();ctx.fillStyle="#607485";ctx.fillText(String(value),L-7,y);}
  ctx.textAlign="center";ctx.textBaseline="top";
  for(let s=0;s<=DURATION/1000;s+=(DURATION>30000?10:5)){const x=L+plot*s/(DURATION/1000);ctx.fillStyle="#607485";ctx.fillText(s+"s",x,B+8);}
  let boundary=0;for(const p of phases().slice(0,-1)){boundary+=p.durationMs;const x=L+plot*boundary/DURATION;ctx.strokeStyle="#9cabb6";ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,B);ctx.stroke();ctx.setLineDash([]);}
  // Draw components first, raw LQI last. Missing slots break the line.
  for(const k of [3,2,1,0]){
    ctx.strokeStyle=colors[k];ctx.lineWidth=k<2?2.5:1.4;ctx.globalAlpha=k<2?1:.75;ctx.beginPath();let active=false;
    for(const row of rows){const v=num(row[chartKeys[k]]);if(v===null){active=false;continue;}const x=L+plot*Math.min(DURATION,Number(row.elapsedMs))/DURATION,y=B-(B-T)*v/100;
      if(active)ctx.lineTo(x,y);else{ctx.moveTo(x,y);active=true;}}
    ctx.stroke();
  }ctx.globalAlpha=1;
  for(const m of markers){const x=L+plot*m.elapsedMs/DURATION;ctx.strokeStyle="#b45309";ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,B);ctx.stroke();}
}
function values(subset:Row[],key:string){return subset.flatMap(r=>{const n=num(r[key]);return n===null?[]:[n];});}
function stats(subset:Row[],key:string){const v=values(subset,key);return {mean:mean(v),sd:sd(v),median:median(v),valid:v.length};}
function summarize(){
  const valid=rows.filter(r=>r.valid),baseline=valid.filter(r=>r.phase==="baseline");
  set("valid",valid.length+"/"+rows.length);set("mean",fmt(mean(values(valid,"lqi"))));set("candidate-mean",fmt(mean(values(valid,"lqiCandidate"))));
  set("sd",fmt(sd(values(baseline,"lqi")))+" / "+fmt(sd(values(baseline,"lqiCandidate"))));
  el("summary-body").replaceChildren(...phases().map(p=>{
    const subset=rows.filter(r=>r.phase===p.id),tr=document.createElement("tr");
    const cells=[p.label,subset.filter(r=>r.valid).length+"/"+subset.length,...chartKeys.map(k=>fmt(mean(values(subset,k))))];
    for(const value of cells){const td=document.createElement("td");td.textContent=value;tr.append(td);}return tr;
  }));
}
function progress(now:number){
  const elapsed=Math.min(DURATION,Math.max(0,now-started)); el("progress").style.width=elapsed/DURATION*100+"%";
  set("timer",(elapsed/1000).toFixed(1)+" / "+DURATION/1000+" s");
  const active=phaseIndex(protocolId,elapsed);
  for(let i=0;i<phases().length;i++)el("phase"+i).classList.toggle("active",recording&&active===i);
  if(recording&&el("prompt").textContent!==phases()[active].instruction)set("prompt",phases()[active].instruction);
}
function tick(){
  if(!stream||!model)return;
  const now=performance.now();
  if(recording){
    if(now-started>=DURATION){finish(DURATION);return;}
    const slot=Math.floor((now-started)/INTERVAL);
    if(slot<rows.length)return;
    while(rows.length<slot){const missed=baseRow(rows.length,rows.length*INTERVAL,"missed_sampling_slot");scoreWindow.observe(started+rows.length*INTERVAL,null);rows.push(missed);}
    const sample=take(now,slot,now-started);rows.push(sample.row);renderLive(sample.reading,sample.row,now);
    progress(now);draw();summarize();
  }else if(!finishing&&now-lastPreviewSample>=INTERVAL){
    lastPreviewSample=now;
    const sample=take(now,0,0);renderLive(sample.reading,sample.row,now);
  }
}
async function listCameras(){
  try{const selected=camera.value,devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="videoinput");
    camera.replaceChildren(new Option("Default camera",""),...devices.map((d,i)=>new Option(d.label||"Camera "+(i+1),d.deviceId)));if(devices.some(d=>d.deviceId===selected))camera.value=selected;
  }catch{/* Camera enumeration is optional. */}
}
connect.onclick=async()=>{
  if(connecting||stream)return;connecting=true;controls();set("camera-state","Connecting camera…");set("camera-info","Loading face-landmark model and camera. Allow access when prompted.");
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("Camera requires HTTPS or localhost and browser permission.");
    const deviceId=camera.value;
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(deviceId?{deviceId:{exact:deviceId}}:{}),width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60}}});
    video.srcObject=stream;await video.play();
    const base=new URL("./",location.href);
    const fileset=await resolveLightingTesterFileset(location.href);
    model=await FaceLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetPath:new URL("models/face_landmarker.task",base).href,delegate:"CPU"},runningMode:"VIDEO",numFaces:1,outputFaceBlendshapes:false,outputFacialTransformationMatrixes:true,minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5});
    sampler=new LightingSampler();lastMedia=-1;lastDetectionTs=-1;resetLive();
    cameraSettings=stream.getVideoTracks()[0].getSettings();
    set("camera-info",video.videoWidth+" × "+video.videoHeight+" · "+(cameraSettings.frameRate??"unknown")+" fps (negotiated). Let exposure settle before starting.");
    await listCameras();loop=window.setInterval(tick,50);tick();
  }catch(err){set("camera-info","Could not start camera: "+String(err));set("camera-state","Camera unavailable");closeCamera();}
  finally{connecting=false;controls();}
};
function closeCamera(){
  if(recording)finish(Math.min(DURATION,performance.now()-started));
  if(loop!==null)clearInterval(loop);loop=null;
  stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;model?.close();model=null;
  set("camera-state","Camera off");resetLive();controls();
}
disconnect.onclick=closeCamera;
function startVideo(){
  if(!stream||!captureRequested)return;
  if(typeof MediaRecorder==="undefined"){videoError="MediaRecorder not supported";return;}
  try{
    const preferences=["video/webm;codecs=vp8","video/webm","video/mp4"];
    const mimeType=preferences.find(t=>MediaRecorder.isTypeSupported(t));
    recorder=new MediaRecorder(stream,mimeType?{mimeType}:undefined);
    videoFormat=recorder.mimeType||mimeType||null;
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    recorder.onstop=()=>{
      videoEndMs=performance.now()-started;videoBlob=chunks.length?new Blob(chunks,{type:recorder?.mimeType||videoFormat||"video/webm"}):null;
      if(!videoBlob)videoError=videoError??"No video data received"; finishing=false;recorder=null;controls();
      set("record-status",videoBlob?"Recording complete · video ready":("Metrics ready · "+(videoError??"video unavailable")));
    };
    recorder.onerror=()=>{videoError="Video recording error";};
    videoStartMs=performance.now()-started;recorder.start(1000);
  }catch(err){videoError=String(err);recorder=null;videoStartMs=null;}
}
start.onclick=()=>{
  if(!stream||!model||recording||finishing)return;
  rows=[];protocolId=protocolSelect.value as ProtocolId;configureProtocol();markers=[];chunks=[];videoBlob=null;videoError=null;videoFormat=null;videoStartMs=null;videoEndMs=null;videoStopRequestedMs=null;recorder=null;
  runId="OET_lighting_"+new Date().toISOString().replace(/[:.]/g,"-");captureRequested=capture.checked;cameraSettings=stream.getVideoTracks()[0].getSettings();
  started=performance.now();ended=0;recording=true;baselinePose=null;baselinePoseComputed=false;resetLive();sampler.reset();lastMedia=-1;
  startVideo();controls();set("record-status","Recording…");progress(started);draw();summarize();tick();
};
function finish(elapsed:number){
  if(!recording)return;
  recording=false;ended=Math.min(DURATION,elapsed);
  const target=Math.min(EXPECTED,Math.ceil(ended/INTERVAL));
  while(rows.length<target)rows.push(baseRow(rows.length,rows.length*INTERVAL,"missed_sampling_slot"));
  progress(started+ended);draw();summarize();set("prompt","Test finished. Download the metrics and, if enabled, the local video.");
  if(recorder?.state==="recording"){finishing=true;videoStopRequestedMs=performance.now()-started;try{recorder.stop();}catch(e){videoError=String(e);finishing=false;recorder=null;}}
  controls();set("record-status",finishing?"Finalising video…":(videoError?"Metrics ready · "+videoError:"Metrics ready"));
}
stop.onclick=()=>finish(performance.now()-started);
mark.onclick=()=>{if(recording){markers.push({elapsedMs:performance.now()-started,label:markerText.value.trim()||"Manual marker"});markerText.value="";set("record-status","Marker "+markers.length+" added");draw();}};
window.addEventListener("resize",draw);window.addEventListener("pagehide",closeCamera);
function download(blob:Blob,name:string){
  const a=document.createElement("a");const url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function csvCell(x:Scalar|undefined){if(x==null)return "";const s=typeof x==="number"?String(x):String(x);return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
csv.onclick=()=>{const columns=Object.keys(rows[0]??{});const content=[columns.join(","),...rows.map(row=>columns.map(k=>csvCell(row[k])).join(","))].join("\n");download(new Blob([content],{type:"text/csv;charset=utf-8"}),runId+".csv");};
json.onclick=()=>{
  const settings=cameraSettings?{...cameraSettings,deviceId:undefined,groupId:undefined}:null;
  const phaseSummaries=phases().map(p=>{const subset=rows.filter(r=>r.phase===p.id);const current=stats(subset,"lqi");return {phase:p.id,label:p.label,expectedSlots:p.durationMs/INTERVAL,recordedSlots:subset.length,valid:current.valid,mean:current.mean,sd:current.sd,median:current.median,candidate:stats(subset,"lqiCandidate"),eyeImageQuality:stats(subset,"eyeImageQuality"),uniformity:stats(subset,"uniformity"),currentSmoothed:stats(subset,"lqiMedian2s"),candidateSmoothed:stats(subset,"lqiCandidateMedian2s")};});
  const data={format:"OpenEyeTrack standalone lighting diagnostic",formatVersion:2,protocol:protocolId,protocolPhases:phases(),candidateWeights:CANDIDATE_WEIGHTS,eyeImageQualityDefinition:"candidate without uniformity, normalized to 100",medianWindowMs:MEDIAN_WINDOW_MS,advicePersistenceMs:ADVICE_PERSISTENCE_MS,poseThresholds:POSE_THRESHOLDS,baselinePose,lightingQualityVersion:LIGHTING_QUALITY_VERSION,runId,startUnixMs:performance.timeOrigin+started,durationMs:ended,requestedDurationMs:DURATION,intervalMs:INTERVAL,recordedSlots:rows.length,cameraSettings:settings,userAgent:navigator.userAgent,model:"MediaPipe Face Landmarker 0.10.35 (CPU)",captureVideoRequested:captureRequested,videoStartOffsetMs:videoStartMs,videoStopRequestOffsetMs:videoStopRequestedMs,videoStopCallbackOffsetMs:videoEndMs,videoMimeType:videoBlob?.type??videoFormat,videoBytes:videoBlob?.size??0,videoError,markers,phaseSummaries};
  download(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),runId+".json");
};
videoDownload.onclick=()=>{if(videoBlob)download(videoBlob,runId+(videoBlob.type.includes("mp4")?".mp4":".webm"));};
configureProtocol();void listCameras();controls();draw();summarize();
