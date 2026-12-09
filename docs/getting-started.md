# Getting started

Open the [stable browser demo](https://martin-vasilev.github.io/OpenEyeTrack/) on a desktop/laptop browser. No installation is needed. Allow camera access only after reviewing the privacy information. Use stable front lighting, a clear view of the eyes and a comfortable, consistent seating position. Avoid glare and backlighting; keep necessary corrective glasses on.

1. Start the camera and check that one face is visible.
2. Choose the default ELG + polynomial ridge mapping and full calibration (13 targets × 5 rounds).
3. Look at the centre of each target until it moves. Avoid shifting your head or looking ahead to the next target.
4. Complete the separate validation; inspect the spatial error map, accuracy, precision and data loss. Repeat calibration if your task-specific criteria are not met.
5. Run a demo task or record manually. Keep the browser viewport/zoom constant after calibration.
6. Stop recording and download the gaze CSV, calibration.csv, validation.csv and session_metadata.json.

Use normal mode for typical recordings, dev mode for detailed timing. During ordinary recordings diagnostic overlays may be hidden to reduce overhead. Gaze-contingent tasks still use live gaze.

For lab.js, use the [integration guide](../integrations/labjs/README.md) and [templates](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/). The SDK processes webcam images locally; online study data submission is a separate responsibility of the researcher. Neither the demo nor the supplied templates is a validated clinical instrument.
