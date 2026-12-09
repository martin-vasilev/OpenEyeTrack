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
