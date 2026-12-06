# Timing investigation — 6 December 2026

## Observations from the browser-verified Builder 0.1.0 run

Five-target study; 436 samples; effective rate 28.28 Hz; lab.js 20.2.4. Times below are milliseconds on the browser performance clock. The CSV itself is not committed (participant data).

| Trial | lab.js show callback minus show frame timestamp | First assigned sample minus run marker | Samples timestamped before run marker | End callback minus lab.js end timestamp |
|---|---:|---:|---:|---:|
| 1 | 157.4 | -133.0 | 4 | 0.3 |
| 2 | 143.1 | -142.8 | 5 | 134.8 |
| 3 | 192.0 | -68.4 | 4 | 0.1 |
| 4 | 167.0 | -111.4 | 4 | 153.2 |
| 5 | 137.5 | -136.8 | 5 | 0.1 |

There are 22 samples assigned to their new component before its run callback's execution timestamp. The first assigned sample relative to the lab.js show frame time is approximately 0, 0, 50, 16.9 and 0 ms respectively. These observations do not imply gaze was acquired after physical stimulus onset. Three trial render times precede their run execution timestamps by 149.3, 134.9 and 153.5 ms. The reported display durations are approximately 2866.5, 3000.0, 2849.8, 2983.4 and 2849.6 ms.

## Source review

- lab.js v20.2.4 core.js uses performance.now() for run, but uses the supplied frame timestamp for frame-synchronous render and requestAnimationFrame's timestamp for show. End accepts a timestamp and may pass it to the following component; time_switch is updated asynchronously. These values need not represent JavaScript execution time.
- OpenEyeTrack core/OpenEyeTrack.ts records gaze sample timestamps from the requestVideoFrameCallback timestamp (or requestAnimationFrame fallback) converted to Unix time. The runtime's sendMessage instead uses performance.timeOrigin + performance.now(). Trial labels reflect the state at captureSample execution, not necessarily the time of its frame or the underlying asynchronously computed gaze features.
- The consistent discrepancy may reflect late/stale frame callbacks or a frame-clock reference offset; prior data alone cannot discriminate. It is not evidence of a fixed camera latency. No timestamps or trial labels have been retrospectively corrected.

## Next experiment (adapter 0.2.0)

The adapter records frame timestamps and callback execution times separately for lab.js render/show/end, a parallel rAF probe, a parallel video-frame callback probe, media timestamp, optional captureTime/expectedDisplayTime, supported long-task entries, and viewport changes. These are in timing_info, timing_frames, timing_videoFrames, timing_longTasks records; timestamps are in the document's monotonic time domain, with timeOrigin in metadata. Existing gaze timestamps and SDK message semantics are preserved. Probe overhead is possible; compare with timingDiagnostics:false. Optional browser frame metadata may be absent.

For the next export:
1. Use the updated study at stable viewport and 100% browser zoom. Complete the calibration gate.
2. Compare performance.now() minus callback timestamp for the independent rAF probe, webcam probe and lab.js render/show/end. Check for sustained offsets, spikes, long-task overlap, and whether media-time matching agrees with gaze sample timestamps.
3. Compare the same experiment in Builder preview and standalone exported HTTPS/localhost mode. Run with diagnostics on and off.
4. If needed compare with the same lab.js study without tracking. Use an independent physical timing instrument before interpreting estimates as actual display onset or camera capture latency.

This is a diagnostic step, not a confirmed correction to temporal accuracy.
