# Sequential hybrid benchmark — 11 December 2026

Source recording: openeyetrack-large-print-provo-reading--2026-12-11--15_38_51.csv. Source revision bb1f24c9a46de5ae5ead835b3cd370c9a07cb5fe, saved as milestone/sequential-hybrid-40hz. No participant-level gaze data committed.

Verified from CSV metadata: hybrid, paired, stream-worker, elg-result, capacity 1; 8840 unique ELG results in 222.6925 seconds (metadata effective rate 39.6915 Hz). Acquisition worker read 12732 frames, transferred 8873, overflow 3858, cancelled 1; 33 context exclusions, 8840 completed/recorded, zero failed/rejected results. Mean worker submission-to-start 0.1693 ms and return 0.1695 ms. Validation mean 191.472 px, median 172.314 px, RMSE 220.705 px, RMS S2S precision 19.845 px, zero validation data loss. Participant reported uncomfortable seating; spatial accuracy is not a controlled architecture comparison.

Previous reported analysis: paired main 41.10 Hz vs sequential hybrid 39.69 Hz vs dedicated worker 28.57 Hz; hybrid crop ~2.70 ms, ONNX ~21.52 ms, publication ~32.76 ms. Initial sampling ~49.6 Hz, sustained ~35–38 Hz. These are separate sessions, not controlled within-session comparisons. Sustained slowdown cause unresolved. Next: overlap preprocessing and inference using a single latest-tensor slot; preserve sequential benchmark mode.
