import {
  OPEN_EYE_TRACK_API_VERSION,
  OpenEyeTrackRuntime,
  createOpenEyeTrack,
  defaultCalibrationConfig,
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
  "getRecordingData","getMessages","onGaze"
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
if (/<img\\b|<image\\b|url\\(/.test(prepMarkup)) throw new Error("Preparation illustrations must be self-contained.");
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
