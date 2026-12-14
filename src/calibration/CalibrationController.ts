import type { EyeHeadFeatures } from "../features/EyeHeadFeatures";
import type { CalibrationObservation, GazePrediction } from "./LinearGazeModel";
import { createGazeEstimator, serializeGazeEstimator, restoreGazeEstimator, type GazeModelConfig, type SerializedGazeModel } from "./GazeModels";
import type { GazeEstimator } from "../gaze/GazeEstimator";
import { CalibrationMemory } from "./CalibrationMemory";
import { buildHeadPoseReference, type HeadPoseReference } from "../qc/CalibrationHeadPose";
import { SessionDataManager, type CalibrationPointRecord, type ValidationPointRecord } from "../data/SessionDataManager";
import { DEFAULT_SMOOTH_PURSUIT_CONFIG, runSmoothPursuitCalibration, type SmoothPursuitConfig } from "./SmoothPursuitCalibration";
export type CalibrationPointCount = 5 | 9 | 13 | 15 | 25;
export type TargetShape = "bullseye" | "circle" | "dot" | "cross";
export type CalibrationTargetDistribution = "repeated" | "coverage";
export type CalibrationHeadPoseCount = 1 | 3 | 5;
export type CalibrationHeadPose = "centre" | "left" | "right" | "up" | "down";
export type TargetProgressMode = "none" | "shade";
export interface CalibrationTargetConfig { sizePx:number; shape:TargetShape; color:string; /** Optional, static uniform shading at each new dot. */ progressMode?:TargetProgressMode; }
export interface CalibrationConfig { featureModel:"mediapipe"|"elg"|"mobileone_s0"|"resnet34"; points:CalibrationPointCount; settleMs:number; sampleMs:number; repetitions:number; randomize:boolean; jitterTargets:boolean; targetDistribution?:CalibrationTargetDistribution; headPoseVariation:boolean; headPoseCount?:CalibrationHeadPoseCount; adaptiveTargets:boolean; smoothPursuit?:SmoothPursuitConfig; target:CalibrationTargetConfig; model:GazeModelConfig; }
export interface CalibrationSummary { modelFitMs?:number; id:string; config:CalibrationConfig; observations:number; newObservations:number; retainedObservations:number; targetsCompleted:number; samplesCollected:number; adaptiveUsed:boolean; smoothPursuitSamples?:number; smoothPursuitObservations?:number; headPoseReference:HeadPoseReference|null; }
export interface SavedCalibration {version:1;savedAt:string;screenWidth:number;screenHeight:number;config:CalibrationConfig;model:SerializedGazeModel;summary:CalibrationSummary|null;}
export interface ValidationPointResult { targetX:number; targetY:number; samplesExpected:number; samplesValid:number; accuracyPx:number; precisionRmsS2SPx:number; precisionSdPx:number; }
export interface ValidationResult { meanPx:number; medianPx:number; rmsePx:number; precisionRmsS2SPx:number; precisionSdPx:number; dataLoss:number; points:number; pointResults:ValidationPointResult[]; }
const POINT_SETS:Record<CalibrationPointCount,readonly(readonly[number,number])[]>={5:[[.5,.5],[.12,.12],[.88,.12],[.12,.88],[.88,.88]],9:[[.12,.12],[.5,.12],[.88,.12],[.12,.5],[.5,.5],[.88,.5],[.12,.88],[.5,.88],[.88,.88]],13:[[.12,.12],[.5,.12],[.88,.12],[.12,.5],[.5,.5],[.88,.5],[.12,.88],[.5,.88],[.88,.88],[.31,.31],[.69,.31],[.31,.69],[.69,.69]],15:gridPoints(5,3),25:gridPoints(5,5)};
const FEATURE_KEYS:(keyof EyeHeadFeatures)[]=["leftIrisX","leftIrisY","rightIrisX","rightIrisY","leftRelX","leftRelY","rightRelX","rightRelY","leftIrisDiameter","rightIrisDiameter","headX","headY","headZ","headYaw","headPitch","headRoll","appearanceGazeYaw","appearanceGazePitch","elgLeftRelX","elgLeftRelY","elgRightRelX","elgRightRelY","elgConfidence"];
export class CalibrationController {
  model:GazeEstimator;private config:CalibrationConfig;private lastSummary:CalibrationSummary|null=null;private memory=new CalibrationMemory();private activePoints:readonly(readonly[number,number])[]=POINT_SETS[13];private accumulatedObservations:CalibrationObservation[]=[];private accumulatedModelKey="";
  constructor(private readonly target:HTMLElement,config:CalibrationConfig,private readonly sessionData?:SessionDataManager){this.config=cloneConfig(config);this.model=createGazeEstimator(this.config.model);this.accumulatedModelKey=modelKey(this.config.model);this.applyTargetStyle();}
  setConfig(config:CalibrationConfig){const changed=JSON.stringify(config.model)!==JSON.stringify(this.config.model);this.config=cloneConfig(config);if(changed){this.model=createGazeEstimator(this.config.model);this.accumulatedObservations=[];this.accumulatedModelKey=modelKey(this.config.model);}this.applyTargetStyle();}
  get pointCount(){return this.activePoints.length;}get calibrationSummary(){return this.lastSummary;}get hasCalibrationMemory(){return this.memory.has(this.config.model.type);}
  clearCalibrationMemory(){this.memory.clear();this.accumulatedObservations=[];this.lastSummary=null;}
  exportSavedCalibration():SavedCalibration|null{const model=serializeGazeEstimator(this.model,this.config.model);return model?{version:1,savedAt:new Date().toISOString(),screenWidth:innerWidth,screenHeight:innerHeight,config:cloneConfig(this.config),model,summary:this.lastSummary}:null;}
  restoreSavedCalibration(saved:SavedCalibration){if(saved.version!==1)throw new Error("Unsupported saved calibration.");const scaleX=innerWidth/saved.screenWidth,scaleY=innerHeight/saved.screenHeight;if(Math.abs(scaleX-1)>.08||Math.abs(scaleY-1)>.08)throw new Error("Saved calibration was made at a substantially different browser size. Please recalibrate.");this.config=cloneConfig(saved.config);this.model=restoreGazeEstimator(this.config.model,saved.model);this.lastSummary=saved.summary;this.accumulatedObservations=[];this.accumulatedModelKey=modelKey(this.config.model);this.applyTargetStyle();}

