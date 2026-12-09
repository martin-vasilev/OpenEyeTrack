export type OpenEyeTrackMode = "normal" | "dev";
export type OpenEyeTrackRecordingProfile = "standard" | "research" | "extended";
export interface OpenEyeTrackRecordingOptions { mode?: OpenEyeTrackMode; recordingProfile?: OpenEyeTrackRecordingProfile; }
export const RECORDING_SCHEMA_VERSION = 2;
export const STANDARD_RECORDING_FIELDS = ["timestamp","mediaTimestampMs","frameId","trial","event","gazeX","gazeY","gazeXRaw","gazeYRaw","gazeConfidence","gazeOutlier","gazeRawDeviationPx","headX","headY","headZ","headYaw","headPitch","headRoll","headPoseDistanceFromCalibration","eyeConfidence","elgLeftConfidence","elgRightConfidence","elgBinocularReliability","elgSequenceId","elgAcquisitionTimestampMs","elgProcessedTimestampMs","calibrationRun","calibrationId","validationId","pupilLeft","pupilRight"] as const;
export const RESEARCH_RECORDING_FIELDS = ["elgLeftRelX","elgLeftRelY","elgRightRelX","elgRightRelY","elgLeftRelXRaw","elgLeftRelYRaw","elgRightRelXRaw","elgRightRelYRaw"] as const;
