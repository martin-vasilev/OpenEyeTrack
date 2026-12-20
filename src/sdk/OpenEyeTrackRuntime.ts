import { FrameCaptureClock, callbackCaptureTime } from "../acquisition/FrameCaptureClock.mjs";
import { ElgWorkerClient } from "../features/ElgWorkerClient";
import { BoundedFrameQueue, newBufferedFrameStats } from "../features/BufferedFrames";
import { RECORDING_SCHEMA_VERSION, type OpenEyeTrackMode, type OpenEyeTrackRecordingProfile, type OpenEyeTrackRecordingOptions } from "../core/RecordingMode";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { OpenEyeTrack, type ResultCaptureContext } from "../core/OpenEyeTrack";
import type { CameraConfig } from "../camera/Camera";
import { FaceFeatureTracker } from "../features/FaceFeatureTracker";
import { AppearanceGazeTracker, type AppearanceGazeFeatures } from "../features/AppearanceGazeTracker";
import { ElgEyeTracker, type ElgEyeFeatures, type PreparedElgInput } from "../features/ElgEyeTracker";
import { extractEyeHeadFeatures, type EyeHeadFeatures } from "../features/EyeHeadFeatures";
import {
  CalibrationController,
  type CalibrationConfig,
  type CalibrationHeadPose,
  type CalibrationSummary,
  type SavedCalibration,
  type ValidationPointResult,
  type ValidationResult
} from "../calibration/CalibrationController";
import { DEFAULT_SMOOTH_PURSUIT_CONFIG } from "../calibration/SmoothPursuitCalibration";
import { GAZE_FILTER_MODES, resolveGazeFilteringOptions, gazeFilteringMetadata, offlineAdaptiveGazeFilter, type GazeFilteringMode, type GazeFilteringOption } from "../gaze/GazeFiltering";
import { AdaptiveGazeFilter } from "../gaze/AdaptiveGazeFilter";
import { SessionDataManager } from "../data/SessionDataManager";
import type { EyeTrackingSample, FrameCaptureEstimate } from "../types/Sample";
import type { GazePrediction } from "../calibration/LinearGazeModel";
import {
  resolveOpenEyeTrackAssets,
  type OpenEyeTrackAssetConfig,
  type ResolvedOpenEyeTrackAssets
} from "../core/AssetPaths";
import {
  DefaultSetupUI,
  OpenEyeTrackSetupCancelledError
} from "./DefaultSetupUI";
import { cloneLandmarks } from "./HeadPositioning";
import { headPoseDistance } from "../qc/CalibrationHeadPose";
import { BLINK_SETTINGS, EarBlinkDetector, computeEyeAspectRatios } from "../qc/EarBlinkDetector";
import { LIGHTING_QUALITY_VERSION, LIGHTING_SETTINGS, LightingSampler, LightingWindows, summarizeLighting, summarizeLightingRecording, type LightingReading, type LightingCheck, type LightingCheckAttempt, type LightingQualityData, type LightingRecording } from "../qc/LightingQuality";
import { showLightingCheck } from "./LightingCheckUI";

export interface OpenEyeTrackMessage {
  timestamp: number;
  message: string;
  trial: string | null;
}

export interface OpenEyeTrackRuntimeFrame {
  timestamp: number;
  face: NormalizedLandmark[] | null;
  features: EyeHeadFeatures | null;
  rawGaze: GazePrediction | null;
  gaze: GazePrediction | null;
  detectedFaces: number;
}

export interface OpenEyeTrackSetupResult {
  RESULT: "CALIBRATION_OK";
  calibration: CalibrationSummary;
  validation: ValidationResult | null;
}

export interface OpenEyeTrackSetupOptions {
  config?: CalibrationConfig;
  validate?: boolean;
  /**
   * "default" temporarily takes over the browser viewport for positioning,
   * calibration and validation. "none" leaves all setup presentation to the host.
   *
   * When calibrationTarget is omitted from the runtime constructor, this
   * defaults to "default".
   */
  ui?: "default" | "none";
  beforeRound?: (round: number, pose: CalibrationHeadPose) => Promise<void>;
  beforePursuit?: () => Promise<void>;
}

export interface OpenEyeTrackRuntimeOptions extends OpenEyeTrackRecordingOptions {
  video: HTMLVideoElement;
  /** Experimental recording-only buffered acquisition; camera is the legacy default. */
  frameAcquisition?: "camera" | "buffered" | "stream-worker";
  /** Experimental recording-only ELG worker; requires stream-worker acquisition. */
  mediaPipeDelegate?: "CPU" | "GPU";
  /** Optional maximum face-landmark dispatch frequency; default 15 Hz. */
  mediaPipeMaxHz?: number;
  elgExecution?: "main" | "worker" | "hybrid" | "hybrid-pipeline";
  elgPreprocessing?: "dual" | "paired";
  /** @deprecated Legacy override only. New gaze filtering modes use unsmoothed ELG features. */
  elgSmoothing?: boolean;
  /** One filtering mode (default offline-adaptive). Legacy Boolean values remain supported. */
  gazeFiltering?: GazeFilteringOption;
  samplingStrategy?: "camera" | "elg-result";
  frameBufferCapacity?: number;
  frameBufferOverflow?: "drop-oldest" | "drop-newest";
  /** Enable optional pipeline and feature timestamp fields in recorded samples. */
  recordDiagnostics?: boolean;
  /** Diagnostic-only EAR on fresh MediaPipe results; default true. */
  blinkDetection?: boolean;
  /** Advisory lighting check in the default setup UI; default true. */
  lightingCheck?: boolean;
  /** Opt-in numerical lighting monitoring during recording; default false. */
  continuousLightingMonitoring?: boolean;
  /** Optional local-only representative mesh for between-trial head realignment. */
  retainCalibrationFaceReference?: boolean;
  /**
   * Optional host-provided calibration target. Omit this to let the SDK create
   * and manage its own full-screen setup/calibration UI.
   */
  calibrationTarget?: HTMLElement;
  calibrationConfig?: CalibrationConfig;
  sessionData?: SessionDataManager;
  onFrame?: (frame: OpenEyeTrackRuntimeFrame) => void;
  /**
   * Convenience base directory for models/ and mediapipe/wasm/.
   * Defaults to the directory containing the hosting experiment page.
   */
  assetBaseUrl?: string;
  /** Fine-grained asset overrides. These take precedence over assetBaseUrl. */
  assets?: OpenEyeTrackAssetConfig;
}

/**
 * Best measured ELG recording preset on the tested Chromium stream path.
 * Conservative feature detection: browsers without the window processor
 * use the callback buffer when available, otherwise legacy camera recording.
 * Explicit options retain their existing semantics (including worker-only
 * MediaStreamTrackProcessor support through explicit stream-worker).
 */
export function defaultElgRecordingOptions(video: Pick<HTMLVideoElement, "requestVideoFrameCallback">, capabilities: {streamProcessor?: boolean; videoFrame?: boolean; worker?: boolean} = {
  streamProcessor: typeof (globalThis as unknown as {MediaStreamTrackProcessor?:unknown}).MediaStreamTrackProcessor === "function",
  videoFrame: typeof VideoFrame !== "undefined",
  worker: typeof Worker !== "undefined"
}): Pick<OpenEyeTrackRuntimeOptions,"frameAcquisition"|"samplingStrategy"|"frameBufferCapacity"|"frameBufferOverflow"|"elgExecution"|"elgPreprocessing"> {
  const stream=capabilities.streamProcessor&&capabilities.videoFrame&&capabilities.worker;
  const frameAcquisition=stream?"stream-worker":typeof video.requestVideoFrameCallback==="function"?"buffered":"camera";
  return {frameAcquisition,samplingStrategy:frameAcquisition==="camera"?"camera":"elg-result",frameBufferCapacity:1,frameBufferOverflow:"drop-oldest",elgExecution:"main",elgPreprocessing:"paired"};
}

export function defaultCalibrationConfig(): CalibrationConfig {
  return {
    featureModel: "elg",
    points: 13,
    settleMs: 700,
    sampleMs: 900,
    repetitions: 5,
    randomize: true,
    jitterTargets: true,
    targetDistribution: "repeated",
    headPoseVariation: false,
    headPoseCount: 1,
    adaptiveTargets: false,
    smoothPursuit: { ...DEFAULT_SMOOTH_PURSUIT_CONFIG, enabled: false, speedPxPerSec: 100 },
    target: { sizePx: 34, shape: "bullseye", color: "#172033" },
    model: { type: "polynomial", ridge: .05, rbfGamma: .15, knnK: 3, headPoseMode: "off" }
  };
}

/**
 * Experiment-facing runtime. This owns the browser tracking pipeline that was
 * historically orchestrated directly from main.ts.
 *
 * The method aliases intentionally resemble EyeLink/PsychoPy/Psychtoolbox
 * control flows while remaining asynchronous where browser permissions or
 * model loading require it.
 */
export class OpenEyeTrackRuntime {
  readonly core: OpenEyeTrack;
  readonly sessionData: SessionDataManager;
  readonly calibration: CalibrationController;
  readonly assets: ResolvedOpenEyeTrackAssets;

