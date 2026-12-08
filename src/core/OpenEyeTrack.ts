import { BLINK_SETTINGS, type BlinkObservation } from "../qc/EarBlinkDetector";
import type { OpenEyeTrackMode, OpenEyeTrackRecordingProfile, OpenEyeTrackRecordingOptions } from "./RecordingMode";
import { Camera, type CameraConfig } from "../camera/Camera";
import { Recorder } from "../recording/Recorder";
import type { EyeTrackingSample } from "../types/Sample";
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
export class OpenEyeTrack implements OpenEyeTrackAPI{
 readonly apiVersion=OPEN_EYE_TRACK_API_VERSION;private readonly camera:Camera;private readonly recorder=new Recorder();private frameId=0;private frameRequestId:number|null=null;private animationFrameId:number|null=null;private currentTrial:string|null=null;private currentEvent:string|null=null;private recentFrameTimes:number[]=[];private latestFeatures:EyeHeadFeatures|null=null;private rawGaze:GazePrediction|null=null;private filteredGaze:GazePrediction|null=null;private gazeOutlier:boolean|null=null;private gazeRawDeviationPx:number|null=null;private calibrationRun:number|null=null;private calibration:CalibrationSummary|null=null;private validation:ValidationResult|null=null;private recentCallbackTimes:number[]=[];private recentPresentedFrames:Array<{t:number;n:number}>=[];private callbackMissedFrames=0;private lastCallbackNow:number|null=null;private currentCallbackIntervalMs:number|null=null;private currentPresentedFrameDelta:number|null=null;private pipelineDiagnostics:PipelineDiagnostics={totalMs:null,mediaPipeDetectMs:null,elgEnqueueMs:null,featureExtractionMs:null,gazePredictionMs:null,overlayRenderMs:null,elgAcquisitionMode:null};private readonly gazeListeners=new Set<OpenEyeTrackGazeListener>();private lastSample:EyeTrackingSample|null=null;
 private mode:OpenEyeTrackMode;private profile:OpenEyeTrackRecordingProfile;private validationId:number|null=null;private blinkObservation:BlinkObservation|null=null;
 setBlinkObservation(v:BlinkObservation|null):void{this.blinkObservation=v;}
 constructor(private readonly video:HTMLVideoElement,options:OpenEyeTrackRecordingOptions|boolean={}){this.camera=new Camera(video);if(typeof options==="boolean")options={mode:options?"dev":"normal"};this.mode=options.mode??"normal";this.profile=options.recordingProfile??(this.mode==="dev"?"extended":"standard");}
 setRecordingOptions(mode:OpenEyeTrackMode,profile:OpenEyeTrackRecordingProfile):void{if(this.recorder.isRecording)throw new Error("Cannot change recording options during recording.");if(mode==="normal"&&profile==="extended")throw new Error("Extended recording requires development mode.");this.mode=mode;this.profile=profile;this.recentCallbackTimes=[];this.recentPresentedFrames=[];this.lastCallbackNow=null;this.currentCallbackIntervalMs=null;this.currentPresentedFrameDelta=null;this.callbackMissedFrames=0;}async start(config:CameraConfig={}):Promise<MediaTrackSettings>{const s=await this.camera.start(config);this.frameId=0;this.recentFrameTimes=[];this.recentCallbackTimes=[];this.recentPresentedFrames=[];this.callbackMissedFrames=0;this.lastCallbackNow=null;this.currentCallbackIntervalMs=null;this.currentPresentedFrameDelta=null;this.scheduleFrame();return s;}stop():void{if(this.frameRequestId!==null&&"cancelVideoFrameCallback" in this.video)this.video.cancelVideoFrameCallback(this.frameRequestId);if(this.animationFrameId!==null)cancelAnimationFrame(this.animationFrameId);this.frameRequestId=null;this.animationFrameId=null;this.camera.stop();}startRecording():void{this.recorder.start();}stopRecording():EyeTrackingSample[]{return this.recorder.stop();}setTrial(v:string|null):void{this.currentTrial=v;}mark(v:string|null):void{this.currentEvent=v;}getSampleCount():number{return this.recorder.count;}setFeatures(v:EyeHeadFeatures|null):void{this.latestFeatures=v;}setPipelineDiagnostics(v:PipelineDiagnostics):void{this.pipelineDiagnostics=v;}setGaze(raw:GazePrediction|null,filtered:GazePrediction|null=raw,outlier:boolean|null=null,rawDeviationPx:number|null=null):void{this.rawGaze=raw;this.filteredGaze=filtered;this.gazeOutlier=outlier;this.gazeRawDeviationPx=rawDeviationPx;const latest=this.getLatestGaze();for(const listener of this.gazeListeners){try{listener(latest);}catch(error){console.error("[OpenEyeTrack SDK] gaze listener failed",error);}}}setCalibrationRun(v:number|null):void{this.calibrationRun=v;}setCalibrationSummary(v:CalibrationSummary):void{if(this.calibration?.id!==v.id){this.validation=null;this.validationId=null;}this.calibration=v;}setValidationResult(v:ValidationResult,id:number|null=null):void{this.validation=v;this.validationId=id;}
 getLatestGaze():OpenEyeTrackGazePoint|null{const g=this.filteredGaze;if(!g)return null;return{x:g.x,y:g.y,confidence:g.confidence,support:g.support,extrapolating:g.extrapolating};}
 onGaze(listener:OpenEyeTrackGazeListener):()=>void{this.gazeListeners.add(listener);return()=>this.gazeListeners.delete(listener);}
 hasCalibration():boolean{return this.calibration!==null;}
 getValidationMetrics():OpenEyeTrackValidationMetrics|null{const v=this.validation;if(!v)return null;return{meanPx:v.meanPx,medianPx:v.medianPx,rmsePx:v.rmsePx,precisionRmsS2SPx:v.precisionRmsS2SPx,precisionSdPx:v.precisionSdPx,dataLoss:v.dataLoss,points:v.points};}
 getLastSample():EyeTrackingSample|null{return this.lastSample?{...this.lastSample}:null;}
 getObservedFps():number|null{if(this.recentFrameTimes.length<2)return null;const d=this.recentFrameTimes.at(-1)!-this.recentFrameTimes[0];return d>0?((this.recentFrameTimes.length-1)*1000)/d:null;}getFrameDiagnostics(){const settings=this.camera.isRunning()?this.camera.getSettings():null;const rate=(a:number[])=>{if(a.length<2)return null;const d=a.at(-1)!-a[0];return d>0?((a.length-1)*1000)/d:null;};let presentedFps:number|null=null;if(this.recentPresentedFrames.length>=2){const a=this.recentPresentedFrames[0],b=this.recentPresentedFrames.at(-1)!,d=b.t-a.t;if(d>0)presentedFps=(b.n-a.n)*1000/d;}return{trackFps:settings?.frameRate??null,mediaFps:this.getObservedFps(),callbackFps:rate(this.recentCallbackTimes),presentedFps,missedFrames:this.callbackMissedFrames};}
 private scheduleFrame():void{if("requestVideoFrameCallback" in this.video){this.frameRequestId=this.video.requestVideoFrameCallback((n,m)=>{if(this.mode==="dev"){this.currentCallbackIntervalMs=this.lastCallbackNow===null?null:n-this.lastCallbackNow;this.lastCallbackNow=n;this.recentCallbackTimes.push(n);if(this.recentCallbackTimes.length>120)this.recentCallbackTimes.shift();const pf=m.presentedFrames;if(Number.isFinite(pf)){const prev=this.recentPresentedFrames.at(-1);this.currentPresentedFrameDelta=prev?pf-prev.n:null;if(prev&&pf>prev.n+1)this.callbackMissedFrames+=pf-prev.n-1;this.recentPresentedFrames.push({t:n,n:pf});if(this.recentPresentedFrames.length>120)this.recentPresentedFrames.shift();}}this.captureSample(m.mediaTime*1000,n);this.scheduleFrame();});}else this.animationFrameId=requestAnimationFrame((now)=>{if(!this.camera.isRunning())return;this.captureSample(this.video.currentTime*1000,now);this.scheduleFrame();});}
 private captureSample(mediaTimestampMs:number,callbackTimestampMs:number):void{this.recentFrameTimes.push(mediaTimestampMs);if(this.recentFrameTimes.length>120)this.recentFrameTimes.shift();const c=this.calibration;const sample:EyeTrackingSample={
      timestamp:monotonicToUnixMs(callbackTimestampMs),
      mediaTimestampMs:mediaTimestampMs,
      frameId:this.frameId++,
      trial:this.currentTrial,
      event:this.currentEvent,
      gazeX:this.filteredGaze?.x??null,
      gazeY:this.filteredGaze?.y??null,
      gazeXRaw:this.rawGaze?.x??null,
      gazeYRaw:this.rawGaze?.y??null,
      gazeConfidence:this.filteredGaze?.confidence??this.filteredGaze?.support??null,
      gazeOutlier:this.gazeOutlier,
      gazeRawDeviationPx:this.gazeRawDeviationPx,
      headX:this.latestFeatures?.headX??null,
      headY:this.latestFeatures?.headY??null,
      headZ:this.latestFeatures?.headZ??null,
      headYaw:this.latestFeatures?.headYaw??null,
      headPitch:this.latestFeatures?.headPitch??null,
      headRoll:this.latestFeatures?.headRoll??null,
      headPoseDistanceFromCalibration:headPoseDistance(this.latestFeatures,c?.headPoseReference??null),
      eyeConfidence:this.latestFeatures?.elgConfidence??null,
      elgLeftConfidence:this.latestFeatures?.elgLeftConfidence??null,
      elgRightConfidence:this.latestFeatures?.elgRightConfidence??null,
      elgBinocularReliability:this.latestFeatures?.elgBinocularReliability??null,
      elgSequenceId:this.latestFeatures?.elgSequenceId??null,
      elgAcquisitionTimestampMs:this.latestFeatures?.elgAcquisitionTimestampMs===null||this.latestFeatures?.elgAcquisitionTimestampMs===undefined?null:monotonicToUnixMs(this.latestFeatures.elgAcquisitionTimestampMs),
      elgProcessedTimestampMs:this.latestFeatures?.elgProcessedTimestampMs===null||this.latestFeatures?.elgProcessedTimestampMs===undefined?null:monotonicToUnixMs(this.latestFeatures.elgProcessedTimestampMs),
      calibrationRun:this.calibrationRun,
      calibrationId:c?.id??null,
      validationId:this.validationId,
      pupilLeft:this.latestFeatures?.leftIrisDiameter??null,
      pupilRight:this.latestFeatures?.rightIrisDiameter??null
    };
    const blink=this.blinkObservation;
    if(blink){const blinkAge=blink.blinkObservationTimestampMs===null?null:sample.timestamp-blink.blinkObservationTimestampMs;Object.assign(sample,{...blink,blinkObservationAgeMs:blinkAge,...(blinkAge===null||blinkAge<0||blinkAge>BLINK_SETTINGS.maxObservationGapMs?{eyeAspectRatioLeft:null,eyeAspectRatioRight:null,blink:null,blinkState:"unknown" as const,blinkId:null}:{})});}
    if(this.recorder.isRecording && this.profile!=="standard") Object.assign(sample,{
      elgLeftRelX:this.latestFeatures?.elgLeftRelX??null,
      elgLeftRelY:this.latestFeatures?.elgLeftRelY??null,
      elgRightRelX:this.latestFeatures?.elgRightRelX??null,
      elgRightRelY:this.latestFeatures?.elgRightRelY??null,
      elgLeftRelXRaw:this.latestFeatures?.elgLeftRelXRaw??null,
      elgLeftRelYRaw:this.latestFeatures?.elgLeftRelYRaw??null,
      elgRightRelXRaw:this.latestFeatures?.elgRightRelXRaw??null,
      elgRightRelYRaw:this.latestFeatures?.elgRightRelYRaw??null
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
      elgInferenceMs:this.latestFeatures?.elgInferenceMs??null,
      elgAgeMs:this.latestFeatures?.elgAgeMs??null,
      elgLatencyMs:this.latestFeatures?.elgLatencyMs??null,
      elgQueueDepth:this.latestFeatures?.elgQueueDepth??null,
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
    this.lastSample=sample;this.recorder.add(sample);this.currentEvent=null;}
}
