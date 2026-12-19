# Development and release workflow

## Branches and channels

main is the tested stable baseline; dev starts from the same history and is the active development branch. Use short-lived feature branches and pull requests for risky experiments. Keep the previous lab.js and runtime integration branches as history.

Stable URLs: /OpenEyeTrack/, /OpenEyeTrack/sdk/0.3.0/, /OpenEyeTrack/integrations/labjs/templates/.

Preview URLs: /OpenEyeTrack/dev/, /OpenEyeTrack/dev/sdk/0.3.0/, /OpenEyeTrack/dev/integrations/labjs/templates/.

The Pages workflow checks out main for the stable app, SDK and templates, and dev (or a manually selected authorised branch) for the preview. Preview template copies point to the preview adapter and SDK; stable copies do not. The stable channel can still change on a new main release: archive a complete SDK and experiment on your study host for reproducibility. Do not rely on a query-string adapter version as an immutable release.

## Run locally

Node.js 22 and a desktop browser with webcam, WebAssembly and Worker support.

```sh
npm install
npm run dev
npm run typecheck
node integrations/labjs/adapter.test.mjs
npm run test:sdk
npm run package:sdk
npm run verify:sdk-package
npm run build
```

For a production-equivalent local build, provision public/models, public/ort and public/mediapipe/wasm using the Pages workflow or npm run prepare:dev-assets. Then npm run preview. See [SDK packaging and portable kit](sdk.md).

## Release gates

1. Pass TypeScript, adapter tests, SDK smoke tests, distributable verification, portable kit verification and app build.
2. Run physical webcam tests with matching calibration, task, viewport and camera; verify exports, IDs, latency and data loss.
3. Check release notes, preserve the exact commit and confirm the deployment environment authorises the target branch.
4. Verify both stable and preview URLs after Pages deployment. Test actual experiment-server submission separately.

## Optimisation roadmap

Keep gaze algorithms unchanged in the stable channel. On dev, first measure asynchronous scheduling: camera rows vs fresh ELG results, sequence gaps, acquisition-to-processing latency and estimate age. Add an opt-in result-driven recording experiment, then compare filter behaviour and stimulus timestamp association. Next examine acquisition scheduling, duplicate filtering, crop readback and competing MediaPipe/ONNX workloads. Use repeated matched recordings and independent timing/accuracy validation before promoting changes.

## Experimental buffered acquisition (dev only)

In the preview ten-passage reading template select frameAcquisition = buffered, frameBufferCapacity = 3 (1–10 waiting frames), frameBufferOverflow = drop-oldest or drop-newest. Default camera preserves the old path. The experiment applies only during recording with ELG; calibration, MediaPipe, screen-space filter and camera-row recorder remain unchanged. Canvas snapshots are local and never exported. A single consumer bypasses the 33 ms acquisition throttle for distinct callback frames. Waiting images are bounded; a synchronous snapshot can itself cost time. Metadata.frameBuffer reports callback gaps, capture/overflow/rejection counts, queue waits and completion totals. buffered_frames records source callback ID, media timestamp, software snapshot timestamp, completion timestamp, sequence ID and queue wait (maximum 50,000 entries). These are timing records, not gaze rows. At recording stop waiting frames are cancelled and in-flight inference is accounted for after drain. Compare unique ELG results and latency, not merely saved row frequency. No guarantee of zero drops or physical exposure timing.

## Experimental result-driven recording

In the preview large-print reading template set frameAcquisition=buffered and samplingStrategy=elg-result. The default camera strategy is unchanged. Each completed buffered ELG result produces one sample, using source acquisition time (timestamp), source media time and source callback ID (frameId), acquisition-time trial/calibration/blink context, and a separate gazePublicationTimestampMs. landmarkAgeMs records the age of cached MediaPipe landmarks at acquisition. A separate adaptive filter updates once per completed estimate; live gaze and calibration still use the legacy pipeline. Events in the independent messages log remain authoritative (an overflow can discard a frame carrying an event). Calibration mismatch produces null mapped gaze rather than applying a new model to old frames. FinishRecording drains the bounded queue before finalising; direct synchronous stopRecording cancels waiting frames as before. Standard profile gains two experimental columns. No images exported. Compare frameBuffer.completed, resultRecorded, resultRecordFailed and unique saved ELG IDs. This is not a validated physical camera exposure timestamp.

## Optional pre-calibration camera delivery gate (dev)

The result-driven near-30 Hz milestone is preserved at milestone/result-driven-30hz, commit 8cae82f6fd79bbf5feb05b005eae0a46fc11fc37. In the preview ten-passage Provo template, OET: Setup → Parameters:

| Parameter | Default | Meaning |
|---|---|---|
| cameraQualityGate | false | Enable a blocking pre-calibration frame-delivery check |
| cameraMinFps | 25 | Minimum measured unique video callback frequency, Hz |
| cameraCheckDurationMs | 5000 | Measurement window, 2000–15000 ms |

After camera connection and before calibration, measure distinct video media timestamps using requestVideoFrameCallback. The conservative observed rate is the smaller of callback-clock and media-clock rates; duplicate media timestamps are not counted, presented-frame gaps are diagnostic. The normal runtime's MediaPipe loop is already active, but ELG calibration and recording are not started. On failure, participants see measured/required rates and advice to improve front-facing illumination, close other camera apps, and retry; they can end the session instead. The gate is strict when enabled, has no participant bypass, and is independent of calibration accuracy. Successful checks are reused for calibration retries on the same runtime. Unsupported callbacks, hidden tabs and timeouts do not pass. On completed study export, metadata.cameraQualityGate stores settings and attempted measurements, including failed checks before eventual success. An abandoned setup does not produce a completed recording. No images or new per-sample fields are exported. This measures browser frame delivery, not illuminance or physical sensor exposure, and a low rate is not necessarily caused by lighting. Default off preserves old setup. Lower the threshold for intentionally lower-rate cameras. Physical browser and lighting tests remain necessary.

The enabled gate now replaces the preparation view after the participant clicks Start, with a dedicated compact screen containing the measured rate, threshold, guidance and retry/end controls. Preparation content is restored for calibration retries or setup errors; when disabled there is no view change. The initial instructions and privacy notice are retained before camera permission.

All five lab.js templates on dev now default to buffered acquisition and elg-result recording, three waiting slots, drop-oldest. The settings are editable in OET: Setup. To restore conventional acquisition set both frameAcquisition and samplingStrategy to camera. The camera quality gate remains disabled by default. SDK and adapter defaults for external callers are unchanged; stable main is unchanged. The 10-passage template has physical verification at 30 Hz; other templates and 60 Hz still require matched testing.

## Independent acquisition benchmark (stage 1, dev)

Preserved prior implementation at milestone/60hz-buffered-diagnostics (d5b0671). Open /OpenEyeTrack/dev/acquisition-benchmark.html. Standalone diagnostic page, not yet integrated into SDK/lab.js. Video callback control counts timing metadata; its pull mode simulates a queue of metadata, not pixel snapshots. Direct mode creates MediaStreamTrackProcessor on Window when exposed (Chromium) and transfers its readable stream to a dedicated worker; otherwise attempts cloned track transfer to a worker-side processor. No silent fallback. Worker continuously reads and either closes frames immediately (acquisition-only) or retains bounded latest-frame FIFO (drop oldest, close discarded frames). At most one frame is transferred per consumer pull, with explicit credit; consumer closes each frame immediately and delays next pull asynchronously. No unbounded frame messages. Preview video callback is measured independently alongside both paths. Synthetic main-thread load is deliberately busy work, not actual ELG/MediaPipe. Export JSON only, no images. Use same camera, resolution, lighting, duration, repeat both backends with no load, then same simulated load and consumer settings. Distinguish worker reads from physical exposures: internal processor buffer may drop frames, source timestamps can indicate gaps, read IDs count observed frames only; the video callback presented counter is separate. Transferred readable implementation may retain some underlying source work on Window. Shared CPU and browser resources remain. Live browser testing required. No changes to tracking, calibration, templates or stable main.

## Stream-worker SDK integration (experimental, dev)

Baseline milestone: milestone/independent-acquisition-benchmark (75dc887). Test F worker acquisition 57.17 Hz with simultaneous callback 45.37 Hz under synthetic main-thread load. Opt in using frameAcquisition=stream-worker, samplingStrategy=elg-result, frameBufferCapacity=1, frameBufferOverflow=drop-oldest. Existing defaults unchanged. Recording-only; calibration and live MediaPipe remain on legacy pipeline. Worker owns bounded waiting queue; one pull per completed ELG, VideoFrame drawn directly into unchanged ELG preprocessing canvas, closed after inference. Worker read epoch maps to main performance clock; mediaTimestampMs is VideoFrame timestamp /1000 and need not share video mediaTime origin. Context and cached landmarks captured at main delivery (not exposure), frames preceding known trial/calibration/validation transition discarded; message stream remains authoritative. Finish cancels worker waiting frames, waits for shutdown and in-flight ELG; synchronous stop initiates worker shutdown, drain before diagnostics/restart. Worker stats in frameBuffer.stream.worker; top-level callbacks count received pulls, not total worker reads; top-level browserPresentedGaps is not measured by this worker, use core video diagnostics separately. Stream errors are reported in diagnostics, no silent fallback; validate nonempty results and stream.error before using. Per-read timing array disabled in SDK to avoid growth; completed inference diagnostics remain bounded. No image export. Browser/physical camera verification pending. No changes to models, GPU backend, calibration algorithms or main.