  private readonly faceTracker: FaceFeatureTracker;
  private readonly appearanceTracker: AppearanceGazeTracker;
  private readonly elgTracker: ElgEyeTracker;
  private readonly elgWorker:ElgWorkerClient|null;
  private readonly gazeFilter = new AdaptiveGazeFilter();
  private readonly blinkDetector: EarBlinkDetector | null;
  private lastBlinkResultId: number | null = null;
  private readonly calibrationTarget: HTMLElement;
  private setupUi: DefaultSetupUI | null = null;

  private animationId: number | null = null;
  private bufferCallback:number|null=null;
  private bufferTimer:number|null=null;
  private bufferGeneration=0;
  private bufferBusy=false;
  private get hybridPipeline(){return this.options.elgExecution==='hybrid-pipeline';}
  private tensorStats={prepared:0,prepareRejected:0,prepareFailed:0,replaced:0,dispatched:0,cancelled:0,maxWaiting:0,preprocessSumMs:0,preprocessMaxMs:0,waitSumMs:0,waitMaxMs:0};
  private bufferFinishing=false;
  private lastLandmarkAcquired:number|null=null;
  private resultFilter=new AdaptiveGazeFilter();
  private resultRecorded=0;
  private modelTiming={count:0,sumMs:0,maxMs:0};
  private resultRecordFailed=0;
  private readonly automaticRecordingStrategy:boolean;
  private acquisitionFallback=false;
  private get activeFrameAcquisition(){if(this.acquisitionFallback)return "buffered";return this.automaticRecordingStrategy&&this.config?.featureModel!=="elg"?"camera":this.options.frameAcquisition??"camera";}
  private get resultDriven(){return this.options.samplingStrategy==="elg-result"&&(!this.automaticRecordingStrategy||this.config?.featureModel==="elg");}
  private readonly frameCaptureClock=new FrameCaptureClock();
  private bufferLastMedia=-Infinity;
  private bufferLastPresented:number|null=null;
  private bufferStats=newBufferedFrameStats();
  private bufferPool:HTMLCanvasElement[]=[];
  private readonly frameQueue:BoundedFrameQueue<{canvas:HTMLCanvasElement|VideoFrame;face:NormalizedLandmark[];acquired:number;capture:FrameCaptureEstimate;mediaMs:number;id:number;features:EyeHeadFeatures|null;context:ResultCaptureContext|null;landmarkAgeMs:number|null;prepared?:PreparedElgInput;preparedAt?:number;sourceReleased?:boolean}>;
  private bufferEnabled=false;
  private bufferPending:Promise<void>|null=null;
  private bufferResults:Array<{frameId:number;mediaTimestampMs:number;acquisitionTimestampMs:number;captureTimestampMs:number;captureTimestampSource:string;processedTimestampMs:number;elgSequenceId:number;queueWaitMs:number}>=[];
  private bufferResultsTruncated=false;
  private streamWorker:Worker|null=null;
  private streamWarm:{worker:Worker;blob:string|null;createdMs:number;bootedMs:number|null;workerProcessor:boolean|null;error:string|null}|null=null;
  private streamStartup={prewarmed:false,prewarmError:null as string|null,createdMs:null as number|null,bootedMs:null as number|null,workerProcessor:null as boolean|null,startPostedMs:null as number|null,startReceivedMs:null as number|null,readyMs:null as number|null,firstFrameMs:null as number|null,stage:"idle"};