  async calibrate(getFeatures:()=>EyeHeadFeatures|null,beforeRound?:(round:number,pose:CalibrationHeadPose)=>Promise<void>,beforePursuit?:()=>Promise<void>):Promise<CalibrationSummary>{
    const key=modelKey(this.config.model);if(key!==this.accumulatedModelKey){this.accumulatedObservations=[];this.accumulatedModelKey=key;}
    const distributed=this.config.targetDistribution==="coverage";const adaptive=!distributed&&this.config.adaptiveTargets?this.memory.adaptivePoints(this.config.model.type,this.config.points):null;this.activePoints=adaptive??POINT_SETS[this.config.points];
    const newObservations:CalibrationObservation[]=[];const calibrationFeatureSamples:EyeHeadFeatures[]=[];let samplesCollected=0;const legacyHeadPoseConfig=this.config.headPoseCount===undefined&&this.config.headPoseVariation;const rounds=legacyHeadPoseConfig?5:Math.max(1,Math.min(5,Math.round(this.config.repetitions)));const poseCount=resolveHeadPoseCount(this.config);const poseSchedule=calibrationPoseSequence(rounds,poseCount);this.target.hidden=true;
    const calibrationRun=this.sessionData?.beginCalibration(this.config,"full")??null;
    try{for(let round=0;round<rounds;round++){this.target.hidden=true;const headPose=poseSchedule[round];if(beforeRound)await beforeRound(round,headPose);let points=distributed?coveragePoints(this.config.points,round,rounds):this.activePoints.map(([x,y])=>{if(!this.config.jitterTargets)return[x,y]as const;const j=.035;return[clamp(x+(Math.random()*2-1)*j,.07,.93),clamp(y+(Math.random()*2-1)*j,.07,.93)]as const;});if(this.config.randomize)shuffle(points);for(let pointIndex=0;pointIndex<points.length;pointIndex++){const[nx,ny]=points[pointIndex],targetX=nx*innerWidth,targetY=ny*innerHeight,targetOnsetMs=performance.now();this.place(nx,ny);this.applyTargetProgress(round*points.length+pointIndex,rounds*points.length);this.target.hidden=false;await wait(this.config.settleMs);const samplingStartMs=performance.now(),timedSamples=await collectFeatureSamples(getFeatures,this.config.sampleMs,this.config.featureModel==="elg",samplingStartMs),samplingEndMs=performance.now(),samples=timedSamples.map(s=>s.features);const pointRecord:CalibrationPointRecord={run:calibrationRun??0,round:round+1,headPose,point:pointIndex+1,targetX,targetY,targetXNorm:nx,targetYNorm:ny,targetOnsetMs,samplingStartMs,samplingEndMs};timedSamples.forEach((s,i)=>this.sessionData?.recordCalibrationSample(pointRecord,i+1,s.timestampMs,s.features));for(const copy of samples){calibrationFeatureSamples.push(copy);samplesCollected++;}const stable=samples.length?selectStableCalibrationSamples(samples):[];for(let i=0;i<stable.length;i++){const features=stable[i];newObservations.push({targetX,targetY,features});this.sessionData?.recordCalibrationFitObservation(pointRecord,i+1,features);}this.sessionData?.recordCalibrationPointSummary(pointRecord,samples.length,stable.length);}}}finally{this.target.hidden=true;this.clearTargetProgress();}
    const pursuitConfig={...DEFAULT_SMOOTH_PURSUIT_CONFIG,...this.config.smoothPursuit};let pursuitSamples=0,pursuitObservations=0;
    if(pursuitConfig.enabled){if(beforePursuit)await beforePursuit();const pursuit=await runSmoothPursuitCalibration(this.target,getFeatures,this.config.featureModel==="elg",pursuitConfig,innerWidth,innerHeight);pursuitSamples=pursuit.samples.length;pursuitObservations=pursuit.fitSamples.length;samplesCollected+=pursuitSamples;for(const s of pursuit.samples){calibrationFeatureSamples.push(s.features);this.sessionData?.recordPursuitSample({run:calibrationRun??0,sampleNumber:s.sampleNumber,timestampMs:s.timestampMs,elapsedMs:s.elapsedMs,targetX:s.targetX,targetY:s.targetY,targetXNorm:s.targetXNorm,targetYNorm:s.targetYNorm,segmentIndex:s.segmentIndex,segmentType:s.segmentType,selectedForFit:s.selectedForFit},s.features);}for(const s of pursuit.fitSamples)newObservations.push({targetX:s.targetX,targetY:s.targetY,features:s.features});if(calibrationRun!==null)this.sessionData?.recordPursuitSummary(calibrationRun,{startedMs:pursuit.startedMs,endedMs:pursuit.endedMs,movementStartedMs:pursuit.movementStartedMs,movementEndedMs:pursuit.movementEndedMs,durationMs:pursuit.durationMs,pathLengthPx:pursuit.pathLengthPx,speedPxPerSec:pursuitConfig.speedPxPerSec,samplesCollected:pursuitSamples,fitObservations:pursuitObservations});}
    const retainPrevious=this.config.adaptiveTargets&&this.accumulatedObservations.length>0;const retained=retainPrevious?this.accumulatedObservations:[];const combined=[...retained,...newObservations];const candidate=createGazeEstimator(this.config.model);const fitStarted=performance.now();await candidate.fit(combined);const modelFitMs=performance.now()-fitStarted;this.model=candidate;this.accumulatedObservations=combined;
    this.lastSummary={id:`cal-${Date.now()}`,config:cloneConfig(this.config),modelFitMs,observations:combined.length,newObservations:newObservations.length,retainedObservations:retained.length,targetsCompleted:rounds*this.activePoints.length,samplesCollected,adaptiveUsed:adaptive!==null,smoothPursuitSamples:pursuitSamples,smoothPursuitObservations:pursuitObservations,headPoseReference:buildHeadPoseReference(calibrationFeatureSamples)};if(calibrationRun!==null)this.sessionData?.finishCalibration(calibrationRun,this.lastSummary);return this.lastSummary;
  }

