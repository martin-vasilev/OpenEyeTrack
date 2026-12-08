/** Lightweight, diagnostic-only eye closure detection on fresh MediaPipe results. */
export type BlinkState = "unknown" | "open" | "partial" | "closed";
export interface BlinkObservation {
  eyeAspectRatioLeft: number | null;
  eyeAspectRatioRight: number | null;
  blink: boolean | null;
  blinkState: BlinkState;
  blinkId: number | null;
  blinkObservationId: number | null;
  blinkObservationTimestampMs: number | null;
}
export interface BlinkEvent {
  id: number;
  onsetMs: number;
  offsetMs: number | null;
  durationMs: number | null;
  closedObservations: number;
  type: "blink_candidate" | "brief_closure" | "prolonged_closure" | "incomplete_closure";
  reason: string;
  onsetTrial: string | null;
  offsetTrial: string | null;
  onsetCensored: boolean;
  lastClosedMs: number;
}
export const BLINK_SETTINGS = Object.freeze({
  baselineObservations: 60, baselineQuantile: 0.75, closeFraction: 0.55,
  reopenFraction: 0.75, maxObservationGapMs: 250, minBlinkMs: 60, maxBlinkMs: 500,
  minClosedObservations: 2
});
type Landmark = {x: number; y: number};
type ActiveClosure = {id: number; onsetMs: number; closedObservations: number; onsetTrial: string | null; onsetCensored: boolean; lastClosedMs: number};
// MediaPipe: corners plus two opposing upper/lower eyelid pairs per eye.
// Convert normalized coordinates to camera pixels before taking distances.
export function computeEyeAspectRatios(face: readonly Landmark[], width: number, height: number): [number | null, number | null] {
  if (!(width > 0 && height > 0) || face.length < 468) return [null, null];
  const distance = (a: number, b: number): number => {
    const p = face[a], q = face[b];
    if (!p || !q) return NaN;
    const x = (p.x-q.x)*width, y = (p.y-q.y)*height;
    return Math.sqrt(x*x+y*y);
  };
  const ear = (a: number, b: number, c: number, d: number, e: number, f: number): number | null => {
    const w = distance(a,b);
    const r = (distance(c,d)+distance(e,f))/(2*w);
    return w >= 2 && Number.isFinite(r) && r >= 0 && r <= 1 ? r : null;
  };
  return [ear(362,263,385,380,387,373), ear(33,133,160,144,158,153)];
}
const empty = (): BlinkObservation => ({
  eyeAspectRatioLeft:null, eyeAspectRatioRight:null, blink:null, blinkState:"unknown",
  blinkId:null, blinkObservationId:null, blinkObservationTimestampMs:null
});
export class EarBlinkDetector {
  private leftBaseline: number | null = null;
  private rightBaseline: number | null = null;
  private leftWarmup: number[] = [];
  private rightWarmup: number[] = [];
  private latest = empty();
  private active: ActiveClosure | null = null;
  private events: BlinkEvent[] = [];
  private counter = 0;
  private recording = false;
  private observedOpen = false;

