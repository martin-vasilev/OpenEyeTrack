/**
 * OpenEyeTrack lab.js adapter, 0.4.20 (lab.js 20.2.4 / Experiment API v1).
 * No upload endpoint is hard-coded. Records go into the host study datastore.
 */
export const ADAPTER_VERSION = '0.4.21';
// Replaced by the preview publisher; local/stable source remains portable.
export const ADAPTER_BUILD_ID = 'unpublished';
// Camera delivery is a temporal QC proxy, not a measurement of illumination.
export function resolveCameraGateOptions(options={}) {
  const enabled=options.cameraQualityGate??false;
  const minFps=options.cameraMinFps??25;
  const durationMs=options.cameraCheckDurationMs??5000;
  if(typeof enabled!=='boolean')throw Error('cameraQualityGate must be Boolean');
  if(!Number.isFinite(minFps)||minFps<1||minFps>120)throw Error('cameraMinFps must be 1–120');
  if(!Number.isInteger(durationMs)||durationMs<2000||durationMs>15000)throw Error('cameraCheckDurationMs must be 2000–15000');
  return {enabled,minFps,durationMs};
}
export function measureCameraDelivery(video,{durationMs=5000,signal}={}) {
  return new Promise((resolve,reject)=>{
    if(typeof video?.requestVideoFrameCallback!=='function'||typeof video?.cancelVideoFrameCallback!=='function'){
      resolve({valid:false,reason:'video_frame_callbacks_unavailable',fps:null});return;
    }
    if(signal?.aborted){reject(new Error('Camera check cancelled'));return;}
    let first=null,last=null,previousPresented=null,callbackId=null,timer=null,done=false;
    let frames=0,duplicates=0,gaps=0;
    const doc=video.ownerDocument;
    const cleanup=()=>{
      if(callbackId!==null)video.cancelVideoFrameCallback(callbackId);
      if(timer!==null)clearTimeout(timer);
      doc?.removeEventListener('visibilitychange',visibility);
      signal?.removeEventListener('abort',abort);
    };
    const finish=(reason=null)=>{
      if(done)return;done=true;cleanup();
      const elapsedMs=first&&last?last.stamp-first.stamp:0;
      const mediaElapsedMs=first&&last?last.media-first.media:0;
      const callbackFps=elapsedMs>0&&frames>1?(frames-1)*1000/elapsedMs:null;
      const mediaFps=mediaElapsedMs>0&&frames>1?(frames-1)*1000/mediaElapsedMs:null;
      const valid=!reason&&elapsedMs>=durationMs&&Number.isFinite(callbackFps)&&Number.isFinite(mediaFps);
      resolve({valid,reason:reason??(valid?null:'insufficient_frames'),fps:valid?Math.min(callbackFps,mediaFps):null,callbackFps,mediaFps,elapsedMs,mediaElapsedMs,frames,duplicates,browserPresentedGaps:gaps});
    };
    const abort=()=>{if(done)return;done=true;cleanup();reject(new Error('Camera check cancelled'));};
    const visibility=()=>{if(doc?.hidden)finish('tab_not_visible');};
    const frame=(stamp,metadata)=>{
      callbackId=null;
      if(done)return;
      if(doc?.hidden){finish('tab_not_visible');return;}
      const media=metadata.mediaTime*1000;
      if(!Number.isFinite(stamp)||!Number.isFinite(media)){finish('invalid_frame_timestamp');return;}
      const presented=metadata.presentedFrames;
      if(Number.isFinite(presented)){
        if(previousPresented!==null)gaps+=Math.max(0,presented-previousPresented-1);
        previousPresented=presented;
      }
      if(!last||media!==last.media){
        if(last&&(stamp<last.stamp||media<last.media)){finish('non_monotonic_frame_timestamp');return;}
        last={stamp,media};first??=last;frames++;
      }else duplicates++;
      if(first&&stamp-first.stamp>=durationMs&&last.stamp-first.stamp>=durationMs){finish();return;}
      callbackId=video.requestVideoFrameCallback(frame);
    };
    doc?.addEventListener('visibilitychange',visibility);
    signal?.addEventListener('abort',abort,{once:true});
    if(doc?.hidden){finish('tab_not_visible');return;}
    timer=setTimeout(()=>finish('camera_check_timeout'),durationMs+5000);
    callbackId=video.requestVideoFrameCallback(frame);
  });
}
export function evaluateCameraDelivery(measurement,minFps){
  return measurement?.valid===true&&Number.isFinite(measurement.fps)&&measurement.fps>=minFps;
}

export const CALIBRATION_PRESETS = Object.freeze({
  quick: Object.freeze({points:9,repetitions:2}),
  medium: Object.freeze({points:13,repetitions:3}),
  full: Object.freeze({points:13,repetitions:5})
});
export const CALIBRATION_POINT_COUNTS = Object.freeze([5,9,13,15,25]);
export const CALIBRATION_RUN_COUNTS = Object.freeze([1,2,3,4,5]);

