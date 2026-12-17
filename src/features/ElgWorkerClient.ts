import type {NormalizedLandmark} from "@mediapipe/tasks-vision";
import type {ElgEyeFeatures,PreparedElgInput} from "./ElgEyeTracker";
import {updateElgDiagnostics,type ElgDiagnostics} from "./ElgDiagnostics";
export class ElgWorkerClient {
 private worker:Worker|null=null;private blob:string|null=null;private ready:Promise<void>|null=null;
 private initResolve:(()=>void)|null=null;private initReject:((e:Error)=>void)|null=null;
 private pending:{id:number;resolve:(v:ElgEyeFeatures|null)=>void;reject:(e:Error)=>void;timer:number;sent:number}|null=null;
 private initTimer:number|null=null;private nextId=0;
 readonly stats={completed:0,failed:0,sendToStartSumMs:0,returnSumMs:0,sendToStartMaxMs:0,returnMaxMs:0};
 constructor(private url:string|null,private modelUrl:string,private ortWasmBaseUrl:string,private preprocessing:"dual"|"paired"="dual",private smoothing=true){}
 initialize(diagnostics:boolean):Promise<void>{
  if(this.ready)return this.ready;
  try{
   if(this.url){let entry=this.url;if(new URL(entry).origin!==location.origin){this.blob=URL.createObjectURL(new Blob(["import "+JSON.stringify(entry)+";"],{type:"text/javascript"}));entry=this.blob;}this.worker=new Worker(entry,{type:"module"});}
   else this.worker=new Worker(new URL("./ElgInference.worker.ts",import.meta.url),{type:"module"});
  }catch(error){this.close();return Promise.reject(error);}
  this.ready=new Promise<void>((resolve,reject)=>{this.initResolve=resolve;this.initReject=reject;});
  const ready=this.ready;
  this.worker.onmessage=({data:m})=>{
   if(m.type==="ready"){if(this.initTimer!==null)clearTimeout(this.initTimer);this.initTimer=null;this.initResolve?.();this.initResolve=null;this.initReject=null;return;}
   if(m.type==="error"){this.fail(Error(m.message));return;}
   const p=this.pending;if(m.type!=="result"||!p||p.id!==m.id)return;
   this.pending=null;clearTimeout(p.timer);
   if(m.error){this.stats.failed++;p.reject(Error(m.error));return;}
   if(m.diagnostics)updateElgDiagnostics(m.diagnostics as ElgDiagnostics);
   const receive=performance.timeOrigin+performance.now(),out=Math.max(0,m.workerStartedEpochMs-p.sent),back=Math.max(0,receive-m.workerSentEpochMs);
   this.stats.completed++;this.stats.sendToStartSumMs+=out;this.stats.returnSumMs+=back;this.stats.sendToStartMaxMs=Math.max(this.stats.sendToStartMaxMs,out);this.stats.returnMaxMs=Math.max(this.stats.returnMaxMs,back);
   const v=m.value as ElgEyeFeatures|null;
   p.resolve(v?{...v,acquisitionTimestampMs:v.acquisitionTimestampMs-performance.timeOrigin,processedTimestampMs:v.processedTimestampMs-performance.timeOrigin,timestampMs:v.timestampMs-performance.timeOrigin}:null);
  };
  this.worker.onerror=e=>this.fail(Error(e.message||"ELG worker error"));
  this.worker.onmessageerror=()=>this.fail(Error("ELG worker message error"));
  this.initTimer=window.setTimeout(()=>this.fail(Error("ELG worker initialization timed out")),45000);
  try{this.worker.postMessage({type:"init",modelUrl:this.modelUrl,ortWasmBaseUrl:this.ortWasmBaseUrl,diagnostics,preprocessing:this.preprocessing,smoothing:this.smoothing});}catch(error){this.fail(Error(String(error)));}
  return ready;
 }
 // Ownership is transferred synchronously on success; close locally on failure.
 estimate(frame:VideoFrame,face:NormalizedLandmark[],acquired:number,diagnostics:boolean):Promise<ElgEyeFeatures|null>{
  if(!this.worker||this.initResolve||this.pending){frame.close();return Promise.reject(Error("ELG worker unavailable or busy"));}
  const id=++this.nextId,sent=performance.timeOrigin+performance.now();
  return new Promise((resolve,reject)=>{
   const timer=window.setTimeout(()=>this.fail(Error("ELG worker inference timed out")),10000);
   this.pending={id,resolve,reject,timer,sent};
   try{this.worker!.postMessage({type:"estimate",id,frame,face,acquisitionEpochMs:performance.timeOrigin+acquired,diagnostics},[frame]);}
   catch(error){frame.close();clearTimeout(timer);this.pending=null;this.stats.failed++;reject(error);}
  });
 }
 // The prepared tensor is exclusively owned by this request; transfer detaches it on the producer.
 inferPrepared(prepared:PreparedElgInput,acquired:number,diagnostics:boolean):Promise<ElgEyeFeatures|null>{
  if(!this.worker||this.initResolve||this.pending)return Promise.reject(Error("ELG worker unavailable or busy"));
  const id=++this.nextId,sent=performance.timeOrigin+performance.now();
  return new Promise((resolve,reject)=>{
   const timer=window.setTimeout(()=>this.fail(Error("ELG worker inference timed out")),10000);
   this.pending={id,resolve,reject,timer,sent};
   try{this.worker!.postMessage({type:"tensor",id,prepared,acquisitionEpochMs:performance.timeOrigin+acquired,diagnostics},[prepared.input.buffer as ArrayBuffer]);}
   catch(error){clearTimeout(timer);this.pending=null;this.stats.failed++;reject(error);}
  });
 }
 get queueDepth(){return Number(this.pending!==null);}
 resetStats(){Object.assign(this.stats,{completed:0,failed:0,sendToStartSumMs:0,returnSumMs:0,sendToStartMaxMs:0,returnMaxMs:0});}
 private fail(error:Error){this.initReject?.(error);if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.stats.failed++;this.pending=null;}this.close();}
 close(){if(this.initTimer!==null)clearTimeout(this.initTimer);this.initTimer=null;this.initReject?.(Error("ELG worker closed"));this.initReject=null;this.initResolve=null;if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(Error("ELG worker closed"));this.pending=null;}this.worker?.terminate();this.worker=null;this.ready=null;if(this.blob)URL.revokeObjectURL(this.blob);this.blob=null;}
}

