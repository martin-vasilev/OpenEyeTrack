import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { resetMediaPipeDiagnostics, updateMediaPipeDiagnostics } from "./MediaPipeDiagnostics";

export interface FaceFeatures {
  landmarks: NormalizedLandmark[];
  timestamp: number;
}

export interface FaceFeatureTrackerOptions {
  mediapipeWasmBaseUrl?: string;
  faceLandmarkerModelUrl?: string;
  /** Explicit worker URL used by distributable SDK deployments. */
  workerUrl?: string;
  diagnostics?: boolean;
  delegate?: "CPU" | "GPU";
  maxHz?: number;
}

interface CachedFaceResult {
  sequenceId: number;
  acquisitionTimestampMs: number;
  faceLandmarks: NormalizedLandmark[][];
  facialTransformationMatrixes: Array<{ rows: number; columns: number; data: number[] }>;
}

type WorkerResponse =
  | { type: "initialized"; delegate?: "CPU" | "GPU"; fallbackReason?: string | null }
  | {
      type: "result";
      delegate?: "CPU" | "GPU";
      fallbackReason?: string | null;
      sequenceId: number;
      dispatchStartedMs: number;
      postedAtMs: number;
      workerReceivedMs: number;
      workerStartedMs: number;
      workerEndedMs: number;
      workerSentMs: number;
      inferenceMs: number;
      diagnostics?: boolean;
      faceLandmarks: NormalizedLandmark[][];
      facialTransformationMatrixes: CachedFaceResult["facialTransformationMatrixes"];
    }
  | { type: "error"; message: string };

export class FaceFeatureTracker {
  private worker: Worker | null = null;
  private initialized = false;
  private initializePromise: Promise<void> | null = null;
  private resolveInitialize: (() => void) | null = null;
  private rejectInitialize: ((reason?: unknown) => void) | null = null;
  private latestResult: CachedFaceResult | null = null;
  private detectionInFlight = false;
  private lastDispatchMs = -Infinity;
  private lastVideoTime = -1;
  private readonly mediaPipeIntervalMs: number;
  private lastInferenceMs: number | null = null;
  private sequenceId = 0;
  private bitmapReadyBySequence = new Map<number, number>();

