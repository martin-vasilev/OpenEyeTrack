import * as ort from 'onnxruntime-web';
import {decodeIris} from '../features/ElgEyeTracker';
import {resolveOpenEyeTrackAssets} from '../core/AssetPaths';
import {METHODS,W,H,geometry,makeMethod,compare,summary} from './benchmark-core.mjs';
import {eyeDifference,compareHeatmaps} from './prediction-metrics.mjs';
const ids=['dual','paired','copyto-affine','copyto-roi-affine','copyto-native-affine','copyto-native-roi-affine'];
export async function runPredictionSuite({frame,corners,makeCanvas,iterations=5,shouldStop=()=>false,progress=()=>{}}){
 const assets=resolveOpenEyeTrackAssets(),geoms=geometry(corners,frame.displayWidth,frame.displayHeight);
 ort.env.wasm.wasmPaths=assets.ortWasmBaseUrl;
 progress('Loading actual ELG WASM model…');
 const session=await ort.InferenceSession.create(assets.elgModelUrl,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
 const methods=ids.map(id=>({id,label:METHODS.find(m=>m.id===id).label,engine:makeMethod(id,makeCanvas,frame.displayWidth,frame.displayHeight),samples:[],error:null}));
 const check=()=>{if(shouldStop())throw Error('Benchmark cancelled or tab hidden');};
 async function infer(values){
  check();const input=new ort.Tensor('float32',values,[2,H,W,1]);let outputs;
  try{
   const start=performance.now();outputs=await session.run({[session.inputNames[0]]:input});const inferenceMs=performance.now()-start;
   for(const name of session.outputNames){
    const t=outputs[name];if(!t||!(t.data instanceof Float32Array))continue;
    const dims=t.dims.map(Number),lp=[],rp=[],left=decodeIris(t.data,dims,0,lp),right=decodeIris(t.data,dims,1,rp);
    if(left&&right){if(lp.length!==8||rp.length!==8||![left.x,left.y,left.confidence,right.x,right.y,right.confidence].every(Number.isFinite))throw Error('Invalid decoded ELG eye features');return {outputName:name,dims,heatmap:new Float32Array(t.data),left:{...left,points:lp},right:{...right,points:rp},inferenceMs};}
   }
   throw Error('ELG output shape mismatch');
  }finally{input.dispose();if(outputs)for(const t of Object.values(outputs))t.dispose();}
 }
 try{
  check();const baseline=methods[0],first=await baseline.engine.run(frame,geoms),referenceTensor=new Float32Array(first.tensor);
  // Warm up the same session before fixing the reference. No temporal stabilisation.
  await infer(referenceTensor);await infer(referenceTensor);const reference=await infer(referenceTensor);
  for(let round=0;round<iterations;round++){
   check();
   for(let k=0;k<methods.length;k++){
    const m=methods[(k+round)%methods.length];if(m.error)continue;
    check();progress('ELG prediction comparison '+(round+1)+' / '+iterations+' — '+m.id);
    try{
     const {tensor,timing}=await m.engine.run(frame,geoms,round%2!==0);
     const prediction=await infer(tensor);
     if(prediction.outputName!==reference.outputName||prediction.dims.join(',')!==reference.dims.join(','))throw Error('ELG output changed');
     m.samples.push({round,preprocessingMs:timing.totalMs,inferenceMs:prediction.inferenceMs,tensor:compare(tensor,referenceTensor),heatmap:compareHeatmaps(reference.heatmap,prediction.heatmap),left:eyeDifference(reference.left,prediction.left,geoms[0]),right:eyeDifference(reference.right,prediction.right,geoms[1])});
    }catch(error){check();m.error=String(error);}
   }
   await new Promise(r=>setTimeout(r,0));
  }
  return {model:'gazeml_elg_i60x36_n32.onnx',backend:'wasm',runtimeVersion:'1.22.0',inputShape:[2,H,W,1],outputName:reference.outputName,outputShape:reference.dims,referenceMethod:'dual',stabilisation:false,iterations,methods:methods.map(({id,label,engine,samples,error})=>({id,label,error,attributes:engine.info,samples,summary:{preprocessingMs:summary(samples.map(s=>s.preprocessingMs)),inferenceMs:summary(samples.map(s=>s.inferenceMs)),tensorMAE:summary(samples.map(s=>s.tensor.mae)),heatmapMAE:summary(samples.map(s=>s.heatmap.mae)),leftCropPx:summary(samples.map(s=>s.left.distanceCropPx)),rightCropPx:summary(samples.map(s=>s.right.distanceCropPx)),leftSourcePx:summary(samples.map(s=>s.left.distanceSourcePx)),rightSourcePx:summary(samples.map(s=>s.right.distanceSourcePx)),leftConfidenceDelta:summary(samples.map(s=>s.left.confidenceDelta)),rightConfidenceDelta:summary(samples.map(s=>s.right.confidenceDelta)),maxIrisPointCropPx:summary(samples.map(s=>Math.max(...[...s.left.points,...s.right.points].map(p=>p.distanceCropPx))))}}))};
 }finally{await session.release();}
}
