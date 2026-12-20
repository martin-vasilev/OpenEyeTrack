# OpenEyeTrack for lab.js — adapter 0.4.19

Tested API baseline: OpenEyeTrack SDK 0.3.0 / Experiment API v1, lab.js 20.2.4. The original programmatic pilot remains at /integrations/labjs/. The combined research milestone passed automated checks and two local large-print reading recordings. Other tasks, browser/device combinations and actual server submission require independent testing.

## Import and run

1. Use the stable [template catalogue](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/) or the example below. Developers can use the separate [preview catalogue](https://martin-vasilev.github.io/OpenEyeTrack/dev/integrations/labjs/templates/).
2. Download [openeyetrack-example.study.json](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/openeyetrack-example.study.json) (save the JSON file, not the HTML page).
3. Open https://builder.lab.js.org/ and load the study file. It contains a root Sequence, an instructions Screen, an OET: Setup Screen, a five-row Loop with an editable target Screen, and a completion Screen.
4. Run Preview. Press Space on the instructions, then click Start camera and calibration. Follow the selected calibration and validation, then follow the five targets. The example defaults to medium (13 targets × 3 rounds), escalating to full if validation fails. The gate defaults to mean error ≤100 CSS px, every target ≤200 CSS px, RMS sample-to-sample precision ≤25 CSS px, overall and per-target loss ≤20%, all expected targets valid, and unchanged viewport/zoom during calibration. Up to three attempts by default, with quality thresholds enforced unless the researcher explicitly disables the gate. Set study-specific limits and use full calibration from the start for research. If attempts are exhausted or the participant ends setup, camera closes and trials remain blocked. Failed/abandoned sessions are not currently submitted automatically.
5. Inspect the lab.js data preview or export its ordinary CSV/JSON. Confirm 5 marked behavioral screen rows, 15 lifecycle markers (run/show/end), 17 SDK messages (including recording start/end), sample chunks and a summary. Note: Preview uses a debug/local workflow, not a remote participant-data server.

The adapter is imported from the stable website (or the separate developer preview) in the root's after:prepare script. The adapter automatically runs setup when the screen titled OET: Setup is shown, begins recording after calibration, and advances that screen without a timeout or response. Keep this screen after consent and before the marked trials. The root end script finalizes recording and commits data before normal study completion. Selected leaf screens begin with `ET:` in their title. The adapter visits actual prepared loop clones and adds handlers automatically; each presentation gets a unique ID in both lab.js behavioral rows and OpenEyeTrack samples/messages. You can edit the Loop's trial table or replace the marked Screen with your own HTML or canvas Screen. No script is needed on each trial. The initial version supports ordinary prepared sequential studies; dynamically created/tardy components and parallel marked screens are not supported.

## Calibration configuration

In the Builder select **OET: Setup** in the visible component tree and click the open-box icon (between the plug icon and the ellipsis). The panel is titled Template. It opens by default for this component and contains calibration, quality gate and recording settings. The root is hidden in the lab.js 20.2.4 tree; the root hooks read the setup component's parameters, so no script editing is required in the supplied example.

| Parameter | Accepted values |
|---|---|
| calibrationPreset (string) | quick, medium, full, custom |
| calibrationPoints (number) | 5, 9, 13, 15, 25 (custom only) |
| calibrationRuns (number) | 1, 2, 3, 4, 5 (custom only) |
| calibrationRetry (string) | progressive, same, quick, medium, full, custom |

Named presets are quick = 9 × 2, medium = 13 × 3, full = 13 × 5. All use the SDK defaults of 700 ms settling and 900 ms sampling per target. Custom supports all 25 combinations of SDK-supported grids and repetitions; it does not support arbitrary point layouts or arbitrary integer point counts. Invalid settings are rejected rather than silently clamped.

The default retry strategy is progressive: quick → medium → full; medium → full; full → full. For custom it repeats the selected custom protocol, since a named preset could reduce the number of points or runs. Choose same to repeat any initial protocol, or explicitly specify a named retry preset (or custom with valid custom counts). Max attempts and quality thresholds remain independent of protocol choice. The adapter itself defaults to full when no preset is supplied; the example study defaults to medium as a provisional compromise. Participants cannot change the researcher-selected protocol or quality gate setting.

Direct adapter usage:

```js
new OpenEyeTrackLabAdapter({
  preset: 'custom',
  customCalibration: {points: 15, repetitions: 4},
  retryPreset: 'same',
  maxAttempts: 3
});
```

Validation currently uses the selected calibration grid, as in SDK 0.3.0. For a fair experimental comparison across protocols a common independent validation grid should be implemented separately. The three presets' relative accuracy and pass rates still require empirical evaluation. Metadata includes the initial and accepted protocol, retry policy, and the full configuration and outcome of each attempt.

## Saving data automatically

This adapter does not require participants to download a second gaze file. It commits the gaze and timing data to the same lab.js datastore used for behavioral records. Use your normal lab.js server export, e.g. the JATOS export on your own approved JATOS instance or the PHP export on a server you administer. Those exporters submit the datastore using their own native mechanisms. Configure and test the destination independently; GitHub Pages is static and cannot receive participant data. No upload endpoint, credentials or third-party collection service are hard-coded.

Each eye-tracking record has `oet_record_type`, `oet_session_id`, `oet_chunk_index`, and `oet_payload` (JSON string). Record types: metadata, samples, messages, markers, summary, timing_info, timing_frames, timing_videoFrames, timing_longTasks (when available). Metadata also contains all calibration attempts and gate decisions for a completed recording. The default chunk size is 200 items. Filter by type and session and sort by chunk index. Legacy sample payloads are arrays; v0.4.0 compact payloads are tables with columns and rows. Use the supplied readers to reconstruct them and restore hoisted calibration constants. Behavioral rows contain `oet_component_id` and `oet_session_id`; gaze sample `trial` values match component IDs during marked screens. Unmarked periods can also contain gaze samples. Join using session/component IDs and use epoch timestamps for timing analysis; lifecycle tags are not calibrated acquisition times. The show event records the lab.js animation-frame timestamp and the actual target DOM rectangle when a data-oet-target element is present. Physical screen onset and webcam latency are not independently verified. The summary counts samples, messages and components and flags zero-sample recordings. The v0.2.0 adapter additionally records render/show/end frame times and their callback execution times, rAF and video-frame callback probes, available captureTime/expectedDisplayTime metadata, long tasks (if supported), and viewport changes during recording. The probes are bounded to 20,000 entries per array and are disabled by default in the supplied v0.4.0 templates. Stimulus markers, render events and viewport changes are retained independently. They are diagnostic, not physical-onset measurements. Trial labels are unchanged; use timestamps and lifecycle records carefully.

The initial adapter flushes all gaze records at the end of the study. Chunking makes the records easier to process, but does not reduce peak recording memory or guarantee resumable upload. Interrupted/closed studies may lose gaze data; long sessions and server upload limits require additional testing. Native exporter submission and acknowledgement must be verified on a real host before collecting participant data. No raw webcam frames are stored by this adapter. Use a study-specific consent screen before enabling the camera and approved data storage/retention procedures.

## Cross-origin troubleshooting

The SDK asset base points at GitHub Pages. The adapter creates a same-origin blob module worker bootstrap to import the remote packaged worker. This is a candidate workaround and depends on CORS, CSP (including blob workers), MediaPipe/ORT loading and camera permissions in the actual Builder preview. If preview is blocked, export the study and serve as a top-level HTTPS page or localhost. For an alternative same-origin test, copy the complete SDK distribution into `openeyetrack/` inside the exported experiment and set `sdkBase: './openeyetrack/'` in the root configuration (and re-export). Keep all models, WASM and worker assets together. Do not use file://. Report browser console errors if setup fails; never continue silently with missing eye-tracking data.

## Scope

The existing pilot, gaze algorithms and Experiment API remain unchanged. The mock smoke test checks study JSON structure, script syntax, marker selection, unique IDs, chunk reconstruction, cleanup calibration gate rejection cases, all 25 custom combinations and retry policies; it cannot certify actual browser, Builder, cross-domain worker, or server submission behavior. The stable Pages channel is built from main; the developer channel is built separately. Neither URL is an immutable study archive; copy the SDK, adapter and exported experiment to your approved host to pin a study.

## Milestone and timing investigation

The first browser-verified Builder implementation is preserved at branch `milestone/labjs-builder-0.1.0`, commit `4eb47dd5f6a5b0e73039a62fa1119c9eb5b00034`. The active integration branch advances independently. See [TIMING.md](TIMING.md) for the timing investigation and follow-up protocol.

### Adjustable quality gate

In **OET: Setup → open-box icon**, edit the numerical parameters `maxValidationPx` (mean error, default 100 CSS px), `maxPointErrorPx` (worst target, default 200 CSS px), `maxPrecisionPx` (RMS sample-to-sample precision, default 25 CSS px), `maxDataLoss` (fraction, default 0.2), and `maxAttempts` (total attempts, default 3). All criteria must pass when the quality gate is enabled. For coarse demonstrations, 150 CSS px mean and 300 CSS px maximum target error are reasonable provisional alternatives, not empirically validated acceptance criteria. The defaults remain unchanged; the selected thresholds are passed to the adapter and saved in the recording metadata.

### Disable calibration quality gate (adapter 0.3.2)

In **OET: Setup → open-box icon**, set the Boolean `calibrationQualityGate` to `false` (default `true`). Calibration and validation still run. Accuracy, precision, data loss and completeness thresholds are evaluated and recorded but do not trigger retries when disabled. A fitted calibration, at least one usable validation target, finite mean error and a stable viewport remain mandatory; failures in camera/setup still block progression. The recording metadata distinguishes gate enabled, measured threshold pass, setup acceptance and bypass (`calibrationGate.enabled`, `.passed`, `.accepted`, `.bypassed`), with the original issues in each attempt. Redeploy adapter 0.3.2 before using the switch. Use the disabled mode for development or exploratory work, not as a substitute for study-specific data quality criteria.

## Recording profiles and compact export (current)

Select **OET: Setup → open-box icon**. The new settings are:

| Parameter | Default | Values |
|---|---|---|
| operatingMode | normal | normal, dev |
| recordingProfile | standard | standard, extended, diagnostic (requires dev) |
| blinkDetection | true | Boolean |
| compactData | true | Boolean |
| timingDiagnostics | false | Boolean; independent of profile |
| gazeDecimalPlaces | -1 | -1 = full precision, or 0–10 decimals |

Standard retains the 31 core fields, including head position/orientation, iris diameter proxies, ELG acquisition/processing timestamps and sequence IDs, calibration and validation IDs. With blinkDetection enabled, it adds eight blink observation fields. Extended adds eight intermediate ELG eye coordinates. Diagnostic requires dev operatingMode and preserves detailed SDK per-sample diagnostics. TimingDiagnostics separately enables browser frame and long-task probes; set true explicitly in Builder for diagnostic sessions. All profiles retain behavioral data, event/AOI/target markers, render timing, viewport changes and calibration/validation metadata. No webcam frames are saved.

Schema version 2 is described by metadata.sampleSchema. The exporter hoists calibration/validation fields only if present and identical in every sample (except calibration ID/run, which remain linked per sample). Varying calibration fields remain in the sample table. The metadata contains constants, columns, omittedFields, profile, precision and encoding. Compact chunks contain {columns,rows,missing?}, where missing is an optional array of zero-based [row,column] indices distinguishing absent keys from explicit null. Noncompact chunks use arrays of objects but still hoist constants. Full-precision Diagnostic is lossless relative to recorded JSON-compatible sample data; Standard/Extended intentionally omit other fields. Rounding affects only raw/filtered gaze x/y and gazeRawDeviationPx, never timestamps or validation metrics. The SDK buffers the selected sample profile until finish; lean profiles reduce per-sample storage, but there is no resumable upload or protection against data loss from interrupted sessions.

Backward-compatible readers: [R](https://github.com/martin-vasilev/OpenEyeTrack/blob/sdk-labjs-integration/integrations/labjs/read_openeyetrack.R) and [Python](https://github.com/martin-vasilev/OpenEyeTrack/blob/sdk-labjs-integration/integrations/labjs/read_openeyetrack.py). Both return sessions separately and keep unmarked behavioral rows in a separate empty-ID group. Join on oet_session_id and oet_component_id/sample trial; both raw metadata and markers remain available. The R reader requires jsonlite; the Python reader uses only the standard library. Existing analyses that parse sample payloads directly must be updated; compactData:false alone does not restore omitted fields or hoisted constants. Redeploy the branch to publish the updated adapter and SDK before running the updated studies.

## Runtime operating modes (0.4.19)

Set operatingMode to normal or dev in OET: Setup. Standard retains the 31 approved fields, plus eight blink observation fields when blinkDetection is true (the existing default). Extended maps to the SDK research profile; diagnostic maps to SDK extended and requires dev. Set timingDiagnostics separately to enable browser timing probes. Validation IDs remain in each sample. The SDK now skips detailed profiling computations in normal mode; eye tracking, calibration and blink algorithms are unchanged. Existing compact export format remains version 2.

## Troubleshooting startup

If Preview remains on “Loading experiment…”, open the browser console (F12), reload and inspect the first error from root after:prepare. Parameter values are case-sensitive: use medium, not meduim; use normal or dev; diagnostic requires dev. Refresh Builder and download the current template again if the adapter URL is stale. A successful CI check does not guarantee browser permission, font or cross-origin loading success. Test the exported study on the intended HTTPS host. For interpretation of timestamps and sample fields see [the data guide](../../docs/recording-data.md).

## Optional pre-calibration camera delivery gate (dev)

The result-driven near-30 Hz milestone is preserved at milestone/result-driven-30hz, commit 8cae82f6fd79bbf5feb05b005eae0a46fc11fc37. In the preview ten-passage Provo template, OET: Setup → Parameters:

| Parameter | Default | Meaning |
|---|---|---|
| cameraQualityGate | false | Enable a blocking pre-calibration frame-delivery check |
| cameraMinFps | 25 | Minimum measured unique video callback frequency, Hz |
| cameraCheckDurationMs | 5000 | Measurement window, 2000–15000 ms |

After camera connection and before calibration, measure distinct video media timestamps using requestVideoFrameCallback. The conservative observed rate is the smaller of callback-clock and media-clock rates; duplicate media timestamps are not counted, presented-frame gaps are diagnostic. The normal runtime's MediaPipe loop is already active, but ELG calibration and recording are not started. On failure, participants see measured/required rates and advice to improve front-facing illumination, close other camera apps, and retry; they can end the session instead. The gate is strict when enabled, has no participant bypass, and is independent of calibration accuracy. Successful checks are reused for calibration retries on the same runtime. Unsupported callbacks, hidden tabs and timeouts do not pass. On completed study export, metadata.cameraQualityGate stores settings and attempted measurements, including failed checks before eventual success. An abandoned setup does not produce a completed recording. No images or new per-sample fields are exported. This measures browser frame delivery, not illuminance or physical sensor exposure, and a low rate is not necessarily caused by lighting. Default off preserves old setup. Lower the threshold for intentionally lower-rate cameras. Physical browser and lighting tests remain necessary.


### Gaze filtering

In the setup component's Parameters tab, set **gazeFiltering** to one of four strings: `offline-adaptive` (recommended for offline research; live gaze raw, filtered coordinates exported automatically), `low-latency` (live gaze with light movement-aware smoothing), `balanced` (stronger live smoothing), or `none` (raw). The timing-test template defaults to `none`. All new study templates omit the separate ELG smoothing switch. Raw gaze coordinates and original timestamps remain in the export; filtering details are recorded in session metadata. To use this new setting in an already imported experiment, reimport the updated template or update its setup hook and parameter. Explicit older Boolean settings are supported for compatibility. Validation still reports raw model accuracy and precision.

## Experimental lighting quality (dev)

The default SDK setup opens an advisory lighting check after the face-position guide and before calibration. Allow about three seconds for the measurement. Participants can improve their lighting and retry, proceed regardless of the score, or cancel. The score is an experimental image-quality proxy, not an accuracy estimate or exclusion criterion. In **OET: Setup → Template**, use:
- `lightingCheck` (Boolean, default true): show the pre-calibration check (including full recalibration screens).
- `continuousLightingMonitoring` (Boolean, default false): sample lighting at roughly 1 Hz during recording. No in-trial prompts.

The same four small landmark-defined eye/cheek regions are assessed in both phases, independently of the gaze model and ELG execution mode; one 64 × 40 scratch canvas readback is used per attempted measurement. The canvas is cleared immediately. No images, histograms, or pixel arrays enter recording/export. The score uses provisional exposure, symmetry, contrast and clipping functions (version 1). Face visibility, fresh frames and moderate pose are required; unavailable observations are represented by coverage, never by a zero score. This does not measure room illuminance in lux, diagnose lighting causes, or quantify gaze error.

Completed sessions have `metadata.lightingQuality` (score version, setup attempts/decisions, recording summaries including mean LQI, coverage and proportion of assessed slots below 60). With monitoring enabled, the separate `lighting_windows` records contain approximately 10-second windows with Unix start/end timestamps, expected/attempted/valid counts, coverage, mean/median/10th-percentile LQI, subscores, numerical exposure/contrast/asymmetry/clipping statistics and deviation from the baseline eye intensity accepted before recording. The baseline is fixed at recording start. Join windows to trial timestamps, not to sample indices. The Python/R readers expose these records as `lighting_windows`. There are no new per-gaze-sample fields. Existing recordings and studies without this field remain readable.

The demo has the same pre-calibration check and an **Advanced / research settings → Recording QC → Monitor lighting continuously during recording** toggle; download `session_metadata.json` to inspect results. SDK custom hosts may call `measureLighting()` or `runLightingCheck()` with the camera running (UI-less setup remains unchanged), and configure `continuousLightingMonitoring` in the constructor or use `setContinuousLightingMonitoring()` before recording. This is advisory until validated across cameras, skin tones, glasses and actual EyeLink errors. The extra readback's effect on effective sampling rate must be benchmarked on real hardware; monitoring defaults off.
