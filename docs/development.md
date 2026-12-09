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