## Stream-worker preferred settings and early release

Saved the working 57 Hz acquisition integration at milestone/stream-worker-57hz (e7354e4). All five lab.js templates now opt into stream-worker, elg-result, capacity 1 and drop-oldest; normal/standard, timing diagnostics off, existing calibration presets and calibration-quality gates unchanged, camera quality gate remains off. SDK/adapter use capacity 1 when stream-worker is selected without an explicit capacity; legacy defaults remain unchanged. ELG synchronously copies the source into its private canvas, then invokes an optional source-release callback before eye crops and ONNX inference. Runtime closes VideoFrame exactly once, including early rejection or exceptions via finally; legacy canvas pool ownership unchanged. No changes to model or calibration. Physical camera retest required.

## Dedicated ELG worker, stage 1 (experimental)

Baseline milestone/stream-worker-early-release (1aebcc3). Opt in with elgExecution=worker, frameAcquisition=stream-worker, samplingStrategy=elg-result, capacity=1. Large-print template exposes selector, default main; other templates retain working defaults. Main thread transfers VideoFrame to ELG worker; shared ElgEyeTracker uses OffscreenCanvas and unchanged WASM model/crops/decode/stabilization. Worker closes source immediately after copy, returns numerical features and dev diagnostics, converts absolute epoch stamps to main clock. Separate worker session is initialized during setup; calibration and non-recording live tracking stay main-thread, worker stabilization history is separate. One request in flight, timeout/error explicit, no silent fallback. Direct acquisition-to-ELG MessageChannel is deferred to stage 2; main thread still assigns trial/landmark context and forwards frames. Two ELG sessions may increase memory use. Benchmark before further changes.

## Standalone pixel preprocessing benchmark

Roadmap preserved in docs/roadmap.md; previous ELG worker baseline at milestone/dedicated-elg-worker (c92965b4). Open /OpenEyeTrack/dev/pixel-benchmark.html. Compare eight methods on the same frozen VideoFrame and two corner pairs, with rotating method order, warm-ups and raw per-run timings. Main HTMLCanvas baseline, main OffscreenCanvas, worker OffscreenCanvas. Native camera frame via Window MediaStreamTrackProcessor when exposed; otherwise explicitly labelled video-element snapshot. Synthetic fixture default; webcam four manually selected eye corners. Dual and paired crop readbacks, CPU-hinted full canvas, direct VideoFrame crop, copyTo RGBA canvas and direct affine. Normalisation follows existing ELG grayscale/histogram/CDF formula; direct affine bilinear interpolation is approximate and browser colour conversion may differ. Compare all 4320 tensor values to main HTMLCanvas baseline; report exact fraction, MAE, RMSE, max and within one quantisation level. Export timings and aggregate differences only, no frames, landmarks or tensors. Repeated frozen-frame measurements can cache; no ONNX/MediaPipe or real-time scheduling; use repeated real-camera tests before selecting any runtime method. No changes to SDK tracking or templates/main.

## Paired readback and native ROI benchmark

Baseline preserved at milestone/pixel-benchmark-baseline. SDK option elgPreprocessing dual|paired, default dual for compatibility, large-print dev template opts into paired. Same full-frame copy/early release, crop geometry, per-eye histogram and tensor order; paired 120×36 clipped canvas and one getImageData. Shared readback duration attributed to first eye in diagnostics so summed time remains meaningful. Applies during setup and recording, including optional ELG worker. Other templates unchanged. Benchmark pixel-2 adds RGBA binocular ROI affine and native 8-bit YUV full/ROI affine using first Y plane, with even aligned bounds and interpolation halo. Native copy copies all planes; no RGB conversion, limited-range luminance not corrected (experimental; histogram equalisation and tensor comparison reveal differences). Export copied byte count and ROI dimensions, no pixel or position data. Unsupported formats explicitly reported. Frozen-frame benchmarks are not live throughput tests.

## Paired readback preferred dev templates

Milestone `milestone/paired-readback-41hz` at ef892f2 preserves the tested SDK. All five lab.js dev templates now explicitly select paired preprocessing, main ELG, stream-worker, capacity 1, drop-oldest, elg-result, normal/standard and timing diagnostics off; camera gate remains off (explicit or adapter default). SDK and adapter compatibility defaults remain unchanged. No calibration preset or experimental design changes. Native ROI remains benchmark-only. Next run pixel-2 with real NV12 camera, 100 repetitions, 10 warmups, all contexts; export JSON. Single recording throughput improvement does not establish causal inference or spatial equivalence.

