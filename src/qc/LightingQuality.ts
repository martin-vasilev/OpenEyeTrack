/** Experimental, camera-relative image-quality proxies. Never retain pixels or histograms. */
export const LIGHTING_QUALITY_VERSION = 1;
export const LIGHTING_SETTINGS = {setupIntervalMs:250, setupSlots:12, monitoringIntervalMs:1000, windowMs:10000, maxLandmarkAgeMs:400, minimumSetupCoverage:.5} as const;
export interface LightingReading {
  lqi: number; exposure: number; uniformity: number; contrastQuality: number; clippingQuality: number;
  eyeMedian: number; eyeContrast: number; asymmetry: number; darkClipping: number; brightClipping: number;
}
export interface LightingSummary {
  expected: number; attempted: number; valid: number; coverage: number;
  meanLqi: number|null; medianLqi: number|null; p10Lqi: number|null; poorFraction: number|null;
  meanExposure: number|null; meanUniformity: number|null; meanContrastQuality: number|null; meanClippingQuality: number|null;
  eyeMedian: number|null; eyeContrast: number|null; meanAsymmetry: number|null; darkClipping: number|null; brightClipping: number|null;
  baselineDeviation: number|null;
}
export type LightingCheck = LightingSummary & {startedUnixMs:number; endedUnixMs:number};
export type LightingCheckAttempt = LightingCheck & {decision:"continue"|"retry"|"cancel"};
export type LightingWindow = LightingSummary & {startUnixMs:number; endUnixMs:number};
export interface LightingRecordingSummary {expected:number; attempted:number; valid:number; coverage:number; meanLqi:number|null; poorFraction:number|null}
export interface LightingRecording {startedUnixMs:number; endedUnixMs:number|null; windows:LightingWindow[]; baselineEyeMedian:number|null; summary:LightingRecordingSummary}
export function summarizeLightingRecording(windows:LightingWindow[]):LightingRecordingSummary {
  const total=(key:"expected"|"attempted"|"valid")=>windows.reduce((sum,w)=>sum+w[key],0);
  const expected=total("expected"),attempted=total("attempted"),valid=total("valid");
  const weighted=(key:"meanLqi"|"poorFraction")=>valid?windows.reduce((sum,w)=>sum+(w[key]??0)*w.valid,0)/valid:null;
  return {expected,attempted,valid,coverage:expected?Math.min(1,valid/expected):0,meanLqi:weighted("meanLqi"),poorFraction:weighted("poorFraction")};
}
export interface LightingQualityData {version:number; monitoringEnabled:boolean; intervalMs:number; windowMs:number; checks:LightingCheckAttempt[]; recordings:LightingRecording[]}

