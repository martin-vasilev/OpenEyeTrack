# OpenEyeTrack

Browser-native webcam eye tracking for behavioural and psychological research.

**[Try the stable browser demo](https://martin-vasilev.github.io/OpenEyeTrack/)** · **[Download lab.js studies](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/)** · [Developer preview](https://martin-vasilev.github.io/OpenEyeTrack/dev/)

## Start here

| I want to… | Guide |
|---|---|
| Try eye tracking without writing code | [Browser demo and calibration](docs/getting-started.md) |
| Run an online experiment in lab.js | [lab.js integration guide](integrations/labjs/README.md) |
| Download a ready-made experiment | [Experiment catalogue](integrations/labjs/templates/README.md) |
| Integrate the tracker in JavaScript | [SDK guide](docs/sdk.md) |
| Analyse recorded samples and timing | [Data dictionary and analysis guide](docs/recording-data.md) |
| Develop or benchmark the software | [Technical specification](docs/specification.md), [development guide](docs/development.md) |
| See changes in this milestone | [Release notes](CHANGELOG.md) |

## Current stable research milestone

SDK package 0.3.0 · Experiment API v1 · lab.js adapter 0.4.19 · recording schema 2.

OpenEyeTrack processes webcam images locally with MediaPipe and ONNX Runtime. Its default gaze pipeline uses ELG eye-landmark features, polynomial ridge calibration and adaptive gaze filtering. It supports calibration and validation, sample/event recording, head pose and quality control, optional EAR blink observations, configurable drift checks and head realignment in lab.js.

This is a browser-tested research prototype, not a clinical device or a substitute for a laboratory eye tracker. Validate accuracy, precision, timing and data loss for your task and participant population. Word-level reading measurements and exact saccade onset are not independently validated.

## Quick start with lab.js

1. Download the [large-print reading study](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/provo-large-print-reading.study.json) or another study from the catalogue.
2. Open the JSON in [lab.js Builder](https://builder.lab.js.org/).
3. Select **OET: Setup → open-box icon** to configure calibration and recording.
4. Run Preview, follow camera setup and calibration, and complete the task.
5. Export the ordinary lab.js CSV/JSON. Gaze samples, messages, behavioural responses and stimulus geometry are included in the datastore.

For ordinary recording choose operatingMode = normal and recordingProfile = standard. Blink detection is independently configurable and enabled by default in these templates. Use a full calibration (13 targets × 5 runs) where practical; set acceptance criteria in advance.

GitHub Pages serves the software, not participant data. Before recruitment, configure consent, an approved data server, completion/withdrawal handling and test actual submission.

## Features

- Local webcam processing; no webcam images or video stored or transmitted by the default software.
- ELG (default), MediaPipe iris, MobileOne and ResNet-34 feature models; selectable gaze mappings.
- Camera setup, calibration, validation, gaze filtering, trial/event markers and data exports.
- Standalone picture, video, reading, pro/anti-saccade, Stroop, visual-world, visual-search and gaze-contingent demos.
- Portable ESM/IIFE SDK with TypeScript declarations, model/WASM/worker assets and Experiment API v1.
- lab.js example and four editable templates, compact exports and R/Python readers.
- Normal and development modes, independently configurable recording profiles and blink observations.

## Development

```bash
git clone https://github.com/martin-vasilev/OpenEyeTrack.git
cd OpenEyeTrack
git switch dev
npm install
npm run dev
```

Use Node.js 22, a modern desktop browser with webcam access, WebAssembly and workers. The dev command prepares missing runtime assets. See the [development guide](docs/development.md) for packaging, tests and release isolation.

## Licence and contribution

OpenEyeTrack is licensed under [PolyForm Noncommercial 1.0.0](LICENSE). Commercial or for-profit use requires separate permission. Upstream model, runtime, font and stimulus materials may have their own terms; verify those before redistribution. Issues and pull requests are welcome for research methodology, browser compatibility, gaze accuracy, timing and platform integration.

### Standalone lighting sensitivity diagnostic (dev)

Open the preview page at
[lighting-tester.html](https://martin-vasilev.github.io/OpenEyeTrack/dev/lighting-tester.html).
It uses the same version-1 LightingSampler, face model, head feature extraction,
pose limits and four image regions as the advisory OpenEyeTrack setup check,
but does not initialize gaze estimation/ELG, calibration or the experiment SDK.

Connect the camera and let exposure settle for a few seconds. The default guided
lighting test records 60 seconds: normal lighting, reduced lighting, strong
frontal lighting, side lighting, backlighting, and return to normal lighting
(10 seconds each). Keep the camera and face stationary and change only the
lighting at the phase transitions. Use a manual event marker to document when
a light actually changes or when a condition cannot be reproduced. The
optional 30-second camera-motion protocol retains the previous baseline,
movement and recovery phases, with illumination held as constant as possible.

The tester targets 10 numeric observations per second (600 or 300 slots).
The original LQI and the experimental candidate use the same four component
measurements, with weights of 25/40/15/20 and 35/20/25/20 respectively
(exposure/uniformity/contrast/clipping). Eye-image quality excludes uniformity
and normalizes the other candidate weights to sum to one. These scores are
displayed as 2-second trailing medians; raw and smoothed values are exported.
Advisory instructions require a persistent replacement condition for two
seconds, and baseline-relative pose cues are separate from lighting advice.
Pose thresholds (7 degrees or 5% frame width/height) are provisional and
not a gaze-accuracy gate. The main OpenEyeTrack score remains unchanged.

Download the CSV and JSON (which includes phase summaries, protocol metadata,
manual event labels and recording settings). With the optional video checkbox
enabled, also download the local silent clip. Nothing is automatically
uploaded. Share identifiable video only with appropriate consent. Video
start/stop offsets are approximate browser timestamps, not hardware frame
synchronisation.

The tester retains the original image-region quantiles, clipping, camera
position/pose, eye aspect ratios, timing, reported exposure settings and
invalid-observation logging. Face detection runs at the diagnostic rate
on CPU, not the production inference pipeline. No score measures illuminance,
directly identifies backlighting, or establishes gaze accuracy. Compare
against gaze validation error under varied lighting before adopting a new
production score or threshold.