## ELG prediction equivalence (standalone)

On pixel-benchmark.html choose Compare ELG predictions. Runs six methods in one main-thread WASM session (same model, input shape, graph optimisation and shared production iris decoder), with two warmups and fixed dual HTMLCanvas reference. Rotates method order, repeats 5 times by default. Reports tensor and full selected heatmap differences, signed relative/crop/source pixel iris-centre differences, eight decoded iris heatmap channel differences per eye and confidence deltas. The optional decoder point collector does not change production output. No calibration, temporal stabilisation or screen gaze. Native formats unsupported explicitly. JSON contains differences only, not source images, absolute decoded features, heatmaps or input arrays. Same frozen frame repetitions quantify reproducibility, not independent gaze observations; repeat at different gaze positions and head poses. No changes to runtime defaults or templates.

## Sequential hybrid ELG (experimental)

`elgExecution: hybrid` requires stream-worker and elg-result. Use paired preprocessing. Main-thread crop path is shared with existing ELG estimate; prepared tensor (4320 Float32 values, 17280 bytes) transfers ownership to worker, not a camera frame. Worker performs ONNX inference and existing decoding/stabilisation. Crop diagnostics travel with tensor and combine with worker inference timing; source timestamps preserved. Existing frame buffer retains one latest camera frame; no tensor waiting buffer yet. Calibration and non-recording live inference remain main-thread as in worker mode. Separate worker stabilisation state and session remain caveats. All template defaults unchanged. Stage 2 will add bounded tensor buffering and independent producer scheduling after this baseline.

## Preview deployment identity

Preview publishing uses the publisher from the checked-out dev revision. It stamps the SDK and adapter with the full Git SHA and publishes revision-specific code/worker paths, with shared versioned model/WASM assets to avoid doubling the large Pages artifact. Published templates pin the matching adapter, show the build in setup and export adapterBuildId/sdkBuildId. A build mismatch or unsupported requested recording mode fails before calibration. Only the current revision is hosted; old pinned previews may fail rather than silently load newer code. Stable application and stable publisher are unchanged. Raw source templates are not deployment copies.

Published preview templates now resolve the latest development manifest at experiment startup, with a fresh request and explicit adapter ID validation. A single import suffices for subsequent SDK-only changes; template design/parameter changes still require reimport. The publisher also emits pinned template copies for testing the exact current revision; older revision paths are not retained across deployments. The stable published templates are unaffected.

## Stable recording defaults

The runtime and lab.js templates default to paired main-thread ELG and result-driven recording on the supported stream route. Implicit defaults use buffered callbacks or camera-driven recording on browsers lacking the required APIs; explicit stream-worker requests still fail rather than silently falling back. For non-ELG models the implicit runtime defaults use camera-driven recording. Use `await runtime.finishRecording()` to drain retained frames, or `stopRecording()` for immediate stop. The low-level `createOpenEyeTrack` API is unchanged. Existing saved study JSON with explicit legacy options must be updated to obtain the new default. The adapter is now 0.4.21; SDK Experiment API remains 1, package 0.3.0. See benchmark summary for evidence and limitations.


### Gaze filtering

New experiments use one setting, `gazeFiltering`, with four values:
- `offline-adaptive` (default): live gaze remains unfiltered; recording finalization applies a robust, centred time-based smoother (35 ms Gaussian sigma, 87.5 ms radius, 150 px robustness scale, 300 px movement scale). It never shifts timestamps. Only the exported gazeX and gazeY change; gazeXRaw/YRaw are retained.
- `low-latency`: live innovation-adaptive EMA, 60 ms time constant, 250 px movement scale.
- `balanced`: the same causal filter with 350 px movement scale.
- `none`: no gaze smoothing; use for timing diagnostics.

No separate ELG smoothing control appears in new study templates. The new modes default to unsmoothed ELG features, including calibration and validation. Calibration and validation metrics remain raw model metrics, not retrospectively smoothed recording metrics. Explicit older Boolean options (including the deprecated `elgSmoothing` override) maintain their original behaviour. Studies that omitted both options adopt the new default. Filtering respects trial/calibration/validation boundaries, detected blinks, missing raw gaze and gaps greater than 75 ms; it does not invent missing samples. For the offline mode, use finalized recording data for analyses, rather than live gaze callbacks. The existing acquisition delay is not corrected by any filter. Metadata records the actual mode, processing stage and algorithm parameters.