// A custom protocol must use a supported SDK grid and round count.
// Do not silently clamp invalid values or override named presets.
export function resolveCalibrationProtocol(preset, custom={}) {
  if (Object.hasOwn(CALIBRATION_PRESETS,preset)) return {preset,...CALIBRATION_PRESETS[preset]};
  if (preset !== 'custom') throw new Error('Unknown calibration preset: '+preset);
  if (!CALIBRATION_POINT_COUNTS.includes(custom.points)) throw new Error('Custom points must be 5, 9, 13, 15 or 25');
  if (!CALIBRATION_RUN_COUNTS.includes(custom.repetitions)) throw new Error('Custom repetitions must be an integer from 1 to 5');
  return {preset,points:custom.points,repetitions:custom.repetitions};
}
export function calibrationProtocolForAttempt(options, attempt) {
  if (!Number.isInteger(attempt) || attempt<1) throw new Error('Invalid attempt number');
  const initial = resolveCalibrationProtocol(options.preset,options.customCalibration);
  const retry = options.retryPreset ?? 'progressive';
  if (retry !== 'progressive' && retry !== 'same') resolveCalibrationProtocol(retry,options.customCalibration);
  if (attempt===1 || retry==='same') return initial;
  if (retry==='progressive') {
    // There is no universally stronger preset than an arbitrary custom
    // grid. Repeat it unless the researcher explicitly selects a retry.
    if (initial.preset==='custom') return initial;
    const order=['quick','medium','full'];
    return resolveCalibrationProtocol(order[Math.min(order.indexOf(initial.preset)+attempt-1,2)]);
  }
  return resolveCalibrationProtocol(retry,options.customCalibration);
}
export const RECORDING_PROFILES = Object.freeze(['standard','extended','diagnostic']);
const STANDARD_FIELDS = new Set([
  'timestamp','gazePublicationTimestampMs','landmarkAgeMs','mediaTimestampMs','frameId','trial','event','gazeX','gazeY','gazeXRaw','gazeYRaw','gazeConfidence','gazeOutlier','gazeRawDeviationPx','headX','headY','headZ','headYaw','headPitch','headRoll','headPoseDistanceFromCalibration','eyeConfidence','elgLeftConfidence','elgRightConfidence','elgBinocularReliability','elgSequenceId','elgAcquisitionTimestampMs','elgProcessedTimestampMs','calibrationRun','calibrationId','validationId','pupilLeft','pupilRight',
  'timestamp','mediaTimestampMs','frameId','gazeXRaw','gazeYRaw','gazeX','gazeY',
  'gazeConfidence','gazeOutlier','gazeRawDeviationPx','eyeConfidence',
  'eyeAspectRatioLeft','eyeAspectRatioRight','blink','blinkState','blinkId','blinkObservationId','blinkObservationTimestampMs','blinkObservationAgeMs',
  'headPoseDistanceFromCalibration','trial','event','calibrationRun','calibrationId'
]);
const EXTENDED_FIELDS = new Set([...STANDARD_FIELDS,
  'pupilLeft','pupilRight','headX','headY','headZ','headYaw','headPitch','headRoll',
  'elgLeftRelX','elgLeftRelY','elgRightRelX','elgRightRelY','elgLeftConfidence','elgRightConfidence',
  'elgLeftRelXRaw','elgLeftRelYRaw','elgRightRelXRaw','elgRightRelYRaw','elgBinocularReliability'
]);
const isCalibrationField = key => /^(calibration|validation)/.test(key);
const isHoistable = key => isCalibrationField(key) && !['calibrationId','calibrationRun','validationId'].includes(key);
const isGazeCoordinate = key => ['gazeX','gazeY','gazeXRaw','gazeYRaw','gazeRawDeviationPx'].includes(key);
const hasValue = (row,key) => Object.hasOwn(row,key) && row[key]!==undefined;
export function prepareSampleExport(samples,options={}) {
  const {recordingProfile='standard',compactData=true,gazeDecimalPlaces=-1}=options;
  if (!RECORDING_PROFILES.includes(recordingProfile)) throw new Error('Invalid recordingProfile');
  if (typeof compactData!=='boolean') throw new Error('compactData must be Boolean');
  if (!Number.isInteger(gazeDecimalPlaces)||gazeDecimalPlaces < -1||gazeDecimalPlaces>10) throw new Error('gazeDecimalPlaces must be -1 or an integer from 0 to 10');
  const allKeys=[...new Set(samples.flatMap(row=>Object.keys(row).filter(k=>hasValue(row,k))))];
  const fields=recordingProfile==='diagnostic'?null:recordingProfile==='extended'?EXTENDED_FIELDS:STANDARD_FIELDS;
  const selected=allKeys.filter(key=>!fields||fields.has(key)||isCalibrationField(key));
  // Only hoist a field when it is present and identical across EVERY sample.
  // Variable calibration data (e.g. after recalibration) remain per-sample.
  const constants=Object.fromEntries(selected.filter(key=>isHoistable(key)&&samples.length&&
    samples.every(row=>hasValue(row,key)&&Object.is(row[key],samples[0][key])))
    .map(key=>[key,samples[0][key]]));
  const columns=selected.filter(key=>!Object.hasOwn(constants,key));
  const omittedFields=allKeys.filter(key=>!selected.includes(key));
  const value=(row,key)=>{
    const v=row[key];
    return gazeDecimalPlaces>=0&&isGazeCoordinate(key)&&typeof v==='number'&&Number.isFinite(v)
      ? Number(v.toFixed(gazeDecimalPlaces)):v;
  };
  const encode=chunk=>{
    if (!compactData) return chunk.map(row=>Object.fromEntries(columns.filter(k=>hasValue(row,k)).map(k=>[k,value(row,k)])));
    const missing=[];
    const rows=chunk.map((row,i)=>columns.map((key,j)=>{
      if(!hasValue(row,key)){missing.push([i,j]);return null;}
      return value(row,key);
    }));
    return {columns,rows,...(missing.length?{missing}:{})};
  };
  return {schema:{version:2,format:compactData?'table':'objects',recordingProfile,
    gazeDecimalPlaces,columns,constants,omittedFields},encode};
}
export function decodeSampleChunk(payload,constants={}) {
  if (Array.isArray(payload)) return payload.map(row=>({...constants,...row}));
  const {columns,rows,missing=[]}=payload;
  const result=rows.map(row=>({...constants,...Object.fromEntries(columns.map((k,i)=>[k,row[i]]))}));
  for(const [i,j] of missing) delete result[i][columns[j]];
  return result;
}
const DEFAULT_BASE = 'https://martin-vasilev.github.io/OpenEyeTrack/sdk/0.3.0/';
export function assertMatchingBuild(expected,actual){
  if(expected!=='unpublished'&&expected!==actual)throw Error('OpenEyeTrack build mismatch: expected '+expected+', received '+String(actual)+'. No trials will run.');
}
export function assertExecutionMode(runtime,options){
  const actual=runtime.getFrameBufferDiagnostics?.();
  if(options.continuousLightingMonitoring===true&&runtime.getContinuousLightingMonitoring?.()!==true)throw Error('Requested continuous lighting monitoring is unavailable in this SDK. No trials will run.');
  if(options.mediaPipeDelegate==='GPU'&&actual?.mediaPipe?.requested!=='GPU')throw Error('Requested MediaPipe GPU option is unavailable in this SDK. No trials will run.');
  if(typeof options.gazeFiltering==='string'&&actual?.gazeFiltering!==options.gazeFiltering)throw Error('Requested gazeFiltering mode '+options.gazeFiltering+' is unavailable in this SDK. No trials will run.');
  for(const key of ['elgSmoothing','gazeFiltering'])if(options[key]===false&&actual?.[key]!==false)throw Error('Requested '+key+' disabled is unavailable in this SDK. No trials will run.');
  const requested=options.elgExecution??'main';
  if(requested!=='main'&&actual?.elgExecution!==requested)throw Error('Requested ELG execution '+requested+' is unavailable in this SDK. No trials will run.');
  if(options.samplingStrategy==='elg-result'&&actual?.samplingStrategy!=='elg-result')throw Error('Requested result-driven recording is unavailable. No trials will run.');
  if(options.frameAcquisition&&options.frameAcquisition!=='camera'&&actual?.strategy!==options.frameAcquisition)throw Error('Requested frame acquisition is unavailable. No trials will run.');
}
const now = () => performance.timeOrigin + performance.now();
const geometry = () => ({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,fullscreen:!!document.fullscreenElement});
export function evaluateCalibration(result, config, limits, changed=false) {
  const v = result?.validation;
  const issues = [];
  if (!v) return {passed:false,issues:['No validation result']};
  const check = (value, max, label) => {
    if (!Number.isFinite(value) || value < 0 || value > max) issues.push(label);
  };
  check(v.meanPx, limits.maxValidationPx, 'Mean validation error exceeds limit or is invalid');
  check(v.precisionRmsS2SPx, limits.maxPrecisionPx, 'Precision exceeds limit or is invalid');
  check(v.dataLoss, limits.maxDataLoss, 'Validation data loss exceeds limit or is invalid');
  if (v.points !== config.points || v.pointResults?.length !== config.points) issues.push('Not all validation targets have valid data');
  for (const p of v.pointResults ?? []) {
    check(p.accuracyPx, limits.maxPointErrorPx, 'A validation target exceeds the error limit');
    if (!(p.samplesExpected > 0 && p.samplesValid/p.samplesExpected >= 1-limits.maxDataLoss)) issues.push('Insufficient data at a validation target');
  }
  if (changed) issues.push('Viewport or zoom changed during calibration');
  return {passed:issues.length===0,issues:[...new Set(issues)]};
}
// Disabling the gate bypasses quality thresholds, not setup integrity.
export function decideCalibration(result,config,options,changed,hasCalibration) {
  const quality = evaluateCalibration(result,config,options,changed);
  const enabled = options.calibrationQualityGate !== false;
  const blockingIssues = [];
  if (!hasCalibration) blockingIssues.push('No fitted calibration');
  const v = result?.validation;
  if (!v || !Number.isFinite(v.meanPx) || v.meanPx < 0 ||
      !Array.isArray(v.pointResults) ||
      !v.pointResults.some(p=>Number.isFinite(p.accuracyPx) && p.accuracyPx>=0 && p.samplesValid>0)) {
    blockingIssues.push('No usable validation result');
  }
  if (changed) blockingIssues.push('Viewport or zoom changed during calibration');
  if (enabled) blockingIssues.push(...quality.issues);
  const accepted = blockingIssues.length===0;
  return {...quality,accepted,qualityGateEnabled:enabled,
    qualityGateBypassed:accepted && !enabled && !quality.passed,
    blockingIssues:[...new Set(blockingIssues)]};
}
// Whitespace-delimited display tokens, retaining punctuation and case.
// Positions are UTF-16 offsets, as required by DOM Range.
// Analysis AOIs are separate from the actual rendered text rectangles.
// Only occupied thirds receive a line ID; a two-line page leaves the middle empty.
export function readingLineBands(regions,width,height) {
  const lines=regions.filter(r=>/^line-\d+$/.test(r.id));
  return [0,1,2].map(band=>{
    const line=lines.find(r=>Math.min(2,Math.max(0,Math.floor((r.top+r.height/2)/(height/3))))===band);
    return {band:band+1,line:line?Number(line.id.slice(5)):null,
      left:0,top:height*band/3,width,height:height/3};
  });
}
export function readingTokens(text) {
  return Array.from(text.matchAll(/\S+/gu), m=>({text:m[0],start:m.index,end:m.index+m[0].length}));
}
export function readingWordCount(scope) {
  return Array.from(scope.querySelectorAll('.oet-reading-line'))
    .reduce((n,line)=>n+readingTokens(line.textContent).length,0);
}
// DOM Range measures rendered text without adding spans or changing typography.
// A word split across inline nodes is still one token. Keep multiple rectangles
// if the browser reports fragments, alongside their bounding rectangle.
export function collectReadingWords(scope,{itemId,page,passageOffset=0}) {
  const words=[];
  for (const [lineIndex,line] of Array.from(scope.querySelectorAll('.oet-reading-line')).entries()) {
    const doc=line.ownerDocument;
    const walker=doc.createTreeWalker(line,4); // NodeFilter.SHOW_TEXT
    const nodes=[];
    let offset=0,node;
    while ((node=walker.nextNode())) {
      const length=node.data.length;
      if(length) nodes.push({node,start:offset,end:offset+length});
      offset+=length;
    }
    const tokens=readingTokens(line.textContent);
    for (const [wordIndex,token] of tokens.entries()) {
      const first=nodes.find(n=>token.start>=n.start && token.start<n.end);
      const last=nodes.find(n=>token.end>n.start && token.end<=n.end);
      if(!first||!last) throw new Error('Cannot locate reading word text range');
      const range=doc.createRange();
      range.setStart(first.node,token.start-first.start);
      range.setEnd(last.node,token.end-last.start);
      const rects=Array.from(range.getClientRects(),r=>({left:r.left,top:r.top,width:r.width,height:r.height}))
        .filter(r=>[r.left,r.top,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0);
      const wordInPassage=passageOffset+words.length+1;
      let bounds=null;
      if(rects.length){
        const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
        bounds={left,top,width:Math.max(...rects.map(r=>r.left+r.width))-left,
          height:Math.max(...rects.map(r=>r.top+r.height))-top};
      }
      words.push({id:String(itemId)+':w'+wordInPassage,text:token.text,
        passage_id:itemId,page,line:lineIndex+1,word_in_line:wordIndex+1,
        word_in_page:words.length+1,word_in_passage:wordInPassage,
        ...(bounds??{left:null,top:null,width:null,height:null}),
        ...(rects.length>1?{rects}:{}),geometry_valid:!!bounds});
    }
  }
  return words;
}
// Must be called synchronously from a participant gesture (before any network await).
export async function enterStudyFullscreen(doc) {
  if (doc.fullscreenElement===doc.documentElement) return false;
  if (doc.fullscreenEnabled===false || !doc.documentElement?.requestFullscreen) {
    throw new Error('Fullscreen is unavailable. Open the study in its own browser tab.');
  }
  await doc.documentElement.requestFullscreen();
  if (doc.fullscreenElement!==doc.documentElement) throw new Error('Fullscreen was not entered');
  return true;
}
// Normalised viewport coordinates. Layout is deliberately independent of calibration grids.
export const DRIFT_LAYOUTS=Object.freeze({
  center:Object.freeze([[.5,.5]]),
  vertical3:Object.freeze([[.5,.5],[.5,1/6],[.5,5/6]]),
  horizontal3:Object.freeze([[.5,.5],[.2,.5],[.8,.5]]),
  spatial5:Object.freeze([[.5,.5],[.2,1/6],[.8,1/6],[.2,5/6],[.8,5/6]]),
  spatial7:Object.freeze([[.5,.5],[.2,1/6],[.8,1/6],[.2,.5],[.8,.5],[.2,5/6],[.8,5/6]])
});
export function resolveDriftOptions(options={}) {
  const config={enabled:false,layout:'vertical3',every:1,settleMs:700,sampleMs:1000,
    maxErrorPx:100,maxPrecisionPx:25,minValidFraction:.8,minValidSamples:10,...options};
  if(typeof config.enabled!=='boolean')throw Error('Drift enabled must be Boolean');
  if(!Object.hasOwn(DRIFT_LAYOUTS,config.layout))throw Error('Unknown drift layout: '+config.layout);
  for(const key of ['every','settleMs','sampleMs','minValidSamples']){
    if(!Number.isInteger(config[key])||config[key]<(key==='settleMs'?0:1))throw Error('Invalid drift '+key);
  }
  if(config.sampleMs<100||config.sampleMs>10000||config.settleMs>10000)throw Error('Invalid drift timing');
  for(const key of ['maxErrorPx','maxPrecisionPx'])if(!Number.isFinite(config[key])||config[key]<0)throw Error('Invalid drift '+key);
  if(!Number.isFinite(config.minValidFraction)||config.minValidFraction<0||config.minValidFraction>1)throw Error('Invalid drift minValidFraction');
  return config;
}
export function shouldRunDrift(config,slot) {
  return config.enabled && slot>=1 && (slot-1)%config.every===0;
}
const driftMedian=values=>{
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y);
  if(!a.length)return null;
  const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;
};
export function summarizeDriftTarget(samples,target,config,geometryStable=true) {
  const unique=[...new Map(samples.filter(s=>Number.isFinite(s.frameId)&&Number.isFinite(s.timestamp)).map(s=>[s.frameId,s])).values()].sort((a,b)=>a.timestamp-b.timestamp);
  const valid=unique.filter(s=>Number.isFinite(s.gazeX)&&Number.isFinite(s.gazeY)&&s.gazeOutlier!==true);
  const x=driftMedian(valid.map(s=>s.gazeX)),y=driftMedian(valid.map(s=>s.gazeY));
  const dx=x===null?null:x-target.x,dy=y===null?null:y-target.y;
  const error=dx===null||dy===null?null:Math.hypot(dx,dy);
  const diffs=[];
  for(let i=1;i<valid.length;i++) {
    const a=valid[i-1],b=valid[i];
    // Do not bridge missing/invalid samples or long gaps.
    if(b.frameId===a.frameId+1&&b.timestamp-a.timestamp>0&&b.timestamp-a.timestamp<=125)
      diffs.push((b.gazeX-a.gazeX)**2+(b.gazeY-a.gazeY)**2);
  }
  const precision=diffs.length?Math.sqrt(diffs.reduce((a,b)=>a+b,0)/diffs.length):null;
  const fraction=unique.length?valid.length/unique.length:0;
  const issues=[];
  if(!geometryStable)issues.push('geometry_or_visibility_changed');
  if(valid.length<config.minValidSamples||fraction<config.minValidFraction)issues.push('insufficient_valid_samples');
  if(error===null||error>config.maxErrorPx)issues.push('accuracy');
  if(precision===null||precision>config.maxPrecisionPx)issues.push('precision');
  const head={};
  for(const key of ['headPoseDistanceFromCalibration','headX','headY','headZ','headYaw','headPitch','headRoll'])head[key]=driftMedian(valid.map(s=>s[key]));
  const calibrationIds=[...new Set(valid.map(s=>s.calibrationId).filter(v=>v!=null))];
  const calibrationRuns=[...new Set(valid.map(s=>s.calibrationRun).filter(v=>v!=null))];
  if(calibrationIds.length>1||calibrationRuns.length>1)issues.push('calibration_changed');
  return {observedSamples:unique.length,validSamples:valid.length,validFraction:fraction,
    observedHz:unique.length*1000/config.sampleMs,validHz:valid.length*1000/config.sampleMs,
    medianX:x,medianY:y,dx,dy,errorPx:error,precisionRmsS2SPx:precision,precisionPairs:diffs.length,
    outlierSamples:unique.filter(s=>s.gazeOutlier===true).length,head,
    calibrationId:calibrationIds.length===1?calibrationIds[0]:null,
    calibrationRun:calibrationRuns.length===1?calibrationRuns[0]:null,
    geometryStable,passed:issues.length===0,issues};
}
function node(tag, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}
// Match the SDK DefaultSetupUI target geometry and colours. Read the active
// calibration configuration rather than introducing a second target size.
export function createDriftTarget(config) {
  const {sizePx,shape,color}=config;
  if(!Number.isFinite(sizePx)||sizePx<=0||!['bullseye','circle','dot','cross'].includes(shape)||typeof color!=='string') throw Error('Invalid calibration target appearance');
  const target=node('div');
  target.setAttribute('data-oet-target','');
  const size=shape==='dot'?sizePx*.45:sizePx;
  Object.assign(target.style,{position:'absolute',width:size+'px',height:size+'px',
    margin:'0',padding:'0',boxSizing:'border-box',transform:'translate(-50%,-50%)',
    border:'0',borderRadius:'0',background:'transparent'});
  const part=style=>{const el=node('span');Object.assign(el.style,{position:'absolute',background:color,margin:'0',padding:'0',border:'0',...style});target.append(el);};
  if(shape==='bullseye'||shape==='circle'){
    Object.assign(target.style,{border:'3px solid '+color,borderRadius:'50%',background:'white'});
    if(shape==='bullseye')part({width:'22%',height:'22%',left:'39%',top:'39%',borderRadius:'50%'});
  }else if(shape==='dot'){
    Object.assign(target.style,{borderRadius:'50%',background:color});
  }else{
    part({left:'45%',top:'0',width:'10%',height:'100%'});
    part({left:'0',top:'45%',width:'100%',height:'10%'});
  }
  return target;
}
// HeadZ is apparent face width, not physical depth. Distances are relative
// to the calibration pose; each dimension can independently trigger a check.
const HEAD_AXES=['headX','headY','headZ','headYaw','headPitch','headRoll'];
export function resolveHeadOptions(options={}){
  const config={enabled:false,maxDistance:3,maxTranslation:.03,maxScaleChange:.08,
    maxYawDeg:5,maxPitchDeg:5,maxRollDeg:5,movementMs:1000,holdMs:1000,
    timeoutMs:30000,driftAfter:true,guide:'outline',...options};
  for(const key of ['enabled','driftAfter'])if(typeof config[key]!=='boolean')throw Error('Invalid head '+key);
  for(const key of ['maxDistance','maxTranslation','maxScaleChange','maxYawDeg','maxPitchDeg','maxRollDeg','movementMs','holdMs','timeoutMs'])
    if(!Number.isFinite(config[key])||config[key]<=0)throw Error('Invalid head '+key);
  if(!['outline','sparse','mesh'].includes(config.guide))throw Error('Invalid head guide');
  if(config.timeoutMs<config.holdMs)throw Error('Head timeout must exceed hold time');
  return config;
}
export function evaluateHeadPose(features,reference,config,factor=1){
  const missing={usable:false,exceeded:false,distance:null,issues:['pose_unavailable'],deltas:{}};
  if(!features||!reference||!HEAD_AXES.slice(0,3).every(k=>Number.isFinite(features[k])&&Number.isFinite(reference[k]?.median))||reference.headZ.median<=0)return missing;
  const deltas={},z=[],issues=[];
  const limits=[config.maxTranslation,config.maxTranslation,config.maxScaleChange,config.maxYawDeg,config.maxPitchDeg,config.maxRollDeg];
  for(const [i,k] of HEAD_AXES.entries()){
    const ref=reference[k];
    if(!ref)continue;
    if(!Number.isFinite(features[k])||!Number.isFinite(ref.median)||!(ref.robustSd>0))return missing;
    let delta=features[k]-ref.median;
    if(i>=3)delta=((delta+180)%360+360)%360-180;
    z.push(delta/ref.robustSd);
    deltas[k]=i===2?delta/ref.median:delta;
    if(Math.abs(deltas[k])>limits[i]*factor)issues.push(k);
  }
  const distance=Math.sqrt(z.reduce((s,v)=>s+v*v,0)/z.length);
  if(distance>config.maxDistance*factor)issues.push('distance');
  return {usable:true,exceeded:issues.length>0,distance,issues,deltas};
}
// Advance only on distinct fresh MediaPipe results; stale/missing poses cannot
// accumulate a hold. A displacement remains pending until sustained recovery.
export function advanceHeadMonitor(state,pose,t,config){
  const next={...state,lastTime:t};
  const gap=state.lastTime==null||t-state.lastTime>500||t<state.lastTime;
  if(gap){next.badSince=null;next.goodSince=null;}
  if(!pose.usable){next.badSince=null;next.goodSince=null;return next;}
  if(pose.exceeded){
    next.goodSince=null;next.badSince??=t;
    if(t-next.badSince>=config.movementMs)next.pending=true;
  }else{
    next.badSince=null;next.goodSince??=t;
    if(t-next.goodSince>=config.holdMs)next.pending=false;
  }
  return next;
}
// MediaPipe face-oval topology and stable facial anchors; no iris markers.
const FACE_OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const FACE_ANCHORS=[33,263,1,61,291,152];
export function drawHeadGuide(ctx,reference,live,w,h,mode='outline'){
  ctx.clearRect(0,0,w,h);
  const point=(mesh,i)=>{const p=mesh?.[i];return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?[(1-p.x)*w,p.y*h]:null;};
  const scale=Math.max(1,w/640), amber='#ffb52e',blue='#39d5ff';
  const line=(mesh,indices,color,width,closed=false,dash=[])=>{
    const pts=indices.map(i=>point(mesh,i));if(pts.some(p=>!p))return;
    ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);
    if(closed)ctx.closePath();
    ctx.lineJoin='round';ctx.lineCap='round';ctx.setLineDash(dash.map(x=>x*scale));
    ctx.strokeStyle='#172033';ctx.lineWidth=(width+2)*scale;ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=width*scale;ctx.stroke();ctx.setLineDash([]);
  };
  const marker=(mesh,i,color,r,ring=false)=>{
    const p=point(mesh,i);if(!p)return;
    ctx.beginPath();ctx.arc(...p,r*scale,0,Math.PI*2);
    ctx.lineWidth=2*scale;ctx.strokeStyle='#172033';
    if(ring){ctx.lineWidth=4*scale;ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2*scale;ctx.stroke();}
    else{ctx.fillStyle=color;ctx.fill();ctx.stroke();}
  };
  if(mode==='mesh'){
    for(const [mesh,color] of [[reference,amber],[live,blue]])if(mesh)for(let i=0;i<Math.min(468,mesh.length);i++)marker(mesh,i,color,1.7);
    return;
  }
  if(mode==='outline'){
    line(reference,FACE_OVAL,amber,3,true);
    line(reference,[33,263],amber,2,false,[5,5]);
    line(reference,[168,1],amber,2,false,[5,5]);
    line(reference,[61,291],amber,2,false,[5,5]);
  }
  for(const i of FACE_ANCHORS)marker(reference,i,amber,8,true);
  for(const i of FACE_ANCHORS)marker(live,i,blue,4.5);
}
export function headGuideHint(pose,config){
  if(!pose?.usable)return 'Keep one face visible to the camera';
  const d=pose.deltas;
  const ranked=[
    ['headX',config.maxTranslation,'Move slightly right','Move slightly left'],
    ['headY',config.maxTranslation,'Move slightly up','Move slightly down'],
    ['headZ',config.maxScaleChange,'Move a little farther away','Move a little closer'],
    ['headYaw',config.maxYawDeg,'Match your face angle to the reference','Match your face angle to the reference'],
    ['headPitch',config.maxPitchDeg,'Match your chin angle to the reference','Match your chin angle to the reference'],
    ['headRoll',config.maxRollDeg,'Level your head to match the reference','Level your head to match the reference']
  ].filter(([k])=>Number.isFinite(d[k])).sort((a,b)=>Math.abs(d[b[0]])/b[1]-Math.abs(d[a[0]])/a[1]);
  const top=ranked[0];return top&&Math.abs(d[top[0]])/top[1]>.8?(d[top[0]]>0?top[2]:top[3]):'Match the reference and hold still';
}
export class OpenEyeTrackLabAdapter {
  static FILTER_OPTIONS_SUPPORTED = true;
  static GAZE_FILTER_MODES_SUPPORTED = true;
  constructor(options = {}) {
    this.options = {sdkBase: DEFAULT_BASE, preset:'full', blinkDetection:true, lightingCheck:true, continuousLightingMonitoring:false, calibrationTargetProgress:'none', titlePrefix:'ET:', setupTitle:'OET: Setup', chunkSize:200, requireFullscreen:false, calibrationQualityGate:true, maxValidationPx:100, maxPointErrorPx:200, maxPrecisionPx:25, maxDataLoss:0.2, maxAttempts:3, retryPreset:'progressive', customCalibration:undefined, recordingProfile:'standard', compactData:true, gazeDecimalPlaces:-1, timingDiagnostics:options.operatingMode==='dev'||options.recordingProfile==='diagnostic', ...options};
    prepareSampleExport([],this.options);
    this.cameraGate=resolveCameraGateOptions(this.options);
    this.cameraGateAttempts=[];this.cameraGateAccepted=false;this.cameraGateRuntime=null;this.cameraGateAbort=null;
    const legacy=typeof options.gazeFiltering==='boolean'||(options.gazeFiltering===undefined&&options.elgSmoothing!==undefined);
    this.options.gazeFiltering=options.gazeFiltering===undefined?(legacy?true:'offline-adaptive'):options.gazeFiltering;
    this.options.elgSmoothing=options.elgSmoothing===undefined?legacy:options.elgSmoothing;
    if(typeof this.options.elgSmoothing!=='boolean')throw Error('elgSmoothing must be Boolean');
    if(typeof this.options.gazeFiltering!=='boolean'&&!['offline-adaptive','low-latency','balanced','none'].includes(this.options.gazeFiltering))throw Error('Invalid gazeFiltering mode: choose offline-adaptive, low-latency, balanced or none');
    if(!['dual','paired'].includes(this.options.elgPreprocessing??'paired'))throw Error('Invalid elgPreprocessing');
    if(!['legacy','gam','polynomial','full_quadratic','linear'].includes(this.options.gazeModel??'legacy'))throw Error('Invalid gazeModel');
    if(!['CPU','GPU'].includes(this.options.mediaPipeDelegate??'CPU'))throw Error('Invalid mediaPipeDelegate');
    if(!['main','worker','hybrid','hybrid-pipeline'].includes(this.options.elgExecution??'main'))throw Error('Invalid elgExecution');
    if(['worker','hybrid','hybrid-pipeline'].includes(this.options.elgExecution)&&(this.options.frameAcquisition!=='stream-worker'||this.options.samplingStrategy!=='elg-result'))throw Error('ELG worker requires stream-worker and elg-result');
    if(this.options.elgExecution==='hybrid-pipeline'&&(this.options.frameBufferCapacity??1)!==1)throw Error('hybrid-pipeline requires frameBufferCapacity 1');
    if(!['camera','elg-result'].includes(this.options.samplingStrategy??'camera'))throw Error('Invalid samplingStrategy');
    if(this.options.samplingStrategy==='elg-result'&&!['buffered','stream-worker'].includes(this.options.frameAcquisition??'camera'))throw Error('elg-result requires buffered or stream-worker frameAcquisition');
    if(!['camera','buffered','stream-worker'].includes(this.options.frameAcquisition??'camera'))throw Error('Invalid frameAcquisition');
    if(this.options.frameAcquisition==='stream-worker'&&(this.options.samplingStrategy!=='elg-result'||(this.options.frameBufferOverflow??'drop-oldest')!=='drop-oldest'))throw Error('stream-worker requires elg-result and drop-oldest');
    if(!Number.isInteger(this.options.frameBufferCapacity??(this.options.frameAcquisition==='stream-worker'?1:3))||(this.options.frameBufferCapacity??(this.options.frameAcquisition==='stream-worker'?1:3))<1||(this.options.frameBufferCapacity??(this.options.frameAcquisition==='stream-worker'?1:3))>10)throw Error('frameBufferCapacity must be 1–10');
    if(!['drop-oldest','drop-newest'].includes(this.options.frameBufferOverflow??'drop-oldest'))throw Error('Invalid frameBufferOverflow');
    this.options.operatingMode=options.operatingMode??(this.options.recordingProfile==='diagnostic'?'dev':'normal');
    if(!['normal','dev'].includes(this.options.operatingMode))throw Error('Invalid operatingMode');
    if(this.options.operatingMode==='normal'&&this.options.recordingProfile==='diagnostic')throw Error('Diagnostic profile requires dev operatingMode');
    if(typeof this.options.blinkDetection!=='boolean')throw Error('blinkDetection must be Boolean');
    if(typeof this.options.lightingCheck!=='boolean'||typeof this.options.continuousLightingMonitoring!=='boolean')throw Error('Lighting check and continuous monitoring must be Boolean');
    if(!['none','shade'].includes(this.options.calibrationTargetProgress)) throw new Error('Invalid calibrationTargetProgress');
    this.readingBreakConfig=options.readingBreak ? {...options.readingBreak} : null;
    if(this.readingBreakConfig){
      const b=this.readingBreakConfig;
      if(!Number.isInteger(b.every)||b.every<1||!Number.isInteger(b.total)||b.total<=b.every||
        !CALIBRATION_POINT_COUNTS.includes(b.points)||!CALIBRATION_RUN_COUNTS.includes(b.repetitions)||
        !Number.isInteger(b.maxAttempts)||b.maxAttempts<1||b.maxAttempts>3)throw new Error('Invalid reading break configuration');
    }
    this.readingBreakEvents=[];this.inReadingBreak=false;this.incompleteReason=null;
    this.driftConfig=resolveDriftOptions(options.drift);
    this.headConfig=resolveHeadOptions(options.head);
    this.headEvents=[];
    this.headMonitor={pending:false,badSince:null,goodSince:null,lastTime:null};
    this.headCurrent=null;
    this.headMesh=null;
    this.headReference=null;
    this.driftSlot=0;
    this.driftCounter=0;
    if (typeof this.options.requireFullscreen!=='boolean') throw new Error('requireFullscreen must be Boolean');
    if (typeof this.options.timingDiagnostics!=='boolean') throw new Error('timingDiagnostics must be Boolean');
    if (typeof this.options.calibrationQualityGate !== 'boolean') throw new Error('calibrationQualityGate must be true or false');
    if (!Number.isInteger(this.options.chunkSize) || this.options.chunkSize < 1) throw new Error('Invalid chunkSize');
    for (const key of ['maxValidationPx','maxPointErrorPx','maxPrecisionPx','maxDataLoss']) {
      if (!Number.isFinite(this.options[key]) || this.options[key] < 0) throw new Error('Invalid '+key);
    }
    if (this.options.maxDataLoss >= 1 || !Number.isInteger(this.options.maxAttempts) || this.options.maxAttempts < 1) throw new Error('Invalid calibration gate settings');
    this.options.customCalibration = {...this.options.customCalibration};
    calibrationProtocolForAttempt(this.options,1);
    calibrationProtocolForAttempt(this.options,2);
    this.attempts = [];
    this.timing = {frames:[],videoFrames:[],longTasks:[],geometryChanges:[],limit:20000};
    this.sessionId = crypto.randomUUID();
    this.markers = [];
    this.counter = 0;
    this.readingPassageCounter = 0;
    this.practicePassageCounter = 0;
    this.prolificId = null;
    this.enteredFullscreen = false;
    this.recording = false;
    this.attached = new WeakSet();
    this.readingDisposers = new Set();
    this.pagehide = () => this.close();
  }
  async loadSdk() {
    if(this.sdk)return this.sdk;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Webcam requires HTTPS or localhost and camera permission.');
    const base = new URL(this.options.sdkBase, location.href);
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    this.base = base.href;
    const sdkUrl = new URL('openeyetrack.es.js',base);
    sdkUrl.searchParams.set('build',ADAPTER_BUILD_ID==='unpublished'?ADAPTER_VERSION:ADAPTER_BUILD_ID);
    const sdk = await import(sdkUrl.href);
    if (String(sdk.OPEN_EYE_TRACK_API_VERSION) !== '1') throw new Error('Unsupported OpenEyeTrack Experiment API');
    assertMatchingBuild(ADAPTER_BUILD_ID,sdk.OPEN_EYE_TRACK_BUILD_ID);
    this.sdk = sdk;
    return sdk;
  }
  // Cache the complete illustrated guide as soon as the study is prepared.
  // This only imports the SDK and builds HTML; it does not create a runtime,
  // start a worker, request camera permission, or collect participant data.
  preloadPreparation() {
    if (!this.preparationPromise) {
      this.preparationPromise = this.loadSdk().then(sdk => {
        if (typeof sdk.calibrationPreparationMarkup !== 'function') throw new Error('Preparation guide unavailable; deploy the matching SDK');
        const markup = sdk.calibrationPreparationMarkup();
        if (typeof markup !== 'string' || !markup.trim()) throw new Error('Preparation guide is empty');
        return markup;
      }).catch(error => {
        this.preparationPromise = null;
        throw error;
      });
    }
    return this.preparationPromise;
  }
  async initialize() {
    if (this.runtime) return;
    const sdk = await this.loadSdk();
    const base = new URL(this.base);
    const worker = new URL('workers/face-landmarker.worker.js',base);
    // Worker constructor requires a same-origin entry. The blob imports the
    // packaged module via CORS; the SDK passes absolute model and WASM URLs.
    const assets = {};
    // Preview bundles use immutable code paths; shared large assets remain in the versioned SDK asset directory.
    if(ADAPTER_BUILD_ID!=='unpublished'){
      const shared=new URL('../../',base);
      assets.modelsBaseUrl=new URL('models/',shared).href;
      assets.ortWasmBaseUrl=new URL('ort/',shared).href;
      assets.mediapipeWasmBaseUrl=new URL('mediapipe/wasm/',shared).href;
    }
    if (worker.origin !== location.origin) {
      this.workerBlob = URL.createObjectURL(new Blob(['import '+JSON.stringify(worker.href)+';'],{type:'text/javascript'}));
      assets.faceLandmarkerWorkerUrl = this.workerBlob;
    }
    const video = this.video = node('video');
    video.autoplay = true; video.muted = true; video.playsInline = true;
    video.style.cssText = 'position:fixed;left:-10000px;top:0;width:240px;height:180px;pointer-events:none;';
    document.body.append(video);
    this.runtime = new sdk.OpenEyeTrackRuntime({video,assetBaseUrl:base.href,assets,blinkDetection:this.options.blinkDetection,lightingCheck:this.options.lightingCheck,continuousLightingMonitoring:this.options.continuousLightingMonitoring,mediaPipeDelegate:this.options.mediaPipeDelegate??'CPU',mediaPipeMaxHz:this.options.mediaPipeMaxHz??15,elgExecution:this.options.elgExecution??'main',elgPreprocessing:this.options.elgPreprocessing??'paired',elgSmoothing:this.options.elgSmoothing,gazeFiltering:this.options.gazeFiltering,samplingStrategy:this.options.samplingStrategy,frameAcquisition:this.options.frameAcquisition,frameBufferCapacity:this.options.frameBufferCapacity,frameBufferOverflow:this.options.frameBufferOverflow??'drop-oldest',mode:this.options.operatingMode,recordingProfile:this.options.recordingProfile==='diagnostic'?'extended':this.options.recordingProfile==='extended'?'research':'standard',retainCalibrationFaceReference:this.headConfig.enabled,onFrame:this.headConfig.enabled?frame=>this.observeHead(frame):undefined});
    assertExecutionMode(this.runtime,this.options);
    window.addEventListener('pagehide',this.pagehide);
  }
  async runCameraQualityGate(panel,status,preparationNodes=[]) {
    if(!this.cameraGate.enabled)return;
    if(this.cameraGateAccepted&&this.cameraGateRuntime===this.runtime)return;
    this.cameraGateAccepted=false;this.cameraGateRuntime=null;
    const controller=new AbortController();this.cameraGateAbort=controller;
    const signal=controller.signal;
    // Replace the preparation view temporarily, retaining the same DOM nodes and handlers for calibration retries.
    const previousHidden=preparationNodes.map(el=>el.hidden);
    for(const el of preparationNodes)el.hidden=true;
    const oldStatusStyle=status.style.cssText;
    const oldPanelStyle=panel.style.cssText;
    panel.style.cssText+='width:min(620px,100%);padding:28px 24px;';
    status.style.cssText='margin:16px 0;font:700 22px/1.4 system-ui;overflow-wrap:anywhere;';
    const area=node('div');
    area.style.cssText='padding:8px 0;text-align:center;';
    const heading=node('h2','Camera frame-rate check');
    heading.style.cssText='margin:0 0 16px;font:700 28px/1.2 system-ui;';
    heading.tabIndex=-1;
    const detail=node('p','Keep this tab visible. Use even lighting on your face and avoid bright lights behind you.');
    const controls=node('div');
    const required=node('p','Required camera frequency: '+this.cameraGate.minFps+' frames/s');
    required.style.cssText='margin:0;color:#475569;font:15px/1.4 system-ui;';
    detail.style.cssText='margin:16px 0;font:16px/1.55 system-ui;';
    area.append(heading,required,status,detail,controls);panel.append(area);
    panel.scrollTop=0;
    heading.focus({preventScroll:true});
    const choice=()=>new Promise((resolve,reject)=>{
      const retry=node('button','Check again'),end=node('button','End session');
      retry.style.cssText='padding:10px 16px;background:#166534;color:white;border:0;border-radius:8px;cursor:pointer;margin:4px;';
      end.style.cssText='padding:10px 16px;background:white;color:#172033;border:1px solid #cbd5e1;border-radius:8px;cursor:pointer;margin:4px;';
      const clean=()=>{signal.removeEventListener('abort',cancel);retry.remove();end.remove();};
      const cancel=()=>{clean();reject(new Error('Camera check cancelled'));};
      retry.onclick=()=>{clean();resolve(true);};
      end.onclick=()=>{clean();resolve(false);};
      signal.addEventListener('abort',cancel,{once:true});
      controls.append(retry,end);
      retry.focus({preventScroll:true});
      if(signal.aborted)cancel();
    });
    try {
      while(!signal.aborted){
        status.style.color='#172033';
        status.textContent='Checking camera frame rate…';
        detail.textContent='Keep this tab visible while the camera is checked for '+(this.cameraGate.durationMs/1000)+' seconds. Keep your face evenly lit.';
        const measurement=await measureCameraDelivery(this.video,{durationMs:this.cameraGate.durationMs,signal});
        const passed=evaluateCameraDelivery(measurement,this.cameraGate.minFps);
        this.cameraGateAttempts.push({attempt:this.cameraGateAttempts.length+1,timestamp:now(),minFps:this.cameraGate.minFps,configuredFps:this.camera?.frameRate??null,...measurement,passed});
        if(passed){
          this.cameraGateAccepted=true;this.cameraGateRuntime=this.runtime;
          status.textContent='Camera check passed ('+measurement.fps.toFixed(1)+' frames/s). Preparing calibration…';
          return;
        }
        const rate=Number.isFinite(measurement.fps)?measurement.fps.toFixed(1)+' frames/s':'No reliable frame-rate measurement';
        status.style.color='#9a3412';
        status.textContent=rate;
        detail.textContent=measurement.reason==='tab_not_visible'?'Keep the experiment tab in the foreground and check again.':measurement.reason==='video_frame_callbacks_unavailable'?'This browser cannot measure camera delivery. Use a supported desktop browser or end the session.':'Improve front-facing lighting (for example, switch on a desk lamp), avoid backlighting, and close other camera applications or experiment tabs. A low frame rate can also reflect camera or computer limitations. Then check again.';
        if(!await choice()){
          const error=new Error('Participant ended camera quality check');error.cameraGateEnded=true;throw error;
        }
      }
      throw new Error('Camera check cancelled');
    }finally{
      // Restore preparation and status for any calibration retry or terminal error.
      panel.append(status);area.remove();
      panel.style.cssText=oldPanelStyle;status.style.cssText=oldStatusStyle;
      preparationNodes.forEach((el,i)=>{el.hidden=previousHidden[i];});
      panel.scrollTop=0;
      if(this.cameraGateAbort===controller)this.cameraGateAbort=null;
    }
  }
  async setup() {
    // Wait before mounting the instructions, so text and inline SVGs appear
    // in the same render. lab.js displays its existing preparing screen if
    // the early preload has not finished yet.
    const preparationMarkup = await this.preloadPreparation();
    // User gesture and a visible error rather than silently proceeding.
    const overlay = node('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#f4f6f8;color:#172033;display:grid;place-items:center;padding:12px;box-sizing:border-box;overflow:auto;';
    const panel = node('div');
    panel.style.cssText = 'width:min(900px,100%);max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;padding:18px 22px;background:white;border:1px solid #dbe3e8;border-radius:16px;font:15px/1.4 system-ui;text-align:center;';
    const title = node('h2','Prepare for eye tracking');
    title.style.cssText='margin:0 0 6px;font:700 25px/1.2 system-ui;';
    const text = node('p','Follow these six tips for accurate eye tracking.');
    const privacy = node('p','Your browser processes webcam images locally to estimate where you are looking. OpenEyeTrack never saves or transmits any images or video of you. When study data are submitted to a server, only derived eye-tracking measurements (such as gaze coordinates, timing and tracking quality), study responses and session information are sent — never webcam images or video.');
    privacy.style.cssText='margin:0 0 10px;padding:10px 12px;border:1px solid #dbe3e8;border-radius:8px;background:#f1f6f7;font:14px/1.4 system-ui;text-align:left;';
    text.style.cssText='margin:0 0 10px;font:15px/1.35 system-ui;';
    const guide=node('div');
    guide.innerHTML=preparationMarkup;
    const button = node('button',this.options.requireFullscreen?'Enter fullscreen and start calibration':'Start camera and calibration');
    if(this.options.requireFullscreen) text.textContent += ' Keep fullscreen enabled throughout the study.';
    button.style.cssText='padding:11px 17px;background:#172033;color:white;border:0;border-radius:9px;font:700 15px system-ui;cursor:pointer;';
    const status = node('p');
    status.setAttribute('role','status');
    const buildLabel=node('p','OpenEyeTrack build '+String(this.sdk?.OPEN_EYE_TRACK_BUILD_ID??'unknown').slice(0,12)+' · ELG '+(this.options.elgExecution??'main')+' · '+(this.options.elgPreprocessing??'paired')+' · Gaze filtering: '+(this.options.gazeFiltering===true?'legacy':this.options.gazeFiltering===false?'none':this.options.gazeFiltering));
    buildLabel.style.cssText='font:12px monospace;color:#475569;margin:6px 0;';
    panel.append(title,buildLabel,text,privacy,guide,button,status); overlay.append(panel);
    await new Promise((resolve,reject) => {
      const abort = node('button','End session');
      abort.style.cssText='padding:9px 14px;background:white;color:#172033;border:1px solid #cbd5e1;border-radius:9px;font:15px system-ui;cursor:pointer;';
      button.insertAdjacentElement('afterend',abort);abort.style.marginLeft='8px';
      let busy = false;
      const fail = error => {
        this.close(); button.remove(); abort.remove();
        status.textContent = 'Eye-tracking setup ended: '+String(error)+'. No experimental trials will run. You may close this page.';
        document.body.append(overlay); reject(error);
      };
      abort.onclick = () => { if (!busy) fail(new Error('Participant ended setup')); };
      button.onclick = async () => {
        if (busy) return;
        busy = true; button.disabled = true; abort.disabled = true;
        const attempt = this.attempts.length+1;
        const protocol = calibrationProtocolForAttempt(this.options,attempt);
        const {preset,points,repetitions} = protocol;
        let result = null, verdict, config, before, after, changed=false;
        const onResize = () => { changed = true; };
        try {
          if(this.options.requireFullscreen) {
            // Request while the click still provides transient user activation.
            this.enteredFullscreen = await enterStudyFullscreen(document) || this.enteredFullscreen;
          }
          status.textContent = 'Loading eye tracker…';
          await this.initialize();
          this.camera = await this.runtime.setConnectionState(true,{frameRate:60,...this.options.cameraConfig});
          await this.runCameraQualityGate(panel,status,[title,text,privacy,guide,button,abort]);
          overlay.remove();
          config = this.sdk.defaultCalibrationConfig();
          Object.assign(config,{points,repetitions});
          const model=this.options.gazeModel??'legacy';
          if(model!=='legacy')config.model={...config.model,type:model,headPoseMode:'position_orientation',ridge:model==='gam'?.1:.05,splineKnots:5};
          config.target={...config.target,progressMode:this.options.calibrationTargetProgress};
          before = geometry();
          if(this.options.requireFullscreen && document.fullscreenElement!==document.documentElement) throw new Error('Fullscreen was exited before calibration');
          window.addEventListener('resize',onResize);
          document.addEventListener('fullscreenchange',onResize);
          try {
            result = await this.runtime.runSetupProcedure({ui:'default',config});
          } finally {
            window.removeEventListener('resize',onResize);
            document.removeEventListener('fullscreenchange',onResize);
          }
          after = geometry();
          changed ||= JSON.stringify(before)!==JSON.stringify(after);
          verdict = decideCalibration(result,config,this.options,changed,this.runtime.hasCalibration());
          if(this.headConfig.enabled && verdict.accepted) {
            const ref=this.runtime.getCalibrationFaceReference?.();
            if(!ref||!result.calibration?.headPoseReference||ref.calibrationId!==result.calibration.id) {
              verdict.accepted=false;verdict.blockingIssues.push('No usable calibration face reference');
            }else{
              this.headMesh=ref.face;
              this.headReference=result.calibration.headPoseReference;
              this.headReferenceDistance=ref.distance;
            }
          }
          if(this.options.requireFullscreen && document.fullscreenElement!==document.documentElement) {
            verdict.accepted=false;
            verdict.blockingIssues.push('Fullscreen is required');
          }
        } catch (error) {
          if(error?.cameraGateEnded){fail(error);return;}
          verdict = {passed:false,accepted:false,qualityGateEnabled:this.options.calibrationQualityGate,qualityGateBypassed:false,issues:[String(error)],blockingIssues:[String(error)]};
          after = geometry();
          // Recreate the runtime after initialization/setup errors, not ordinary quality failures.
          this.close(); this.runtime = null;
        }
        this.attempts.push({attempt,preset,protocol,config,before,after,changed,result,...verdict});
        if (verdict.accepted) {
          this.setupResult = result;
          this.validation = this.runtime.getValidationMetrics();
          this.acceptedGeometry = after;
          this.setupAccepted = true;
          overlay.remove(); resolve(); return;
        }
        document.body.append(overlay);
        if (attempt >= this.options.maxAttempts) {
          fail(new Error('Calibration did not meet quality requirements after '+attempt+' attempts')); return;
        }
        title.textContent = 'Please repeat calibration';
        text.textContent = 'Review the tips below. Keep your head steady, look at the centre of each dot until it moves, and keep the browser window unchanged. The experiment cannot start until calibration is accepted.';
        const mean = result?.validation?.meanPx;
        status.textContent = 'Attempt '+attempt+'/'+this.options.maxAttempts+
          (Number.isFinite(mean)?' · mean error '+mean.toFixed(1)+' px. ':' · ')+verdict.blockingIssues.join('; ');
        const next = calibrationProtocolForAttempt(this.options,attempt+1);
        button.textContent = 'Repeat calibration ('+next.preset+': '+next.points+' targets × '+next.repetitions+' rounds)';
        busy = false; button.disabled = false; abort.disabled = false;
      };
      // Mount only after the complete guide and both button handlers are ready.
      document.body.append(overlay);
    });
  }
  startTiming() {
    const t = this.timing, add = (array,item) => { if (array.length<t.limit) array.push(item); else t.truncated=true; };
    this.geometryListener=()=>add(t.geometryChanges,{timeMs:performance.now(),...geometry()});
    window.addEventListener?.('resize',this.geometryListener);
    document.addEventListener?.('fullscreenchange',this.geometryListener);
    if (!this.options.timingDiagnostics) return;
    const frame = stamp => {
      if (!this.recording) return;
      add(t.frames,{frameTimeMs:stamp,callbackTimeMs:performance.now()});
      this.rafId = requestAnimationFrame(frame);
    };
    if (typeof requestAnimationFrame==='function') this.rafId = requestAnimationFrame(frame);
    const videoFrame = (stamp,m) => {
      if (!this.recording) return;
      add(t.videoFrames,{frameTimeMs:stamp,callbackTimeMs:performance.now(),mediaTimestampMs:m.mediaTime*1000,presentedFrames:m.presentedFrames,captureTimeMs:m.captureTime??null,expectedDisplayTimeMs:m.expectedDisplayTime??null});
      this.rvfcId=this.video.requestVideoFrameCallback(videoFrame);
    };
    if (this.video?.requestVideoFrameCallback) this.rvfcId=this.video.requestVideoFrameCallback(videoFrame);
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      this.observer = new PerformanceObserver(list => {for(const e of list.getEntries()) add(t.longTasks,{startTimeMs:e.startTime,durationMs:e.duration});});
      this.observer.observe({entryTypes:['longtask']});
    }

  }
  stopTiming() {
    if (this.rafId!=null) cancelAnimationFrame(this.rafId);
    if (this.rvfcId!=null) this.video?.cancelVideoFrameCallback?.(this.rvfcId);
    this.observer?.disconnect();
    if (this.geometryListener) {
      window.removeEventListener('resize',this.geometryListener);
      document.removeEventListener?.('fullscreenchange',this.geometryListener);
    }
  }
  start() {
    if(this.options.requireFullscreen && document.fullscreenElement!==document.documentElement) throw new Error('Fullscreen was exited after calibration');
    if(this.cameraGate.enabled&&!this.cameraGateAccepted)throw Error('Complete camera quality check before recording');
    if (!this.setupAccepted || !this.runtime?.hasCalibration()) throw new Error('Complete acceptable calibration before recording');
    if (JSON.stringify(this.acceptedGeometry)!==JSON.stringify(geometry())) throw new Error('Viewport changed after validation');
    this.runtime.clearMessages();
    this.runtime.setRecordingState(true);
    this.recording = true;
    this.runtime.sendMessage('RECORDING_START');
    this.startTiming();
  }
  marker(component, id, phase, frameTime=null, readingContext=null) {
    const timestamp = now();
    const marker = {id,phase,title:component.options.title ?? '',timestamp,performanceMs:timestamp-performance.timeOrigin,frameTimeMs:frameTime,frameEpochMs:Number.isFinite(frameTime)?performance.timeOrigin+frameTime:null,callbackDelayMs:Number.isFinite(frameTime)?timestamp-performance.timeOrigin-frameTime:null};
    if (component.parameters?.phase === 'practice' || readingContext?.practice) marker.practice = true;
    if (phase === 'show') {
      const target = component.options.el?.querySelector?.('[data-oet-target]') ?? document.querySelector('[data-labjs-section="main"] [data-oet-target]');
      if (target) {
        const r = target.getBoundingClientRect();
        marker.target = {x:r.x+r.width/2,y:r.y+r.height/2,width:r.width,height:r.height};
      }
      // Opt-in stimulus geometry for research templates. Coordinates are
      // viewport CSS pixels, not device pixels; text is collected only for opt-in reading AOIs.
      const scope = readingContext ? component.options.el : document.querySelector('[data-labjs-section="main"]');
      const regions = scope?.querySelectorAll?.('[data-oet-region]') ?? [];
      if (regions.length) marker.regions = Array.from(regions, el => {
        const r = el.getBoundingClientRect();
        return {id:el.getAttribute('data-oet-region'),left:r.left,top:r.top,width:r.width,height:r.height};
      });
      if (readingContext) {
        marker.reading = {passage_id:readingContext.itemId,page:readingContext.page,page_visit:readingContext.visit,passage_order:readingContext.passageOrder};
        marker.wordAoiSchema = 1;
        marker.lineAssignmentSchema = 1;
        marker.lineAssignmentRegions = readingLineBands(marker.regions??[],innerWidth,innerHeight);
        marker.words = collectReadingWords(scope,readingContext);
      }
    }
    this.markers.push(marker);
    this.runtime.sendMessage('COMPONENT_'+phase.toUpperCase()+' '+id);
  }
  // A paginated passage is one lab.js screen, but every visit gets its own
  // gaze trial ID, marker set and behavioral row (including revisits).
  attachReadingPassage(component) {
    let dispose = null;
    component.on('show', () => {
      if (!this.recording || dispose) return;
      const el = component.options.el;
      const reader = el.querySelector('[data-oet-reader]');
      const pages = Array.from(reader.querySelectorAll('template[data-oet-page]'));
      const mount = reader.querySelector('[data-oet-page-mount]');
      if (!pages.length || !mount) throw new Error('Reading passage has no pages');
      const wordAois = reader.hasAttribute?.('data-oet-word-aois') ?? false;
      let cumulativeWords=0;
      const passageOffsets=wordAois?pages.map(page=>{
        const offset=cumulativeWords;
        cumulativeWords+=readingWordCount(page.content);
        return offset;
      }):[];
      const practice=component.parameters?.phase==='practice';
      const guided=practice&&component.parameters?.practice_guided===true;
      const guide=guided?reader.querySelector('[data-oet-practice-guide]'):null;
      if(guided&&(!guide||pages.length!==2))throw Error('Guided practice needs two pages and a prompt');
      const steps=['ArrowRight','ArrowLeft','ArrowRight','ArrowRight'];
      const prompts=['Press the Right Arrow (→) to turn the page.','Now press the Left Arrow (←) to return to page 1.','Press the Right Arrow (→) again.','Press the Right Arrow (→) on the last page to finish.'];
      let step=0;
      const passageOrder=practice?null:++this.readingPassageCounter;
      const practiceOrder=practice?++this.practicePassageCounter:null;
      const visits = new Map();
      let index = 0, active = null, sequence = 0, finished = false;
      const virtual = {options:{title:practice?'ET: Practice page':'ET: Read page',el:mount},parameters:component.parameters};
      const present = (next, direction) => {
        index = next;
        const page = pages[index];
        const id = this.sessionId+':'+(++this.counter);
        const count = (visits.get(index)??0)+1;
        visits.set(index,count);
        this.runtime.setTrial(id);
        this.marker(virtual,id,'run');
        mount.replaceChildren(page.content.cloneNode(true));
        // DOM insertion timestamp, not a physical screen-onset measurement.
        this.marker(virtual,id,'show',null,wordAois?{
          itemId:component.parameters.provo_item_id,page:index+1,visit:count,passageOrder,
          passageOffset:passageOffsets[index],practice
        }:null);
        const lines = Array.from(mount.querySelectorAll('.oet-reading-line')).map(x=>x.textContent);
        active = {id,page:index+1,visit:count,visit_order:++sequence,
          navigation_in:direction,start:performance.now(),lines};
      };
      const endVisit = direction => {
        if (!active) return;
        const end = performance.now();
        this.marker(virtual,active.id,'end');
        this.runtime.setTrial(null);
        component.options.datastore.commit({
          sender:practice?'ET: Practice page':'ET: Read page',sender_type:'oet.ReadingPage',
          phase:practice?'practice':'experimental',practice_order:practiceOrder,
          oet_component_id:active.id,oet_session_id:this.sessionId,
          source_corpus:component.parameters.source_corpus,
          provo_item_id:component.parameters.provo_item_id,
          passage_order:passageOrder,page_count:pages.length,page:active.page,page_visit:active.visit,
          page_visit_order:active.visit_order,navigation_in:active.navigation_in,
          navigation_out:direction,line_count:active.lines.length,
          page_text:active.lines.join('\n'),duration:end-active.start,
          time_show:active.start,time_end:end,time_commit:performance.now(),
          ended_on:'navigation',timestamp:new Date().toISOString()
        });
        active=null;
      };
      const key = event => {
        if (finished || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
            !['ArrowLeft','ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        if(guided){
          if(event.key!==steps[step])return;
          step++;
          if(step<steps.length)guide.textContent=prompts[step];
        }
        if (event.key==='ArrowLeft') {
          if(index===0)return;
          endVisit('back');present(index-1,'back');
        } else {
          endVisit('forward');
          if(index+1<pages.length)present(index+1,'forward');
          else {
            finished=true;dispose?.();
            void component.end('reading complete');
          }
        }
      };
      dispose = () => {
        document.removeEventListener('keydown',key);
        this.readingDisposers.delete(dispose);
        dispose=null;
      };
      this.readingDisposers.add(dispose);
      if(guided)guide.textContent=prompts[0];
      present(0,'start');
      document.addEventListener('keydown',key);
      component.on('end', () => {
        if(active && this.recording)endVisit('component_end');
        dispose?.();
      });
    });
  }
  // Explicit candidate screen before a complete passage/trial/scene; count actual
  // visits after randomisation, not pages or low-level lab.js components.
  observeHead(frame) {
    if(!this.recording||this.inReadingBreak||!this.headConfig.enabled||!this.headReference)return;
    const t=performance.now();
    if(frame.detectedFaces!==1||!frame.face||!frame.features){
      this.headCurrent=null;
      this.headMonitor=advanceHeadMonitor(this.headMonitor,{usable:false},t,this.headConfig);
      return;
    }
    if(frame.face===this.headCurrent?.face)return;
    const pose=evaluateHeadPose(frame.features,this.headReference,this.headConfig);
    this.headCurrent={face:frame.face,features:frame.features,pose,t};
    const was=!!this.headMonitor.pending;
    // Hysteresis: once pending, require 80% of the trigger limits to recover.
    const evaluated=was?evaluateHeadPose(frame.features,this.headReference,this.headConfig,.8):pose;
    this.headMonitor=advanceHeadMonitor(this.headMonitor,evaluated,t,this.headConfig);
    if(was!==!!this.headMonitor.pending){
      const event={timestamp:now(),type:this.headMonitor.pending?'displacement_detected':'pose_recovered',distance:pose.distance,issues:pose.issues,deltas:pose.deltas};
      this.headEvents.push(event);
      this.runtime.sendMessage('HEAD_'+event.type.toUpperCase());
    }
  }
  async realignHead(component,context) {
    if(!this.headConfig.enabled||!this.headMonitor.pending||!this.headMesh)return false;
    const cfg=this.headConfig;
    const id=this.sessionId+':'+(++this.counter);
    const started=now(),before=this.headCurrent?.pose??null;
    let overlay=null,preview=null,disposed=false,skipped=false,heldSince=null,heldFrame=null,heldStamp=null,success=false,reason='timeout';
    const dispose=()=>{disposed=true;overlay?.remove();if(preview)preview.srcObject=null;this.readingDisposers.delete(dispose);};
    this.readingDisposers.add(dispose);
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const virtual={options:{title:'ET: Head realignment',el:null}};
    this.runtime.setTrial(id);
    this.marker(virtual,id,'run');
    try{
      overlay=node('div');
      overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#f4f6f8;color:#172033;display:grid;place-items:center;padding:16px;box-sizing:border-box;';
      const panel=node('div');panel.style.cssText='max-width:720px;width:100%;max-height:95vh;overflow:auto;text-align:center;font:18px system-ui;';
      const title=node('h2','Return to your calibration position');
      const instruction=node('p',cfg.guide==='mesh'?'Align the blue landmarks with the amber reference.': 'Fit your face to the amber guide. Move the blue dots into the amber rings, then hold still.');
      const wrap=node('div');wrap.style.cssText='position:relative;width:min(660px,100%);margin:12px auto;background:#172033;';
      preview=node('video');preview.autoplay=true;preview.muted=true;preview.playsInline=true;preview.srcObject=this.video.srcObject;
      preview.style.cssText='display:block;width:100%;height:auto;transform:scaleX(-1);';
      const canvas=node('canvas');canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
      const status=node('p','Align your face with the reference');status.setAttribute('role','status');
      const skip=node('button','Continue without realignment');skip.onclick=()=>{skipped=true;};
      wrap.append(preview,canvas);panel.append(title,instruction,wrap,status,skip);overlay.append(panel);document.body.append(overlay);
      virtual.options.el=overlay;
      this.marker(virtual,id,'show');
      const draw=()=>{
        const w=this.video.videoWidth||640,h=this.video.videoHeight||360;
        if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
        const ctx=canvas.getContext('2d');if(!ctx)return;
        drawHeadGuide(ctx,this.headMesh,this.headCurrent?.face,w,h,cfg.guide);
      };
      const deadline=performance.now()+cfg.timeoutMs;
      while(!disposed&&this.recording&&!skipped&&performance.now()<deadline){
        const current=this.headCurrent;
        const stableGeometry=JSON.stringify(geometry())===JSON.stringify(this.acceptedGeometry);
        const fresh=current&&performance.now()-current.t<=500&&!document.hidden&&stableGeometry;
        const pose=fresh?evaluateHeadPose(current.features,this.headReference,cfg,.8):null;
        if(pose?.usable&&!pose.exceeded){
          if(heldFrame!==current.face){
            if(heldStamp==null||current.t-heldStamp>500)heldSince=current.t;
            heldSince??=current.t;heldStamp=current.t;heldFrame=current.face;
          }
          status.textContent='Good alignment — hold still…';
          if(heldStamp-heldSince>=cfg.holdMs){success=true;reason='aligned';break;}
        }else{
          heldSince=null;heldStamp=null;heldFrame=null;
          status.textContent=!stableGeometry?'Restore the original browser window or fullscreen before continuing.':fresh?headGuideHint(pose,cfg):'Keep one face visible to the camera';
        }
        draw();await wait(50);
      }
      if(skipped)reason='participant_skipped';
      if(disposed||!this.recording)reason='interrupted';
    }catch(error){reason='error';console.error('Head realignment failed',error);}
    finally{
      if(this.recording){this.marker(virtual,id,'end');this.runtime.setTrial(null);}
      dispose();
    }
    if(success){this.headMonitor={pending:false,badSince:null,goodSince:null,lastTime:null};}
    const after=this.headCurrent?.pose??null;
    const event={type:'realignment',guide:cfg.guide,id,started,ended:now(),success,reason,...context,before,after};
    this.headEvents.push(event);
    if(this.recording)component.options.datastore.commit({sender:'ET: Head realignment',sender_type:'oet.HeadRealignment',oet_session_id:this.sessionId,oet_component_id:id,head_success:success,head_reason:reason,head_guide:cfg.guide,head_started:started,head_ended:event.ended,head_before:JSON.stringify(before),head_after:JSON.stringify(after),...context});
    return success;
  }
  // Full-length reading pilot only: use the actual shuffled passage boundary,
  // not item IDs. Keep the recorder and session intact across breaks.
  async readingBreak(component,context) {
    const cfg=this.readingBreakConfig;
    if(!cfg||context.slot<=1||(context.slot-1)%cfg.every!==0)return true;
    const completed=context.slot-1;
    this.inReadingBreak=true;
    const virtual={options:{title:'ET: Reading break',el:null}};
    const breakId=this.sessionId+':'+(++this.counter);
    const started=now();
    let overlay=null,dispose=null;
    const event={completedPassages:completed,nextItem:context.provo_item_id,started,attempts:[],accepted:false};
    this.readingBreakEvents.push(event);
    this.runtime.setTrial(breakId);this.marker(virtual,breakId,'run');this.marker(virtual,breakId,'show');
    this.runtime.sendMessage('READING_BREAK_START '+completed);
    try {
      await new Promise((resolve,reject)=>{
        overlay=node('div');
        overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#f4f6f8;color:#172033;display:grid;place-items:center;padding:20px;';
        const panel=node('div');panel.style.cssText='max-width:680px;background:white;border:1px solid #dbe3e8;border-radius:16px;padding:26px;text-align:center;font:18px/1.5 system-ui;';
        const title=node('h2','Time for a break');
        const text=node('p',completed+' of '+cfg.total+' passages completed. Rest your eyes and stretch if needed. The camera remains active locally. When ready, return to your usual reading position. We will briefly recalibrate and check accuracy before continuing.');
        const status=node('p','');status.setAttribute('role','status');
        const button=node('button','Continue and recalibrate');button.style.cssText='padding:12px 18px;background:#172033;color:white;border:0;border-radius:9px;font:700 16px system-ui;cursor:pointer;';
        const stop=node('button','End study');stop.style.cssText='margin-left:10px;padding:12px 18px;font:16px system-ui;cursor:pointer;';
        dispose=()=>{overlay?.remove();this.readingDisposers.delete(dispose);};
        this.readingDisposers.add(dispose);
        button.onclick=async()=>{
          button.disabled=true;stop.disabled=true;
          try {
            if(this.options.requireFullscreen) this.enteredFullscreen=await enterStudyFullscreen(document)||this.enteredFullscreen;
            dispose();resolve();
          }catch(error){status.textContent='Please enter fullscreen to continue: '+String(error);button.disabled=false;stop.disabled=false;}
        };
        stop.onclick=()=>{dispose();reject(new Error('Participant ended study during break'));};
        panel.append(title,text,button,stop,status);overlay.append(panel);document.body.append(overlay);
      });
      event.breakEnded=now();
      this.marker(virtual,breakId,'end');this.runtime.setTrial(null);
      this.runtime.sendMessage('READING_BREAK_END '+completed);
      for(let attempt=1;attempt<=cfg.maxAttempts;attempt++){
        const id=this.sessionId+':'+(++this.counter);
        const recal={options:{title:'ET: Break recalibration',el:null}};
        this.runtime.setTrial(id);this.marker(recal,id,'run');this.marker(recal,id,'show');
        this.runtime.sendMessage('BREAK_RECALIBRATION_START '+completed+' '+attempt);
        const config=this.runtime.getCalibrationConfig();
        // New full fit for the new head pose, not an offset or accumulation of old samples.
        Object.assign(config,{points:cfg.points,repetitions:cfg.repetitions,adaptiveTargets:false,headPoseVariation:false,headPoseCount:1});
        config.smoothPursuit={...config.smoothPursuit,enabled:false};
        const before=geometry();let changed=!!document.hidden,result=null,verdict,after;
        const invalidate=()=>{changed=true;};
        window.addEventListener('resize',invalidate);
        document.addEventListener('fullscreenchange',invalidate);
        document.addEventListener('visibilitychange',invalidate);
        try{
          result=await this.runtime.runSetupProcedure({ui:'default',config});
          after=geometry();changed ||= JSON.stringify(before)!==JSON.stringify(after);
          verdict=decideCalibration(result,config,this.options,changed,this.runtime.hasCalibration());
          if(this.options.requireFullscreen&&document.fullscreenElement!==document.documentElement){verdict.accepted=false;verdict.blockingIssues.push('Fullscreen is required');}
          if(this.headConfig.enabled&&verdict.accepted){
            const ref=this.runtime.getCalibrationFaceReference?.();
            if(!ref||!result.calibration?.headPoseReference||ref.calibrationId!==result.calibration.id){verdict.accepted=false;verdict.blockingIssues.push('No usable calibration face reference');}
            else{this.headMesh=ref.face;this.headReference=result.calibration.headPoseReference;this.headReferenceDistance=ref.distance;}
          }
        }catch(error){after=geometry();verdict={passed:false,accepted:false,blockingIssues:[String(error)]};}
        finally{
          window.removeEventListener('resize',invalidate);
          document.removeEventListener('fullscreenchange',invalidate);
          document.removeEventListener('visibilitychange',invalidate);
          this.marker(recal,id,'end');this.runtime.setTrial(null);
          this.runtime.sendMessage('BREAK_RECALIBRATION_END '+completed+' '+attempt);
        }
        event.attempts.push({attempt,config,before,after,changed,result,...verdict});
        component.options.datastore.commit({sender:'ET: Break recalibration',sender_type:'oet.BreakRecalibration',oet_session_id:this.sessionId,oet_component_id:id,completed_passages:completed,attempt,accepted:verdict.accepted,calibration_id:result?.calibration?.id??null,validation_mean_px:result?.validation?.meanPx??null,issues:JSON.stringify(verdict.blockingIssues)});
        if(verdict.accepted){
          this.acceptedGeometry=after;
          this.headCurrent=null;this.headMonitor={pending:false,badSince:null,goodSince:null,lastTime:null};
          event.accepted=true;event.ended=now();
          return true;
        }
        if(attempt<cfg.maxAttempts){
          // No hidden automatic continuation after participant cancellation.
          if(verdict.blockingIssues.some(s=>/cancelled/i.test(s)))break;
          if(this.options.requireFullscreen&&document.fullscreenElement!==document.documentElement)break;
        }
      }
      throw new Error('Recalibration did not meet the study requirements');
    }catch(error){
      event.error=String(error);event.ended=now();
      if(!event.breakEnded){this.marker(virtual,breakId,'end');this.runtime.setTrial(null);}
      this.incompleteReason=String(error);
      // Preserve the previous blocks in the datastore; do not reset the recorder
      // or advance into trials with an unaccepted calibration.
      try{await this.finish(component.options.datastore);}
      catch(saveError){console.error('Could not finalise partial data',saveError);this.close();}
      const notice=node('div','The study has stopped: '+String(error)+'. Please contact the researcher using the study platform. Do not restart unless instructed.');
      notice.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#f4f6f8;color:#172033;display:grid;place-items:center;text-align:center;padding:40px;font:18px system-ui;';
      document.body.append(notice);
      return false;
    }finally{
      dispose?.();this.inReadingBreak=false;
    }
  }
  attachDriftCheck(component) {
    component.on('show',async ()=>{
      if(!this.recording)return;
      const slot=++this.driftSlot;
      const config=this.driftConfig;
      const p=component.parameters??{};
      const context={slot,provo_item_id:p.provo_item_id??null,trial_id:p.trial_id??null,
        phase:p.phase??null,condition:p.condition??null,scene_id:p.scene_id??p.image_id??p.scene??null};
      if(this.readingBreakConfig && !await this.readingBreak(component,context))return;
      const realigned=await this.realignHead(component,context);
      if(!this.recording)return;
      const forced=realigned&&this.headConfig.driftAfter;
      if(!shouldRunDrift(config,slot)&&!forced){
        Object.assign(component.data,{oet_drift_slot:slot,oet_drift_performed:false});
        await component.end('drift check not scheduled');return;
      }
      const checkId=this.sessionId+':drift:'+ (++this.driftCounter);
      Object.assign(component.data,{oet_session_id:this.sessionId,oet_drift_slot:slot,oet_drift_check_id:checkId,oet_drift_performed:true,oet_drift_after_realignment:forced});
      const results=[];
      let overlay=null,disposed=false,changed=false;
      const invalidate=()=>{changed=true;};
      const dispose=()=>{
        disposed=true;overlay?.remove();
        window.removeEventListener('resize',invalidate);
        document.removeEventListener('fullscreenchange',invalidate);
        document.removeEventListener('visibilitychange',invalidate);
        this.readingDisposers.delete(dispose);
      };
      component.on('end',dispose);
      this.readingDisposers.add(dispose);
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      let activeId=null;
      const closeTarget=()=>{
        if(activeId&&this.recording){
          this.marker({options:{title:'ET: Drift target',el:overlay}},activeId,'end');
          this.runtime.setTrial(null);
        }
        activeId=null;
      };
      try{
        overlay=node('div');
        overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#f4f6f8;color:#172033;';
        const instruction=node('div','Look directly at each dot as it appears.');
        instruction.style.cssText='position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;font:24px system-ui;';
        const appearance=this.runtime.getCalibrationConfig().target;
        const target=createDriftTarget(appearance);
        target.hidden=true;target.style.display='none';
        overlay.append(instruction,target);document.body.append(overlay);
        const before=geometry();
        changed=!!document.hidden||JSON.stringify(before)!==JSON.stringify(this.acceptedGeometry);
        window.addEventListener('resize',invalidate);
        document.addEventListener('fullscreenchange',invalidate);
        document.addEventListener('visibilitychange',invalidate);
        await wait(700);
        if(disposed||!this.recording)return;
        instruction.remove();target.hidden=false;
        target.style.display='block';
        const virtual={options:{title:'ET: Drift target',el:overlay}};
        for(const [index,[nx,ny]] of DRIFT_LAYOUTS[config.layout].entries()){
          if(disposed||!this.recording)return;
          const id=activeId=this.sessionId+':'+(++this.counter);
          this.runtime.setTrial(id);
          this.marker(virtual,id,'run');
          target.style.left=(100*nx)+'%';target.style.top=(100*ny)+'%';
          const rect=target.getBoundingClientRect();
          const position={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
          this.marker(virtual,id,'show');
          const onset=this.markers.at(-1).timestamp;
          this.markers.at(-1).drift={checkId,...context,layout:config.layout,point:index+1,nx,ny,afterRealignment:forced,targetAppearance:{...appearance}};
          const from=onset+config.settleMs,to=from+config.sampleMs,observed=[];
          // Poll the existing sample API; deduplicate by camera frame ID. All
          // actual samples are independently preserved in the continuous stream.
          const seen=new Set();
          while(now()<to){
            if(disposed||!this.recording)return;
            const s=this.runtime.getLastSample();
            if(s&&s.trial===id&&s.timestamp>=from&&s.timestamp<to&&!seen.has(s.frameId)){
              seen.add(s.frameId);observed.push(s);
            }
            await wait(8);
          }
          const summary=summarizeDriftTarget(observed,position,config,!changed&&!document.hidden&&JSON.stringify(before)===JSON.stringify(geometry()));
          closeTarget();
          const row={sender:'ET: Drift target',sender_type:'oet.DriftTarget',oet_session_id:this.sessionId,oet_component_id:id,
            drift_check_id:checkId,drift_slot:slot,drift_after_realignment:forced,provo_item_id:context.provo_item_id,trial_id:context.trial_id,
            phase:context.phase,condition:context.condition,scene_id:context.scene_id,drift_layout:config.layout,drift_point:index+1,
            target_x:position.x,target_y:position.y,target_x_norm:nx,target_y_norm:ny,target_onset:onset,
            target_size_px:appearance.sizePx,target_shape:appearance.shape,target_color:appearance.color,
            target_width_px:rect.width,target_height_px:rect.height,
            sample_start:from,sample_end:to,...summary,head:JSON.stringify(summary.head),issues:JSON.stringify(summary.issues)};
          results.push(summary);
          component.options.datastore.commit(row);
        }
        component.data.oet_drift_passed=results.length===DRIFT_LAYOUTS[config.layout].length&&results.every(r=>r.passed);
        component.data.oet_drift_mean_error_px=results.every(r=>r.errorPx!==null)?results.reduce((sum,r)=>sum+r.errorPx,0)/results.length:null;
        component.data.oet_drift_max_error_px=results.every(r=>r.errorPx!==null)?Math.max(...results.map(r=>r.errorPx)):null;
      }catch(error){
        component.data.oet_drift_passed=false;component.data.oet_drift_error=String(error);
        console.error('OpenEyeTrack drift check failed',error);
      }finally{
        closeTarget();
        dispose();
      }
      if(!this.recording)return;
      await component.end('drift check complete');
    });
  }
  attachProlificId(component) {
    let dispose=null;
    component.on('show',()=>{
      if(dispose)return;
      const form=component.options.el.querySelector('[data-oet-prolific-form]');
      const input=form?.querySelector('input[name="prolific_id"]');
      const status=form?.querySelector('[data-oet-prolific-status]');
      const button=form?.querySelector('button[type="submit"]');
      if(!form||!input||!status||!button)throw Error('Missing Prolific ID form');
      const supplied=new URLSearchParams(location.search).get('PROLIFIC_PID')?.trim()??'';
      input.value=supplied;
      if(supplied)status.textContent='Your ID was filled from the study link. Please confirm it.';
      let submitted=false;
      const submit=event=>{
        event.preventDefault();
        if(submitted)return;
        const id=input.value.trim();
        if(!id||/\s/.test(id)||id.length>128){status.textContent='Please enter your Prolific ID without spaces.';input.focus();return;}
        submitted=true;button.disabled=true;
        this.prolificId=id;
        Object.assign(component.data,{prolific_id:id,oet_session_id:this.sessionId,prolific_id_source:supplied&&id===supplied?'url_confirmed':'manual'});
        dispose?.();
        void component.end('Prolific ID confirmed');
      };
      dispose=()=>{form.removeEventListener('submit',submit);this.readingDisposers.delete(dispose);dispose=null;};
      this.readingDisposers.add(dispose);
      form.addEventListener('submit',submit);
      component.on('end',()=>dispose?.());
    });
  }
  attach(root) {
    // Run after root preparation: loop clones are now in options.content,
    // not the unexecuted template. No per-screen scripts needed.
    const visit = component => {
      if (!component || typeof component.on !== 'function' || this.attached.has(component)) return;
      this.attached.add(component);
      const content = component.options.content;
      const children = Array.isArray(content) ? content.filter(c=>c && typeof c.on==='function') : (content && typeof content.on==='function' ? [content] : []);
      if (children.length) { children.forEach(visit); return; }
      // A dedicated setup screen can follow ordinary consent/instruction screens.
      // Do not await calibration in before:run, which would delay rendering
      // with a stale frame timestamp. This screen has no timeout or responses.
      if (component.options.title === 'OET: Prolific ID') {
        this.attachProlificId(component); return;
      }
      if (component.options.title === this.options.setupTitle) {
        // Overlap SDK/guide loading with consent and instruction screens.
        // A failed early preload is retried by setup(), which reports errors.
        void this.preloadPreparation().catch(() => {});
        let started = false;
        component.on('show', async () => {
          if (started) return;
          started = true;
          try {
            await this.setup();
            this.start();
            await this.runtime.waitForRecordingReady();
            await component.end('eye-tracking setup complete');
          } catch (error) {
            // Do not advance the setup screen or leave the camera running.
            this.close();
            const notice = node('div','Eye-tracking session stopped: '+String(error)+'. No trials will run. You may close this page.');
            notice.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:2147483647;padding:20px;background:white;color:#172033;text-align:center;font:16px system-ui;';
            document.body.append(notice);
            console.error('OpenEyeTrack setup aborted',error);
          }
        });
        return;
      }
      if (component.options.title === 'OET: Drift check') {
        this.attachDriftCheck(component); return;
      }
      if (component.options.title === 'OET: Reading passage') {
        this.attachReadingPassage(component); return;
      }
      if (!String(component.options.title ?? '').startsWith(this.options.titlePrefix)) return;
      let id = null;
      component.on('run', () => {
        if (!this.recording) return;
        id = this.sessionId+':'+(++this.counter);
        component.data.oet_component_id = id;
        component.data.oet_session_id = this.sessionId;
        this.runtime.setTrial(id);
        this.marker(component,id,'run');
      });
      component.on('render', frameTime => {
        if (this.recording && id) {
          const p=performance.now();
          this.timing.renderEvents ??= [];
          if(this.timing.renderEvents.length<this.timing.limit) this.timing.renderEvents.push({id,frameTimeMs:frameTime,callbackTimeMs:p,callbackDelayMs:p-frameTime});
          else this.timing.truncated=true;
        }
      });
      component.on('show', frameTime => {
        if (this.recording && id) this.marker(component,id,'show',frameTime);
      });
      component.on('end', frameTime => {
        if (!this.recording || !id) return;
        this.marker(component,id,'end',frameTime);
        this.runtime.setTrial(null);
        id = null;
      });
    };
    visit(root);
  }
  async finish(store) {
    if (!this.recording) throw new Error('No active recording');
    try {
      this.runtime.sendMessage('RECORDING_END');
      if(typeof this.runtime.finishRecording==='function')await this.runtime.finishRecording();
      else this.runtime.stopRecording();
      this.recording = false;
      this.stopTiming();
      await this.runtime.drain();
      const samples = this.runtime.getRecordingData();
      const messages = this.runtime.getMessages();
      const sampleExport=prepareSampleExport(samples,this.options);
      const blinkEvents=this.runtime.getBlinkEvents?.()??[];
      const blinkSettings=this.runtime.getBlinkSettings?.()??null;
      const bufferedFrames=this.runtime.getBufferedFrameResults?.()??[];
      const lightingData=this.runtime.getLightingQualityData?.()??null;
      const lightingWindows=lightingData?.recordings.flatMap((r,i)=>r.windows.map(w=>({...w,recording:i+1})))??[];
      const lightingQuality=lightingData?{...lightingData,recordings:lightingData.recordings.map(({windows,...r},i)=>({...r,recording:i+1,windowCount:windows.length}))}:null;
      const metadata = {lightingQuality,cameraQualityGate:{...this.cameraGate,accepted:this.cameraGate.enabled?this.cameraGateAccepted:null,attempts:this.cameraGateAttempts},frameBuffer:this.runtime.getFrameBufferDiagnostics?.()??null,adapterVersion:ADAPTER_VERSION,adapterBuildId:ADAPTER_BUILD_ID,sdkBuildId:this.sdk.OPEN_EYE_TRACK_BUILD_ID??null,requestedMediaPipeDelegate:this.options.mediaPipeDelegate??'CPU',requestedMediaPipeMaxHz:this.options.mediaPipeMaxHz??15,requestedElgExecution:this.options.elgExecution??'main',blinkSettings,prolificId:this.prolificId,readingBreakSettings:this.readingBreakConfig,readingBreakEvents:this.readingBreakEvents,incompleteReason:this.incompleteReason,headSettings:this.headConfig,headEvents:this.headEvents,headReferenceDistance:this.headReferenceDistance??null,driftSettings:this.driftConfig,driftSlots:this.driftSlot,driftChecks:this.driftCounter,fullscreenRequired:this.options.requireFullscreen,fullscreenEnteredByStudy:this.enteredFullscreen,sampleSchema:sampleExport.schema,recordingSettings:{elgSmoothing:this.options.elgSmoothing,gazeFiltering:this.options.gazeFiltering,gazeFilteringDetails:this.runtime.getFrameBufferDiagnostics?.()?.gazeFilteringDetails??null,samplingStrategy:this.runtime.getFrameBufferDiagnostics?.()?.samplingStrategy??this.options.samplingStrategy??'camera',operatingMode:this.options.operatingMode,blinkDetection:this.options.blinkDetection,recordingProfile:this.options.recordingProfile,compactData:this.options.compactData,gazeDecimalPlaces:this.options.gazeDecimalPlaces,timingDiagnostics:this.options.timingDiagnostics},sdkApi:'1',sdkBase:this.base,sessionId:this.sessionId,setup:this.setupResult,validation:this.validation,calibrationAttempts:this.attempts,calibrationProtocol:{initial:calibrationProtocolForAttempt(this.options,1),retryPreset:this.options.retryPreset,accepted:this.attempts.find(a=>a.accepted)?.protocol??null},calibrationGate:{enabled:this.options.calibrationQualityGate,accepted:this.attempts.some(a=>a.accepted),passed:this.attempts.find(a=>a.accepted)?.passed??null,bypassed:this.attempts.some(a=>a.qualityGateBypassed),maxValidationPx:this.options.maxValidationPx,maxPointErrorPx:this.options.maxPointErrorPx,maxPrecisionPx:this.options.maxPrecisionPx,maxDataLoss:this.options.maxDataLoss,maxAttempts:this.options.maxAttempts},acceptedGeometry:this.acceptedGeometry,camera:this.camera,benchmark:this.sdk.summarizeRecordingBenchmark(samples),viewport:[innerWidth,innerHeight],devicePixelRatio,crossOriginIsolated:window.crossOriginIsolated,timeOrigin:performance.timeOrigin};
      this.result = {metadata,samples,messages,markers:this.markers,blinkEvents,lightingWindows};
      // Commit before root completion, so native lab.js transmit / JATOS
      // export sees gaze records in the same data array as behavioural rows.
      const commit = (kind, index, payload) => store.commit({oet_record_type:kind,oet_session_id:this.sessionId,oet_chunk_index:index,oet_payload:JSON.stringify(payload)});
      commit('metadata',0,metadata);
      commit('timing_info',0,{diagnosticsEnabled:this.options.timingDiagnostics,limit:this.timing.limit,truncated:!!this.timing.truncated,geometryChanges:this.timing.geometryChanges,renderEvents:this.timing.renderEvents??[]});
      for (const key of ['frames','videoFrames','longTasks']) {
        const items=this.timing[key];
        for(let i=0;i<items.length;i+=this.options.chunkSize) commit('timing_'+key,i/this.options.chunkSize,items.slice(i,i+this.options.chunkSize));
      }
      for (let i=0;i<samples.length;i+=this.options.chunkSize) commit('samples',i/this.options.chunkSize,sampleExport.encode(samples.slice(i,i+this.options.chunkSize)));
      for (const [kind,items] of [['messages',messages],['markers',this.markers],['blinks',blinkEvents],['buffered_frames',bufferedFrames],['lighting_windows',lightingWindows]]) {
        for (let i=0;i<items.length;i+=this.options.chunkSize) commit(kind,i/this.options.chunkSize,items.slice(i,i+this.options.chunkSize));
      }
      commit('summary',0,{sampleCount:samples.length,messageCount:messages.length,markerCount:this.markers.length,blinkEventCount:blinkEvents.length,componentCount:this.counter,complete:samples.length>0&&!this.incompleteReason});
      if (!samples.length) console.error('OpenEyeTrack recorded no gaze samples');
      return this.result;
    } finally {
      this.close();
      if(this.enteredFullscreen && document.fullscreenElement===document.documentElement && document.exitFullscreen) {
        try { await document.exitFullscreen(); } catch (error) { console.warn('Could not exit study fullscreen',error); }
      }
    }
  }
  getRecordingData() { return this.result?.samples ?? []; }
  sendMessage(text) { if (this.recording) this.runtime.sendMessage(String(text)); }
  close() {
    this.cameraGateAbort?.abort();
    for (const dispose of this.readingDisposers) dispose();
    this.recording = false;
    this.stopTiming();
    this.runtime?.close();
    this.headMesh=null;this.headCurrent=null;this.headReference=null;
    this.video?.remove();
    if (this.workerBlob) URL.revokeObjectURL(this.workerBlob);
    this.workerBlob = null;
    window.removeEventListener('pagehide',this.pagehide);
  }
}