  reset(): void {
    this.leftBaseline = this.rightBaseline = null;
    this.leftWarmup = []; this.rightWarmup = [];
    this.latest = empty(); this.active = null; this.events = [];
    this.counter = 0; this.recording = false; this.observedOpen = false;
  }
  startRecording(): void {
    // Preserve the pre-recording open-eye baseline, not any previous events.
    this.latest = empty(); this.active = null; this.events = [];
    this.counter = 0; this.recording = true; this.observedOpen = false;
  }
  stopRecording(): void {
    this.interrupt("recording_end");
    this.recording = false;
  }
  getEvents(): BlinkEvent[] { return this.events.map(e=>({...e})); }
  getSettings() {
    return {...BLINK_SETTINGS, baselineLeft:this.leftBaseline, baselineRight:this.rightBaseline,
      baselineReady:this.leftBaseline!==null && this.rightBaseline!==null,
      closeThresholdLeft:this.leftBaseline===null?null:this.leftBaseline*BLINK_SETTINGS.closeFraction,
      closeThresholdRight:this.rightBaseline===null?null:this.rightBaseline*BLINK_SETTINGS.closeFraction,
      reopenThresholdLeft:this.leftBaseline===null?null:this.leftBaseline*BLINK_SETTINGS.reopenFraction,
      reopenThresholdRight:this.rightBaseline===null?null:this.rightBaseline*BLINK_SETTINGS.reopenFraction};
  }
  getObservation(): BlinkObservation { return this.latest; }
  private interrupt(reason: string): void {
    if (this.active) this.finish(null,null,reason);
    this.observedOpen = false;
    this.latest = {...this.latest,blink:null,blinkState:"unknown",blinkId:null,eyeAspectRatioLeft:null,eyeAspectRatioRight:null};
  }
  expire(nowMs: number): void {
    const t = this.latest.blinkObservationTimestampMs;
    if (t!==null && nowMs-t>BLINK_SETTINGS.maxObservationGapMs && (this.active || this.latest.blinkState!=="unknown" || this.latest.eyeAspectRatioLeft!==null)) this.interrupt("stale_landmarks");
  }
  observe(id: number, timeMs: number, left: number | null, right: number | null, trial: string | null): BlinkObservation {
    if (this.latest.blinkObservationId!==null && id<=this.latest.blinkObservationId) return this.latest;
    const priorTime = this.latest.blinkObservationTimestampMs;
    if (priorTime!==null && timeMs-priorTime>BLINK_SETTINGS.maxObservationGapMs) this.interrupt("landmark_gap");
    this.latest = {eyeAspectRatioLeft:left,eyeAspectRatioRight:right,blink:null,blinkState:"unknown",blinkId:null,blinkObservationId:id,blinkObservationTimestampMs:timeMs};
    if (left===null || right===null || !Number.isFinite(left) || !Number.isFinite(right)) {
      this.interrupt("missing_or_multiple_faces"); return this.latest;
    }
    if (this.leftBaseline===null || this.rightBaseline===null) {
      this.leftWarmup.push(left); this.rightWarmup.push(right);
      if (this.leftWarmup.length>=BLINK_SETTINGS.baselineObservations) {
        const k = Math.floor((this.leftWarmup.length-1)*BLINK_SETTINGS.baselineQuantile);
        const l = this.leftWarmup.sort((a,b)=>a-b)[k], r = this.rightWarmup.sort((a,b)=>a-b)[k];
        if (l>=0.08 && r>=0.08) {this.leftBaseline=l; this.rightBaseline=r;}
        this.leftWarmup=[]; this.rightWarmup=[];
      }
    }
    if (this.leftBaseline===null || this.rightBaseline===null) return this.latest;
    const l = left/this.leftBaseline, r = right/this.rightBaseline;
    const closed = l<=BLINK_SETTINGS.closeFraction && r<=BLINK_SETTINGS.closeFraction;
    const reopened = l>=BLINK_SETTINGS.reopenFraction && r>=BLINK_SETTINGS.reopenFraction;
    if (this.active) {
      if (reopened) { this.finish(timeMs,trial,"reopened"); }
      else {
        // Count only truly bilateral low-EAR observations, not repeated values.
        if (closed) {this.active.closedObservations++; this.active.lastClosedMs=timeMs;}
        this.latest = {...this.latest,blink:true,blinkState:"closed",blinkId:this.active.id};
        return this.latest;
      }
    }
    if (closed) {
      if (this.recording) this.active={id:++this.counter,onsetMs:timeMs,closedObservations:1,onsetTrial:trial,onsetCensored:!this.observedOpen,lastClosedMs:timeMs};
      this.latest={...this.latest,blink:true,blinkState:"closed",blinkId:this.active?.id??null};
    } else {
      this.latest={...this.latest,blink:false,blinkState:reopened?"open":"partial"};
      if (reopened) this.observedOpen=true;
    }
    return this.latest;
  }
  private finish(offsetMs: number | null, trial: string | null, reason: string): void {
    const a=this.active;
    if (!a) return;
    const durationMs=offsetMs===null||a.onsetCensored?null:offsetMs-a.onsetMs;
    const type: BlinkEvent["type"] = durationMs===null ? "incomplete_closure" :
      durationMs>BLINK_SETTINGS.maxBlinkMs ? "prolonged_closure" :
      durationMs>=BLINK_SETTINGS.minBlinkMs && a.closedObservations>=BLINK_SETTINGS.minClosedObservations ? "blink_candidate" : "brief_closure";
    this.events.push({...a,offsetMs,durationMs,type,reason,offsetTrial:trial});
    this.active=null;
  }
}