  private streamTrack:MediaStreamTrack|null=null;
  private streamBlob:string|null=null;
  private streamDone:Promise<void>|null=null;
  private streamResolve:(()=>void)|null=null;
  private streamTimeout:number|null=null;
  private streamSummary:Record<string,unknown>|null=null;
  private streamError:string|null=null;
  private streamRoute:string|null=null;
  private streamContextDrops=0;
  private streamContextBoundary=-Infinity;
  private streamTransferSumMs=0;
  private streamTransferMaxMs=0;
  private streamTransfers=0;
  private releaseBufferCanvas(canvas:HTMLCanvasElement|VideoFrame){if(canvas instanceof HTMLCanvasElement)this.bufferPool.push(canvas);else canvas.close();}
  private releaseStream(){
    if(this.streamTimeout!==null)clearTimeout(this.streamTimeout);this.streamTimeout=null;
    this.streamWorker?.terminate();this.streamWorker=null;
    try{this.streamTrack?.stop();}catch{}this.streamTrack=null;
    if(this.streamBlob)URL.revokeObjectURL(this.streamBlob);this.streamBlob=null;
    this.streamResolve?.();this.streamResolve=null;
  }
  private haltStream(){
    if(!this.streamWorker)return;
    if(this.streamStartup.startPostedMs===null){this.releaseStream();return;}
    this.streamWorker.postMessage({type:"stop"});
    if(this.streamTimeout!==null)clearTimeout(this.streamTimeout);
    this.streamTimeout=window.setTimeout(()=>{this.streamError??="Acquisition worker stop timed out";this.releaseStream();},5000);
  }
  private recoverStreamStartup(generation:number,message:string){
    this.streamError=message;
    console.error("[OpenEyeTrack] stream acquisition:",message);
    this.releaseStream();
    // Keep the calibrated model and result-driven recording. Only switch before
    // any stream frame has been delivered, so source clocks never mix.
    if(!this.bufferEnabled||this.bufferFinishing||generation!==this.bufferGeneration||this.bufferStats.callbacks!==0)return;
    if((this.options.elgExecution??"main")!=="main"||typeof this.options.video.requestVideoFrameCallback!=="function")return;
    this.acquisitionFallback=true;
    this.bufferLastMedia=-Infinity;this.bufferLastPresented=null;
    console.warn("[OpenEyeTrack] falling back to buffered video frame acquisition");
    this.startCallbackBuffer(generation);
  }
  private createStreamWorker(){
    const url=new URL(this.assets.streamAcquisitionWorkerUrl);
    const packaged=this.options.assetBaseUrl!==undefined||this.options.assets?.baseUrl!==undefined||this.options.assets?.streamAcquisitionWorkerUrl!==undefined;
    let worker:Worker,blob:string|null=null;
    try{
      if(packaged){
        let entry=url.href;
        if(url.origin!==location.origin){blob=URL.createObjectURL(new Blob(["import "+JSON.stringify(entry)+";"],{type:"text/javascript"}));entry=blob;}
        worker=new Worker(entry,{type:"module"});
      }else worker=new Worker(new URL("../acquisition/stream-acquisition.worker.mjs",import.meta.url),{type:"module"});
    }catch(error){if(blob)URL.revokeObjectURL(blob);throw error;}
    return {worker,blob,createdMs:performance.now(),bootedMs:null as number|null,workerProcessor:null as boolean|null,error:null as string|null};
  }
  private disposeWarmStream(){
    const warm=this.streamWarm;this.streamWarm=null;
    if(warm){warm.worker.terminate();if(warm.blob)URL.revokeObjectURL(warm.blob);}
  }
  private warmStreamWorker(){
    if(this.options.frameAcquisition!=="stream-worker"||this.recording||this.streamWarm)return;
    // Load the packaged module graph during feature preparation; do not clone,
    // transfer or read the camera track until recording actually begins.
    try{
      const warm=this.createStreamWorker();this.streamWarm=warm;
      warm.worker.onmessage=({data:m})=>{
        if(m.type==="booted"){warm.bootedMs=performance.now();warm.workerProcessor=!!m.workerProcessor;}
      };
      warm.worker.onerror=e=>{warm.error=e.message||"Acquisition worker failed during preload";};
      warm.worker.onmessageerror=()=>{warm.error="Acquisition worker preload message could not be deserialised";};
    }catch(error){this.streamStartup.prewarmError=String(error);console.warn("[OpenEyeTrack] stream preload failed",error);}
  }
  private startStream(generation:number){
    const track=(this.options.video.srcObject as MediaStream|null)?.getVideoTracks()[0];
    if(!track)throw Error("No camera track for stream-worker");
    const previous=this.streamWarm;
    if(previous?.error){this.streamStartup.prewarmError=previous.error;this.disposeWarmStream();}
    const warm=this.streamWarm??this.createStreamWorker();
    this.streamStartup.prewarmed=this.streamWarm!==null;
    this.streamWarm=null;
    const {worker,blob}=warm;
    this.streamBlob=blob;
    this.streamStartup.createdMs=warm.createdMs;
    this.streamStartup.bootedMs=warm.bootedMs;
    this.streamStartup.workerProcessor=warm.workerProcessor;
    this.streamStartup.stage="boot";
    this.streamWorker=worker;
    this.streamDone=new Promise<void>(resolve=>{this.streamResolve=resolve;});
    const fail=(message:string)=>{if(this.streamWorker===worker)this.recoverStreamStartup(generation,message);};
    const watch=(stage:string,message:string,ms:number)=>{
      if(this.streamTimeout!==null)clearTimeout(this.streamTimeout);
      this.streamStartup.stage=stage;
      this.streamTimeout=window.setTimeout(()=>fail(message),ms);
    };
    const postSource=()=>{
      if(this.streamWorker!==worker||!this.bufferEnabled||this.bufferFinishing||generation!==this.bufferGeneration||this.streamStartup.startPostedMs!==null)return;
      try{
        this.streamTrack=track.clone();
        const Processor=(globalThis as unknown as {MediaStreamTrackProcessor?:new(o:{track:MediaStreamTrack;maxBufferSize:number})=>{readable:ReadableStream<VideoFrame>}}).MediaStreamTrackProcessor;
        const config={type:"start",consumer:"pull",capacity:this.frameQueue.capacity,recordLimit:0};
        this.streamStartup.startPostedMs=performance.now();
        watch("transfer","Acquisition worker did not acknowledge the camera-source transfer",5000);
        if(Processor){this.streamRoute="window-processor / transferred readable / worker reader";const stream=new Processor({track:this.streamTrack,maxBufferSize:1}).readable;worker.postMessage({...config,stream},[stream]);}
        else{this.streamRoute="worker-processor / transferred track";worker.postMessage({...config,track:this.streamTrack},[this.streamTrack as unknown as Transferable]);}
      }catch(error){fail(String(error));}
    };
    worker.onerror=e=>fail(e.message||"Acquisition worker failed");
    worker.onmessageerror=()=>fail("Acquisition worker message could not be deserialised");
    worker.onmessage=({data:m})=>{
      if(this.streamWorker!==worker){if(m.type==="frame")m.frame.close();return;}
      if(["booted","start-received","ready"].includes(m.type)&&(!this.bufferEnabled||this.bufferFinishing||generation!==this.bufferGeneration))return;
      if(m.type==="booted"){
        this.streamStartup.bootedMs=performance.now();this.streamStartup.workerProcessor=!!m.workerProcessor;
        postSource();return;
      }
      if(m.type==="start-received"){
        this.streamStartup.startReceivedMs=performance.now();
        watch("reader","Acquisition worker acknowledged transfer but did not initialise its reader",5000);
        return;
      }
      if(m.type==="finished"){this.streamSummary=m.stats;if(this.bufferStats.callbacks===0&&!this.bufferFinishing&&this.bufferEnabled)fail("Acquisition worker finished before delivering a frame");else this.releaseStream();return;}
      if(m.type==="error"){fail(String(m.message));return;}
      if(m.type==="ready"){
        this.streamStartup.readyMs=performance.now();
        watch("first-frame","Acquisition worker opened its reader but delivered no frames",5000);
        if(this.bufferEnabled&&!this.bufferFinishing&&generation===this.bufferGeneration)worker.postMessage({type:"pull"});
        return;
      }
      if(m.type!=="frame")return;
      const frame=m.frame as VideoFrame;
      if(!this.bufferEnabled||this.bufferFinishing||generation!==this.bufferGeneration){frame.close();this.bufferStats.cancelled++;return;}
      if(this.streamTimeout!==null)clearTimeout(this.streamTimeout);this.streamTimeout=null;
      this.streamStartup.firstFrameMs??=performance.now();this.streamStartup.stage="running";
      const acquired=m.readEpochMs-performance.timeOrigin, received=performance.now(),s=this.bufferStats;
      const transfer=Math.max(0,performance.timeOrigin+received-m.workerSendEpochMs);
      this.streamTransfers++;this.streamTransferSumMs+=transfer;this.streamTransferMaxMs=Math.max(this.streamTransferMaxMs,transfer);
      s.callbacks++;s.firstCallbackMs??=acquired;s.lastCallbackMs=acquired;
      const next=()=>{if(this.streamWorker===worker&&!this.bufferFinishing&&this.bufferEnabled)worker.postMessage({type:"pull"});};
      if(m.sourceTimestampUs<=this.bufferLastMedia){s.duplicateMediaFrames++;frame.close();next();return;}
      this.bufferLastMedia=m.sourceTimestampUs;
      const capture=this.frameCaptureClock.estimate(m.sourceTimestampUs/1000,acquired,this.core.getLatestVideoCaptureTime());
      // The cached feature/context snapshot is taken at delivery, not exposure.
      // Do not label a frame from before a known trial/calibration transition with the new context.
      if(capture.timeMs<this.streamContextBoundary){this.streamContextDrops++;frame.close();next();return;}
      if(this.detectedFaces!==1||!this.latestFace||!this.latestFeatures){s.noFace++;frame.close();next();return;}
      s.captured++;
      const job={canvas:frame,face:this.latestFace,acquired,capture,mediaMs:m.sourceTimestampUs/1000,id:m.id,features:{...this.latestFeatures},context:this.core.captureResultContext(),landmarkAgeMs:this.lastLandmarkAcquired===null?null:Math.max(0,received-this.lastLandmarkAcquired)};
      if(this.hybridPipeline){
        const started=performance.now();let released=false;
        const release=()=>{if(!released){released=true;frame.close();}};
        try{
          const prepared=this.elgTracker.prepareInput(frame,job.face,true,release);
          const preparedAt=performance.now(),cost=preparedAt-started;
          this.tensorStats.preprocessSumMs+=cost;this.tensorStats.preprocessMaxMs=Math.max(this.tensorStats.preprocessMaxMs,cost);
          if(prepared){
            this.tensorStats.prepared++;
            if(!this.frameQueue.push({...job,prepared,preparedAt,sourceReleased:true})){s.overflowDropped++;this.tensorStats.replaced++;}
            s.maxWaiting=Math.max(s.maxWaiting,this.frameQueue.size);this.tensorStats.maxWaiting=Math.max(this.tensorStats.maxWaiting,this.frameQueue.size);
          }else{this.tensorStats.prepareRejected++;s.rejected++;}
        }catch(error){this.tensorStats.prepareFailed++;s.failed++;console.warn('[OpenEyeTrack] pipelined ELG preprocessing failed',error);}
        finally{release();}
        this.consumeBufferedFrame();
        // Pull credit is returned after copying the pixels, not after inference.
        next();
      }else{
        this.frameQueue.push(job);
        this.consumeBufferedFrame();
      }
    };
    if(warm.bootedMs!==null)postSource();
    else watch("boot","Acquisition worker module did not complete startup",6000);
  }
  getFrameBufferDiagnostics(){return {elgSmoothing:this.options.elgSmoothing??false,gazeFiltering:this.options.gazeFiltering??"offline-adaptive",gazeFilteringDetails:gazeFilteringMetadata(this.options.gazeFiltering),modelTiming:{...this.modelTiming,meanMs:this.modelTiming.count?this.modelTiming.sumMs/this.modelTiming.count:null},mediaPipe:this.faceTracker.getDelegateDiagnostics(),strategy:this.activeFrameAcquisition,requestedStrategy:this.options.frameAcquisition??"camera",acquisitionFallback:this.acquisitionFallback,capacity:this.frameQueue.capacity,overflow:this.frameQueue.overflow,...this.bufferStats,samplingStrategy:this.resultDriven?"elg-result":"camera",automaticRecordingStrategy:this.automaticRecordingStrategy,resultRecorded:this.resultRecorded,resultRecordFailed:this.resultRecordFailed,waiting:this.frameQueue.size,inFlight:Number(this.bufferBusy),resultsTruncated:this.bufferResultsTruncated,elgExecution:this.options.elgExecution??"main",elgPreprocessing:this.options.elgPreprocessing??"paired",tensorPipeline:this.hybridPipeline?{...this.tensorStats,waiting:this.frameQueue.size,inFlight:Number(this.bufferBusy),capacity:1}:null,elgWorker:this.elgWorker?{...this.elgWorker.stats}:null,stream:this.options.frameAcquisition==="stream-worker"?{route:this.streamRoute,error:this.streamError,startup:{...this.streamStartup},worker:this.streamSummary,contextDrops:this.streamContextDrops,contextTiming:"main-thread receipt",landmarkAgeReference:"main-thread receipt",transferCount:this.streamTransfers,transferSumMs:this.streamTransferSumMs,transferMaxMs:this.streamTransferMaxMs,sourceClock:"VideoFrame.timestamp (microseconds); mediaTimestampMs is source-relative clock, not video.currentTime",acquisitionClock:"gaze timestamp: source clock mapped to performance clock, anchored to browser captureTime when consistent; read epoch retained separately; exposure not guaranteed"}:null};}
  getBufferedFrameResults(){return this.bufferResults.map(r=>({...r}));}
  private startFrameBuffer(){
    if((this.options.frameAcquisition!=="buffered"&&this.options.frameAcquisition!=="stream-worker")||this.config.featureModel!=="elg")return;
    if(this.bufferBusy)throw Error("Wait for prior buffered inference to drain before recording again");
    this.elgWorker?.resetStats();this.tensorStats={prepared:0,prepareRejected:0,prepareFailed:0,replaced:0,dispatched:0,cancelled:0,maxWaiting:0,preprocessSumMs:0,preprocessMaxMs:0,waitSumMs:0,waitMaxMs:0};this.bufferStats=newBufferedFrameStats();this.bufferResults=[];this.resultRecorded=0;this.resultRecordFailed=0;this.modelTiming={count:0,sumMs:0,maxMs:0};this.resultFilter.reset();this.bufferFinishing=false;this.bufferResultsTruncated=false;
    this.acquisitionFallback=false;
    this.frameCaptureClock.reset();this.bufferLastMedia=-Infinity;this.bufferLastPresented=null;this.bufferEnabled=true;this.streamContextBoundary=performance.now();
    const generation=++this.bufferGeneration;
    if(this.options.frameAcquisition==="stream-worker"){
      this.streamStartup={prewarmed:false,prewarmError:this.streamStartup.prewarmError,createdMs:null,bootedMs:null,workerProcessor:null,startPostedMs:null,startReceivedMs:null,readyMs:null,firstFrameMs:null,stage:"idle"};
      this.streamSummary=null;this.streamError=null;this.streamRoute=null;this.streamContextDrops=0;this.streamTransfers=0;this.streamTransferSumMs=0;this.streamTransferMaxMs=0;this.streamContextBoundary=performance.now();
      try{this.startStream(generation);}catch(error){this.recoverStreamStartup(generation,String(error));if(!this.acquisitionFallback)throw error;}
      return;
    }
    this.startCallbackBuffer(generation);
  }
  private startCallbackBuffer(generation:number){
    const capture=(now:number,metadata:VideoFrameCallbackMetadata)=>{
      if(!this.bufferEnabled||this.bufferFinishing||generation!==this.bufferGeneration)return;
      this.bufferCallback=this.options.video.requestVideoFrameCallback(capture);
      const s=this.bufferStats,v=this.options.video;
      s.callbacks++;s.firstCallbackMs??=now;s.lastCallbackMs=now;
      if(this.bufferLastPresented!==null)s.browserPresentedGaps+=Math.max(0,metadata.presentedFrames-this.bufferLastPresented-1);
      this.bufferLastPresented=metadata.presentedFrames;
      if(metadata.mediaTime===this.bufferLastMedia){s.duplicateMediaFrames++;return;}
      this.bufferLastMedia=metadata.mediaTime;
      if(this.detectedFaces!==1||!this.latestFace||!v.videoWidth||(this.resultDriven&&!this.latestFeatures)){s.noFace++;return;}
      // Snapshot pixels synchronously; never queue the mutable video element.
      const acquired=performance.now();
      const captureTime=callbackCaptureTime(metadata,acquired);
      if(captureTime.timeMs<this.streamContextBoundary){this.streamContextDrops++;return;}
      const canvas=this.bufferPool.pop()??document.createElement("canvas");
      try{
        if(canvas.width!==v.videoWidth)canvas.width=v.videoWidth;
        if(canvas.height!==v.videoHeight)canvas.height=v.videoHeight;
        const ctx=canvas.getContext("2d");if(!ctx)throw Error("No frame canvas context");
        ctx.drawImage(v,0,0);
      }catch{this.releaseBufferCanvas(canvas);s.captureFailed++;return;}
      const cost=performance.now()-acquired;s.captureSumMs+=cost;s.captureMaxMs=Math.max(s.captureMaxMs,cost);
      s.captured++;
      if(!this.frameQueue.push({canvas,face:this.latestFace,acquired,capture:captureTime,mediaMs:metadata.mediaTime*1000,id:s.callbacks,features:this.resultDriven&&this.latestFeatures?{...this.latestFeatures}:null,context:this.resultDriven?this.core.captureResultContext():null,landmarkAgeMs:this.lastLandmarkAcquired===null?null:Math.max(0,acquired-this.lastLandmarkAcquired)}))s.overflowDropped++;
      s.maxWaiting=Math.max(s.maxWaiting,this.frameQueue.size);
      this.scheduleBufferConsumer();
    };
    this.bufferCallback=this.options.video.requestVideoFrameCallback(capture);
  }
  private scheduleBufferConsumer(){
    if(!this.bufferEnabled||this.bufferBusy||this.bufferTimer!==null||!this.frameQueue.size)return;
    this.bufferTimer=window.setTimeout(()=>{this.bufferTimer=null;this.consumeBufferedFrame();},0);
  }
  private consumeBufferedFrame(){
    if(!this.bufferEnabled||this.bufferBusy)return;
    const job=this.frameQueue.shift();if(!job)return;
    const generation=this.bufferGeneration,s=this.bufferStats;
    this.bufferBusy=true;s.started++;
    const wait=performance.now()-job.acquired;s.queueWaitSumMs+=wait;s.queueWaitMaxMs=Math.max(s.queueWaitMaxMs,wait);
    let sourceReleased=job.sourceReleased??false;
    const releaseSource=()=>{if(!sourceReleased&&!(job.canvas instanceof HTMLCanvasElement)){sourceReleased=true;job.canvas.close();}};
    const run=async()=>{
      try{
        const value=job.prepared&&this.elgWorker
          ? await (()=>{const tensorWait=Math.max(0,performance.now()-(job.preparedAt??performance.now()));this.tensorStats.dispatched++;this.tensorStats.waitSumMs+=tensorWait;this.tensorStats.waitMaxMs=Math.max(this.tensorStats.waitMaxMs,tensorWait);return this.elgWorker!.inferPrepared(job.prepared!,job.acquired,this.mode==="dev");})()
          : this.options.elgExecution==="hybrid"&&this.elgWorker
          ? await (()=>{const prepared=this.elgTracker.prepareInput(job.canvas,job.face,true,releaseSource);return prepared?this.elgWorker!.inferPrepared(prepared,job.acquired,this.mode==="dev"):Promise.resolve(null);})()
          : this.elgWorker&&!(job.canvas instanceof HTMLCanvasElement)
          ? await (()=>{sourceReleased=true;return this.elgWorker!.estimate(job.canvas as VideoFrame,job.face,job.acquired,this.mode==="dev");})()
          : await this.elgTracker.estimate(job.canvas,job.face,true,job.acquired,releaseSource);
        if(value){
          s.completed++;
          if(this.bufferResults.length<50000)this.bufferResults.push({frameId:job.id,mediaTimestampMs:job.mediaMs,acquisitionTimestampMs:performance.timeOrigin+job.acquired,captureTimestampMs:performance.timeOrigin+job.capture.timeMs,captureTimestampSource:job.capture.source,processedTimestampMs:performance.timeOrigin+value.processedTimestampMs,elgSequenceId:value.sequenceId,queueWaitMs:wait});
          else this.bufferResultsTruncated=true;
          if(this.bufferEnabled&&generation===this.bufferGeneration&&this.connected){
            this.latestElg=value;
            if(this.resultDriven&&job.features&&job.context){
              try{
                this.applyElgFeatures(job.features,value);
                // A calibration change invalidates pending jobs; never map with the wrong model.
                const sameCalibration=job.context.calibration?.id===this.calibration.calibrationSummary?.id;
                const measure=this.mode==='dev'&&sameCalibration;
                const modelStarted=measure?performance.now():0;
                const raw=sameCalibration?this.calibration.model.predict(job.features):null;
                if(measure){const ms=performance.now()-modelStarted;this.modelTiming.count++;this.modelTiming.sumMs+=ms;this.modelTiming.maxMs=Math.max(this.modelTiming.maxMs,ms);}
                const filtered=this.applyGazeFilter(raw,this.resultFilter,job.capture.timeMs,JSON.stringify([job.context.trial,job.context.calibration?.id,job.context.calibrationRun,job.context.validationId]),job.context.blink?.blink===true);
                if(this.core.recordElgResult(job.mediaMs,job.acquired,job.id,job.context,job.features,raw,filtered?.gaze??null,filtered?.outlier??null,filtered?.rawDeviationPx??null,job.landmarkAgeMs,job.capture))this.resultRecorded++;
                else this.resultRecordFailed++;
              }catch(error){this.resultRecordFailed++;console.warn('[OpenEyeTrack] result capture failed',error);}
            }
          }
        }else s.rejected++;
      }catch(error){s.failed++;console.warn("[OpenEyeTrack] buffered ELG failed",error);}
      finally{
        if(job.canvas instanceof HTMLCanvasElement){
          if(this.bufferEnabled)this.releaseBufferCanvas(job.canvas);else{job.canvas.width=0;job.canvas.height=0;}
        }else releaseSource();
        this.bufferBusy=false;this.bufferPending=null;
        if(this.hybridPipeline){this.scheduleBufferConsumer();}
        else if(this.activeFrameAcquisition==="stream-worker"){if(this.streamWorker&&this.bufferEnabled&&!this.bufferFinishing&&generation===this.bufferGeneration)this.streamWorker.postMessage({type:"pull"});}
        else this.scheduleBufferConsumer();
      }
    };
    this.bufferPending=run();
  }
  private stopFrameBuffer(){
    this.bufferEnabled=false;this.bufferFinishing=false;++this.bufferGeneration;
    this.haltStream();
    if(this.bufferCallback!==null){this.options.video.cancelVideoFrameCallback(this.bufferCallback);this.bufferCallback=null;}
    if(this.bufferTimer!==null){clearTimeout(this.bufferTimer);this.bufferTimer=null;}
    const cancelled=this.frameQueue.clear();this.bufferStats.cancelled+=cancelled;if(this.hybridPipeline)this.tensorStats.cancelled+=cancelled;
    // Release all idle pixel storage; in-flight canvas is released after inference.
    for(const canvas of this.bufferPool){canvas.width=0;canvas.height=0;}
    this.bufferPool=[];
  }
  private lastProcessedVideoTime = -1;
  private connected = false;
  private recording = false;
  private mode: OpenEyeTrackMode;
  private recordingProfile: OpenEyeTrackRecordingProfile;
  private currentTrial: string | null = null;
  private latestFace: NormalizedLandmark[] | null = null;
  private calibrationFaceReference: {face: NormalizedLandmark[]; features: EyeHeadFeatures; calibrationId: string; distance: number} | null = null;
  private latestFeatures: EyeHeadFeatures | null = null;
  private latestAppearance: AppearanceGazeFeatures | null = null;
  private latestElg: ElgEyeFeatures | null = null;
  private detectedFaces = 0;
  private config: CalibrationConfig;
  private lastRecording: EyeTrackingSample[] = [];
  private messages: OpenEyeTrackMessage[] = [];
  private lightingMonitorEnabled = false;
  private lightingChecks: LightingCheckAttempt[] = [];
  private lightingRecordings: LightingRecording[] = [];
  private lightingBaseline: number|null = null;
  private lightingTimer: number|null = null;
  private lightingCheckAbort: AbortController|null = null;
  private lightingWindows: LightingWindows|null = null;