const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const goodIncreasing=(x:number,bad:number,good:number)=>100*clamp((x-bad)/(good-bad));
const goodDecreasing=(x:number,good:number,bad:number)=>100*(1-clamp((x-good)/(bad-good)));
const mean=(x:number[])=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
function quantile(x:number[],p:number):number|null {
  if(!x.length)return null;
  const sorted=[...x].sort((a,b)=>a-b),i=(sorted.length-1)*p,k=Math.floor(i);
  return sorted[k]+(sorted[Math.ceil(i)]-sorted[k])*(i-k);
}
export interface PatchStats {p10:number; median:number; p90:number; dark:number; bright:number}
export type LightingPatchStats = readonly [PatchStats, PatchStats, PatchStats, PatchStats];
/** The input exists only during this call; output contains five numeric statistics. */
export function patchStats(hist:Uint32Array):PatchStats|null {
  const count=hist.reduce((a,b)=>a+b,0);
  if(!count)return null;
  const q=(p:number)=>{const rank=Math.max(1,Math.ceil(count*p));let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=rank)return i;}return 255;};
  let dark=0,bright=0;
  for(let i=0;i<6;i++)dark+=hist[i];
  for(let i=250;i<256;i++)bright+=hist[i];
  return {p10:q(.1),median:q(.5),p90:q(.9),dark:dark/count,bright:bright/count};
}
/** Provisional calibration-independent score, not a probability of gaze accuracy. */
export function scoreLighting(left:PatchStats,right:PatchStats,leftCheek:PatchStats,rightCheek:PatchStats):LightingReading {
  const eyeMedian=(left.median+right.median)/2;
  const eyeContrast=Math.min(left.p90-left.p10,right.p90-right.p10);
  const asymmetry=Math.abs(leftCheek.median-rightCheek.median)/Math.max(1,leftCheek.median+rightCheek.median);
  const darkClipping=Math.max(left.dark,right.dark),brightClipping=Math.max(left.bright,right.bright);
  // Only penalise extreme exposure/detail loss, not deviation from a universal skin brightness.
  const exposure=Math.min(goodIncreasing(Math.min(left.p90,right.p90),30,75),goodDecreasing(Math.max(left.p10,right.p10),175,225));
  const uniformity=goodDecreasing(asymmetry,.08,.35);
  const contrastQuality=goodIncreasing(eyeContrast,12,60);
  const clippingQuality=Math.min(goodDecreasing(darkClipping,.02,.25),goodDecreasing(brightClipping,.01,.15));
  return {lqi:.25*exposure+.40*uniformity+.15*contrastQuality+.20*clippingQuality,exposure,uniformity,contrastQuality,clippingQuality,eyeMedian,eyeContrast,asymmetry,darkClipping,brightClipping};
}
export function summarizeLighting(readings:LightingReading[],expected:number,attempted:number,baseline:number|null=null):LightingSummary {
  const column=(key:keyof LightingReading)=>readings.map(r=>r[key]);
  const avg=(key:keyof LightingReading)=>mean(column(key));
  const med=quantile(column("eyeMedian"),.5);
  return {
    expected,attempted,valid:readings.length,coverage:expected?Math.min(1,readings.length/expected):0,
    meanLqi:avg("lqi"),medianLqi:quantile(column("lqi"),.5),p10Lqi:quantile(column("lqi"),.1),
    poorFraction:mean(readings.map(r=>r.lqi<60?1:0)),
    meanExposure:avg("exposure"),meanUniformity:avg("uniformity"),meanContrastQuality:avg("contrastQuality"),meanClippingQuality:avg("clippingQuality"),
    eyeMedian:med,eyeContrast:avg("eyeContrast"),meanAsymmetry:avg("asymmetry"),
    darkClipping:avg("darkClipping"),brightClipping:avg("brightClipping"),
    baselineDeviation:baseline===null||med===null?null:Math.abs(med-baseline)/255
  };
}

/** Fixed-width recording windows. Elapsed slots without a valid face remain unavailable, not poor lighting. */
export class LightingWindows {
  readonly recording:LightingRecording;
  private index=0;
  private observations:LightingReading[]=[];
  private attempted=0;
  private lastSlot=-1;
  constructor(startedUnixMs:number,baselineEyeMedian:number|null){
    this.recording={startedUnixMs,endedUnixMs:null,windows:[],baselineEyeMedian,summary:summarizeLightingRecording([])};
  }
  observe(unixMs:number,reading:LightingReading|null):void {
    if(this.recording.endedUnixMs!==null||unixMs<this.recording.startedUnixMs)return;
    const elapsed=unixMs-this.recording.startedUnixMs;
    const slot=Math.floor(elapsed/LIGHTING_SETTINGS.monitoringIntervalMs);
    if(slot<=this.lastSlot)return;
    this.lastSlot=slot;
    const index=Math.floor(elapsed/LIGHTING_SETTINGS.windowMs);
    while(this.index<index)this.flush(this.recording.startedUnixMs+(this.index+1)*LIGHTING_SETTINGS.windowMs);
    this.attempted++;
    if(reading)this.observations.push(reading);
  }
  finish(unixMs:number):void {
    if(this.recording.endedUnixMs!==null)return;
    const end=Math.max(this.recording.startedUnixMs,unixMs);
    while(this.recording.startedUnixMs+(this.index+1)*LIGHTING_SETTINGS.windowMs<=end)this.flush(this.recording.startedUnixMs+(this.index+1)*LIGHTING_SETTINGS.windowMs);
    if(end>this.recording.startedUnixMs+this.index*LIGHTING_SETTINGS.windowMs)this.flush(end);
    this.recording.endedUnixMs=end;
    this.recording.summary=summarizeLightingRecording(this.recording.windows);
  }
  private flush(endUnixMs:number):void {
    const startUnixMs=this.recording.startedUnixMs+this.index*LIGHTING_SETTINGS.windowMs;
    const expected=Math.ceil((endUnixMs-startUnixMs)/LIGHTING_SETTINGS.monitoringIntervalMs);
    this.recording.windows.push({startUnixMs,endUnixMs,...summarizeLighting(this.observations,expected,this.attempted,this.recording.baselineEyeMedian)});
    this.observations=[];this.attempted=0;this.index++;
  }
}

