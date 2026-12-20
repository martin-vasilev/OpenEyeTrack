import {
  OPEN_EYE_TRACK_API_VERSION,
  STANDARD_RECORDING_FIELDS, RESEARCH_RECORDING_FIELDS, RECORDING_SCHEMA_VERSION,
  OpenEyeTrackRuntime,
  EarBlinkDetector,
  computeEyeAspectRatios,
  BLINK_SETTINGS,
  createOpenEyeTrack,
  defaultCalibrationConfig,
  defaultElgRecordingOptions,
  targetProgressFill,
  validationTargetOrder,
  formatDotDuration,
  calibrationPreparationMarkup,
  evaluateNeutralHeadPosition,
  evaluatePoseAlignment,
  isCompatibleOpenEyeTrackApi,
  resolveOpenEyeTrackAssets
} from "../dist-sdk/openeyetrack.es.js";

if (OPEN_EYE_TRACK_API_VERSION !== "1") {
  throw new Error(`Unexpected API version: ${OPEN_EYE_TRACK_API_VERSION}`);
}
if (!isCompatibleOpenEyeTrackApi("1") || isCompatibleOpenEyeTrackApi("999")) {
  throw new Error("API compatibility check failed.");
}

const fakeVideo = {};
const tracker = createOpenEyeTrack(fakeVideo);
const requiredMethods = [
  "start","stop","startRecording","stopRecording","getSampleCount","getLastSample",
  "setTrial","mark","getObservedFps","getFrameDiagnostics",
  "getLatestGaze","onGaze","hasCalibration","getValidationMetrics"
];

for (const method of requiredMethods) {
  if (typeof tracker[method] !== "function") {
    throw new Error(`Missing public API method: ${method}`);
  }
}
if (tracker.apiVersion !== "1") throw new Error("Instance API version mismatch.");
if (tracker.getSampleCount() !== 0) throw new Error("New tracker should have zero samples.");
if (tracker.getLatestGaze() !== null) throw new Error("New tracker should have no gaze estimate.");
if (tracker.hasCalibration()) throw new Error("New tracker should not report calibration.");

const unsubscribe = tracker.onGaze(() => {});
if (typeof unsubscribe !== "function") throw new Error("onGaze() must return an unsubscribe function.");
unsubscribe();

console.log("OpenEyeTrack SDK API v1 smoke test passed.");

const runtimeMethods = [
  "initialize","start","stop","setConnectionState","isConnected","close",
  "runSetupProcedure","startSetup","calibrate","validate","recalibrateTargets",
  "startRecording","stopRecording","setRecordingState","isRecordingEnabled","checkRecording",
  "setTrial","sendMessage","message","mark",
  "getLastGazePosition","getPosition","getLastSample","newestFloatSample",
  "getRecordingData","getMessages","onGaze","getBlinkEvents","getBlinkSettings"
];

for (const method of runtimeMethods) {
  if (typeof OpenEyeTrackRuntime.prototype[method] !== "function") {
    throw new Error(`Missing experiment runtime method: ${method}`);
  }
}
const defaults = defaultCalibrationConfig();
if (defaults.points !== 13 || defaults.repetitions !== 5 || defaults.headPoseCount !== 1) {
  throw new Error("Safe SDK calibration defaults changed unexpectedly.");
}
console.log("OpenEyeTrack experiment runtime compatibility surface passed.");

const portable = resolveOpenEyeTrackAssets({
  baseUrl: "https://example.org/study/vendor/openeyetrack/"
});
if (portable.elgModelUrl !== "https://example.org/study/vendor/openeyetrack/models/gazeml_elg_i60x36_n32.onnx") {
  throw new Error(`Portable ELG asset resolution failed: ${portable.elgModelUrl}`);
}
if (portable.mediapipeWasmBaseUrl !== "https://example.org/study/vendor/openeyetrack/mediapipe/wasm/") {
  throw new Error(`Portable MediaPipe asset resolution failed: ${portable.mediapipeWasmBaseUrl}`);
}
console.log("OpenEyeTrack portable asset resolution passed.");

