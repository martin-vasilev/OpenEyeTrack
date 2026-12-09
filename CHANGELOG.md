# Release notes

## Stable research milestone — December 2026

SDK 0.3.0 / Experiment API v1 / adapter 0.4.19 / recording schema 2. Tested integration baseline: 848816469a46836fa826bc9e70dd3ffe38a07a4d.

- Portable SDK and lab.js Builder integration; example, pro/anti-saccade, scene viewing, ten-passage reading and full 55-passage reading pilot.
- Configurable calibration protocols, validation quality gate, illustrated preparation, drift checks, head realignment, reading geometry and short recalibration at breaks.
- Normal/dev instrumentation modes, lean recording profiles, ELG timestamps and sequence identifiers, validation IDs, compact lab.js data and optional EAR blink detection.
- Stable and preview Pages channels separated; documentation organised by researcher, integrator and developer workflows.

Validation scope: full automated CI passed for the tested integration baseline. Two local webcam recordings of the ten-passage reading study completed in normal and dev modes with valid gaze exports. This is preliminary single-device testing, not a general accuracy, timing, blink or word-level validation. Production participant-data submission and broader browser/device coverage require testing. The release documentation and deployment-channel changes require their own CI/Pages verification.

No gaze-estimation algorithm change is intended in this release promotion.