type Landmark={x:number;y:number};
type Region={x:number;y:number;w:number;h:number};
const PATCH_W=32,PATCH_H=20;
/**
 * One tiny atlas (four 32 x 20 patches) and one readback per observation.
 * Same proxy before ELG loads and in all acquisition/worker modes.
 * Pixel data is scoped to the call and the scratch canvas is cleared.
 */
export class LightingSampler {
  private canvas:HTMLCanvasElement|null=null;
  private ctx:CanvasRenderingContext2D|null=null;
  private lastVideoTime=-1;
  reset(){this.lastVideoTime=-1;}
  sample(video:HTMLVideoElement,face:Landmark[],yaw:number|null,pitch:number|null,roll:number|null,onPatchStats?:(stats:LightingPatchStats)=>void):LightingReading|null {
    const w=video.videoWidth,h=video.videoHeight;
    if(video.readyState<2||!w||!h||!Number.isFinite(video.currentTime)||video.currentTime===this.lastVideoTime)return null;
    this.lastVideoTime=video.currentTime;
    if(Math.abs(yaw??0)>30||Math.abs(pitch??0)>25||Math.abs(roll??0)>25)return null;
    const point=(i:number)=>face[i]&&Number.isFinite(face[i].x)&&Number.isFinite(face[i].y)?{x:face[i].x*w,y:face[i].y*h}:null;
    const regions:Region[]=[];
    const cheeks:Region[]=[];
    for(const [a,b,c] of [[362,263,280],[133,33,50]]){
      const p=point(a),q=point(b),cheek=point(c);
      if(!p||!q||!cheek)return null;
      const d=Math.hypot(p.x-q.x,p.y-q.y);
      if(d<12)return null;
      const x=(p.x+q.x)/2,y=(p.y+q.y)/2;
      regions.push({x:x-.8*d,y:y-.45*d,w:1.6*d,h:.9*d});
      cheeks.push({x:cheek.x-.30*d,y:cheek.y-.25*d,w:.60*d,h:.50*d});
    }
    regions.push(...cheeks);
    if(regions.some(r=>r.x<0||r.y<0||r.x+r.w>w||r.y+r.h>h))return null;
    if(!this.canvas){
      this.canvas=document.createElement("canvas");this.canvas.width=2*PATCH_W;this.canvas.height=2*PATCH_H;
      this.ctx=this.canvas.getContext("2d",{willReadFrequently:true});
    }
    const ctx=this.ctx;if(!ctx)return null;
    try {
      for(let i=0;i<regions.length;i++){
        const r=regions[i];ctx.drawImage(video,r.x,r.y,r.w,r.h,(i%2)*PATCH_W,Math.floor(i/2)*PATCH_H,PATCH_W,PATCH_H);
      }
      const pixels=ctx.getImageData(0,0,2*PATCH_W,2*PATCH_H).data;
      const stats:PatchStats[]=[];
      const hist=new Uint32Array(256);
      for(let k=0;k<4;k++){
        hist.fill(0);
        for(let y=0;y<PATCH_H;y++)for(let x=0;x<PATCH_W;x++){
          const i=((Math.floor(k/2)*PATCH_H+y)*2*PATCH_W+(k%2)*PATCH_W+x)*4;
          if(pixels[i+3]!==255)return null;
          const g=Math.round(.299*pixels[i]+.587*pixels[i+1]+.114*pixels[i+2]);
          hist[g]++;
        }
        const s=patchStats(hist);if(!s)return null;stats.push(s);
      }
      const reading=scoreLighting(stats[0],stats[1],stats[2],stats[3]);
      onPatchStats?.([stats[0],stats[1],stats[2],stats[3]]);
      return reading;
    }catch{return null;}
    finally {ctx.clearRect(0,0,2*PATCH_W,2*PATCH_H);}
  }
}