  constructor(private readonly options: OpenEyeTrackRuntimeOptions) {
    this.automaticRecordingStrategy=options.frameAcquisition===undefined&&options.samplingStrategy===undefined&&(options.elgExecution===undefined||options.elgExecution==="main")&&options.frameBufferOverflow!=="drop-newest";
    const preset=this.automaticRecordingStrategy?defaultElgRecordingOptions(options.video):{};
    // Undefined values forwarded by adapters must not overwrite the preset.
    const supplied=Object.fromEntries(Object.entries(options).filter(([,value])=>value!==undefined)) as OpenEyeTrackRuntimeOptions;
    this.options=options={elgPreprocessing:"paired",...preset,...supplied,...resolveGazeFilteringOptions(supplied)};
    if(options.samplingStrategy!==undefined&&!['camera','elg-result'].includes(options.samplingStrategy))throw Error('Invalid samplingStrategy');
    if(options.samplingStrategy==='elg-result'&&!['buffered','stream-worker'].includes(options.frameAcquisition??'camera'))throw Error('elg-result requires buffered or stream-worker frameAcquisition');
    if(options.frameAcquisition==='stream-worker'&&(options.samplingStrategy!=='elg-result'||(options.frameBufferOverflow??'drop-oldest')!=='drop-oldest'))throw Error('stream-worker requires elg-result and drop-oldest');
    if(options.frameAcquisition!==undefined&&options.frameAcquisition!=="camera"&&options.frameAcquisition!=="buffered"&&options.frameAcquisition!=="stream-worker")throw Error("Invalid frame acquisition strategy");
    if(options.frameAcquisition==="buffered"&&typeof options.video.requestVideoFrameCallback!=="function")throw Error("Buffered acquisition requires requestVideoFrameCallback");
    if(options.elgPreprocessing!==undefined&&!["dual","paired"].includes(options.elgPreprocessing))throw Error("Invalid elgPreprocessing");
    if(options.elgExecution!==undefined&&!["main","worker","hybrid","hybrid-pipeline"].includes(options.elgExecution))throw Error("Invalid elgExecution");
    if((options.elgExecution==="worker"||options.elgExecution==="hybrid"||options.elgExecution==="hybrid-pipeline")&&(options.frameAcquisition!=="stream-worker"||options.samplingStrategy!=="elg-result"))throw Error("ELG worker requires stream-worker and elg-result");
    if(this.hybridPipeline&&(options.frameBufferCapacity??1)!==1)throw Error('hybrid-pipeline requires frameBufferCapacity 1');
    this.frameQueue=new BoundedFrameQueue(options.frameBufferCapacity??(options.frameAcquisition==="stream-worker"?1:3),options.frameBufferOverflow??"drop-oldest",job=>{if(job.prepared)this.elgTracker.discardPrepared(job.prepared);if(!job.sourceReleased)this.releaseBufferCanvas(job.canvas);});
    this.mode = options.mode ?? (options.recordDiagnostics ? "dev" : "normal");
    this.recordingProfile = options.recordingProfile ?? (this.mode === "dev" ? "extended" : "standard");
    if(this.mode==="normal"&&this.recordingProfile==="extended")throw new Error("Extended recording requires development mode.");
    const assetConfig: OpenEyeTrackAssetConfig = { ...options.assets };
    if (options.assetBaseUrl && assetConfig.baseUrl === undefined) assetConfig.baseUrl = options.assetBaseUrl;
    this.assets = resolveOpenEyeTrackAssets(assetConfig);
    const usePackagedWorker =
      options.assetBaseUrl !== undefined ||
      assetConfig.baseUrl !== undefined ||
      assetConfig.faceLandmarkerWorkerUrl !== undefined;
    if (options.mediaPipeDelegate !== undefined && !["CPU", "GPU"].includes(options.mediaPipeDelegate)) throw Error("Invalid mediaPipeDelegate");
    this.faceTracker = new FaceFeatureTracker({
      delegate: options.mediaPipeDelegate ?? "CPU",
      maxHz: options.mediaPipeMaxHz,
      diagnostics: this.mode === "dev",
      mediapipeWasmBaseUrl: this.assets.mediapipeWasmBaseUrl,
      faceLandmarkerModelUrl: this.assets.faceLandmarkerModelUrl,
      workerUrl: usePackagedWorker ? this.assets.faceLandmarkerWorkerUrl : undefined
    });
    this.appearanceTracker = new AppearanceGazeTracker({
      mobileOneModelUrl: this.assets.mobileOneModelUrl,
      resnet34ModelUrl: this.assets.resnet34ModelUrl,
      ortWasmBaseUrl: this.assets.ortWasmBaseUrl
    });
    this.elgTracker = new ElgEyeTracker({
      diagnostics: this.mode === "dev",
      preprocessing: options.elgPreprocessing,
      smoothing:options.elgSmoothing,
      modelUrl: this.assets.elgModelUrl,
      ortWasmBaseUrl: this.assets.ortWasmBaseUrl
    });
    this.elgWorker=(options.elgExecution==="worker"||options.elgExecution==="hybrid"||options.elgExecution==="hybrid-pipeline")?new ElgWorkerClient(options.assetBaseUrl!==undefined||options.assets?.baseUrl!==undefined||options.assets?.elgWorkerUrl!==undefined?this.assets.elgWorkerUrl:null,this.assets.elgModelUrl,this.assets.ortWasmBaseUrl,options.elgPreprocessing??"paired",options.elgSmoothing??false):null;
    this.config = cloneConfig(options.calibrationConfig ?? defaultCalibrationConfig());
    this.sessionData = options.sessionData ?? new SessionDataManager();
    this.lightingMonitorEnabled = options.continuousLightingMonitoring === true;
    this.sessionData.setLightingQualityProvider(() => this.getLightingQualityData());
    this.core = new OpenEyeTrack(options.video, {mode:this.mode,recordingProfile:this.recordingProfile});
    this.updateRecordingMetadata();
    this.blinkDetector = options.blinkDetection === false ? null : new EarBlinkDetector();
    if (options.calibrationTarget) {
      this.calibrationTarget = options.calibrationTarget;
    } else {
      this.setupUi = new DefaultSetupUI(options.video);
      this.calibrationTarget = this.setupUi.target;
    }
    this.calibration = new CalibrationController(this.calibrationTarget, this.config, this.sessionData);
  }