const neutral = evaluateNeutralHeadPosition({
  headX: .5,
  headY: .49,
  headZ: .25,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0
});
if (!neutral.ready) throw new Error(`Neutral head-position criterion failed: ${neutral.message}`);

const baselineFace = [{ x: .4, y: .4, z: 0 }, { x: .6, y: .6, z: 0 }];
const leftFace = [{ x: .325, y: .4, z: 0 }, { x: .525, y: .6, z: 0 }];
if (!evaluatePoseAlignment(baselineFace, leftFace, "left").ready) {
  throw new Error("Ghost-mesh pose alignment criterion failed.");
}
console.log("OpenEyeTrack head-position guidance criteria passed.");

const prepMarkup=calibrationPreparationMarkup();
if ((prepMarkup.match(/<svg /g) || []).length !== 6 || (prepMarkup.match(/<article class="oet-prep-card">/g) || []).length !== 6) throw new Error("Expected six illustrated preparation tips.");
if (/<img\b|<image\b|url\(/.test(prepMarkup)) throw new Error("Preparation illustrations must be self-contained.");
if (!prepMarkup.includes("If needed, keep them on") || !prepMarkup.includes("until it moves")) throw new Error("Preparation accessibility or fixation guidance missing.");
console.log("SDK calibration preparation guide passed.");

if (!prepMarkup.includes('viewBox="0 0 200 140"') || !prepMarkup.includes('x="100" y="127"') || !prepMarkup.includes("Wait until it moves")) throw new Error("Approved preparation illustrations missing.");

if (targetProgressFill(0,13)!=="rgb(255, 255, 255)" || targetProgressFill(12,13)!=="rgb(222, 243, 239)") throw new Error("Unexpected target progress tint");
if (targetProgressFill(6,13)!=="rgb(239, 249, 247)") throw new Error("Unexpected midpoint tint");
if (formatDotDuration(83200)!=="1 min 25 sec" || formatDotDuration(20800)!=="25 sec") throw new Error("Unexpected dot viewing estimate");
console.log("Calibration presentation progress and time formatting passed.");

// Deterministic RNG stubs exercise distinct permutations without flaky tests.
const savedRandom = Math.random;
try {
  for (const count of [5,9,13,15,25]) {
    Math.random = () => 0.999999;
    const canonical = validationTargetOrder(count);
    Math.random = () => 0;
    const shuffled = validationTargetOrder(count);
    if (canonical.length !== count || shuffled.length !== count || new Set(shuffled.map(p=>p.join(','))).size !== count) throw new Error("Invalid validation grid count");
    if (JSON.stringify(canonical.map(p=>p.join(',')).sort()) !== JSON.stringify(shuffled.map(p=>p.join(',')).sort())) throw new Error("Validation grid locations changed");
    if (JSON.stringify(canonical) === JSON.stringify(shuffled)) throw new Error("Validation order was not shuffled");
    Math.random = () => 0.999999;
    if (JSON.stringify(validationTargetOrder(count)) !== JSON.stringify(canonical)) throw new Error("Validation shuffle mutated the original grid");
  }
} finally { Math.random = savedRandom; }
console.log("Randomised validation target order, fixed grid coverage and fresh copies passed.");

// Deterministic EAR tests: camera-pixel aspect correction, participant baseline,
// fresh observations only, hysteresis, event classification and censored gaps.
const faceForEar=Array.from({length:478},()=>({x:0,y:0}));
for(const [a,b,c,d,e,f] of [[362,263,385,380,387,373],[33,133,160,144,158,153]]){
  faceForEar[a]={x:.1,y:.2};faceForEar[b]={x:.2,y:.2};
  faceForEar[c]={x:.13,y:.18};faceForEar[d]={x:.13,y:.22};
  faceForEar[e]={x:.17,y:.18};faceForEar[f]={x:.17,y:.22};
}
const ears=computeEyeAspectRatios(faceForEar,640,480);
if(ears.some(v=>Math.abs(v-.3)>1e-9))throw Error("EAR aspect-ratio correction failed");
if(computeEyeAspectRatios([],640,480).some(v=>v!==null))throw Error("Missing landmarks not rejected");
const detector=new EarBlinkDetector();
let eyeId=0,eyeTime=0;
const observe=(l,r=l,dt=70)=>{eyeTime+=dt;return detector.observe(++eyeId,eyeTime,l,r,"trial");};
for(let i=0;i<BLINK_SETTINGS.baselineObservations;i++)observe(.30);
if(!detector.getSettings().baselineReady||detector.getSettings().baselineLeft!==.3)throw Error("EAR baseline failed");
detector.startRecording();
if(observe(.3).blinkState!=="open"||observe(.1,.3).blinkState!=="partial")throw Error("Open/partial state failed");
observe(.3);const first=observe(.1);
if(first.blink!==true||first.blinkId!==1)throw Error("EAR closure not flagged");
detector.observe(eyeId,eyeTime,.1,.1,"trial"); // repeated cached result must not increase count
observe(.2); // hysteresis holds closure
observe(.3);
const brief=detector.getEvents()[0];
if(brief.type!=="brief_closure"||brief.closedObservations!==1||brief.durationMs!==140)throw Error("Single closure misclassified");
observe(.1);observe(.1);observe(.3);
const blink=detector.getEvents()[1];
if(blink.type!=="blink_candidate"||blink.closedObservations!==2||blink.durationMs!==140)throw Error("Blink event failed");
for(let i=0;i<8;i++)observe(.1);
observe(.3);
if(detector.getEvents()[2].type!=="prolonged_closure")throw Error("Prolonged closure failed");
observe(.1);detector.expire(eyeTime+251);
if(detector.getObservation().blink!==null||detector.getEvents()[3].type!=="incomplete_closure"||detector.getEvents()[3].durationMs!==null)throw Error("Stale closure not censored");
eyeTime+=251;observe(.1);observe(.1);observe(.3);
if(!detector.getEvents()[4].onsetCensored||detector.getEvents()[4].durationMs!==null)throw Error("Censored onset reported as exact duration");
observe(.1);observe(null,null);if(detector.getEvents()[5].reason!=="missing_or_multiple_faces")throw Error("Face loss failed");
observe(.3);observe(.1);detector.stopRecording();
if(detector.getEvents()[6].reason!=="recording_end")throw Error("Recording-end censoring failed");
console.log("EAR geometry, baseline, duplicate suppression, closure states and censored event tests passed.");

const schemaTracker=createOpenEyeTrack({});
schemaTracker.startRecording();
schemaTracker.captureSample(1,1);
const normalSamples=schemaTracker.stopRecording();
if(normalSamples.length!==1 || JSON.stringify(Object.keys(normalSamples[0]))!==JSON.stringify(STANDARD_RECORDING_FIELDS) || STANDARD_RECORDING_FIELDS.length!==31 || RESEARCH_RECORDING_FIELDS.length!==8 || RECORDING_SCHEMA_VERSION!==2) throw new Error("Normal recording schema mismatch");
console.log("Normal recording schema passed.");

const profiles=createOpenEyeTrack({});
for(const [mode,profile,n] of [["normal","research",39],["dev","extended",83]]){
  profiles.setRecordingOptions(mode,profile);profiles.startRecording();profiles.captureSample(1,1);const sample=profiles.stopRecording()[0];
  if(Object.keys(sample).length!==n || !Object.hasOwn(sample,"elgAcquisitionTimestampMs") || (mode==="normal"&&Object.hasOwn(sample,"pipelineTotalMs")))throw Error("Recording profile mismatch "+profile);
}
profiles.setRecordingOptions("normal","standard");profiles.setBlinkObservation({eyeAspectRatioLeft:.3,eyeAspectRatioRight:.3,blink:false,blinkState:"open",blinkId:null,blinkObservationId:1,blinkObservationTimestampMs:performance.timeOrigin+1});profiles.startRecording();profiles.captureSample(1,1);const blinkSample=profiles.stopRecording()[0];if(Object.keys(blinkSample).length!==39||blinkSample.blinkState!=="open")throw Error("Blink fields or timestamp lost");
console.log("Research, development and optional blink recording schemas passed.");

const {BoundedFrameQueue}=await import("../dist-sdk/openeyetrack.es.js");
for(const policy of ["drop-oldest","drop-newest"]){
 const disposed=[];const q=new BoundedFrameQueue(2,policy,x=>disposed.push(x));
 if(!q.push(1)||!q.push(2)||q.push(3)||q.size!==2)throw Error("Buffer capacity invariant");
 const expected=policy==="drop-oldest"?[2,3]:[1,2];
 if(q.shift()!==expected[0]||q.shift()!==expected[1]||disposed[0]!== (policy==="drop-oldest"?1:3))throw Error("Buffer policy invariant");
 q.push(4);if(q.clear()!==1||disposed.at(-1)!==4||q.size!==0)throw Error("Buffer disposal invariant");
}
console.log("Bounded frame FIFO and overflow tests passed.");

const resultCore=createOpenEyeTrack({});
resultCore.setResultRecording(true);resultCore.startRecording();
resultCore.setTrial("first");resultCore.mark("onset");
const context=resultCore.captureResultContext();
resultCore.setTrial("second");
const features={elgSequenceId:1,elgAcquisitionTimestampMs:10,elgProcessedTimestampMs:20};
resultCore.captureSample(12,13);
if(resultCore.getSampleCount()!==0)throw Error("Camera rows leaked into result recording");
if(!resultCore.recordElgResult(10,10,7,context,features,null,null,null,null,5,{timeMs:8,source:"source-clock"}))throw Error("Result not recorded");
if(resultCore.recordElgResult(10,10,7,context,features,null,null,null,null,5))throw Error("Duplicate result recorded");
const resultRows=resultCore.stopRecording();
if(resultRows.length!==1||resultRows[0].trial!=="first"||resultRows[0].event!=="onset"||resultRows[0].frameId!==7||resultRows[0].landmarkAgeMs!==5)throw Error("Result source context lost");
if(resultRows[0].timestamp!==performance.timeOrigin+8||resultRows[0].captureTimestampSource!=="source-clock"||resultRows[0].elgAcquisitionTimestampMs!==performance.timeOrigin+10||resultRows[0].gazePublicationTimestampMs<resultRows[0].timestamp)throw Error("Result timestamp mismatch");
console.log("Result-driven recording source context and duplicate suppression passed.");

if(!portable.elgWorkerUrl.endsWith("/workers/elg-inference.worker.js"))throw Error("ELG worker asset resolution failed");

// Stable defaults, with explicit feature-capability fallbacks.
for(const [video,caps,acquisition,sampling] of [[{requestVideoFrameCallback(){}},{streamProcessor:true,videoFrame:true,worker:true},"stream-worker","elg-result"],[{requestVideoFrameCallback(){}},{streamProcessor:false,videoFrame:true,worker:true},"buffered","elg-result"],[{},{},"camera","camera"]]){
  const p=defaultElgRecordingOptions(video,caps);if(p.frameAcquisition!==acquisition||p.samplingStrategy!==sampling||p.frameBufferCapacity!==1||p.elgExecution!=="main"||p.elgPreprocessing!=="paired"||p.frameBufferOverflow!=="drop-oldest")throw Error("Stable ELG defaults mismatch");
}
console.log("Stable ELG defaults and capability fallbacks passed.");


// The recording startup recovery uses the existing result-driven callback path,
// without changing model, source clocks after first frame, or worker-only modes.
const prototype=OpenEyeTrackRuntime.prototype;
const recoveryStub=(execution="main",callbacks=0)=>Object.assign(Object.create(prototype),{
  options:{frameAcquisition:"stream-worker",elgExecution:execution,video:{requestVideoFrameCallback(){}}},
  bufferEnabled:true,bufferFinishing:false,bufferGeneration:1,bufferStats:{callbacks},
  acquisitionFallback:false,releaseStream(){this.released=true;},
  startCallbackBuffer(generation){this.callbackGeneration=generation;}
});
const recover=recoveryStub();
recover.recoverStreamStartup(1,"timeout");
if(!recover.released||!recover.acquisitionFallback||recover.activeFrameAcquisition!=="buffered"||recover.callbackGeneration!==1||recover.streamError!=="timeout")throw Error("Stream timeout recovery failed");
for(const stub of [recoveryStub("worker"),recoveryStub("main",1)]){
  stub.recoverStreamStartup(1,"timeout");
  if(stub.acquisitionFallback||stub.callbackGeneration!==undefined)throw Error("Unsafe stream fallback");
}
const ready=Object.assign(Object.create(prototype),{recording:true,core:{getSampleCount:()=>3,getLastSample:()=>({gazeX:10,gazeY:20})}});
await ready.waitForRecordingReady(100);
const empty=Object.assign(Object.create(prototype),{recording:true,core:{getSampleCount:()=>0,getLastSample:()=>null}});
let rejected=false;try{await empty.waitForRecordingReady(1);}catch{rejected=true;}
if(!rejected)throw Error("Empty recording incorrectly passed readiness");
console.log("Recording startup recovery and readiness checks passed.");


// Assert that neither a cold nor preloaded worker receives a transferable
// camera source before it has explicitly acknowledged module startup.
const startupState=()=>({prewarmed:false,prewarmError:null,createdMs:null,bootedMs:null,workerProcessor:null,startPostedMs:null,startReceivedMs:null,readyMs:null,firstFrameMs:null,stage:"idle"});
const savedWindow=globalThis.window,savedProcessor=globalThis.MediaStreamTrackProcessor;
globalThis.window={setTimeout};
globalThis.MediaStreamTrackProcessor=class {constructor(){this.readable={};}};
try{
  for(const prewarmed of [false,true]){
    const sent=[];let clones=0;
    const worker={postMessage(message){sent.push(message.type);},terminate(){}};
    const warm={worker,blob:null,createdMs:performance.now(),bootedMs:prewarmed?performance.now():null,workerProcessor:false,error:null};
    const stub=Object.assign(Object.create(prototype),{
      options:{frameAcquisition:"stream-worker",video:{srcObject:{getVideoTracks:()=>[{clone(){clones++;return {stop(){}};}}]}}},
      streamWarm:prewarmed?warm:null,createStreamWorker:()=>warm,streamStartup:startupState(),streamTimeout:null,
      bufferEnabled:true,bufferFinishing:false,bufferGeneration:1,frameQueue:{capacity:1}
    });
    stub.startStream(1);
    if(!prewarmed&&(sent.length||clones))throw Error("Camera transferred before worker boot acknowledgment");
    if(!prewarmed)worker.onmessage({data:{type:"booted",workerProcessor:false}});
    if(sent.join()!=="start"||clones!==1||stub.streamStartup.stage!=="transfer")throw Error("Source not transferred after boot");
    worker.onmessage({data:{type:"start-received"}});
    if(stub.streamStartup.stage!=="reader")throw Error("Transfer acknowledgment not recorded");
    worker.onmessage({data:{type:"ready"}});
    if(sent.join()!=="start,pull"||stub.streamStartup.stage!=="first-frame")throw Error("Reader acknowledgment did not request first frame");
    stub.releaseStream();
  }
}finally{
  if(savedWindow===undefined)delete globalThis.window;else globalThis.window=savedWindow;
  if(savedProcessor===undefined)delete globalThis.MediaStreamTrackProcessor;else globalThis.MediaStreamTrackProcessor=savedProcessor;
}
console.log("Cold and prewarmed acquisition handshake checks passed.");



{
// The same bypass is used for the callback and result-driven prediction paths.
const rawMovement={x:600,y:300,confidence:0.9};
const filterSpy={filter:()=>({gaze:{...rawMovement,x:300},outlier:true,rawDeviationPx:300})};
const unfiltered=OpenEyeTrackRuntime.prototype.applyGazeFilter.call({options:{gazeFiltering:false}},rawMovement,filterSpy);
if(unfiltered.gaze!==rawMovement||unfiltered.outlier!==null||unfiltered.rawDeviationPx!==null)throw Error("Disabled gaze filtering must preserve the current prediction and mark outlier assessment unavailable");
if(OpenEyeTrackRuntime.prototype.applyGazeFilter.call({options:{}},rawMovement,filterSpy).gaze!==rawMovement)throw Error("Default offline mode must preserve live prediction");
if(OpenEyeTrackRuntime.prototype.applyGazeFilter.call({options:{gazeFiltering:true}},rawMovement,filterSpy).gaze.x!==300)throw Error("Legacy gaze filter not applied");
if(OpenEyeTrackRuntime.prototype.applyGazeFilter.call({options:{gazeFiltering:false}},null,filterSpy)!==null)throw Error("Missing gaze must not be held");

// Finalization (used by the SDK and lab.js) changes only the two analysis coordinates.
const rawRows=[{timestamp:0,gazeXRaw:100,gazeYRaw:200,gazeX:100,gazeY:200},{timestamp:33,gazeXRaw:120,gazeYRaw:200,gazeX:120,gazeY:200},{timestamp:66,gazeXRaw:100,gazeYRaw:200,gazeX:100,gazeY:200}];
let lightingStops=0;
const fixture={options:{gazeFiltering:'offline-adaptive'},recording:true,lastRecording:[],stopLightingMonitoring(){lightingStops++;},stopFrameBuffer(){},core:{stopRecording:()=>rawRows,setResultRecording(){} }};
const finalized=OpenEyeTrackRuntime.prototype.stopRecording.call(fixture);
if(lightingStops!==1)throw Error('Lighting monitoring not finalized with recording');
if(finalized[1].gazeX>=120||finalized[1].gazeXRaw!==120||finalized[1].timestamp!==33||rawRows[1].gazeX!==120)throw Error('Offline finalization failed');
if(JSON.stringify(OpenEyeTrackRuntime.prototype.getRecordingData.call(fixture))!==JSON.stringify(finalized))throw Error('Finalized data were not exposed for export');
fixture.options.gazeFiltering='none';
if(JSON.stringify(OpenEyeTrackRuntime.prototype.stopRecording.call(fixture))!==JSON.stringify(finalized))throw Error('Redundant stop changed completed recording');

const {ElgFeatureSmoother}=await import('../src/features/ElgFeatureSmoother.mjs');
const first={leftRelX:0.2,leftRelY:0.4,rightRelX:0.2,rightRelY:0.4,leftConfidence:0.9,rightConfidence:0.9};
const moved={...first,leftRelX:0.7,rightRelX:0.7,leftRelY:0.6,rightRelY:0.6};
const enabled=new ElgFeatureSmoother(),disabled=new ElgFeatureSmoother(false);
enabled.apply(first);disabled.apply(first);
const e=enabled.apply(moved),d=disabled.apply(moved);
if(!(e.leftRelX<moved.leftRelX&&e.leftRelXRaw===moved.leftRelX))throw Error("ELG default smoothing changed");
for(const field of ['leftRelX','leftRelY','rightRelX','rightRelY'])if(d[field]!==moved[field]||d[field+'Raw']!==moved[field])throw Error("ELG bypass changed an instantaneous feature");
enabled.reset();if(enabled.apply(moved).leftRelX!==moved.leftRelX)throw Error("ELG reset failed");
console.log("Independent ELG and gaze filtering bypass tests passed.");
}
