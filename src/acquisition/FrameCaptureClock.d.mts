export interface FrameCaptureEstimate {
  timeMs: number;
  source: "browser-capture" | "callback-read" | "worker-read" | "source-clock" | "source-clock+browser-capture";
}
export function callbackCaptureTime(metadata: VideoFrameCallbackMetadata, readMs: number): FrameCaptureEstimate;
export class FrameCaptureClock {
  reset(): void;
  estimate(sourceMs: number, readMs: number, browserCaptureMs: number | null): FrameCaptureEstimate;
}
