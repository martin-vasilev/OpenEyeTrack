# OpenEyeTrack / lab.js pilot

This is a library-level lab.js integration test, not yet an importable Builder study.

## Deploy
In GitHub Actions, select **Deploy OpenEyeTrack to GitHub Pages**, then **Run workflow**, and choose the branch containing this workflow (initially `sdk-labjs-integration`). The workflow rebuilds the stable site from main, the development preview from the selected branch, and packages/verifies the SDK before adding it to the combined Pages artifact. No production source changes are needed.

After a successful deployment, open:
- https://martin-vasilev.github.io/OpenEyeTrack/sdk/0.3.0/sdk-manifest.json
- https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/

These URLs are prospective until the deployment succeeds. If GitHub Pages environment rules allow deployment only from main, do not weaken them; review the workflow change for main or use a separate preview host instead.

## Pilot protocol
1. Open the pilot in a top-level browser tab on HTTPS at 100% zoom.
2. Choose Quick and start the camera, then complete the SDK setup and validation.
3. Follow five lab.js targets (3 seconds per target).
4. Download pilot JSON (gaze samples, SDK messages, validation, markers and diagnostics) and lab.js behavioural CSV.
5. Reload and repeat with the Full calibration preset.

Expect ten lab.js lifecycle markers (five run/end pairs), nonzero gaze samples (roughly 400 at 27–28 Hz), five distinct trial IDs and a successful behavioural export. Compare validation/precision and effective rate with the previous portable test, allowing for ordinary calibration variation. Lifecycle markers are not verified physical display-onset timestamps. All recordings remain in the browser unless manually exported.

## Limits and next tests
The pilot loads the pinned lab.js 20.2.4 UMD bundle from jsDelivr and the complete SDK from the same Pages origin. It deliberately does not enable cross-origin isolation. This is not a proof of loading the SDK from a different origin or inside the hosted Builder. Browser workers, iframe camera permissions, platform security policies and remote data storage require separate tests. Do not upload real participant data to public static hosting.

The SDK's current package version is 0.3.0; treat this as a development preview, not an immutable public release. Before public redistribution verify the third-party model/runtime licences and notices. No npm publication is involved.
