import {LatestFrameBuffer} from './LatestFrameBuffer.mjs';
let reader=null,track=null,queue=null,running=false,want=false,mode='discard',stats=null,records=[],lastSource=null,finished=false,origin=0,seq=0,recordLimit=Infinity;
const epoch=()=>performance.timeOrigin+performance.now();
function dispatch(){
  if(!running||mode!=='pull'||!want||!queue.items.length)return;
  const item=queue.take();want=false;
  try{self.postMessage({type:'frame',...item,workerSendEpochMs:epoch()},[item.frame]);stats.transferred++;}
  catch(error){item.frame.close();stats.transferFailed++;self.postMessage({type:'error',message:String(error)});void stop();}
}
async function stop(){
  if(finished)return;
  finished=true;running=false;want=false;
  stats&&(stats.cancelled+=queue?.clear()??0);
  try{await reader?.cancel();}catch{}
  try{reader?.releaseLock();}catch{}
  track?.stop();
  if(stats)self.postMessage({type:'finished',stats:{...stats,overflow:queue.dropped,maxWaiting:queue.maxWaiting,elapsedMs:epoch()-origin},records});
}
async function start(data){
  if(running||finished)return;
  mode=data.consumer;recordLimit=data.recordLimit??Infinity;queue=new LatestFrameBuffer(data.capacity);
  stats={read:0,transferred:0,discarded:0,transferFailed:0,cancelled:0,duplicateTimestamps:0,nonMonotonicTimestamps:0,firstReadEpochMs:null,lastReadEpochMs:null};
  try{
    let stream=data.stream;
    if(!stream){track=data.track;const Processor=self.MediaStreamTrackProcessor;if(typeof Processor!=='function')throw Error('Worker MediaStreamTrackProcessor unavailable');stream=new Processor({track,maxBufferSize:1}).readable;}
    reader=stream.getReader();running=true;origin=epoch();self.postMessage({type:'ready',workerTimeOrigin:performance.timeOrigin});
    while(running){
      const {done,value:frame}=await reader.read();
      if(done){if(running)self.postMessage({type:'error',message:'Camera stream ended unexpectedly'});break;}
      if(!running){frame.close();break;}
      const readEpochMs=epoch(),sourceTimestampUs=frame.timestamp;
      stats.read++;stats.firstReadEpochMs??=readEpochMs;stats.lastReadEpochMs=readEpochMs;
      if(lastSource!==null){if(sourceTimestampUs===lastSource)stats.duplicateTimestamps++;else if(sourceTimestampUs<lastSource)stats.nonMonotonicTimestamps++;}
      lastSource=sourceTimestampUs;
      const id=++seq;
      if(records.length<recordLimit)records.push({id,sourceTimestampUs,readEpochMs});
      if(mode==='discard'){frame.close();stats.discarded++;}
      else {queue.push({frame,id,sourceTimestampUs,readEpochMs});dispatch();}
    }
  }catch(error){if(running||!finished)self.postMessage({type:'error',message:String(error)});}
  finally{await stop();}
}
self.onmessage=({data})=>{
  if(data.type==='start'){self.postMessage({type:'start-received'});void start(data);}
  else if(data.type==='pull'){want=true;dispatch();}
  else if(data.type==='stop')void stop();
};


// A plain-data acknowledgment before any camera source is transferred.
// This separates module loading from transferable-source and reader startup.
self.onmessageerror=()=>{self.postMessage({type:'error',message:'Acquisition worker could not deserialise the camera-source message'});void stop();};
self.postMessage({type:'booted',workerProcessor:typeof self.MediaStreamTrackProcessor==='function'});