  getMode(): OpenEyeTrackMode { return this.mode; }
  getRecordingProfile(): OpenEyeTrackRecordingProfile { return this.recordingProfile; }
  setRecordingOptions(mode: OpenEyeTrackMode, profile: OpenEyeTrackRecordingProfile = mode === "dev" ? "extended" : "standard"): void {
    if(this.recording) throw new Error("Cannot change recording options during recording.");
    this.core.setRecordingOptions(mode,profile);
    this.mode=mode;this.recordingProfile=profile;
    this.faceTracker.setDiagnosticsEnabled(mode==="dev");
    this.elgTracker.setDiagnosticsEnabled(mode==="dev");
    this.updateRecordingMetadata();
  }
  private updateRecordingMetadata():void {
    this.sessionData.setRecordingConfiguration({schemaVersion:RECORDING_SCHEMA_VERSION,mode:this.mode,recordingProfile:this.recordingProfile,elgAcquisitionMode:this.elgTracker.activeAcquisitionMode,elgSmoothing:this.options.elgSmoothing,gazeFiltering:gazeFilteringMetadata(this.options.gazeFiltering)});
  }
  async initialize(): Promise<void> {
    await this.faceTracker.initialize();
  }

  async start(config: CameraConfig = {}): Promise<MediaTrackSettings> {
    return this.setConnectionState(true, config);
  }

  stop(): void {
    void this.setConnectionState(false);
  }

  async setConnectionState(connected: true, config?: CameraConfig): Promise<MediaTrackSettings>;
  async setConnectionState(connected: false, config?: CameraConfig): Promise<false>;
  async setConnectionState(connected: boolean, config: CameraConfig = {}): Promise<MediaTrackSettings | false> {
    if (connected) {
      if (this.connected) return this.options.video.srcObject
        ? (this.options.video.srcObject as MediaStream).getVideoTracks()[0]?.getSettings() ?? {}
        : {};
      await this.initialize();
      const settings = await this.core.start(config);
      this.sessionData.setCameraSettings(settings);
      this.connected = true;
      this.lightingBaseline = null;
      this.blinkDetector?.reset();
      this.lastBlinkResultId = null;
      this.core.setBlinkObservation(this.blinkDetector?.getObservation()??null);
      this.lastProcessedVideoTime = -1;
      this.schedulePipeline();
      return settings;
    }
    if (this.animationId !== null) cancelAnimationFrame(this.animationId);
    this.animationId = null;
    this.lightingCheckAbort?.abort();
    this.stopLightingMonitoring();
    this.stopFrameBuffer();
    this.disposeWarmStream();
    this.connected = false;
    this.blinkDetector?.stopRecording();
    this.core.setBlinkObservation(null);
    this.recording = false;
    this.core.setResultRecording(false);
    this.calibrationFaceReference = null;
    this.elgWorker?.close();
    this.faceTracker.close();
    this.core.stop();
    this.gazeFilter.reset();this.resultFilter.reset();
    this.latestFace = null;
    this.latestFeatures = null;
    this.latestAppearance = null;
    this.latestElg = null;
    this.detectedFaces = 0;
    this.setupUi?.hide();
    return false;
  }