  async recalibrateTargets(getFeatures:()=>EyeHeadFeatures|null,points:ValidationPointResult[]):Promise<CalibrationSummary>{
    if(!points.length)throw new Error("No validation targets were selected for recalibration.");
    const newObservations:CalibrationObservation[]=[],calibrationFeatureSamples:EyeHeadFeatures[]=[];let samplesCollected=0;this.target.hidden=false;const calibrationRun=this.sessionData?.beginCalibration(this.config,"targeted")??null;
    try{for(let pointIndex=0;pointIndex<points.length;pointIndex++){const point=points[pointIndex],nx=point.targetX/innerWidth,ny=point.targetY/innerHeight,targetOnsetMs=performance.now();this.place(nx,ny);await wait(this.config.settleMs);const samplingStartMs=performance.now(),timedSamples=await collectFeatureSamples(getFeatures,this.config.sampleMs,this.config.featureModel==="elg",samplingStartMs),samplingEndMs=performance.now(),samples=timedSamples.map(s=>s.features);const pointRecord:CalibrationPointRecord={run:calibrationRun??0,round:1,headPose:"current",point:pointIndex+1,targetX:point.targetX,targetY:point.targetY,targetXNorm:nx,targetYNorm:ny,targetOnsetMs,samplingStartMs,samplingEndMs};timedSamples.forEach((s,i)=>this.sessionData?.recordCalibrationSample(pointRecord,i+1,s.timestampMs,s.features));calibrationFeatureSamples.push(...samples);samplesCollected+=samples.length;const stable=selectStableCalibrationSamples(samples);for(let i=0;i<stable.length;i++){const features=stable[i];newObservations.push({targetX:point.targetX,targetY:point.targetY,features});this.sessionData?.recordCalibrationFitObservation(pointRecord,i+1,features);}this.sessionData?.recordCalibrationPointSummary(pointRecord,samples.length,stable.length);}}finally{this.target.hidden=true;}
    const retained=[...this.accumulatedObservations],combined=[...retained,...newObservations],candidate=createGazeEstimator(this.config.model);const fitStarted=performance.now();await candidate.fit(combined);const modelFitMs=performance.now()-fitStarted;this.model=candidate;this.accumulatedObservations=combined;
    this.lastSummary={id:`cal-${Date.now()}`,config:cloneConfig(this.config),modelFitMs,observations:combined.length,newObservations:newObservations.length,retainedObservations:retained.length,targetsCompleted:points.length,samplesCollected,adaptiveUsed:true,headPoseReference:buildHeadPoseReference(calibrationFeatureSamples)??this.lastSummary?.headPoseReference??null};if(calibrationRun!==null)this.sessionData?.finishCalibration(calibrationRun,this.lastSummary);return this.lastSummary;
  }
  async validate(getFeatures:()=>EyeHeadFeatures|null):Promise<ValidationResult>{
    const validationPoints=validationTargetOrder(this.config.points),results:ValidationPointResult[]=[];let totalExpected=0,totalValid=0;this.target.hidden=true;const validationRun=this.sessionData?.beginValidation(this.sessionData.currentCalibrationRun,"validation")??null;
    try{for(let pointIndex=0;pointIndex<validationPoints.length;pointIndex++){const[nx,ny]=validationPoints[pointIndex],targetX=nx*innerWidth,targetY=ny*innerHeight,targetOnsetMs=performance.now();this.place(nx,ny);this.applyTargetProgress(pointIndex,validationPoints.length);this.target.hidden=false;await wait(this.config.settleMs);const samplingStartMs=performance.now(),timedSamples=await collectFeatureSamples(getFeatures,this.config.sampleMs,this.config.featureModel==="elg",samplingStartMs),samplingEndMs=performance.now(),predictions:GazePrediction[]=[];const expected=Math.max(1,Math.round(this.config.sampleMs/33));const pointRecord:ValidationPointRecord={validationRun:validationRun??0,calibrationRun:this.sessionData?.currentCalibrationRun??null,eventType:"validation",point:pointIndex+1,targetX,targetY,targetXNorm:nx,targetYNorm:ny,targetOnsetMs,samplingStartMs,samplingEndMs};for(let i=0;i<timedSamples.length;i++){const s=timedSamples[i],p=this.model.predict(s.features),valid=p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?p:null;if(valid)predictions.push(valid);this.sessionData?.recordValidationSample(pointRecord,i+1,s.timestampMs,s.features,valid);}totalExpected+=expected;totalValid+=Math.min(expected,predictions.length);if(predictions.length){const x=median(predictions.map(p=>p.x)),y=median(predictions.map(p=>p.y)),pointResult={targetX,targetY,samplesExpected:expected,samplesValid:predictions.length,accuracyPx:Math.hypot(x-targetX,y-targetY),precisionRmsS2SPx:rmsS2S(predictions),precisionSdPx:spatialSd(predictions)};results.push(pointResult);this.sessionData?.recordValidationPointSummary(pointRecord,{samplesExpected:expected,samplesValid:predictions.length,observedX:x,observedY:y,accuracyPx:pointResult.accuracyPx,precisionRmsS2SPx:pointResult.precisionRmsS2SPx,precisionSdPx:pointResult.precisionSdPx});}else this.sessionData?.recordValidationPointSummary(pointRecord,{samplesExpected:expected,samplesValid:0,observedX:null,observedY:null,accuracyPx:null,precisionRmsS2SPx:null,precisionSdPx:null});}}finally{this.target.hidden=true;this.clearTargetProgress();}
    if(!results.length)throw new Error("No valid gaze samples were collected during validation.");this.memory.save(this.config.model.type,results);const errors=results.map(r=>r.accuracyPx),result={meanPx:mean(errors),medianPx:median(errors),rmsePx:Math.sqrt(mean(errors.map(e=>e*e))),precisionRmsS2SPx:mean(results.map(r=>r.precisionRmsS2SPx)),precisionSdPx:mean(results.map(r=>r.precisionSdPx)),dataLoss:Math.max(0,1-totalValid/totalExpected),points:results.length,pointResults:results};if(validationRun!==null)this.sessionData?.finishValidation(validationRun,this.sessionData?.currentCalibrationRun??null,"validation",result);return result;
  }
  private applyTargetProgress(completed:number,total:number){
    if(this.config.target.progressMode!=="shade"||!(this.config.target.shape==="bullseye"||this.config.target.shape==="circle")){this.clearTargetProgress();return;}
    this.target.style.setProperty("--oet-target-fill",targetProgressFill(completed,total));
  }
  private clearTargetProgress(){this.target.style.removeProperty("--oet-target-fill");}
  private place(nx:number,ny:number){this.target.style.left=`${nx*100}%`;this.target.style.top=`${ny*100}%`;}
  private applyTargetStyle(){this.target.dataset.shape=this.config.target.shape;this.target.style.setProperty("--target-size",`${this.config.target.sizePx}px`);this.target.style.setProperty("--target-color",this.config.target.color);}
}
export function resolveHeadPoseCount(config:CalibrationConfig):CalibrationHeadPoseCount{
  return config.headPoseCount??(config.headPoseVariation?5:1);
}
export function calibrationPoseSequence(runs:number,count:CalibrationHeadPoseCount):CalibrationHeadPose[]{
  const n=Math.max(1,Math.min(5,Math.round(runs)));
  if(count===1)return Array.from({length:n},()=> "centre" as CalibrationHeadPose);
  if(count===5){
    const poses:CalibrationHeadPose[]=["centre","left","right","up","down"];
    return poses.slice(0,n);
  }
  if(n<=3)return(["centre","left","right"] as CalibrationHeadPose[]).slice(0,n);
  if(n===4)return["centre","left","right","centre"];
  return["centre","left","right","left","right"];
}
function gridPoints(cols:number,rows:number):readonly (readonly [number,number])[]{
  const xs=Array.from({length:cols},(_,i)=>.12+.76*(i/Math.max(1,cols-1)));
  const ys=Array.from({length:rows},(_,i)=>.12+.76*(i/Math.max(1,rows-1)));
  return ys.flatMap(y=>xs.map(x=>[x,y] as const));
}
function coveragePoints(count:CalibrationPointCount,round:number,rounds:number):[number,number][]{
  // Deterministic Latin-hypercube-like layout. Each round spans the whole screen,
  // while the sub-position within each horizontal/vertical stratum changes by round.
  // Across calibration runs this yields complementary target locations.
  const stride:Record<CalibrationPointCount,number>={5:2,9:4,13:5,15:4,25:7},margin=.06,span=1-2*margin,out:[number,number][]=[];
  for(let j=0;j<count;j++){
    const xFraction=(j+(round+.5)/rounds)/count;
    const ySlot=(j*stride[count]+round*2)%count;
    const ySub=((round*3+j)%rounds+.5)/rounds;
    const yFraction=(ySlot+ySub)/count;
    out.push([margin+span*xFraction,margin+span*yFraction]);
  }
  return out;
}
function clamp(v:number,a:number,b:number){return Math.max(a,Math.min(b,v));}
function modelKey(c:GazeModelConfig){return JSON.stringify(c);}
function cloneConfig(c:CalibrationConfig):CalibrationConfig{return{...c,smoothPursuit:c.smoothPursuit?{...c.smoothPursuit}:undefined,target:{...c.target},model:{...c.model}};}
function medianFeatures(samples:EyeHeadFeatures[]):EyeHeadFeatures{const out={}as EyeHeadFeatures;for(const key of FEATURE_KEYS){const vals=samples.map(s=>s[key]).filter((v):v is number=>typeof v==="number"&&Number.isFinite(v));(out as unknown as Record<string,number|null>)[key]=vals.length?median(vals):null;}return out;}
function selectStableCalibrationSamples(samples:EyeHeadFeatures[]):EyeHeadFeatures[]{
  if(samples.length<=3)return samples.length?[medianFeatures(samples)]:[];
  const scored=samples.map((s,i)=>{
    const reliability=s.elgBinocularReliability??1;
    const rawJump=i===0?0:elgRawDistance(samples[i-1],s);
    return{s,reliability,rawJump};
  });
  const jumps=scored.slice(1).map(x=>x.rawJump).sort((a,b)=>a-b);
  const jumpCut=jumps.length?Math.max(.012,quantile(jumps,.70)*1.5):Infinity;
  let stable=scored.filter(x=>x.reliability>=.45&&x.rawJump<=jumpCut).map(x=>x.s);
  if(stable.length<Math.min(5,samples.length))stable=[...samples];
  // Retain several independent observations per target rather than collapsing
  // the entire fixation to one median. Temporal bins reduce autocorrelation.
  const n=Math.min(6,stable.length),out:EyeHeadFeatures[]=[];
  for(let k=0;k<n;k++){const a=Math.floor(k*stable.length/n),b=Math.max(a+1,Math.floor((k+1)*stable.length/n));out.push(medianFeatures(stable.slice(a,b)));}
  return out;
}
function elgRawDistance(a:EyeHeadFeatures,b:EyeHeadFeatures){
  const av=[a.elgLeftRelXRaw,a.elgLeftRelYRaw,a.elgRightRelXRaw,a.elgRightRelYRaw],bv=[b.elgLeftRelXRaw,b.elgLeftRelYRaw,b.elgRightRelXRaw,b.elgRightRelYRaw];
  if(av.some(v=>v===null)||bv.some(v=>v===null))return 0;
  return Math.sqrt(av.reduce<number>((sum,v,i)=>sum+((v as number)-(bv[i] as number))**2,0)/4);
}
function quantile(v:number[],q:number){if(!v.length)return 0;const s=[...v].sort((a,b)=>a-b),p=(s.length-1)*q,l=Math.floor(p),h=Math.ceil(p);return s[l]+(s[h]-s[l])*(p-l);}
function rmsS2S(p:GazePrediction[]){if(p.length<2)return 0;return Math.sqrt(mean(p.slice(1).map((q,i)=>(q.x-p[i].x)**2+(q.y-p[i].y)**2)));}function spatialSd(p:GazePrediction[]){const mx=mean(p.map(q=>q.x)),my=mean(p.map(q=>q.y));return Math.sqrt(mean(p.map(q=>(q.x-mx)**2+(q.y-my)**2)));}function mean(v:number[]){return v.reduce((a,b)=>a+b,0)/v.length;}function wait(ms:number){return new Promise<void>(r=>setTimeout(r,ms));}function median(v:number[]){const s=[...v].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;}function shuffle<T>(v:T[]){for(let i=v.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[v[i],v[j]]=[v[j],v[i]];}}


