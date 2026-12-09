# Recording data and analysis

## Modes and profiles (schema 2)

| SDK mode/profile | lab.js profile | Core columns | With blink detection |
|---|---|---:|---:|
| normal / standard | standard | 31 | 39 |
| normal / research | extended | 39 | 47 |
| dev / extended | diagnostic | 83 | 91 |

Counts describe the sample schema with all relevant fields present, not the number of columns in the outer lab.js CSV. Blink detection is independent (default on in the runtime and lab.js). Browser timingDiagnostics is separate from SDK mode. Do not enable it for ordinary recording unless needed. In the SDK, research retains the eight intermediate ELG coordinates; extended requires dev. Modes control instrumentation; profiles control saved variables.

## Standard sample dictionary

| Fields | Interpretation |
|---|---|
| timestamp | Unix-epoch milliseconds at the recording callback; not independently measured camera exposure time |
| mediaTimestampMs | Video media timeline in milliseconds, not Unix epoch |
| frameId | Recording-loop sample identifier; not guaranteed to be a unique physical frame |
| trial, event | Experiment trial/component label and event marker |
| gazeX, gazeY | Filtered screen gaze in CSS pixels |
| gazeXRaw, gazeYRaw | Before screen-space adaptive filtering; underlying eye features may already be stabilised |
| gazeConfidence | Model confidence/support, not calibrated probability of accuracy |
| gazeOutlier, gazeRawDeviationPx | Adaptive-filter outlier flag and raw deviation in CSS pixels |
| headX, headY, headZ | Face position and apparent face-scale proxy in camera coordinates; not metric 3D position |
| headYaw, headPitch, headRoll | Head orientation from facial transformation matrix |
| headPoseDistanceFromCalibration | Robust standardised distance from calibration head reference; not physical distance |
| eyeConfidence | Combined ELG eye confidence |
| elgLeftConfidence, elgRightConfidence, elgBinocularReliability | Eye-model confidence and binocular consistency |
| elgSequenceId | ELG acquisition/result sequence identifier; repeated IDs indicate reuse |
| elgAcquisitionTimestampMs, elgProcessedTimestampMs | Unix-epoch timestamps for software acquisition and processing completion |
| calibrationRun, calibrationId, validationId | Session-local run/reference identifiers; validationId links to validation_run in standalone validation.csv |
| pupilLeft, pupilRight | MediaPipe iris-landmark diameter proxies, not validated pupil diameter |

Research adds elgLeftRelX/Y, elgRightRelX/Y, elgLeftRelXRaw/YRaw and elgRightRelXRaw/YRaw (eight coordinates). Development adds pipeline, worker, camera and eye-crop timings. Missing values are null or absent depending on schema/encoding.

Blink observations: eyeAspectRatioLeft, eyeAspectRatioRight, blink, blinkState, blinkId, blinkObservationId, blinkObservationTimestampMs, blinkObservationAgeMs. EAR operates on fresh MediaPipe results; stale/missing observations are marked unknown. Separate blink event records include candidate, brief, prolonged or incomplete closure classifications. The detector is not validated against ground truth.

## Timing analysis

- Recorded row rate = (N - 1) / elapsed seconds (within uninterrupted recording).
- Unique ELG rate = distinct non-null sequence IDs per elapsed second. Deduplicate by session and sequence ID, and handle resets.
- ELG processing latency = elgProcessedTimestampMs - elgAcquisitionTimestampMs.
- Age at recording = timestamp - elgAcquisitionTimestampMs.
- Compute median, 95th percentile and long-gap rates of adjacent timestamps; never mix epoch and media clocks.
- Sequence gaps do not by themselves prove that a completed usable estimate was lost.
- Saved rows may reuse an ELG result. Neither the callback timestamp nor software acquisition timestamp measures physical camera exposure or independently verified display onset.

## lab.js exports

The ordinary CSV/JSON contains behavioural rows plus oet_record_type, oet_session_id, oet_chunk_index and oet_payload for OpenEyeTrack records. Sort chunks within session and record type. Metadata.sampleSchema describes columns, constants and missing entries; compact samples use columns/rows arrays. Use the supplied [R reader](../integrations/labjs/read_openeyetrack.R) or [Python reader](../integrations/labjs/read_openeyetrack.py). Join gaze trial to behavioural oet_component_id within session; use lifecycle show/end timestamps and recorded geometry for reading AOIs. Do not join on passage alone because visits can repeat. Calibration/validation and drift summaries and event records are distinct from sample rows.

For standalone exports use calibration.csv, validation.csv and session_metadata.json (format version 2) alongside the gaze CSV. Preserve the raw files, software commit, experiment version, viewport, calibration criteria and exclusion rules. No raw webcam video is exported. A valid gaze coordinate is not proof that the participant fixated the intended target. Fixation/saccade classification and word-level assignments require separate task-specific validation.