  isConnected(): boolean { return this.connected; }

  close(): void { this.stop(); }

  setCalibrationConfig(config: CalibrationConfig): void {
    if(this.recording&&config.featureModel!==this.config.featureModel)throw Error("Stop recording before changing the eye feature model.");
    this.config = cloneConfig(config);
    this.calibration.setConfig(this.config);
  }

  getCalibrationConfig(): CalibrationConfig { return cloneConfig(this.config); }

  async calibrate(options: Omit<OpenEyeTrackSetupOptions, "validate"> = {}): Promise<CalibrationSummary> {
    if (!this.connected) throw new Error("OpenEyeTrack is not connected. Start the camera first.");
    if (options.config) this.setCalibrationConfig(options.config);
    await this.prepareFeatureModel();
    // Sample actual calibration poses, not the pre-calibration positioning
    // screen or validation. Keep landmarks local; select a real mesh closest
    // to the robust calibration pose instead of averaging facial geometry.
    this.calibrationFaceReference = null;
    const candidates: Array<{face: NormalizedLandmark[]; features: EyeHeadFeatures}> = [];
    let lastFace: NormalizedLandmark[] | null = null;
    let lastCapture = -Infinity;
    const summary = await this.calibration.calibrate(
      () => {
        const stamp = performance.now();
        if (this.options.retainCalibrationFaceReference && this.detectedFaces === 1 &&
            this.latestFace && this.latestFeatures && this.latestFace !== lastFace &&
            stamp - lastCapture >= 250 && candidates.length < 512) {
          lastFace = this.latestFace;
          lastCapture = stamp;
          candidates.push({face: this.latestFace.map(p => ({...p})), features: {...this.latestFeatures}});
        }
        return this.latestFeatures;
      },
      options.beforeRound,
      options.beforePursuit
    );
    if (summary.headPoseReference) {
      let best = Infinity;
      for (const candidate of candidates) {
        const distance = headPoseDistance(candidate.features, summary.headPoseReference);
        if (distance !== null && Number.isFinite(distance) && distance < best) {
          best = distance;
          this.calibrationFaceReference = {...candidate, calibrationId: summary.id, distance};
        }
      }
    }
    this.streamContextBoundary=performance.now();this.core.setCalibrationSummary(summary);
    this.core.setCalibrationRun(this.sessionData.currentCalibrationRun);
    this.gazeFilter.reset();this.resultFilter.reset();
    return summary;
  }

  async validate(): Promise<ValidationResult> {
    if (!this.calibration.model.calibrated) throw new Error("Calibrate before validation.");
    const result = await this.calibration.validate(() => this.latestFeatures);
    this.streamContextBoundary=performance.now();this.core.setValidationResult(result,this.sessionData.currentValidationRun);
    this.gazeFilter.reset();this.resultFilter.reset();
    return result;
  }

  async recalibrateTargets(points: ValidationPointResult[]): Promise<CalibrationSummary> {
    this.calibrationFaceReference = null;
    const summary = await this.calibration.recalibrateTargets(() => this.latestFeatures, points);
    this.streamContextBoundary=performance.now();this.core.setCalibrationSummary(summary);
    this.core.setCalibrationRun(this.sessionData.currentCalibrationRun);
    this.gazeFilter.reset();this.resultFilter.reset();
    return summary;
  }

  exportSavedCalibration(): SavedCalibration | null {
    return this.calibration.exportSavedCalibration();
  }

  restoreSavedCalibration(saved: SavedCalibration): void {
    this.calibrationFaceReference = null;
    this.calibration.restoreSavedCalibration(saved);
    this.config = cloneConfig(saved.config);
    const summary = this.calibration.calibrationSummary;
    if (summary) {this.streamContextBoundary=performance.now();this.core.setCalibrationSummary(summary);this.sessionData.recordRestoredCalibration(summary);}
    this.core.setCalibrationRun(this.sessionData.currentCalibrationRun);
    this.gazeFilter.reset();this.resultFilter.reset();
  }

  async runSetupProcedure(options: OpenEyeTrackSetupOptions = {}): Promise<OpenEyeTrackSetupResult> {
    if (!this.connected) throw new Error("OpenEyeTrack is not connected. Start the camera first.");

    const uiMode = options.ui ?? (this.options.calibrationTarget ? "none" : "default");
    if (uiMode === "none") {
      const calibration = await this.calibrate(options);
      const validation = options.validate === false ? null : await this.validate();
      return { RESULT: "CALIBRATION_OK", calibration, validation };
    }

    const ui = this.ensureSetupUi();
    const config = cloneConfig(options.config ?? this.config);
    const totalRuns = config.headPoseCount === undefined && config.headPoseVariation
      ? 5 : Math.max(1, Math.min(5, Math.round(config.repetitions)));
    const willValidate = options.validate !== false;
    const nominalRoundMs = config.points * (config.settleMs + config.sampleMs);
    let roundStartedMs: number | null = null;
    let completedRoundMs = 0, completedRounds = 0;
    const finishRound = () => {
      if (roundStartedMs === null) return;
      completedRoundMs += Math.max(0, performance.now() - roundStartedMs);
      completedRounds++;
      roundStartedMs = null;
    };
    const estimatedRoundMs = () => completedRounds
      ? completedRoundMs / completedRounds : nominalRoundMs;

    try {
      await ui.intro(
        config,
        () => this.latestFeatures,
        () => this.detectedFaces
      );

      if(this.options.lightingCheck !== false && !await this.runLightingCheck())throw new OpenEyeTrackSetupCancelledError();
      const baselineFace = cloneLandmarks(this.latestFace);
      if (!baselineFace) throw new Error("Could not capture a neutral face reference for calibration.");

      ui.showProgress("Preparing eye tracking…");

      const calibration = await this.calibrate({
        config,
        beforeRound: async (round, pose) => {
          finishRound();
          if (round === 0) {
            await ui.fixationInstructions(config, totalRuns, willValidate);
          } else {
            await ui.roundBreak(round, totalRuns,
              (totalRuns - round + (willValidate ? 1 : 0)) * estimatedRoundMs());
          }
          if (options.beforeRound) {
            await options.beforeRound(round, pose);
          } else if ((config.headPoseCount ?? (config.headPoseVariation ? 5 : 1)) > 1 && round > 0) {
            await ui.guidePose(
              round,
              totalRuns,
              pose,
              baselineFace,
              () => this.latestFace
            );
          }
          ui.showCalibration(round, totalRuns, pose);
          roundStartedMs = performance.now();
        },
        beforePursuit: async () => {
          finishRound();
          if (options.beforePursuit) {
            await options.beforePursuit();
            ui.showCalibration(0, 1, "centre");
            return;
          }

          if ((config.headPoseCount ?? 1) > 1) {
            await ui.guidePose(
              Math.max(0, totalRuns - 1),
              totalRuns,
              "centre",
              baselineFace,
              () => this.latestFace
            );
          }
          await ui.promptPursuit();
        }
      });

      finishRound();
      let validation: ValidationResult | null = null;
      if (willValidate) {
        await ui.validationInstructions(estimatedRoundMs());
        validation = await this.validate();
      }

      await ui.results(validation);
      return { RESULT: "CALIBRATION_OK", calibration, validation };
    } catch (error) {
      if (error instanceof OpenEyeTrackSetupCancelledError) {
        ui.hide();
        throw error;
      }
      await ui.error(error);
      throw error;
    }
  }

  async startSetup(options: OpenEyeTrackSetupOptions = {}): Promise<OpenEyeTrackSetupResult> {
    return this.runSetupProcedure(options);
  }

  private ensureSetupUi(): DefaultSetupUI {
    if (!this.setupUi) this.setupUi = new DefaultSetupUI(this.options.video, this.calibrationTarget);
    return this.setupUi;
  }

  startRecording(): void {
    if(this.resultDriven&&this.config.featureModel!=='elg')throw Error('elg-result requires ELG');
    if(this.bufferBusy||this.streamWorker)throw Error('Wait for prior inference and acquisition to drain');
    if(typeof this.options.gazeFiltering === "string")this.resetGazeFilter();
    this.updateRecordingMetadata();
    this.core.setResultRecording(this.resultDriven);
    this.blinkDetector?.startRecording();
    this.core.setBlinkObservation(this.blinkDetector?.getObservation()??null);
    this.core.startRecording();
    this.recording = true;
    try{this.startFrameBuffer();this.startLightingMonitoring();}catch(error){this.stopRecording();throw error;}
  }

