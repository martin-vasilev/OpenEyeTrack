import {runSuite} from './benchmark-core.mjs';
self.onmessage=async({data:m})=>{
 if(m.type!=='run')return;
 try{
  const result=await runSuite({frame:m.frame,corners:m.corners,iterations:m.iterations,warmup:m.warmup,reference:m.reference,makeCanvas:(w,h)=>new OffscreenCanvas(w,h),progress:(round,total)=>self.postMessage({type:'progress',round,total})});
  // Never return reference tensor or images to the UI/export.
  delete result.reference;self.postMessage({type:'result',result});
 }catch(error){self.postMessage({type:'error',message:String(error)});}
 finally{m.frame.close();}
};