  private activeDelegate: "CPU" | "GPU" | null = null;
  private fallbackReason: string | null = null;
  getDelegateDiagnostics(){ return {requested: this.options.delegate ?? "CPU", active: this.activeDelegate, fallbackReason: this.fallbackReason}; }
  private diagnostics:boolean;
  constructor(private readonly options: FaceFeatureTrackerOptions = {}) {this.diagnostics=options.diagnostics??true;const hz=options.maxHz??15;if(!Number.isFinite(hz)||hz<1||hz>60)throw Error("Invalid MediaPipe maximum frequency");this.mediaPipeIntervalMs=1000/hz;}
  setDiagnosticsEnabled(enabled:boolean):void{this.diagnostics=enabled;this.bitmapReadyBySequence.clear();resetMediaPipeDiagnostics();}

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initializePromise) return this.initializePromise;
    resetMediaPipeDiagnostics();
    // Keep the application worker in Vite's statically-recognisable form.
    // Vite production builds only bundle a worker correctly when the
    // new Worker(new URL(..., import.meta.url)) expression is visible
    // directly. The SDK can still bypass that bundled worker by supplying
    // its stable packaged worker URL explicitly.
    let workerLabel: string;
    if (this.options.workerUrl) {
      workerLabel = this.options.workerUrl;
      this.worker = new Worker(this.options.workerUrl, { type: "module" });
    } else {
      workerLabel = "Vite-bundled FaceLandmarker.worker";
      this.worker = new Worker(
        new URL("./FaceLandmarker.worker.ts", import.meta.url),
        { type: "module" }
      );
    }
    this.initializePromise = new Promise<void>((resolve, reject) => {
      this.resolveInitialize = resolve;
      this.rejectInitialize = reject;
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.type === "initialized" || message.type === "result") {
        this.activeDelegate = message.delegate ?? "CPU";
        this.fallbackReason = message.fallbackReason ?? null;
      }
      if (message.type === "initialized") {
        this.initialized = true;
        this.resolveInitialize?.();
        this.resolveInitialize = null;
        this.rejectInitialize = null;
        return;
      }
      if (message.type === "result") {
        this.latestResult = { sequenceId:message.sequenceId, acquisitionTimestampMs:message.dispatchStartedMs, faceLandmarks: message.faceLandmarks, facialTransformationMatrixes: message.facialTransformationMatrixes };
        if(this.diagnostics && message.diagnostics!==false){
        const receivedAtMs = performance.now();
        this.lastInferenceMs = message.inferenceMs;
        const bitmapReadyMs = this.bitmapReadyBySequence.get(message.sequenceId) ?? message.postedAtMs;
        this.bitmapReadyBySequence.delete(message.sequenceId);

        // Do not subtract performance.now() values from different execution
        // contexts: the page and worker can have different time origins.
        // Durations wholly within one context are safe. The worker queue is
        // measured entirely on the worker clock. Worker->main return latency
        // is the residual of the main-thread end-to-end duration after
        // subtracting the main-thread pre-post stages and worker-local stages.
        const dispatchToBitmapMs = bitmapReadyMs - message.dispatchStartedMs;
        const bitmapToPostMs = message.postedAtMs - bitmapReadyMs;
        const workerQueueMs = message.workerStartedMs - message.workerReceivedMs;
        const workerInferenceMs = message.inferenceMs;
        const workerPostInferenceMs = message.workerSentMs - message.workerEndedMs;
        const endToEndMs = receivedAtMs - message.dispatchStartedMs;
        const workerReturnMs = Math.max(
          0,
          endToEndMs - dispatchToBitmapMs - bitmapToPostMs - workerQueueMs - workerInferenceMs - workerPostInferenceMs
        );

        updateMediaPipeDiagnostics({
          dispatchToBitmapMs,
          bitmapToPostMs,
          workerQueueMs,
          workerInferenceMs,
          workerReturnMs,
          endToEndMs,
          resultAgeMs: 0,
          sequenceId: message.sequenceId
        });
        }
        this.detectionInFlight = false;
        return;
      }
      console.warn("[OpenEyeTrack MediaPipe worker]", message.message);
      this.detectionInFlight = false;
      if (!this.initialized) {
        this.rejectInitialize?.(new Error(message.message));
        this.resolveInitialize = null;
        this.rejectInitialize = null;
        this.initializePromise = null;
      }
    };
    this.worker.onerror = event => {
      this.detectionInFlight = false;
      const detail = event.message || "worker script could not be loaded or executed";
      const error = new Error(`MediaPipe worker failed (${workerLabel}): ${detail}`);
      if (!this.initialized) {
        this.rejectInitialize?.(error);
        this.resolveInitialize = null;
        this.rejectInitialize = null;
        this.initializePromise = null;
      } else console.error("[OpenEyeTrack MediaPipe worker]", error);
    };
    this.worker.postMessage({
      type: "initialize",
      mediapipeWasmBaseUrl: this.options.mediapipeWasmBaseUrl,
      delegate: this.options.delegate ?? "CPU",
      faceLandmarkerModelUrl: this.options.faceLandmarkerModelUrl
    });
    return this.initializePromise;
  }

  detect(video: HTMLVideoElement, _timestampMs: number): CachedFaceResult | null {
    if (!this.worker || !this.initialized || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return this.latestResult;
    const videoTime = video.currentTime;
    if (videoTime !== this.lastVideoTime) {
      this.lastVideoTime = videoTime;
      const now = performance.now();
      if (!this.detectionInFlight && now - this.lastDispatchMs >= this.mediaPipeIntervalMs) {
        this.detectionInFlight = true;
        this.lastDispatchMs = now;
        const sequenceId = ++this.sequenceId;
        const diagnostics=this.diagnostics;
        const dispatchStartedMs = performance.now();
        void createImageBitmap(video)
          .then(bitmap => {
            if(diagnostics && this.diagnostics) this.bitmapReadyBySequence.set(sequenceId, performance.now());
            if (!this.worker || !this.initialized) {
              bitmap.close(); this.detectionInFlight = false; return;
            }
            const postedAtMs = diagnostics ? performance.now() : 0;
            this.worker.postMessage({ type: "detect", bitmap, timestampMs: now, sequenceId, postedAtMs, dispatchStartedMs, diagnostics }, [bitmap]);
          })
          .catch(error => {
            this.detectionInFlight = false;
            console.warn("[OpenEyeTrack MediaPipe] Could not acquire worker frame", error);
          });
      }
    }
    return this.latestResult;
  }

  getLastInferenceMs(): number | null { return this.lastInferenceMs; }

  close(): void {
    this.activeDelegate = null; this.fallbackReason = null;
    this.worker?.terminate();
    this.worker = null; this.initialized = false; this.initializePromise = null;
    this.resolveInitialize = null; this.rejectInitialize = null; this.latestResult = null;
    this.detectionInFlight = false; this.lastDispatchMs = -Infinity; this.lastVideoTime = -1;
    this.lastInferenceMs = null; this.sequenceId = 0; this.bitmapReadyBySequence.clear();
    resetMediaPipeDiagnostics();
  }
}
