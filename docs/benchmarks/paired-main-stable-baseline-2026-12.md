# Stable paired-main baseline promotion

Measured recordings rechecked from CSV summaries and unique ELG sequence IDs (counts divided by first-to-last timestamp duration; SDK interval-based effectiveHz differs by one sample). No raw gaze data included.

| Recording | Architecture | Rows | Duration (s) | Unique ELG estimates/s |
|---|---|---:|---:|---:|
| 2026-12-09 11:40:29 | Old stable main, camera-driven | 6281 | 223.4722 | 22.7769 |
| 2026-12-10 08:33:38 | 60 Hz camera, legacy camera-driven dev | 10403 | 254.3038 | 25.2179 |
| 2026-12-10 16:12:32 | Stream-worker, result-driven, paired main | 9181 | 223.3779 | 41.1008 |
| 2026-12-11 15:38:51 | Sequential hybrid | 8840 | 222.6925 | 39.6960 |
| 2026-12-14 08:51:30 | Eager hybrid-pipeline | 7393 | 229.9698 | 32.1477 |

Paired main is +80.4% relative to the old stable recording and +63.0% relative to the 60 Hz camera-driven dev recording. Different recording sessions/camera rates mean these are observed differences, not causal estimates of the software effect. Paired main mean crop time 3.3668 ms, ONNX 19.5694 ms. All 9181 result records completed, zero failed/rejected/duplicate ELG estimates. Preserve experimental modes only as opt-in. The pipeline benchmark had 13134 captured/prepared, 5741 overwritten waiting tensors, 7393 recorded, mean crop 3.6372 ms and ONNX 29.6611 ms. The pipelined mode did not improve the measured throughput.

Rollback refs: milestone/paired-readback-41hz, milestone/sequential-hybrid-40hz, milestone/pipelined-hybrid-32hz, milestone/stable-before-result-driven.
