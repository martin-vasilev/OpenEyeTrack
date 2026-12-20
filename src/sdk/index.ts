import { OpenEyeTrack } from "../core/OpenEyeTrack";
import {
  OPEN_EYE_TRACK_API_VERSION,
  type OpenEyeTrackAPI
} from "../core/PublicAPI";

export { OPEN_EYE_TRACK_API_VERSION } from "../core/PublicAPI";

export type {
  CameraConfig,
  EyeTrackingSample,
  OpenEyeTrackAPI,
  OpenEyeTrackApiVersion,
  OpenEyeTrackFrameDiagnostics,
  OpenEyeTrackGazeListener,
  OpenEyeTrackGazePoint,
  OpenEyeTrackValidationMetrics
} from "../core/PublicAPI";

/**
 * Create an experiment-facing OpenEyeTrack instance.
 * The returned object is typed as OpenEyeTrackAPI so integrations depend only
 * on the stable public contract.
 */
export function createOpenEyeTrack(video: HTMLVideoElement): OpenEyeTrackAPI {
  return new OpenEyeTrack(video);
}

export function isCompatibleOpenEyeTrackApi(version: string): boolean {
  return version === OPEN_EYE_TRACK_API_VERSION;
}

export {
  OpenEyeTrackRuntime,
  defaultCalibrationConfig,
  defaultElgRecordingOptions
} from "./OpenEyeTrackRuntime";

export type {
  OpenEyeTrackMessage,
  OpenEyeTrackRuntimeFrame,
  OpenEyeTrackRuntimeOptions,
  OpenEyeTrackSetupOptions,
  OpenEyeTrackSetupResult
} from "./OpenEyeTrackRuntime";

export { resolveOpenEyeTrackAssets } from "../core/AssetPaths";
export type {
  OpenEyeTrackAssetConfig,
  ResolvedOpenEyeTrackAssets
} from "../core/AssetPaths";

export {
  DefaultSetupUI,
  OpenEyeTrackSetupCancelledError
} from "./DefaultSetupUI";

export {
  cloneLandmarks,
  drawPoseAlignmentGuide,
  evaluateNeutralHeadPosition,
  evaluatePoseAlignment,
  faceBounds
} from "./HeadPositioning";
export type {
  FaceBounds,
  HeadPositionStatus,
  PoseAlignmentStatus
} from "./HeadPositioning";

export { summarizeRecordingBenchmark } from "./Benchmark";
export type { OpenEyeTrackRecordingBenchmark } from "./Benchmark";

export { calibrationPreparationMarkup } from "./CalibrationPreparation";

export { targetProgressFill, validationTargetOrder } from "../calibration/CalibrationController";
export type { TargetProgressMode } from "../calibration/CalibrationController";
export { formatDotDuration } from "./DefaultSetupUI";

export { EarBlinkDetector, computeEyeAspectRatios, BLINK_SETTINGS } from "../qc/EarBlinkDetector";
export type { BlinkEvent, BlinkObservation, BlinkState } from "../qc/EarBlinkDetector";

export { RECORDING_SCHEMA_VERSION, STANDARD_RECORDING_FIELDS, RESEARCH_RECORDING_FIELDS } from "../core/RecordingMode";
export type { OpenEyeTrackMode, OpenEyeTrackRecordingProfile, OpenEyeTrackRecordingOptions } from "../core/RecordingMode";

export { BoundedFrameQueue } from "../features/BufferedFrames";
export type { BufferedFrameStats } from "../features/BufferedFrames";

/** Exact source revision of the SDK bundle, independent of package version. */
declare const __OET_BUILD_ID__: string;
export const OPEN_EYE_TRACK_BUILD_ID = __OET_BUILD_ID__;

export { GAZE_FILTER_MODES, offlineAdaptiveGazeFilter } from "../gaze/GazeFiltering";
export type { GazeFilteringMode, GazeFilteringOption } from "../gaze/GazeFiltering";

export { LIGHTING_QUALITY_VERSION, LIGHTING_SETTINGS } from "../qc/LightingQuality";
export type { LightingCheck, LightingCheckAttempt, LightingQualityData, LightingReading, LightingRecording, LightingRecordingSummary, LightingSummary, LightingWindow } from "../qc/LightingQuality";
