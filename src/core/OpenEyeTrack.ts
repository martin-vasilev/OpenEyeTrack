import { callbackCaptureTime } from "../acquisition/FrameCaptureClock.mjs";
import { BLINK_SETTINGS, type BlinkObservation } from "../qc/EarBlinkDetector";
import type { OpenEyeTrackMode, OpenEyeTrackRecordingProfile, OpenEyeTrackRecordingOptions } from "./RecordingMode";
import { Camera, type CameraConfig } from "../camera/Camera";
import { Recorder } from "../recording/Recorder";
import type { EyeTrackingSample, FrameCaptureEstimate } from "../types/Sample";
import type { EyeHeadFeatures } from "../features/EyeHeadFeatures";
import type { GazePrediction } from "../calibration/LinearGazeModel";
import type { CalibrationSummary, ValidationResult } from "../calibration/CalibrationController";
import { headPoseDistance } from "../qc/CalibrationHeadPose";
import { getMediaPipeDiagnostics } from "../features/MediaPipeDiagnostics";
import { getElgDiagnostics } from "../features/ElgDiagnostics";
import { monotonicToUnixMs } from "./SessionClock";
import {
  OPEN_EYE_TRACK_API_VERSION,
  type OpenEyeTrackAPI,
  type OpenEyeTrackGazeListener,
  type OpenEyeTrackGazePoint,
  type OpenEyeTrackValidationMetrics
} from "./PublicAPI";
export interface PipelineDiagnostics{totalMs:number|null;mediaPipeDetectMs:number|null;elgEnqueueMs:number|null;featureExtractionMs:number|null;gazePredictionMs:number|null;overlayRenderMs:number|null;elgAcquisitionMode:string|null;}
export interface ResultCaptureContext {trial:string|null;event:string|null;calibrationRun:number|null;calibration:CalibrationSummary|null;validationId:number|null;blink:BlinkObservation|null;}
export class OpenEyeTrack implements OpenEyeTrackAPI{
 readonly apiVersion=OPEN_EYE_TRACK_API_VERSION;private readonly camera:Camera;private readonly recorder=new Recorder();private frameId=0;private frameRequestId:number|null=null;private animationFrameId:number|null=null;private currentTrial:string|null=null;private currentEvent:string|null=null;private recentFrameTimes:number[]=[];private latestFeatures:EyeHeadFeatures|null=null;private rawGaze:GazePrediction|null=null;private filteredGaze:GazePrediction|null=null;private gazeOutlier:boolean|null=null;private gazeRawDeviationPx:number|null=null;private calibrationRun:number|null=null;private calibration:CalibrationSummary|null=null;private validation:ValidationResult|null=null;private recentCallbackTimes:number[]=[];private recentPresentedFrames:Array<{t:number;n:number}>=[];private callbackMissedFrames=0;private lastCallbackNow:number|null=null;private currentCallbackIntervalMs:number|null=null;private currentPresentedFrameDelta:number|null=null;private pipelineDiagnostics:PipelineDiagnostics={totalMs:null,mediaPipeDetectMs:null,elgEnqueueMs:null,featureExtractionMs:null,gazePredictionMs:null,overlayRenderMs:null,elgAcquisitionMode:null};private readonly gazeListeners=new Set<OpenEyeTrackGazeListener>();private lastSample:EyeTrackingSample|null=null;
 private latestVideoCaptureTime:number|null=null;
 getLatestVideoCaptureTime():number|null{return this.latestVideoCaptureTime;}
 private resultRecording=false;private lastRecordedElgId:number|null=null;
 setResultRecording(enabled:boolean):void{this.resultRecording=enabled;this.lastRecordedElgId=null;}
 captureResultContext():ResultCaptureContext{const context={trial:this.currentTrial,event:this.currentEvent,calibrationRun:this.calibrationRun,calibration:this.calibration,validationId:this.validationId,blink:this.blinkObservation?{...this.blinkObservation}:null};this.currentEvent=null;return context;}
 recordElgResult(mediaMs:number,acquired:number,sourceFrameId:number,context:ResultCaptureContext,features:EyeHeadFeatures,raw:GazePrediction|null,filtered:GazePrediction|null,outlier:boolean|null,deviation:number|null,landmarkAgeMs:number|null,capture?:FrameCaptureEstimate):boolean{
   const id=features.elgSequenceId;if(!this.resultRecording||!this.recorder.isRecording||id===null||(this.lastRecordedElgId!==null&&id<=this.lastRecordedElgId))return false;
   this.lastRecordedElgId=id;
   const published=performance.now();
   this.captureSample(mediaMs,capture?.timeMs??acquired,{context,features,raw,filtered,outlier,deviation,sourceFrameId,published,landmarkAgeMs,captureTimestampSource:capture?.source??"worker-read"});return true;
 }
 private mode:OpenEyeTrackMode;private profile:OpenEyeTrackRecordingProfile;private validationId:number|null=null;private blinkObservation:BlinkObservation|null=null;
 setBlinkObservation(v:BlinkObservation|null):void{this.blinkObservation=v;}
 constructor(private readonly video:HTMLVideoElement,options:OpenEyeTrackRecordingOptions|boolean={}){this.camera=new Camera(video);if(typeof options==="boolean")options={mode:options?"dev":"normal"};this.mode=options.mode??"normal";this.profile=options.recordingProfile??(this.mode==="dev"?"extended":"standard");}
 setRecordingOptions(mode:OpenEyeTrackMode,profile:OpenEyeTrackRecordingProfile):void{if(this.recorder.isRecording)throw new Error("Cannot change recording options during recording.");if(mode==="normal"&&profile==="extended")throw new Error("Extended recording requires development mode.");this.mode=mode;this.profile=profile;this.recentCallbackTimes=[];this.recentPresentedFrames=[];this.lastCallbackNow=null;this.currentCallbackIntervalMs=null;this.currentPresentedFrameDelta=null;this.callbackMissedFrames=0;}async start(config:CameraConfig={}):Promise<MediaTrackSettings>{const s=await this.camera.start(config);this.frameId=0;this.latestVideoCaptureTime=null;this.recentFrameTimes=[];this.recentCallbackTimes=[];this.recentPresentedFrames=[];this.callbackMissedFrames=0;this.lastCallbackNow=null;this.currentCallbackIntervalMs=null;this.currentPresentedFrameDelta=null;this.scheduleFrame();return s;}stop():void{if(this.frameRequestId!==null&&"cancelVideoFrameCallback" in this.video)this.video.cancelVideoFrameCallback(this.frameRequestId);if(this.animationFrameId!==null)cancelAnimationFrame(this.animationFrameId);this.frameRequestId=null;this.animationFrameId=null;this.camera.stop();}startRecording():void{this.recorder.start();}stopRecording():EyeTrackingSample[]{return this.recorder.stop();}setTrial(v:string|null):void{this.currentTrial=v;}mark(v:string|null):void{this.currentEvent=v;}getSampleCount():number{return this.recorder.count;}setFeatures(v:EyeHeadFeatures|null):void{this.latestFeatures=v;}setPipelineDiagnostics(v:PipelineDiagnostics):void{this.pipelineDiagnostics=v;}setGaze(raw:GazePrediction|null,filtered:GazePrediction|null=raw,outlier:boolean|null=null,rawDeviationPx:number|null=null):void{this.rawGaze=raw;this.filteredGaze=filtered;this.gazeOutlier=outlier;this.gazeRawDeviationPx=rawDeviationPx;const latest=this.getLatestGaze();for(const listener of this.gazeListeners){try{listener(latest);}catch(error){console.error("[OpenEyeTrack SDK] gaze listener failed",error);}}}setCalibrationRun(v:number|null):void{this.calibrationRun=v;}setCalibrationSummary(v:CalibrationSummary):void{if(this.calibration?.id!==v.id){this.validation=null;this.validationId=null;}this.calibration=v;}setValidationResult(v:ValidationResult,id:number|null=null):void{this.validation=v;this.validationId=id;}
 getLatestGaze():OpenEyeTrackGazePoint|null{const g=this.filteredGaze;if(!g)return null;return{x:g.x,y:g.y,confidence:g.confidence,support:g.support,extrapolating:g.extrapolating};}
 onGaze(listener:OpenEyeTrackGazeListener):()=>void{this.gazeListeners.add(listener);return()=>this.gazeListeners.delete(listener);}
 hasCalibration():boolean{return this.calibration!==null;}
 getValidationMetrics():OpenEyeTrackValidationMetrics|null{const v=this.validation;if(!v)return null;return{meanPx:v.meanPx,medianPx:v.medianPx,rmsePx:v.rmsePx,precisionRmsS2SPx:v.precisionRmsS2SPx,precisionSdPx:v.precisionSdPx,dataLoss:v.dataLoss,points:v.points};}
 getLastSample():EyeTrackingSample|null{return this.lastSample?{...this.lastSample}:null;}
 getObservedFps():number|null{if(this.recentFrameTimes.length<2)return null;const d=this.recentFrameTimes.at(-1)!-this.recentFrameTimes[0];return d>0?((this.recentFrameTimes.length-1)*1000)/d:null;}getFrameDiagnostics(){const settings=this.camera.isRunning()?this.camera.getSettings():null;const rate=(a:number[])=>{if(a.length<2)return null;const d=a.at(-1)!-a[0];return d>0?((a.length-1)*1000)/d:null;};let presentedFps:number|null=null;if(this.recentPresentedFrames.length>=2){const a=this.recentPresentedFrames[0],b=this.recentPresentedFrames.at(-1)!,d=b.t-a.t;if(d>0)presentedFps=(b.n-a.n)*1000/d;}return{trackFps:settings?.frameRate??null,mediaFps:this.getObservedFps(),callbackFps:rate(this.recentCallbackTimes),presentedFps,missedFrames:this.callbackMissedFrames};}
 private scheduleFrame():void{if("requestVideoFrameCallback" in this.video){this.frameRequestId=this.video.requestVideoFrameCallback((n,m)=>{const capture=callbackCaptureTime(m,n);this.latestVideoCaptureTime=capture.source==="browser-capture"?capture.timeMs:null;if(this.mode==="dev"){this.currentCallbackIntervalMs=this.lastCallbackNow===null?null:n-this.lastCallbackNow;this.lastCallbackNow=n;this.recentCallbackTimes.push(n);if(this.recentCallbackTimes.length>120)this.recentCallbackTimes.shift();const pf=m.presentedFrames;if(Number.isFinite(pf)){const prev=this.recentPresentedFrames.at(-1);this.currentPresentedFrameDelta=prev?pf-prev.n:null;if(prev&&pf>prev.n+1)this.callbackMissedFrames+=pf-prev.n-1;this.recentPresentedFrames.push({t:n,n:pf});if(this.recentPresentedFrames.length>120)this.recentPresentedFrames.shift();}}this.captureSample(m.mediaTime*1000,n);this.scheduleFrame();});}else this.animationFrameId=requestAnimationFrame((now)=>{if(!this.camera.isRunning())return;this.captureSample(this.video.currentTime*1000,now);this.scheduleFrame();});}
 private captureSample(mediaTimestampMs:number,callbackTimestampMs:number,result?:{context:ResultCaptureContext;features:EyeHeadFeatures;raw:GazePrediction|null;filtered:GazePrediction|null;outlier:boolean|null;deviation:number|null;sourceFrameId:number;published:number;landmarkAgeMs:number|null;captureTimestampSource?:FrameCaptureEstimate["source"]}):void{if(!result){this.recentFrameTimes.push(mediaTimestampMs);if(this.recentFrameTimes.length>120)this.recentFrameTimes.shift();if(this.resultRecording&&this.recorder.isRecording)return;}const c=result?result.context.calibration:this.calibration;const features=result?result.features:this.latestFeatures;const raw=result?result.raw:this.rawGaze,filtered=result?result.filtered:this.filteredGaze;const sample:EyeTrackingSample={
      timestamp:monotonicToUnixMs(callbackTimestampMs),
      ...(result?{captureTimestampSource:result.captureTimestampSource}:{}),
      mediaTimestampMs:mediaTimestampMs,
      frameId:result?result.sourceFrameId:this.frameId++,
      trial:result?result.context.trial:this.currentTrial,
      event:result?result.context.event:this.currentEvent,
      gazeX:filtered?.x??null,
      gazeY:filtered?.y??null,
      gazeXRaw:raw?.x??null,
      gazeYRaw:raw?.y??null,
      gazeConfidence:filtered?.confidence??filtered?.support??null,
      gazeOutlier:result?result.outlier:this.gazeOutlier,
      gazeRawDeviationPx:result?result.deviation:this.gazeRawDeviationPx,
      headX:features?.headX??null,
      headY:features?.headY??null,
      headZ:features?.headZ??null,
      headYaw:features?.headYaw??null,
      headPitch:features?.headPitch??null,
      headRoll:features?.headRoll??null,
      headPoseDistanceFromCalibration:headPoseDistance(features,c?.headPoseReference??null),
      eyeConfidence:features?.elgConfidence??null,
      elgLeftConfidence:features?.elgLeftConfidence??null,
      elgRightConfidence:features?.elgRightConfidence??null,
      elgBinocularReliability:features?.elgBinocularReliability??null,
      elgSequenceId:features?.elgSequenceId??null,
      elgAcquisitionTimestampMs:features?.elgAcquisitionTimestampMs===null||features?.elgAcquisitionTimestampMs===undefined?null:monotonicToUnixMs(features.elgAcquisitionTimestampMs),
      elgProcessedTimestampMs:features?.elgProcessedTimestampMs===null||features?.elgProcessedTimestampMs===undefined?null:monotonicToUnixMs(features.elgProcessedTimestampMs),
      calibrationRun:result?result.context.calibrationRun:this.calibrationRun,
      calibrationId:c?.id??null,
      validationId:result?result.context.validationId:this.validationId,
      pupilLeft:features?.leftIrisDiameter??null,
      pupilRight:features?.rightIrisDiameter??null
    };
    if(result)Object.assign(sample,{gazePublicationTimestampMs:monotonicToUnixMs(result.published),landmarkAgeMs:result.landmarkAgeMs});
    const blink=result?result.context.blink:this.blinkObservation;
    if(blink){const blinkAge=blink.blinkObservationTimestampMs===null?null:sample.timestamp-blink.blinkObservationTimestampMs;Object.assign(sample,{...blink,blinkObservationAgeMs:blinkAge,...(blinkAge===null||blinkAge<0||blinkAge>BLINK_SETTINGS.maxObservationGapMs?{eyeAspectRatioLeft:null,eyeAspectRatioRight:null,blink:null,blinkState:"unknown" as const,blinkId:null}:{})});}
    if(this.recorder.isRecording && this.profile!=="standard") Object.assign(sample,{
      elgLeftRelX:features?.elgLeftRelX??null,
      elgLeftRelY:features?.elgLeftRelY??null,
      elgRightRelX:features?.elgRightRelX??null,
      elgRightRelY:features?.elgRightRelY??null,
      elgLeftRelXRaw:features?.elgLeftRelXRaw??null,
      elgLeftRelYRaw:features?.elgLeftRelYRaw??null,
      elgRightRelXRaw:features?.elgRightRelXRaw??null,
      elgRightRelYRaw:features?.elgRightRelYRaw??null
    });
    if(this.recorder.isRecording && this.profile==="extended" && this.mode==="dev") {
      const pd=this.pipelineDiagnostics,fd=this.getFrameDiagnostics(),mp=getMediaPipeDiagnostics(),elg=getElgDiagnostics();
      Object.assign(sample,{
      videoCallbackIntervalMs:this.currentCallbackIntervalMs,
      videoPresentedFrameDelta:this.currentPresentedFrameDelta,
      videoMissedPresentedFramesTotal:fd.missedFrames,
      pipelineTotalMs:pd.totalMs,
      mediaPipeDispatchToBitmapMs:mp.dispatchToBitmapMs,
      mediaPipeBitmapToPostMs:mp.bitmapToPostMs,
      mediaPipeWorkerQueueMs:mp.workerQueueMs,
      mediaPipeWorkerInferenceMs:mp.workerInferenceMs,
      mediaPipeWorkerReturnMs:mp.workerReturnMs,
      mediaPipeEndToEndMs:mp.endToEndMs,
      mediaPipeResultAgeMs:mp.resultAgeMs,
      mediaPipeSequenceId:mp.sequenceId,
      elgEnqueueMs:pd.elgEnqueueMs,
      featureExtractionMs:pd.featureExtractionMs,
      gazePredictionMs:pd.gazePredictionMs,
      overlayRenderMs:pd.overlayRenderMs,
      elgInferenceMs:features?.elgInferenceMs??null,
      elgAgeMs:features?.elgAgeMs??null,
      elgLatencyMs:features?.elgLatencyMs??null,
      elgQueueDepth:features?.elgQueueDepth??null,
      elgCropPreprocessMs:elg.cropPreprocessMs,
      elgQueueWaitMs:elg.queueWaitMs,
      elgTensorSetupMs:elg.tensorSetupMs,
      elgOnnxInferenceMs:elg.onnxInferenceMs,
      elgDecodeMs:elg.decodeMs,
      elgFirstEye:elg.firstEye,
      elgLeftCropTotalMs:elg.leftCropTotalMs,
      elgRightCropTotalMs:elg.rightCropTotalMs,
      elgLeftGeometryMs:elg.leftGeometryMs,
      elgRightGeometryMs:elg.rightGeometryMs,
      elgLeftCanvasDrawMs:elg.leftCanvasDrawMs,
      elgRightCanvasDrawMs:elg.rightCanvasDrawMs,
      elgLeftPixelReadMs:elg.leftPixelReadMs,
      elgRightPixelReadMs:elg.rightPixelReadMs,
      elgLeftGrayHistogramMs:elg.leftGrayHistogramMs,
      elgRightGrayHistogramMs:elg.rightGrayHistogramMs,
      elgLeftCdfMs:elg.leftCdfMs,
      elgRightCdfMs:elg.rightCdfMs,
      elgLeftEqualizeNormalizeMs:elg.leftEqualizeNormalizeMs,
      elgRightEqualizeNormalizeMs:elg.rightEqualizeNormalizeMs,
      elgInputBufferAcquireMs:elg.inputBufferAcquireMs,
      elgSharedFrameCaptureMs:elg.sharedFrameCaptureMs,
      elgSharedLeftCropMs:elg.sharedLeftCropMs,
      elgSharedRightCropMs:elg.sharedRightCropMs
      });
    }
    this.lastSample=sample;this.recorder.add(sample);if(!result)this.currentEvent=null;}
}

