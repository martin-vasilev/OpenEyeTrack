import {ElgEyeTracker,type PreparedElgInput} from "./ElgEyeTracker";
import {getElgDiagnostics} from "./ElgDiagnostics";
import type {NormalizedLandmark} from "@mediapipe/tasks-vision";
type Request={type:"init";modelUrl:string;ortWasmBaseUrl:string;diagnostics:boolean;preprocessing:"dual"|"paired";smoothing?:boolean}|{type:"estimate";id:number;frame:VideoFrame;face:NormalizedLandmark[];acquisitionEpochMs:number;diagnostics:boolean}|{type:"tensor";id:number;prepared:PreparedElgInput;acquisitionEpochMs:number;diagnostics:boolean};
const scope=self as unknown as {onmessage:((e:MessageEvent<Request>)=>void)|null;postMessage:(data:unknown)=>void};
let tracker:ElgEyeTracker|null=null,busy=false,diagnostics=false;
scope.onmessage=async({data:m})=>{
 if(m.type==="init"){
  try{if(typeof OffscreenCanvas==="undefined")throw Error("OffscreenCanvas unavailable");diagnostics=m.diagnostics;tracker=new ElgEyeTracker({modelUrl:m.modelUrl,ortWasmBaseUrl:m.ortWasmBaseUrl,diagnostics,preprocessing:m.preprocessing,smoothing:m.smoothing});await tracker.initialize();scope.postMessage({type:"ready"});}
  catch(error){scope.postMessage({type:"error",message:String(error)});}return;
 }
 let closed=false;const release=()=>{if(!closed){closed=true;if(m.type==="estimate")m.frame.close();}};
 if(!tracker||busy){release();scope.postMessage({type:"result",id:m.id,error:"ELG worker not ready or busy"});return;}
 busy=true;
 try{
  if(diagnostics!==m.diagnostics){diagnostics=m.diagnostics;tracker.setDiagnosticsEnabled(diagnostics);}
  const started=performance.now();
  const value=m.type==="tensor"?await tracker.inferPrepared(m.prepared,m.acquisitionEpochMs-performance.timeOrigin):await tracker.estimate(m.frame,m.face,true,m.acquisitionEpochMs-performance.timeOrigin,release);
  scope.postMessage({type:"result",id:m.id,value:value?{...value,acquisitionTimestampMs:value.acquisitionTimestampMs+performance.timeOrigin,processedTimestampMs:value.processedTimestampMs+performance.timeOrigin,timestampMs:value.timestampMs+performance.timeOrigin}:null,diagnostics:diagnostics?getElgDiagnostics():null,workerStartedEpochMs:performance.timeOrigin+started,workerSentEpochMs:performance.timeOrigin+performance.now()});
 }catch(error){scope.postMessage({type:"result",id:m.id,error:String(error)});}
 finally{release();busy=false;}
};

