import type { GazePrediction } from "../calibration/LinearGazeModel";
import type { EyeTrackingSample } from "../types/Sample";

export const GAZE_FILTER_MODES = ["offline-adaptive", "low-latency", "balanced", "none"] as const;
export type GazeFilteringMode = typeof GAZE_FILTER_MODES[number];
export type GazeFilteringOption = GazeFilteringMode | boolean;
const MAX_GAP_MS = 75;
const SIGMA_MS = 35;
const RADIUS_MS = 2.5 * SIGMA_MS;
const ROBUST_SCALE_PX = 150;
const MOTION_SCALE_PX = 300;
const TAU_MS = 60;

export function resolveGazeFilteringOptions(options: { gazeFiltering?: GazeFilteringOption; elgSmoothing?: boolean }): { gazeFiltering: GazeFilteringOption; elgSmoothing: boolean } {
  // Explicit legacy flags retain their original defaults and behaviour.
  const legacy = typeof options.gazeFiltering === "boolean" || (options.gazeFiltering === undefined && options.elgSmoothing !== undefined);
  const gazeFiltering = options.gazeFiltering === undefined ? (legacy ? true : "offline-adaptive") : options.gazeFiltering;
  const elgSmoothing = options.elgSmoothing === undefined ? legacy : options.elgSmoothing;
  if (typeof gazeFiltering !== "boolean" && !GAZE_FILTER_MODES.includes(gazeFiltering)) throw Error("Invalid gazeFiltering mode: choose offline-adaptive, low-latency, balanced or none");
  if (typeof elgSmoothing !== "boolean") throw Error("elgSmoothing must be Boolean");
  return { gazeFiltering, elgSmoothing };
}

export function gazeFilteringMetadata(mode: GazeFilteringOption = "offline-adaptive") {
  return { mode: typeof mode === "boolean" ? (mode ? "legacy" : "none") : mode,
    application: mode === "offline-adaptive" ? "recording-finalization" : mode === "none" || mode === false ? "none" : "live",
    algorithmVersion: 1,
    parameters: mode === "offline-adaptive" ? { sigmaMs: SIGMA_MS, radiusMs: RADIUS_MS, robustScalePx: ROBUST_SCALE_PX, motionScalePx: MOTION_SCALE_PX, motionExponent: 4, maxGapMs: MAX_GAP_MS }
      : mode === "low-latency" || mode === "balanced" ? { tauMs: TAU_MS, motionScalePx: mode === "low-latency" ? 250 : 350, motionExponent: 4, maxGapMs: MAX_GAP_MS } : null };
}

function median(values: number[]): number {
  const v = values.sort((a, b) => a - b), m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function valid(s: EyeTrackingSample) {
  return s.blink !== true && Number.isFinite(s.timestamp) && Number.isFinite(s.gazeXRaw) && Number.isFinite(s.gazeYRaw);
}
function contiguous(a: EyeTrackingSample, b: EyeTrackingSample) {
  const dt = b.timestamp - a.timestamp;
  return dt > 0 && dt <= MAX_GAP_MS && a.trial === b.trial && a.calibrationId === b.calibrationId && a.calibrationRun === b.calibrationRun && a.validationId === b.validationId;
}

/** Centred, movement-aware robust smoothing. Only gazeX/Y change; no interpolation
 * across missing samples, blinks, long gaps, trials or calibration boundaries. */
export function offlineAdaptiveGazeFilter(samples: readonly EyeTrackingSample[]): EyeTrackingSample[] {
  const output = samples.slice();
  for (let start = 0; start < samples.length;) {
    if (!valid(samples[start])) { start++; continue; }
    let end = start + 1;
    while (end < samples.length && valid(samples[end]) && contiguous(samples[end - 1], samples[end])) end++;
    const guides: {x:number;y:number}[] = [], reliability: number[] = [];
    for (let i = start; i < end; i++) {
      const window = samples.slice(Math.max(start, i - 1), Math.min(end, i + 2));
      const x = median(window.map(s => s.gazeXRaw!)), y = median(window.map(s => s.gazeYRaw!));
      guides.push({ x, y });
      const residual = Math.hypot(samples[i].gazeXRaw! - x, samples[i].gazeYRaw! - y) / ROBUST_SCALE_PX;
      reliability.push(1 / (1 + residual * residual));
    }
    let lo = start, hi = start;
    for (let i = start; i < end; i++) {
      const t = samples[i].timestamp, g = guides[i - start];
      while (lo < i && t - samples[lo].timestamp > RADIUS_MS) lo++;
      while (hi < end && samples[hi].timestamp - t <= RADIUS_MS) hi++;
      let wx = 0, wy = 0, total = 0;
      for (let j = lo; j < hi; j++) {
        const n = guides[j - start];
        const d = Math.hypot(n.x - g.x, n.y - g.y) / MOTION_SCALE_PX;
        const dt = (samples[j].timestamp - t) / SIGMA_MS;
        const w = Math.exp(-0.5 * dt * dt) * reliability[j - start] / (1 + d ** 4);
        wx += w * samples[j].gazeXRaw!; wy += w * samples[j].gazeYRaw!; total += w;
      }
      output[i] = { ...samples[i], gazeX: wx / total, gazeY: wy / total };
    }
    start = end;
  }
  return output;
}

/** Causal time-aware filter, responding rapidly to large movements without a
 * consecutive-sample hold or a fixed number of frames. */
export class MotionAdaptiveGazeFilter {
  private previous: GazePrediction | null = null;
  private time = NaN;
  private context = "";
  reset() { this.previous = null; this.time = NaN; this.context = ""; }
  filter(raw: GazePrediction, timestamp: number, context: string, blink: boolean, mode: "low-latency" | "balanced"): GazePrediction {
    const dt = timestamp - this.time;
    if (blink || !Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !Number.isFinite(timestamp)) {
      this.reset(); return raw;
    }
    if (this.previous && context === this.context && dt === 0) return { ...raw, x: this.previous.x, y: this.previous.y };
    if (!this.previous || context !== this.context || !(dt > 0 && dt <= MAX_GAP_MS)) {
      this.previous = { ...raw };
    } else {
      const a = 1 - Math.exp(-dt / TAU_MS);
      const d = Math.hypot(raw.x - this.previous.x, raw.y - this.previous.y) / (mode === "low-latency" ? 250 : 350);
      const gain = a + (1 - a) * (1 - 1 / (1 + d ** 4));
      this.previous = { ...raw, x: this.previous.x + gain * (raw.x - this.previous.x), y: this.previous.y + gain * (raw.y - this.previous.y) };
    }
    this.time = timestamp; this.context = context;
    return this.previous;
  }
}