  /** No pixel arrays, frame references or facial landmarks are exported. */
  getLightingQualityData(): LightingQualityData {
    return {version:LIGHTING_QUALITY_VERSION,monitoringEnabled:this.lightingMonitorEnabled,intervalMs:LIGHTING_SETTINGS.monitoringIntervalMs,windowMs:LIGHTING_SETTINGS.windowMs,
      checks:this.lightingChecks.map(c=>({...c})),recordings:this.lightingRecordings.map(r=>({...r,summary:summarizeLightingRecording(r.windows),windows:r.windows.map(w=>({...w}))}))};
  }
  getContinuousLightingMonitoring():boolean{return this.lightingMonitorEnabled;}
  setContinuousLightingMonitoring(enabled:boolean):void {
    if(this.recording)throw new Error("Lighting monitoring cannot change during recording.");
    this.lightingMonitorEnabled=enabled;
  }
  private lightingSample(sampler:LightingSampler):LightingReading|null {
    if(!this.connected||document.hidden||this.detectedFaces!==1||!this.latestFace||!this.latestFeatures||
      this.lastLandmarkAcquired===null||performance.now()-this.lastLandmarkAcquired>LIGHTING_SETTINGS.maxLandmarkAgeMs)return null;
    const f=this.latestFeatures;
    return sampler.sample(this.options.video,this.latestFace,f.headYaw,f.headPitch,f.headRoll);
  }
  /** Setup measurement is advisory; missing observations are not a poor-lighting score. */
  async measureLighting(signal?:AbortSignal):Promise<LightingCheck> {
    if(!this.connected)throw new Error("Start the camera before checking lighting.");
    const sampler=new LightingSampler(),started=performance.now(),readings:LightingReading[]=[];
    let attempted=0;
    for(let slot=0;slot<LIGHTING_SETTINGS.setupSlots;slot++){
      if(signal?.aborted)break;
      const wait=started+slot*LIGHTING_SETTINGS.setupIntervalMs-performance.now();
      if(wait>0)await new Promise<void>(resolve=>setTimeout(resolve,wait));
      if(signal?.aborted||!this.connected)break;
      if(performance.now()-started>LIGHTING_SETTINGS.setupSlots*LIGHTING_SETTINGS.setupIntervalMs)break;
      attempted++;const r=this.lightingSample(sampler);if(r)readings.push(r);
    }
    return {startedUnixMs:performance.timeOrigin+started,endedUnixMs:performance.timeOrigin+performance.now(),...summarizeLighting(readings,LIGHTING_SETTINGS.setupSlots,attempted)};
  }
  /** Returns false when the participant cancels. Low scores never block calibration. */
  async runLightingCheck():Promise<boolean>{
    if(!this.connected)throw new Error("Start the camera before checking lighting.");
    if(this.lightingCheckAbort)throw new Error("A lighting check is already running.");
    const controller=new AbortController();this.lightingCheckAbort=controller;
    try{
      return await showLightingCheck(this.options.video,signal=>this.measureLighting(signal),attempt=>{
        this.lightingChecks.push(attempt);
        if(attempt.decision==="continue")this.lightingBaseline=attempt.coverage>=LIGHTING_SETTINGS.minimumSetupCoverage?attempt.eyeMedian:null;
      },controller.signal);
    }finally{if(this.lightingCheckAbort===controller)this.lightingCheckAbort=null;}
  }
  private startLightingMonitoring():void {
    if(!this.lightingMonitorEnabled)return;
    const sampler=new LightingSampler();
    const windows=new LightingWindows(performance.timeOrigin+performance.now(),this.lightingBaseline);
    this.lightingWindows=windows;this.lightingRecordings.push(windows.recording);
    const tick=()=>{
      if(!this.recording||this.lightingWindows!==windows)return;
      windows.observe(performance.timeOrigin+performance.now(),this.lightingSample(sampler));
      const elapsed=performance.timeOrigin+performance.now()-windows.recording.startedUnixMs;
      const step=LIGHTING_SETTINGS.monitoringIntervalMs;
      const next=(Math.floor(elapsed/step)+1)*step+step/2;
      this.lightingTimer=window.setTimeout(tick,Math.max(0,next-elapsed));
    };
    this.lightingTimer=window.setTimeout(tick,LIGHTING_SETTINGS.monitoringIntervalMs/2);
  }
  private stopLightingMonitoring():void {
    if(this.lightingTimer!==null){clearTimeout(this.lightingTimer);this.lightingTimer=null;}
    this.lightingWindows?.finish(performance.timeOrigin+performance.now());this.lightingWindows=null;
  }

  /** Wait for newly recorded, finite gaze rather than camera delivery alone. */
  async waitForRecordingReady(timeoutMs=25000):Promise<void>{
    const deadline=performance.now()+timeoutMs;
    while(this.recording&&performance.now()<deadline){
      const sample=this.core.getLastSample();
      if(this.core.getSampleCount()>=3&&sample&&Number.isFinite(sample.gazeX)&&Number.isFinite(sample.gazeY))return;
      await new Promise<void>(resolve=>setTimeout(resolve,50));
    }
    throw Error("No valid gaze samples recorded after setup"+(this.streamError?": "+this.streamError:""));
  }

  /** Stop accepting frames, then finish all retained frames before closing the recording. */
  async finishRecording():Promise<EyeTrackingSample[]>{
    this.stopLightingMonitoring();
    if(this.resultDriven&&this.bufferEnabled){
      this.bufferFinishing=true;
      if(this.activeFrameAcquisition==="stream-worker"){this.haltStream();await this.streamDone;}
      if(this.bufferCallback!==null){this.options.video.cancelVideoFrameCallback(this.bufferCallback);this.bufferCallback=null;}
      while(this.bufferBusy||this.frameQueue.size){
        if(this.bufferPending)await this.bufferPending;
        else {if(this.bufferTimer!==null){clearTimeout(this.bufferTimer);this.bufferTimer=null;}this.consumeBufferedFrame();if(this.bufferPending)await this.bufferPending;}
      }
    }
    return this.stopRecording();
  }
  stopRecording(): EyeTrackingSample[] {
    if(!this.recording)return [...this.lastRecording];
    this.stopLightingMonitoring();
    this.stopFrameBuffer();
    this.blinkDetector?.stopRecording();
    const samples = this.core.stopRecording();
    this.core.setResultRecording(false);
    this.recording = false;
    this.lastRecording = this.options.gazeFiltering === "offline-adaptive" ? offlineAdaptiveGazeFilter(samples) : samples;
    return [...this.lastRecording];
  }

  setRecordingState(recording: boolean): boolean {
    if (recording && !this.recording) this.startRecording();
    else if (!recording && this.recording) this.stopRecording();
    return this.recording;
  }

  isRecordingEnabled(): boolean { return this.recording; }

  checkRecording(): boolean { return this.recording; }

  getRecordingData(): EyeTrackingSample[] { return [...this.lastRecording]; }

  getBlinkEvents() { return this.blinkDetector?.getEvents()??[]; }
  getBlinkSettings() { return this.blinkDetector?.getSettings()??null; }

  setTrial(trialId: string | null): void {
    this.streamContextBoundary=performance.now();
    this.currentTrial = trialId;
    this.core.setTrial(trialId);
  }

  sendMessage(message: string): void {
    const timestamp = performance.timeOrigin + performance.now();
    this.messages.push({ timestamp, message, trial: this.currentTrial });
    this.core.mark(message);
  }

  message(message: string): void { this.sendMessage(message); }

  mark(message: string | null): void {
    if (message === null) { this.core.mark(null); return; }
    this.sendMessage(message);
  }

  getMessages(): OpenEyeTrackMessage[] { return this.messages.map(m => ({ ...m })); }

  clearMessages(): void { this.messages = []; }

  getLastGazePosition(): [number, number] | null {
    const gaze = this.core.getLatestGaze();
    return gaze ? [gaze.x, gaze.y] : null;
  }

  getPosition(): [number, number] | null { return this.getLastGazePosition(); }

  getLastSample(): EyeTrackingSample | null { return this.core.getLastSample(); }

  newestFloatSample(): EyeTrackingSample | null { return this.getLastSample(); }

  getLatestFeatures(): EyeHeadFeatures | null { return this.latestFeatures ? { ...this.latestFeatures } : null; }

  /** Not included in session exports. Caller must not persist the landmarks. */
  getCalibrationFaceReference() {
    const ref = this.calibrationFaceReference;
    return ref ? {...ref, face: ref.face.map(p => ({...p})), features: {...ref.features}} : null;
  }

  getLatestFace(): NormalizedLandmark[] | null { return this.latestFace ? this.latestFace.map(p => ({ ...p })) : null; }

  getDetectedFaces(): number { return this.detectedFaces; }

  getSampleCount(): number { return this.core.getSampleCount(); }

  getAssetUrls(): ResolvedOpenEyeTrackAssets { return { ...this.assets }; }

  async drain(): Promise<void> { await this.bufferPending; if(!this.bufferEnabled||this.bufferFinishing)await this.streamDone; await this.elgTracker.drain(); }

  private applyGazeFilter(raw:GazePrediction|null,filter:AdaptiveGazeFilter,timestamp=performance.now(),context="",blink=false){
    const mode=this.options.gazeFiltering;
    if(!raw){if(mode==="low-latency"||mode==="balanced")filter.motion.reset();return null;}
    if(mode===true)return filter.filter(raw);
    const gaze=mode==="low-latency"||mode==="balanced"?filter.motion.filter(raw,timestamp,context,blink,mode):raw;
    return {gaze,outlier:null,rawDeviationPx:null};
  }

  getGazeFilteringMode(): GazeFilteringOption { return this.options.gazeFiltering ?? "offline-adaptive"; }
  setGazeFilteringMode(mode: GazeFilteringMode): void {
    if(this.recording)throw Error("Gaze filtering cannot change during recording");
    if(!GAZE_FILTER_MODES.includes(mode))throw Error("Invalid gazeFiltering mode");
    this.options.gazeFiltering=mode;
    this.resetGazeFilter();
    this.updateRecordingMetadata();
  }

