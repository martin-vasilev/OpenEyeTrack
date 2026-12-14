# OpenEyeTrack development roadmap — 10 December 2026

Current stable main: 6a196bbf. Experimental dev baseline: c92965b4, preserved at milestone/dedicated-elg-worker. Independent stream acquisition ~57 Hz on the tested 60 Hz camera; effective gaze 33–35 Hz with main ELG, 28.57 Hz with worker ELG. Result-driven recording 100% in recent runs. Worker pixel readback 9.16 ms vs main 4.51 ms; ONNX ~24 ms. Single-device observations, not causal proof. Default dev templates: stream-worker, capacity 1, drop-oldest, elg-result, paired preprocessing, main ELG, normal/standard, timing diagnostics off, optional camera quality gate off.

## Six development routes

1. Computational performance: standalone identical-image pixel benchmark; binocular single readback; direct VideoFrame.copyTo and affine crop; compare main/worker and canvas backing; then CPU/GPU combinations (MediaPipe CPU/GPU × ELG WASM/WebGPU), direct worker-to-worker routing, parallel/batched ELG, adaptive scheduling and model quantisation. Preserve tensor equivalence and assess spatial consequences of approximate methods.
2. Spatial accuracy and precision: timestamped landmark alignment, fresher MediaPipe results, lightweight inter-frame eye-region tracking, model cross-validation, head compensation, personalised calibration and offset/gain/local drift correction.
3. Concurrent EyeLink ground truth: synchronised 1000 Hz EyeLink and webcam data, raw frames/landmarks/features and experiment events; static fixation, pro/antisaccade, pursuit, controlled head movement, reading and scenes. Assess visual-angle accuracy, precision, delay, attenuation, event agreement, data loss and word/line assignment.
4. Event and reading analysis: irregular-sampling-aware fixation/saccade detection, adaptive EAR plus confidence/appearance blink detection, EyeLink validation, reading measures and line/word assignment.
5. Online research infrastructure: refine lab.js, Gorilla TB2 next, then jsPsych/PsychoJS; technical and feasibility Prolific pilots before adequately powered scientific studies; adaptive hardware settings, compatibility, documentation, reproducible releases.
6. Next-generation gaze models: ethically approved concurrent dataset, fine-tune ELG or train lightweight binocular/head-pose/temporal models, distillation and quantisation; participant-disjoint validation and browser deployment.

## Immediate order

- [x] Standalone pixel-preprocessing benchmark with identical frozen source and eye geometry. Synthetic and NV12 webcam benchmark: paired HTMLCanvas 5.113→3.025 ms and 4.859→2.781 ms, exact tensor equivalence on both frames.
- [x] Paired readback verified in one real recording: 41.10 Hz overall, 49.10 Hz first 90 s, 57.16 Hz acquisition, 2.75 ms readback, 31.02 ms publication latency, 100% completed results recorded. Spatial accuracy remains variable; sustained CPU performance needs investigation. Milestone paired-readback-41hz (ef892f2). All five dev templates now select paired/main.
- [ ] Run extended RGBA ROI and native YUV full/ROI luminance benchmark (pixel-2) on real NV12 webcam. Hybrid main crop + worker inference next if useful.
- [ ] Controlled CPU/GPU comparisons.
- [ ] Preserve a validated high-performance milestone.
- [ ] Begin concurrent EyeLink infrastructure and scientific validation.
- [ ] Gorilla integration and online pilots in parallel.

Do not sacrifice spatial accuracy or recording integrity for sampling rate. Aspirational: ~55–60 Hz gaze on capable devices, reliable ~30 Hz on ordinary laptops, publication latency <25 ms, landmark age <35 ms, accuracy <1 degree after validation. Actual camera delivery, timing and performance depend on hardware/environment. Stable main untouched until validated.

### Native ROI follow-up

Extended NV12 frozen-frame benchmark motivates prediction equivalence before adopting native luminance. Next: actual ELG WASM model, same frame/geometry and session, compare raw iris centre, eight heatmap channel positions and confidence against dual and paired HTMLCanvas controls, RGBA affine full/ROI, native YUV full/ROI. Test multiple independent frames and gaze positions; no tracker default changes. Then hybrid pipeline and optional native worker if justified.

### Hybrid ELG stage 1

Five gaze-direction frozen-frame tests: paired HTMLCanvas exact prediction agreement; native NV12 ROI mean iris displacement 0.130 crop px, maximum 0.641 px; defer native integration. Experimental `elgExecution: hybrid` uses the existing main-thread preprocessing and transfers the prepared Float32 tensor and crop diagnostics to the existing inference worker. Sequential scheduling initially; one in-flight request, acquisition buffer unchanged. Next benchmark against paired/main before adding bounded latest-tensor producer/consumer overlap.

### Sequential hybrid milestone and pipelined experiment

Sequential hybrid saved at `milestone/sequential-hybrid-40hz` (bb1f24c). Next experimental option `elgExecution: hybrid-pipeline` uses main-thread preprocessing immediately on receipt, one in-flight worker inference and one latest waiting tensor (drop-oldest, capacity 1). Pull credit returns after preprocessing; the worker processes results in order, and discarded prepared tensors are recycled only on the producer. The inference worker no longer retains transferred input arrays in its local pool. Shutdown cancels queued tensors on immediate stop or drains the retained tensor on finishRecording. Metadata includes tensorPipeline counters and queue wait (after preprocessing). Existing queueWaitMs now includes preprocessing for this mode, so use tensorPipeline.waitSumMs/dispatched for post-preprocessing wait. Sequential hybrid remains available; calibration still uses the main tracker. Eager preprocessing can increase contention and waste work on overwritten tensors; benchmark before changing defaults.

### Stable baseline promotion (December 2026)

Promote paired main-thread ELG WASM + independent stream-worker acquisition (latest frame capacity 1, drop-oldest) + result-driven recording. Keep hybrid and hybrid-pipeline as opt-in experiments, not defaults. The runtime uses a conservative capability check for implicit defaults (stream-worker on the supported window processor route, buffered callbacks when available, legacy camera otherwise). Non-ELG models retain camera-driven recording for implicit defaults. The core low-level API remains unchanged. Explicit acquisition/recording options retain their semantics. Next GPU experiments should compare against this configuration, not sequential or eager hybrid.
