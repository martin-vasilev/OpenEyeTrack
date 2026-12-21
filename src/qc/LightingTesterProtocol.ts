import type { LightingReading } from "./LightingQuality";

export const TESTER_INTERVAL_MS = 100;
export const MEDIAN_WINDOW_MS = 2000;
export const ADVICE_PERSISTENCE_MS = 2000;
export const CANDIDATE_WEIGHTS = {exposure:.35,uniformity:.20,contrastQuality:.25,clippingQuality:.20} as const;
export const POSE_THRESHOLDS = {angleDegrees:7,positionFraction:.05} as const;
export type ProtocolId = "lighting" | "movement";
export interface TestPhase { id:string; label:string; durationMs:number; instruction:string }
export const PROTOCOLS:Record<ProtocolId,readonly TestPhase[]> = {
  lighting:[
    {id:"baseline",label:"Normal lighting",durationMs:10000,instruction:"Keep your usual lighting, face the camera and hold still."},
    {id:"dim",label:"Reduced lighting",durationMs:10000,instruction:"Dim or turn off a lamp. Keep your camera and head still."},
    {id:"front",label:"Strong frontal lighting",durationMs:10000,instruction:"Increase soft lighting in front of you. Avoid direct glare."},
    {id:"side",label:"Side lighting",durationMs:10000,instruction:"Use light primarily from one side of your face."},
    {id:"back",label:"Backlighting",durationMs:10000,instruction:"Place the main light behind you or switch on a light behind you; keep the camera fixed."},
    {id:"recovery",label:"Normal lighting again",durationMs:10000,instruction:"Restore the original lighting. Keep your camera and head still."},
  ],
  movement:[
    {id:"baseline",label:"Baseline",durationMs:10000,instruction:"Keep the camera and face still. Leave lighting unchanged."},
    {id:"movement",label:"Movement",durationMs:10000,instruction:"Move the camera slowly in small increments. Keep your face visible."},
    {id:"recovery",label:"Recovery",durationMs:10000,instruction:"Return to the starting position and hold still."},
  ]
};
export function durationMs(protocol:ProtocolId){return PROTOCOLS[protocol].reduce((sum,p)=>sum+p.durationMs,0);}
export function phaseIndex(protocol:ProtocolId,elapsedMs:number){
  let end=0;const phases=PROTOCOLS[protocol];
  for(let i=0;i<phases.length;i++){end+=phases[i].durationMs;if(elapsedMs<end)return i;}
  return phases.length-1;
}
export function comparisonScores(r:LightingReading){
  const eyeQuality=(CANDIDATE_WEIGHTS.exposure*r.exposure+CANDIDATE_WEIGHTS.contrastQuality*r.contrastQuality+CANDIDATE_WEIGHTS.clippingQuality*r.clippingQuality)/.80;
  return {lqiCandidate:.80*eyeQuality+CANDIDATE_WEIGHTS.uniformity*r.uniformity,eyeImageQuality:eyeQuality};
}
export function median(values:number[]):number|null {
  if(!values.length)return null;
  const s=[...values].sort((a,b)=>a-b);
  return (s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2;
}
export type ScoreSample={time:number;reading:LightingReading|null};
export class ScoreWindow {
  private samples:ScoreSample[]=[];
  reset(){this.samples=[];}
  observe(time:number,reading:LightingReading|null){
    this.samples.push({time,reading});
    this.samples=this.samples.filter(s=>time-s.time<MEDIAN_WINDOW_MS);
    const valid=this.samples.flatMap(s=>s.reading?[s.reading]:[]);
    // Never display an apparently good historical score when the current frame is unavailable.
    const usable=reading!==null&&valid.length>=this.samples.length/2;
    return {valid,attempted:this.samples.length,lqiMedian2s:usable?median(valid.map(r=>r.lqi)):null,
      lqiCandidateMedian2s:usable?median(valid.map(r=>comparisonScores(r).lqiCandidate)):null,
      eyeImageQualityMedian2s:usable?median(valid.map(r=>comparisonScores(r).eyeImageQuality)):null};
  }
}
/** Change an advisory only after the replacement has persisted for the entire interval. */
export class PersistentAdvice {
  private shown:string[]=[];
  private pendingKey:string|null=null;
  private pendingSince=0;
  reset(){this.shown=[];this.pendingKey=null;this.pendingSince=0;}
  update(now:number,next:string[]):string[]{
    const key=JSON.stringify(next);
    if(key===JSON.stringify(this.shown)){this.pendingKey=null;return this.shown;}
    if(key!==this.pendingKey){this.pendingKey=key;this.pendingSince=now;}
    if(now-this.pendingSince>=ADVICE_PERSISTENCE_MS){this.shown=[...next];this.pendingKey=null;}
    return this.shown;
  }
}
export const POSE_KEYS=["headX","headY","headYaw","headPitch","headRoll"] as const;
export type Pose = Record<typeof POSE_KEYS[number],number|null>;
export function referencePose(rows:Pose[]):Pose|null {
  if(rows.length<10)return null;
  const pose=Object.fromEntries(POSE_KEYS.map(k=>[k,median(rows.flatMap(r=>r[k]===null?[]:[r[k]!]))])) as Pose;
  return POSE_KEYS.every(k=>pose[k]!==null)?pose:null;
}
export function poseChange(reference:Pose|null,current:Pose){
  if(!reference||POSE_KEYS.some(k=>current[k]===null||reference[k]===null))return null;
  const delta=(key:typeof POSE_KEYS[number])=>Math.abs(current[key]!-reference[key]!);
  const yaw=delta("headYaw"),pitch=delta("headPitch"),roll=delta("headRoll");
  const dx=delta("headX"),dy=delta("headY");
  return {yaw,pitch,roll,dx,dy,changed:Math.max(yaw,pitch,roll)>=POSE_THRESHOLDS.angleDegrees||Math.max(dx,dy)>=POSE_THRESHOLDS.positionFraction};
}