  resetGazeFilter(): void { this.gazeFilter.reset();this.resultFilter.reset(); }

  getFeatureModel(): CalibrationConfig["featureModel"] { return this.config.featureModel; }

  getAcquisitionMode(): string { return this.elgTracker.activeAcquisitionMode; }

  getObservedFps(): number | null { return this.core.getObservedFps(); }

  getFrameDiagnostics() { return this.core.getFrameDiagnostics(); }

  onGaze(listener: Parameters<OpenEyeTrack["onGaze"]>[0]): () => void { return this.core.onGaze(listener); }

  hasCalibration(): boolean { return this.core.hasCalibration(); }

  getValidationMetrics() { return this.core.getValidationMetrics(); }

  downloadCalibrationData(): void { this.sessionData.downloadCalibration(); }

  downloadValidationData(): void { this.sessionData.downloadValidation(); }

  downloadSessionMetadata(): void { this.sessionData.downloadMetadata(); }

  /** Diagnostic benchmark only: warm up the real feature model without fitting a gaze calibration. */
  async prepareUncalibratedBenchmark(): Promise<void> {
    if (!this.connected || this.recording) throw Error("Connect camera before benchmark preparation");
    await this.prepareFeatureModel();
  }

  private async prepareFeatureModel(): Promise<void> {
    this.latestAppearance = null;
    this.latestElg = null;
    this.elgTracker.reset();
    if (this.config.featureModel === "elg") {
      this.warmStreamWorker();
      await this.elgTracker.initialize();
      if(this.elgWorker)await this.elgWorker.initialize(this.mode==="dev");
      await this.waitForFace();
      if (!this.latestFace) throw new Error("No face landmarks are currently available.");
      this.latestElg = await this.elgTracker.estimate(this.options.video, this.latestFace, true);
      if (!this.latestElg) throw new Error("ELG loaded but did not produce initial eye landmarks.");
      await this.waitFor(() => this.latestFeatures?.elgSequenceId !== null, 2500);
    } else {
      await this.appearanceTracker.setModel(this.config.featureModel);
      if (this.config.featureModel !== "mediapipe") {
        await this.waitForFace();
        if (this.latestFace) this.latestAppearance = await this.appearanceTracker.estimate(this.options.video, this.latestFace, true);
      }
    }
  }

  private async waitForFace(): Promise<void> {
    await this.waitFor(() => this.latestFace !== null, 5000);
  }

  private async waitFor(test: () => boolean, timeoutMs: number): Promise<void> {
    const started = performance.now();
    while (!test()) {
      if (performance.now() - started > timeoutMs) throw new Error("Timed out waiting for eye-tracking features.");
      await new Promise<void>(resolve => setTimeout(resolve, 25));
    }
  }

  private schedulePipeline(): void {
    if (!this.connected) return;
    const videoTime = this.options.video.currentTime;
    if (videoTime !== this.lastProcessedVideoTime) {
      this.lastProcessedVideoTime = videoTime;
      this.processFrame();
    }
    this.animationId = requestAnimationFrame(() => this.schedulePipeline());
  }

  private processFrame(): void {
    const diagnostics = this.mode === "dev";
    const detectStarted = performance.now();
    const pipelineStarted = diagnostics ? detectStarted : 0;
    const result = this.faceTracker.detect(this.options.video, detectStarted);
    const mediaPipeDetectMs = diagnostics ? performance.now() - detectStarted : null;
    // No extra inference, image capture or per-camera-frame landmark maths.
    const detector=this.blinkDetector;
    if(detector){
      if(result && result.sequenceId!==this.lastBlinkResultId){
        this.lastBlinkResultId=result.sequenceId;
        const age=performance.now()-result.acquisitionTimestampMs;
        const ears=result.faceLandmarks.length===1&&age<=BLINK_SETTINGS.maxObservationGapMs
          ?computeEyeAspectRatios(result.faceLandmarks[0],this.options.video.videoWidth,this.options.video.videoHeight):[null,null];
        detector.observe(result.sequenceId,performance.timeOrigin+result.acquisitionTimestampMs,ears[0],ears[1],this.currentTrial);
      }
      detector.expire(performance.timeOrigin+performance.now());
      this.core.setBlinkObservation(detector.getObservation());
    }
    let elgEnqueueMs: number | null = null;
    let featureExtractionMs: number | null = null;
    let gazePredictionMs: number | null = null;

    let raw: GazePrediction | null = null;
    let filtered: GazePrediction | null = null;

    if (result) {
      this.lastLandmarkAcquired=result.acquisitionTimestampMs;
      this.detectedFaces = result.faceLandmarks.length;
      const face = result.faceLandmarks[0];
      if (face) {
        this.latestFace = face;
        if (this.config.featureModel === "elg") {
          const started = diagnostics ? performance.now() : 0;
          if(!this.bufferEnabled)void this.elgTracker.estimate(this.options.video, face).then(value => {
            if (value && !this.bufferEnabled && this.connected) this.latestElg = value;
          });
          if(diagnostics) elgEnqueueMs = performance.now() - started;
        } else {
          void this.appearanceTracker.estimate(this.options.video, face).then(value => {
            if (value) this.latestAppearance = value;
          });
        }

        const matrix = result.facialTransformationMatrixes?.[0]?.data;
        const featureStarted = diagnostics ? performance.now() : 0;
        this.latestFeatures = extractEyeHeadFeatures(face, matrix ? Array.from(matrix) : undefined);
        if(diagnostics) featureExtractionMs = performance.now() - featureStarted;
        this.mergeModelFeatures();

        this.core.setFeatures(this.latestFeatures);
        const gazeStarted = diagnostics ? performance.now() : 0;
        raw = this.latestFeatures ? this.calibration.model.predict(this.latestFeatures) : null;
        const filterResult = this.applyGazeFilter(raw,this.gazeFilter,this.latestFeatures?.elgAcquisitionTimestampMs??performance.now(),JSON.stringify([this.currentTrial,this.calibration.calibrationSummary?.id]),this.blinkDetector?.getObservation()?.blink===true);
        filtered = filterResult?.gaze ?? null;
        if(diagnostics) gazePredictionMs = performance.now() - gazeStarted;
        this.core.setGaze(raw, filtered, filterResult?.outlier ?? null, filterResult?.rawDeviationPx ?? null);
      } else this.clearFrame();
    }

    if(diagnostics) this.core.setPipelineDiagnostics({
      totalMs: performance.now() - pipelineStarted,
      mediaPipeDetectMs,
      elgEnqueueMs,
      featureExtractionMs,
      gazePredictionMs,
      overlayRenderMs: null,
      elgAcquisitionMode: this.elgTracker.activeAcquisitionMode
    });

    this.options.onFrame?.({
      timestamp: performance.timeOrigin + performance.now(),
      face: this.latestFace,
      features: this.latestFeatures,
      rawGaze: raw,
      gaze: filtered,
      detectedFaces: this.detectedFaces
    });
  }

  private mergeModelFeatures(): void {
    if (!this.latestFeatures) return;
    if (this.config.featureModel === "elg" && this.latestElg) {
      const e = this.latestElg;
      this.applyElgFeatures(this.latestFeatures,e);
    } else if (this.config.featureModel !== "mediapipe" && this.latestAppearance) {
      this.latestFeatures.appearanceGazeYaw = this.latestAppearance.yaw;
      this.latestFeatures.appearanceGazePitch = this.latestAppearance.pitch;
    }
  }
  private applyElgFeatures(features:EyeHeadFeatures,e:ElgEyeFeatures):void{
      Object.assign(features, {
        elgLeftRelX: e.leftRelX, elgLeftRelY: e.leftRelY,
        elgRightRelX: e.rightRelX, elgRightRelY: e.rightRelY,
        elgConfidence: (e.leftConfidence + e.rightConfidence) / 2,
        elgLeftConfidence: e.leftConfidence, elgRightConfidence: e.rightConfidence,
        elgInferenceMs: this.mode === "dev" ? e.inferenceMs : null, elgTimestampMs: e.timestampMs,
        elgAgeMs: this.mode === "dev" ? Math.max(0, performance.now() - e.acquisitionTimestampMs) : null,
        elgSequenceId: e.sequenceId, elgAcquisitionTimestampMs: e.acquisitionTimestampMs,
        elgProcessedTimestampMs: e.processedTimestampMs, elgLatencyMs: e.latencyMs,
        elgQueueDepth: this.mode === "dev" ? (this.bufferEnabled&&this.elgWorker?this.elgWorker.queueDepth:this.elgTracker.queueDepth) : null,
        elgLeftRelXRaw: e.leftRelXRaw, elgLeftRelYRaw: e.leftRelYRaw,
        elgRightRelXRaw: e.rightRelXRaw, elgRightRelYRaw: e.rightRelYRaw,
        elgBinocularReliability: e.binocularReliability
      });
  }

  private clearFrame(): void {
    this.latestFace = null;
    this.latestFeatures = null;
    this.core.setFeatures(null);
    this.core.setGaze(null);
    this.gazeFilter.reset();this.resultFilter.reset();
  }
}


function cloneConfig(config: CalibrationConfig): CalibrationConfig {
  return {
    ...config,
    target: { ...config.target },
    model: { ...config.model },
    smoothPursuit: config.smoothPursuit ? { ...config.smoothPursuit } : undefined
  };
}




