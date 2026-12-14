import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

let landmarker: FaceLandmarker | null = null;
let activeDelegate: "CPU" | "GPU" = "CPU";
let createLandmarker: ((delegate: "CPU" | "GPU") => Promise<FaceLandmarker>) | null = null;
let fallbackReason: string | null = null;

type WorkerRequest =
  | {
      type: "initialize";
      mediapipeWasmBaseUrl?: string;
      faceLandmarkerModelUrl?: string;
      delegate?: "CPU" | "GPU";
    }
  | { type: "detect"; bitmap: ImageBitmap; timestampMs: number; sequenceId: number; postedAtMs: number; dispatchStartedMs: number; diagnostics?:boolean };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "initialize") {
      // Resolve from the deployed worker URL rather than import.meta.env.
      // In the dev preview the worker is under /OpenEyeTrack/dev/assets/, so
      // ../mediapipe/wasm resolves to /OpenEyeTrack/dev/mediapipe/wasm.
      // The same relative rule also works for the root/main deployment.
      const wasmPath = (
        message.mediapipeWasmBaseUrl ??
        new URL("../mediapipe/wasm/", self.location.href).href
      ).replace(/\/$/, "");
      const vision = await FilesetResolver.forVisionTasks(wasmPath, true);
      createLandmarker = (delegate) => FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            message.faceLandmarkerModelUrl ??
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
          delegate
        },
        ...(delegate === "GPU" ? { canvas: new OffscreenCanvas(1, 1) } : {}),
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
      activeDelegate = message.delegate === "GPU" ? "GPU" : "CPU";
      fallbackReason = null;
      try { landmarker = await createLandmarker(activeDelegate); }
      catch (error) {
        if (activeDelegate !== "GPU") throw error;
        fallbackReason = String(error);
        activeDelegate = "CPU";
        landmarker = await createLandmarker("CPU");
      }
      self.postMessage({ type: "initialized", delegate: activeDelegate, fallbackReason });
      return;
    }

    if (!landmarker) throw new Error("Face landmarker worker is not initialized.");

    const diagnostics=message.diagnostics!==false;
    const workerReceivedMs = diagnostics ? performance.now() : 0;
    const started = diagnostics ? performance.now() : 0;
    let result;
    try { result = landmarker.detectForVideo(message.bitmap, message.timestampMs); }
    catch (error) {
      if (activeDelegate !== "GPU" || !createLandmarker) throw error;
      fallbackReason = String(error);
      try { landmarker.close(); } catch { /* context may be lost */ }
      landmarker = null;
      activeDelegate = "CPU";
      landmarker = await createLandmarker("CPU");
      result = landmarker.detectForVideo(message.bitmap, message.timestampMs);
    }
    const inferenceEndedMs = diagnostics ? performance.now() : 0;
    const inferenceMs = inferenceEndedMs - started;
    message.bitmap.close();
    const workerSentMs = diagnostics ? performance.now() : 0;

    self.postMessage({
      type: "result",
      delegate: activeDelegate,
      fallbackReason,
      sequenceId: message.sequenceId,
      diagnostics,
      dispatchStartedMs: message.dispatchStartedMs,
      ...(diagnostics ? {
      postedAtMs: message.postedAtMs,
      workerReceivedMs,
      workerStartedMs: started,
      workerEndedMs: inferenceEndedMs,
      workerSentMs,
      inferenceMs} : {}),
      faceLandmarks: result.faceLandmarks,
      facialTransformationMatrixes: result.facialTransformationMatrixes?.map(matrix => ({
        rows: matrix.rows,
        columns: matrix.columns,
        data: Array.from(matrix.data)
      })) ?? []
    });
  } catch (error) {
    if (message.type === "detect") message.bitmap.close();
    self.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
