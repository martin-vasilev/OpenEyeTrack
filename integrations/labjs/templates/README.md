# OpenEyeTrack lab.js experiment templates

Download a `.study.json` file from this directory using the Raw download option, then open it in the graphical [lab.js Builder](https://builder.lab.js.org/) using the save menu → Open. Run Preview. Select **OET: Setup → open-box icon** to configure calibration. The templates use the existing cross-origin adapter, quality gate, marker IDs and combined lab.js datastore. The templates require adapter 0.4.0 for configurable compact recordings (region rectangles introduced in 0.3.1; quality gate switch in 0.3.2). Deploy the integration branch before browser testing.

| Study | Procedure | Initial calibration |
|---|---|---|
| [Pro/anti-saccades](pro-anti-saccade.study.json) | 4 fixed practice and 24 randomized test trials, 6 per rule × target-side cell | Medium |
| [Large-print reading](provo-large-print-reading.study.json) | 3 Provo passages, 10 pages, self-paced, 3 yes/no questions | Full |
| [Scene viewing](scene-viewing.study.json) | 6 original illustrated scenes, randomized order, 5 seconds each, recognition questions | Medium |

All templates expose the researcher-selected protocol, retry policy and quality gate thresholds in the OET: Setup Parameters panel. They are proof-of-concept studies, not normed assessments. No raw video is saved. Add appropriate informed consent and approved data handling before participant testing. The new templates have not been browser-verified yet.

## Pro/anti-saccade task

The central rule cue and fixation cross appear for 1200 ms. The cue is PRO (look at the target) or ANTI (look to the matching empty location on the opposite side). A dot then appears at 20% or 80% of viewport width on the horizontal midline for 1600 ms; a 500-ms blank follows. There is a short practice block before the main randomized balanced loop; no gaze-contingent feedback or exclusion is implemented. Edit the trial table in the Builder to change conditions or number of trials. Trial ID, phase, condition, target side, expected gaze side and target coordinate are in behavioral rows. The visible target rectangle and two broad lateral regions are saved in the show marker. Suggested analysis: proportion of samples on the correct side, sustained first lateral entry and direction errors. Use the fixation baseline; assess fixation quality offline; do not equate first region entry with verified physiological saccade onset. At ~30 Hz, small corrective saccades and precise latencies are not established.

## Large-print reading

The passages are **Provo items 7, 20 and 37 as numbered in the MoTR stimulus table** (37 was marked practice in MoTR). We retain the published stimulus wording (including its editorial shortening), changing only line/page breaks and normalizing whitespace. These particular passages come from public-domain fiction:

- L. Frank Baum, *The Road to Oz* (1909), https://www.gutenberg.org/ebooks/485 (item 7).
- Jack London, *The Call of the Wild* (1903), https://www.gutenberg.org/ebooks/215 (items 20 and 37).

Corpus citation: Luke, S. G., & Christianson, K. (2018). The Provo Corpus: A large eye-tracking corpus with predictability norms. *Behavior Research Methods, 50*, 826–833. https://doi.org/10.3758/s13428-017-0908-4. Original corpus: https://osf.io/sjefs/. Text variants obtained from https://github.com/wilcoxeg/MoTR/blob/master/experiments/provo/data/provo_items.tsv. MoTR numbering is retained; check mapping to original corpus identifiers before merging external norms. The comprehension questions in this template are newly written. Only public-domain fiction is used here; do not assume all modern Provo source passages are public-domain for redistribution.

Each passage begins with a 700-ms fixation cue at the top line. Text uses study-supplied Cascadia Mono regular with explicit two- or three-line layouts (maximum 31 characters per line), responsive size capped at 52 CSS px. Three lines are centred at 1/6, 1/2 and 5/6 of the viewport height; two-line pages use the top and bottom thirds. Right Arrow advances; Left Arrow returns to the previous page within the passage; the final Right Arrow starts the comprehension question (Y/N). Use a desktop/laptop and a stable viewport; responsive sizing reduces text size at smaller resolutions. The study stores passage ID, page number, line count, page text, reading time and question correctness. Edit the HTML template elements inside each OET: Reading passage screen. Page text and line count are derived from the displayed DOM automatically. Suggested analysis: reading times, horizontal gaze trajectories, line-level dwell and coarse return-sweep transitions. The current validation errors do not support reliable word- or letter-level assignment.

## Scene viewing

Six original vector images (park, desk, beach, street, kitchen, mountains) are embedded as SVG markup inside the study and require no external image server or third-party photo license. These are stylized illustrations, not a photographic scene corpus. The sequence randomizes scene order. Each scene has 800 ms of central fixation, 5000 ms free viewing and a yes/no recognition question. Change the image markup in the respective Content screen to use other images; retain the region attributes and verify bounds/rights. Actual image rectangle and two broad half-image regions are saved. Suggested analysis: gaze heatmaps in image-normalized coordinates, left/right dwell proportions, and response accuracy.

## Data and geometry

Use the ordinary lab.js CSV/JSON export. Existing `oet_record_type` payload records contain metadata, samples, messages, markers, summary and timing probes. Join gaze sample `trial` with behavioral `oet_component_id`, and group by the behavioral trial/passage/image fields. For `phase: show` markers, adapter 0.3.1 additionally exports `regions`, an array of {id,left,top,width,height} for DOM elements marked `data-oet-region`. All values are viewport CSS pixels. Existing `target` uses centre x/y and size. Region geometry reflects the show callback, not a hardware-measured screen onset. Marked regions can overlap (e.g. image and left-half); analyze at the intended level. Do not interpret raw sample labels as verified physical acquisition timestamps. Use the show/end frame references and diagnostics for time-resolved analyses; check geometry changes and exclude invalid segments. Native remote submission still needs a host-specific test.

### Adjustable quality gate

In **OET: Setup → open-box icon**, edit the numerical parameters `maxValidationPx` (mean error, default 100 CSS px), `maxPointErrorPx` (worst target, default 200 CSS px), `maxPrecisionPx` (RMS sample-to-sample precision, default 25 CSS px), `maxDataLoss` (fraction, default 0.2), and `maxAttempts` (total attempts, default 3). All criteria must pass when the quality gate is enabled. For coarse demonstrations, 150 CSS px mean and 300 CSS px maximum target error are reasonable provisional alternatives, not empirically validated acceptance criteria. The defaults remain unchanged; the selected thresholds are passed to the adapter and saved in the recording metadata.

### Disable calibration quality gate (adapter 0.3.2)

In **OET: Setup → open-box icon**, set the Boolean `calibrationQualityGate` to `false` (default `true`). Calibration and validation still run. Accuracy, precision, data loss and completeness thresholds are evaluated and recorded but do not trigger retries when disabled. A fitted calibration, at least one usable validation target, finite mean error and a stable viewport remain mandatory; failures in camera/setup still block progression. The recording metadata distinguishes gate enabled, measured threshold pass, setup acceptance and bypass (`calibrationGate.enabled`, `.passed`, `.accepted`, `.bypassed`), with the original issues in each attempt. Redeploy adapter 0.3.2 before using the switch. Use the disabled mode for development or exploratory work, not as a substitute for study-specific data quality criteria.

## Recording profiles and compact export (0.4.0)

Select **OET: Setup → open-box icon**. The new settings are:

| Parameter | Default | Values |
|---|---|---|
| recordingProfile | standard | standard, extended, diagnostic |
| compactData | true | Boolean |
| timingDiagnostics | false | Boolean; independent of profile |
| gazeDecimalPlaces | -1 | -1 = full precision, or 0–10 decimals |

Standard retains exact timestamps, camera media timestamp/frame ID, raw and filtered gaze coordinates, gaze confidence/outlier/raw deviation, eye confidence, head-pose distance, trial/event and calibration IDs/runs. Extended adds pupil estimates, head position/rotation and eye features. Diagnostic preserves all SDK sample fields and explicitly enables optional SDK per-sample pipeline diagnostics. TimingDiagnostics separately enables browser frame and long-task probes; set true explicitly in Builder for diagnostic sessions. All profiles retain behavioral data, event/AOI/target markers, render timing, viewport changes and calibration/validation metadata. No webcam frames are saved.

Schema version 2 is described by metadata.sampleSchema. The exporter hoists calibration/validation fields only if present and identical in every sample (except calibration ID/run, which remain linked per sample). Varying calibration fields remain in the sample table. The metadata contains constants, columns, omittedFields, profile, precision and encoding. Compact chunks contain {columns,rows,missing?}, where missing is an optional array of zero-based [row,column] indices distinguishing absent keys from explicit null. Noncompact chunks use arrays of objects but still hoist constants. Full-precision Diagnostic is lossless relative to recorded JSON-compatible sample data; Standard/Extended intentionally omit other fields. Rounding affects only raw/filtered gaze x/y and gazeRawDeviationPx, never timestamps or validation metrics. The SDK still buffers complete samples until finish; these changes reduce export and transfer size, not peak capture memory or data loss from interrupted sessions.

Backward-compatible readers: [R](https://github.com/martin-vasilev/OpenEyeTrack/blob/sdk-labjs-integration/integrations/labjs/read_openeyetrack.R) and [Python](https://github.com/martin-vasilev/OpenEyeTrack/blob/sdk-labjs-integration/integrations/labjs/read_openeyetrack.py). Both return sessions separately and keep unmarked behavioral rows in a separate empty-ID group. Join on oet_session_id and oet_component_id/sample trial; both raw metadata and markers remain available. The R reader requires jsonlite; the Python reader uses only the standard library. Existing analyses that parse sample payloads directly must be updated; compactData:false alone does not restore omitted fields or hoisted constants. Redeploy the branch to publish the updated adapter and SDK before running the updated studies.

### Reading navigation (adapter 0.4.1)

Each passage uses one lab.js screen with inert HTML template elements, only one of which is mounted at a time. Every page presentation, including backward revisits, receives a new oet_component_id, run/show/end markers and a behavioral row with page, page_visit, page_visit_order, navigation_in, navigation_out, page_text, line_count and duration. The show marker records DOM insertion time and displayed AOI geometry, not a measured physical display onset. Arrow repeats are ignored, Left on the first page does nothing, Right on the final page advances to the question. Navigation is confined to the active passage. The 700-ms fixation cue occurs before each passage rather than every page. Redeploy adapter 0.4.1 before importing the revised reading study. Other templates are unchanged.

### Word-level AOIs (adapter 0.4.2)

The reading template opts in via `data-oet-word-aois` on each passage reader. The adapter uses DOM Range on the mounted text nodes to measure each rendered, whitespace-delimited token without inserting visible spans or changing the text layout. Punctuation and case are retained. These are template token positions, not verified Provo norm-table word identifiers.

Every reading-page show marker now includes `reading` (passage_id, page, page_visit), `wordAoiSchema: 1` and `words`, containing id, text, passage_id, page, line, word_in_line, word_in_page, word_in_passage, left, top, width, height and geometry_valid. All coordinates are viewport CSS pixels. Multiple rendered fragments have a rects array as well as their union rectangle. If no usable rectangle exists, geometry_valid is false and bounds are null. Each revisit measures geometry again but preserves the passage token ID; join via the show marker's unique id and gaze sample trial. The existing line AOIs remain in regions. No per-sample fields are added; all profiles retain these markers. Use stable viewport and fonts; the rectangles describe the layout at the show callback, not subsequent layout shifts. Redeploy adapter 0.4.2 and import the revised reading study. Word AOIs do not yet classify fixations or compute word reading measures.

### Full-third line assignment (adapter 0.4.3)

Reading show markers now include `lineAssignmentSchema: 1` and `lineAssignmentRegions`, three full-width rectangles covering equal viewport thirds, each with `band` (1–3) and `line` (displayed line index, or null for an empty band). Actual text rectangles in `regions` and word rectangles in `words` remain unchanged. For three-line pages use [1,2,3]; for the two-line pages of item 37 use [1,null,2]. Assign on-screen y coordinates using half-open bands [0,H/3), [H/3,2H/3), [2H/3,H); then assess horizontal word positions separately. Empty bands are unassigned. This is a heuristic, not a validated fixation assignment method. No per-sample fields are added. Redeploy adapter 0.4.3 and reimport the study to record the new regions.

### Embedded monospaced reading font

The reading study uses Cascadia Mono regular (Latin WOFF2 subset, Fontsource), under SIL OFL 1.1. Consolas is not bundled because standard Windows licensing does not permit public web redistribution. Fontsource is pinned at commit `8d43b4d24a9be5cb5e958cb21cc0345df7bb542f`, blob `6a399b01917b85822fa52ef45679e00352e9a455`. The Pages workflow verifies the font and embeds it as a CSS data URI with the licence in the published study JSON. Download the study from the [deployed template catalogue](https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/) for the self-contained font; the repository source JSON instead references the same font hosted on project Pages. The root initialization explicitly awaits the loaded webfont before attaching eye tracking; font load failure blocks progression through camera setup. Font size, line positions, pagination and AOI extraction are unchanged; glyph width can differ from Courier New. Ligatures, kerning and synthetic styles are disabled. The Latin subset covers the supplied English stimuli; expanded scripts need an appropriate licensed font subset. No SDK update is necessary for this change, but the Pages deployment and browser font-loading test are required.