type TimedFeatureSample={features:EyeHeadFeatures;timestampMs:number};
async function collectFeatureSamples(getFeatures:()=>EyeHeadFeatures|null,sampleMs:number,freshElgOnly:boolean,notBeforeMs:number):Promise<TimedFeatureSample[]>{
  const expected=Math.max(1,Math.round(sampleMs/33));
  const samples:TimedFeatureSample[]=[];
  const seenElg=new Set<number>();
  // Accuracy-first mode: for ELG, sample unique completed inferences rather than
  // counting repeated cached values as independent observations. Allow extra
  // wall-clock time for slower devices instead of silently creating data loss.
  const deadline=performance.now()+(freshElgOnly?Math.max(sampleMs*3,sampleMs+1500):sampleMs);
  while(performance.now()<deadline&&samples.length<expected){
    const f=getFeatures();
    if(f){
      if(!freshElgOnly){samples.push({features:{...f},timestampMs:performance.now()});}
      else if(f.elgTimestampMs!==null&&f.elgAcquisitionTimestampMs!==null&&f.elgAcquisitionTimestampMs>=notBeforeMs&&!seenElg.has(f.elgTimestampMs)){
        seenElg.add(f.elgTimestampMs);samples.push({features:{...f},timestampMs:f.elgAcquisitionTimestampMs});
      }
    }
    await wait(8);
  }
  return samples;
}

/** Uniform, low-contrast tint; changes only at target transitions, not during a fixation. */
export function targetProgressFill(completed:number,total:number):string {
  const f=Math.min(1,Math.max(0,completed/Math.max(1,total-1)));
  return `rgb(${Math.round(255-33*f)}, ${Math.round(255-12*f)}, ${Math.round(255-16*f)})`;
}

/** Shuffle a fresh copy of the fixed validation grid on every run.
 *  Validation order is independent of calibration randomisation and jitter. */
export function validationTargetOrder(count:CalibrationPointCount): (readonly [number,number])[] {
  const points=[...POINT_SETS[count]];
  shuffle(points);
  return points;
}
