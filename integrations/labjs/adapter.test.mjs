import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OpenEyeTrackLabAdapter,drawHeadGuide,headGuideHint,resolveHeadOptions,evaluateHeadPose,advanceHeadMonitor,createDriftTarget,DRIFT_LAYOUTS,resolveDriftOptions,shouldRunDrift,summarizeDriftTarget,enterStudyFullscreen,readingLineBands,readingTokens,readingWordCount,collectReadingWords,prepareSampleExport,decodeSampleChunk,evaluateCalibration,decideCalibration,resolveCalibrationProtocol,calibrationProtocolForAttempt,CALIBRATION_POINT_COUNTS,CALIBRATION_RUN_COUNTS} from './adapter.mjs';

const study = JSON.parse(readFileSync(new URL('./openeyetrack-example.study.json',import.meta.url),'utf8'));
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
assert.equal(study.version.join('.'),'20.2.4');
for (const c of Object.values(study.components)) {
  for (const id of c.children ?? []) assert.ok(study.components[id]);
  for (const h of c.messageHandlers ?? []) new AsyncFunction(h.code);
}
assert.equal(study.components['2'].templateParameters.rows.length,5);
assert.deepEqual(study.components.root.children,['1','5','2','4']);
assert.equal(study.components['5'].title,'OET: Setup');
assert.equal(study.components['5'].parameters.find(p=>p.name==='calibrationPreset').value,'medium');
assert.equal(study.components.root.parameters.length,0);
assert.equal(study.components['5']._tab,'Parameters');
const initScript=study.components.root.messageHandlers.find(h=>h.message==='after:prepare').code;
const mockInit= new AsyncFunction('OpenEyeTrackLabAdapter',initScript.replace(/^const \{ OpenEyeTrackLabAdapter \} = await import\([^\n]+\);\s*/,''));
const fakeRoot={options:{content:[{options:{title:'OET: Setup'},parameters:{calibrationPreset:'custom',calibrationPoints:25,calibrationRuns:4,calibrationRetry:'same',calibrationQualityGate:false,maxValidationPx:150,maxPointErrorPx:300,maxPrecisionPx:30,maxDataLoss:0.25,maxAttempts:4,recordingProfile:'diagnostic',compactData:false,timingDiagnostics:true,gazeDecimalPlaces:2}}]}};
class MockAdapter { static GAZE_FILTER_MODES_SUPPORTED=true; constructor(options){this.options=options;} attach(root){this.root=root;} }
await mockInit.call(fakeRoot,MockAdapter);
assert.equal(fakeRoot.oet.options.preset,'custom');
assert.deepEqual(fakeRoot.oet.options.customCalibration,{points:25,repetitions:4});
assert.equal(fakeRoot.oet.options.retryPreset,'same');
assert.equal(fakeRoot.oet.options.calibrationQualityGate,false);
assert.equal(fakeRoot.oet.options.maxValidationPx,150);
assert.equal(fakeRoot.oet.options.maxPointErrorPx,300);
assert.equal(fakeRoot.oet.options.maxPrecisionPx,30);
assert.equal(fakeRoot.oet.options.maxDataLoss,0.25);
assert.equal(fakeRoot.oet.options.maxAttempts,4);
assert.equal(fakeRoot.oet.options.recordingProfile,'diagnostic');
assert.equal(fakeRoot.oet.options.compactData,false);
assert.equal(fakeRoot.oet.options.timingDiagnostics,true);
assert.equal(fakeRoot.oet.options.gazeDecimalPlaces,2);
assert.equal(fakeRoot.oet.root,fakeRoot);
const mk = (title,content) => ({
  options:{title,content,el:{querySelector:()=>null}},data:{},hooks:{},
  on(event,fn){(this.hooks[event]??=[]).push(fn);},
  async emit(event,...args){for(const fn of this.hooks[event]??[]) await fn(...args);}
});
globalThis.document={querySelector:()=>null};
globalThis.window={crossOriginIsolated:false,removeEventListener(){}};
globalThis.innerWidth=1272;globalThis.innerHeight=681;globalThis.devicePixelRatio=1;
const adapter = new OpenEyeTrackLabAdapter({chunkSize:2,timingDiagnostics:false});
const events=[], records=[];
const samples=[{timestamp:1,eyeAspectRatioLeft:.3,eyeAspectRatioRight:.29,blink:false,blinkState:'open',blinkId:null,blinkObservationId:1,blinkObservationTimestampMs:1,blinkObservationAgeMs:0},{timestamp:2},{timestamp:3}];
const blinkEvents=[{id:1,type:'blink_candidate',onsetMs:100,offsetMs:240,durationMs:140,closedObservations:2}];
const lightingWindows=[{startUnixMs:1000,endUnixMs:11000,meanLqi:80,coverage:.9},{startUnixMs:11000,endUnixMs:21000,meanLqi:null,coverage:0}];
adapter.runtime={
  hasCalibration:()=>true, clearMessages(){events.length=0;}, setRecordingState(){},
  sendMessage(message){events.push({message});}, setTrial(id){this.trial=id;},
  stopRecording(){}, async drain(){}, getRecordingData:()=>samples, getMessages:()=>events, getBlinkEvents:()=>blinkEvents,getBlinkSettings:()=>({baselineReady:true,baselineLeft:.3}),getLightingQualityData:()=>({version:1,monitoringEnabled:true,checks:[],recordings:[{startedUnixMs:1000,endedUnixMs:21000,windows:lightingWindows,summary:{meanLqi:80,coverage:.45}}]}),close(){}
};
adapter.sdk={summarizeRecordingBenchmark:()=>({effectiveHz:29})};
const a=mk('ET: Target'), b=mk('ET: Target'), skip=mk('Instructions');
const root=mk('root',[skip,mk('Loop',[a,b])]);
adapter.setupAccepted=true;
adapter.acceptedGeometry={width:1272,height:681,dpr:1,fullscreen:false};
adapter.attach(root);adapter.attach(root);adapter.start();
for(const c of [skip,a,b]) {await c.emit('run');await c.emit('show',100);await c.emit('end');}
assert.equal(adapter.markers.length,6);
assert.notEqual(a.data.oet_component_id,b.data.oet_component_id);
assert.equal(skip.data.oet_component_id,undefined);
await adapter.finish({commit:r=>records.push(r)});
assert.equal(records.filter(r=>r.oet_record_type==='samples').length,2);
const exportedMeta=JSON.parse(records.find(r=>r.oet_record_type==='metadata').oet_payload);
assert.equal(exportedMeta.sampleSchema.version,2);
assert.equal(exportedMeta.blinkSettings.baselineReady,true);
assert.equal(exportedMeta.lightingQuality.recordings[0].windowCount,2);
assert.equal(exportedMeta.lightingQuality.recordings[0].windows,undefined);
assert.deepEqual(JSON.parse(records.find(r=>r.oet_record_type==='lighting_windows').oet_payload),lightingWindows.map(w=>({...w,recording:1})));
assert.ok(!exportedMeta.sampleSchema.columns.includes('meanLqi'));
assert.deepEqual(JSON.parse(records.find(r=>r.oet_record_type==='blinks').oet_payload),blinkEvents);
assert.ok(exportedMeta.sampleSchema.columns.includes('eyeAspectRatioLeft'));
assert.ok(exportedMeta.sampleSchema.columns.includes('blinkObservationTimestampMs'));
assert.equal(JSON.parse(records.at(-1).oet_payload).blinkEventCount,1);
assert.equal(exportedMeta.sampleSchema.format,'table');
assert.deepEqual(records.filter(r=>r.oet_record_type==='samples').flatMap(r=>decodeSampleChunk(JSON.parse(r.oet_payload),exportedMeta.sampleSchema.constants)),samples);
assert.equal(exportedMeta.recordingSettings.timingDiagnostics,false);
assert.equal(JSON.parse(records.at(-1).oet_payload).componentCount,2);
assert.equal(JSON.parse(records.at(-1).oet_payload).complete,true);
assert.equal(adapter.recording,false);
const setupAdapter = new OpenEyeTrackLabAdapter();
const setupScreen = mk('OET: Setup');
const calls = [];
setupAdapter.preloadPreparation = async () => { calls.push('preload'); };
setupAdapter.setup = async () => calls.push('calibrate');
setupAdapter.start = () => calls.push('start');
setupAdapter.runtime = {waitForRecordingReady:async()=>calls.push('gaze ready')};
setupScreen.end = async () => calls.push('advance');
setupAdapter.attach(mk('root',[setupScreen]));
await setupScreen.emit('show');
await setupScreen.emit('show');
assert.deepEqual(calls,['preload','calibrate','start','gaze ready','advance']);
console.log('Builder structure, handler syntax, marker, setup and datastore mock checks passed.');

const config={points:5};
const limits={maxValidationPx:100,maxPointErrorPx:200,maxPrecisionPx:25,maxDataLoss:.2};
const validation={meanPx:60,precisionRmsS2SPx:8,dataLoss:0,points:5,pointResults:Array.from({length:5},()=>({accuracyPx:60,samplesExpected:21,samplesValid:21}))};
const gate=(v,changed=false)=>evaluateCalibration({validation:v},config,limits,changed);
assert.equal(gate(validation).passed,true);
assert.equal(gate({...validation,meanPx:524.72}).passed,false);
assert.equal(gate({...validation,meanPx:null}).passed,false);
assert.equal(gate({...validation,precisionRmsS2SPx:85}).passed,false);
assert.equal(gate({...validation,dataLoss:.3}).passed,false);
assert.equal(gate({...validation,points:4}).passed,false);
assert.equal(gate({...validation,pointResults:validation.pointResults.slice(0,4)}).passed,false);
assert.equal(gate({...validation,pointResults:[...validation.pointResults.slice(0,4),{accuracyPx:201,samplesExpected:21,samplesValid:21}]}).passed,false);
assert.equal(gate({...validation,pointResults:[...validation.pointResults.slice(0,4),{accuracyPx:60,samplesExpected:21,samplesValid:1}]}).passed,false);
assert.equal(gate(validation,true).passed,false);
assert.equal(evaluateCalibration(null,config,limits).passed,false);
assert.throws(()=>new OpenEyeTrackLabAdapter({maxValidationPx:null}));
assert.throws(()=>new OpenEyeTrackLabAdapter().start(),/Complete acceptable calibration/);
console.log('Calibration quality gate checks passed.');

assert.deepEqual(resolveCalibrationProtocol('quick'),{preset:'quick',points:9,repetitions:2});
assert.deepEqual(resolveCalibrationProtocol('medium'),{preset:'medium',points:13,repetitions:3});
assert.deepEqual(resolveCalibrationProtocol('full'),{preset:'full',points:13,repetitions:5});
for(const points of CALIBRATION_POINT_COUNTS) {
  for(const repetitions of CALIBRATION_RUN_COUNTS) {
    const customCalibration={points,repetitions};
    const options={preset:'custom',customCalibration,retryPreset:'progressive'};
    assert.deepEqual(resolveCalibrationProtocol('custom',customCalibration),{preset:'custom',points,repetitions});
    assert.deepEqual(calibrationProtocolForAttempt(options,3),calibrationProtocolForAttempt(options,1));
    assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter(options));
  }
}
const progressive={preset:'quick',retryPreset:'progressive'};
assert.deepEqual([1,2,3,4].map(a=>calibrationProtocolForAttempt(progressive,a).preset),['quick','medium','full','full']);
assert.equal(calibrationProtocolForAttempt({preset:'medium',retryPreset:'progressive'},2).preset,'full');
assert.equal(calibrationProtocolForAttempt({preset:'quick',retryPreset:'same'},2).preset,'quick');
assert.equal(calibrationProtocolForAttempt({preset:'quick',retryPreset:'full'},2).preset,'full');
assert.equal(calibrationProtocolForAttempt({preset:'custom',customCalibration:{points:25,repetitions:5},retryPreset:'same'},2).points,25);
assert.throws(()=>new OpenEyeTrackLabAdapter({preset:'custom'}),/Custom points/);
assert.throws(()=>new OpenEyeTrackLabAdapter({preset:'custom',customCalibration:{points:7,repetitions:2}}),/Custom points/);
assert.throws(()=>new OpenEyeTrackLabAdapter({preset:'custom',customCalibration:{points:13,repetitions:6}}),/Custom repetitions/);
assert.throws(()=>new OpenEyeTrackLabAdapter({preset:'unknown'}),/Unknown calibration preset/);
assert.throws(()=>new OpenEyeTrackLabAdapter({retryPreset:'unknown'}),/Unknown calibration preset/);
console.log('All 25 supported custom combinations and preset/retry checks passed.');

const loadTemplate=name=>JSON.parse(readFileSync(new URL('./templates/'+name+'.study.json',import.meta.url),'utf8'));
for (const name of ['pro-anti-saccade','provo-large-print-reading','scene-viewing']) {
  const s=loadTemplate(name);
  assert.deepEqual(s.version,[20,2,4]);
  const seen=new Set();
  function visit(id){
    assert.ok(s.components[id],'Missing component '+id);
    assert.ok(!seen.has(id),'Duplicate component reference '+id);
    seen.add(id);
    for(const child of s.components[id].children??[]) visit(child);
    for(const h of s.components[id].messageHandlers??[]) new AsyncFunction(h.code);
  }
  visit('root');
  assert.equal(seen.size,Object.keys(s.components).length);
  assert.equal(s.components['5'].parameters.length,name==='provo-large-print-reading'?51:48);
  for(const [key,value,type] of [['mediaPipeDelegate','CPU','string'],['operatingMode','normal','string'],['blinkDetection','true','boolean'],['recordingProfile','standard','string'],['compactData','true','boolean'],['timingDiagnostics','false','boolean'],['gazeDecimalPlaces','-1','number']]) {
    const p=s.components['5'].parameters.find(p=>p.name===key);
    assert.deepEqual([p?.value,p?.type],[value,type]);
    assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.'+key));
  }
  const gateParameter=s.components['5'].parameters.find(p=>p.name==='calibrationQualityGate');
  assert.equal(gateParameter?.type,'boolean');
  assert.equal(gateParameter?.value,'true');
  assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.calibrationQualityGate'));
  for (const [key,value] of Object.entries({maxValidationPx:100,maxPointErrorPx:200,maxPrecisionPx:25,maxDataLoss:0.2,maxAttempts:3})) {
    const p=s.components['5'].parameters.find(p=>p.name===key);
    assert.equal(p?.type,'number');
    assert.equal(Number(p?.value),value);
    assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.'+key));
  }
  assert.ok(s.components.root.messageHandlers[0].code.includes('setup.parameters'));
}
const pro=loadTemplate('pro-anti-saccade');
assert.equal(pro.components.practice.templateParameters.rows.length,4);
assert.equal(pro.components.test.templateParameters.rows.length,24);
const counts={};
for (const [id,phase,condition,side,x,expected] of pro.components.test.templateParameters.rows) {
  assert.equal(phase,'test');
  assert.equal(expected,condition==='pro'?side:side==='left'?'right':'left');
  assert.equal(x,side==='left'?'20':'80');
  counts[condition+side]=(counts[condition+side]??0)+1;
}
assert.deepEqual(Object.values(counts),[6,6,6,6]);
const reading=loadTemplate('provo-large-print-reading');
const readers=Object.values(reading.components).filter(c=>c.title==='OET: Reading passage');
assert.equal(readers.length,10);
assert.ok(readers.every(c=>c.content.includes('data-oet-reader data-oet-word-aois')));
const pageTemplates=readers.flatMap(c=>Array.from(c.content.matchAll(/<template data-oet-page="(\d+)">([\s\S]*?)<\/template>/g),m=>m[2]));
assert.equal(pageTemplates.length,37);
for(const page of pageTemplates){
  const lines=Array.from(page.matchAll(/data-oet-region="line-\d+">([^<]*)<\/span>/g),m=>m[1]);
  assert.ok(lines.length>=2&&lines.length<=3);
  assert.ok(lines.every(l=>l.length<=31));
}
assert.ok(decodeURIComponent(reading.files.files['style.css'].content).includes('top:83.333333%'));
assert.equal(Object.values(reading.components).filter(c=>c.title==='ET: Comprehension').length,10);
const scene=loadTemplate('scene-viewing');
assert.equal(scene.components['scene-block'].children.length,6);
for(const id of scene.components['scene-block'].children) {
  const view=scene.components[id+'-view'];
  assert.equal(view.timeout,'5000');
  assert.ok(view.content.includes('<svg'));
  assert.ok(view.content.includes('data-oet-region="left-half"'));
  assert.ok(view.content.includes('data-oet-region="right-half"'));
}
const regionAdapter=new OpenEyeTrackLabAdapter({timingDiagnostics:false});
regionAdapter.runtime={sendMessage(){}};
globalThis.document={querySelector:selector=>selector==='[data-labjs-section="main"]'?{querySelectorAll:()=>[{getAttribute:()=> 'line-1',getBoundingClientRect:()=>({left:10,top:20,width:100,height:40})}]}:null};
regionAdapter.marker(mk('ET: Read page'),'test-id','show',100);
assert.deepEqual(regionAdapter.markers[0].regions,[{id:'line-1',left:10,top:20,width:100,height:40}]);
console.log('All three study template structural tests, trial balance, reading layout and AOI geometry checks passed.');

const poor={validation:{...validation,meanPx:524.72,precisionRmsS2SPx:85,dataLoss:.3}};
const enabled={...limits,calibrationQualityGate:true};
const disabled={...limits,calibrationQualityGate:false};
assert.equal(decideCalibration(poor,config,enabled,false,true).accepted,false);
const bypass=decideCalibration(poor,config,disabled,false,true);
assert.equal(bypass.accepted,true);
assert.equal(bypass.passed,false);
assert.equal(bypass.qualityGateBypassed,true);
assert.equal(bypass.qualityGateEnabled,false);
assert.ok(bypass.issues.length>0);
assert.equal(bypass.blockingIssues.length,0);
assert.equal(decideCalibration({validation},config,disabled,false,true).qualityGateBypassed,false);
assert.equal(decideCalibration(poor,config,disabled,true,true).accepted,false);
assert.equal(decideCalibration(poor,config,disabled,false,false).accepted,false);
assert.equal(decideCalibration(null,config,disabled,false,true).accepted,false);
assert.equal(decideCalibration({validation:{...validation,pointResults:[]}},config,disabled,false,true).accepted,false);
assert.throws(()=>new OpenEyeTrackLabAdapter({calibrationQualityGate:'false'}),/must be true or false/);
assert.equal(new OpenEyeTrackLabAdapter().options.calibrationQualityGate,true);
console.log('Quality gate on/off, bypass auditing and setup integrity checks passed.');

const exampleSamples=[
  {timestamp:1000.123456,gazeX:123.456789,gazeXRaw:null,calibrationId:'A',calibrationRun:1,calibrationPoints:13,validationMeanPx:85.123456,headX:.5,pupilLeft:.03,elgLeftRelX:.4,pipelineTotalMs:11},
  {timestamp:1033.123456,gazeX:456.123456,calibrationId:'A',calibrationRun:1,calibrationPoints:13,validationMeanPx:85.123456,headX:.51,pupilLeft:.04,elgLeftRelX:.41,pipelineTotalMs:12}
];
for(const compactData of [true,false]){
  const p=prepareSampleExport(exampleSamples,{recordingProfile:'diagnostic',compactData});
  assert.deepEqual(p.schema.constants,{calibrationPoints:13,validationMeanPx:85.123456});
  assert.ok(p.schema.columns.includes('calibrationId'));
  assert.ok(!p.schema.columns.includes('calibrationPoints'));
  assert.deepEqual(decodeSampleChunk(JSON.parse(JSON.stringify(p.encode(exampleSamples))),p.schema.constants),exampleSamples);
}
const changedSamples=[exampleSamples[0],{...exampleSamples[1],calibrationPoints:9,calibrationRun:2,calibrationId:'B'}];
const changedExport=prepareSampleExport(changedSamples,{recordingProfile:'diagnostic'});
assert.ok(!Object.hasOwn(changedExport.schema.constants,'calibrationPoints'));
assert.deepEqual(decodeSampleChunk(changedExport.encode(changedSamples),changedExport.schema.constants),changedSamples);
const standard=prepareSampleExport(exampleSamples);
assert.ok(standard.schema.columns.includes('headX'));
assert.ok(standard.schema.omittedFields.includes('pipelineTotalMs'));
assert.ok(standard.schema.columns.includes('timestamp'));
const extended=prepareSampleExport(exampleSamples,{recordingProfile:'extended'});
assert.ok(extended.schema.columns.includes('headX'));
assert.ok(extended.schema.columns.includes('pupilLeft'));
assert.ok(extended.schema.columns.includes('elgLeftRelX'));
assert.ok(!extended.schema.columns.includes('pipelineTotalMs'));
const rounded=prepareSampleExport(exampleSamples,{recordingProfile:'diagnostic',gazeDecimalPlaces:2});
const roundTrip=decodeSampleChunk(rounded.encode(exampleSamples),rounded.schema.constants);
assert.equal(roundTrip[0].gazeX,123.46);
assert.equal(roundTrip[0].timestamp,1000.123456);
assert.equal(roundTrip[0].gazeXRaw,null);
assert.ok(!Object.hasOwn(roundTrip[1],'gazeXRaw'));
assert.equal(roundTrip[0].validationMeanPx,85.123456);
assert.throws(()=>prepareSampleExport([],{recordingProfile:'bad'}),/Invalid recordingProfile/);
assert.throws(()=>prepareSampleExport([],{gazeDecimalPlaces:11}),/gazeDecimalPlaces/);
assert.throws(()=>prepareSampleExport([],{compactData:'false'}),/Boolean/);
assert.equal(new OpenEyeTrackLabAdapter().options.timingDiagnostics,false);
assert.equal(new OpenEyeTrackLabAdapter({recordingProfile:'diagnostic'}).options.timingDiagnostics,true);
assert.equal(new OpenEyeTrackLabAdapter({recordingProfile:'diagnostic',timingDiagnostics:false}).options.timingDiagnostics,false);
const geometryAdapter=new OpenEyeTrackLabAdapter({timingDiagnostics:false});
let resizeCallback;
globalThis.window={addEventListener:(type,cb)=>{if(type==='resize')resizeCallback=cb;},removeEventListener(){}};
geometryAdapter.startTiming();
resizeCallback();
assert.equal(geometryAdapter.timing.geometryChanges.length,1);
assert.equal(geometryAdapter.timing.frames.length,0);
geometryAdapter.stopTiming();
console.log('Compact round-trip, constants, missing fields, profiles, rounding and geometry checks passed.');

const readingAdapter=new OpenEyeTrackLabAdapter({timingDiagnostics:false});
const pageRows=[],trials=[],readingHooks={};
let keyHandler,ended=0,currentLines=[];
// Mock DOM text nodes and Range geometry; browser layout is checked separately.
const makeLine=(parts,y=100)=>{
  const nodes=parts.map(data=>({data}));
  const doc={
    createTreeWalker:()=>{let i=0;return {nextNode:()=>nodes[i++]??null};},
    createRange:()=>{
      let start,end;
      const absolute=(n,i)=>nodes.slice(0,nodes.indexOf(n)).reduce((s,p)=>s+p.data.length,0)+i;
      return {setStart:(n,i)=>{start=absolute(n,i);},setEnd:(n,i)=>{end=absolute(n,i);},
        getClientRects:()=>[{left:80+start*10,top:y,width:(end-start)*10,height:20}]};
    }
  };
  return {textContent:parts.join(''),ownerDocument:doc};
};
assert.deepEqual(readingTokens("  can't  stop. "),[
  {text:"can't",start:2,end:7},{text:"stop.",start:9,end:14}
]);
const testWords=collectReadingWords({querySelectorAll:()=>[makeLine(['hel','lo world!'])]}, {itemId:7,page:2,passageOffset:5});
assert.deepEqual(testWords.map(w=>[w.id,w.text,w.left,w.width]),[['7:w6','hello',80,50],['7:w7','world!',140,60]]);
const fakePages=[['First line','Second line'],['Next line','Last line']].map(lines=>({content:{
  cloneNode:()=>lines,
  querySelectorAll:()=>lines.map(t=>({textContent:t}))
}}));
assert.equal(readingWordCount(fakePages[0].content),4);
const mount={replaceChildren:lines=>{currentLines=lines;},querySelectorAll:selector=>selector==='.oet-reading-line'?currentLines.map((t,i)=>makeLine([t],100+i*200)):[],querySelector:()=>null};
const reader={querySelectorAll:()=>fakePages,querySelector:()=>mount,hasAttribute:name=>name==='data-oet-word-aois'};
const readerComponent={
  options:{title:'OET: Reading passage',el:{querySelector:()=>reader},datastore:{commit:r=>pageRows.push(r)}},
  parameters:{source_corpus:'Provo',provo_item_id:7},
  on:(event,handler)=>{(readingHooks[event]??=[]).push(handler);},
  end:()=>{ended++; for(const h of readingHooks.end??[])h();}
};
globalThis.document={querySelector:()=>null,addEventListener:(event,h)=>{keyHandler=h;},removeEventListener:()=>{keyHandler=null;}};
readingAdapter.runtime={setTrial:id=>trials.push(id),sendMessage(){}};
readingAdapter.recording=true;
readingAdapter.attach(readerComponent);
readingHooks.show[0]();
const press=(key,repeat=false)=>keyHandler?.({key,repeat,preventDefault(){}});
press('ArrowLeft');assert.equal(pageRows.length,0);
press('ArrowRight',true);assert.equal(pageRows.length,0);
press('ArrowRight');press('ArrowLeft');press('ArrowRight');press('ArrowRight');
assert.equal(ended,1);
assert.equal(keyHandler,null);
assert.deepEqual(pageRows.map(r=>r.page),[1,2,1,2]);
assert.deepEqual(pageRows.map(r=>r.passage_order),[1,1,1,1]);
assert.deepEqual(pageRows.map(r=>r.page_visit),[1,1,2,2]);
assert.deepEqual(pageRows.map(r=>r.navigation_out),['forward','back','forward','forward']);
assert.equal(new Set(pageRows.map(r=>r.oet_component_id)).size,4);
assert.equal(readingAdapter.markers.length,12);
assert.deepEqual(readingAdapter.markers.filter(m=>m.phase==='show').map(m=>m.id),pageRows.map(r=>r.oet_component_id));
assert.equal(trials.at(-1),null);
const pageShows=readingAdapter.markers.filter(m=>m.phase==='show');
assert.deepEqual(pageShows.map(m=>m.reading.page_visit),[1,1,2,2]);
assert.deepEqual(pageShows.map(m=>m.words.map(w=>w.word_in_passage)),[[1,2,3,4],[5,6,7,8],[1,2,3,4],[5,6,7,8]]);
assert.deepEqual(pageShows[0].words,pageShows[2].words);
assert.ok(pageShows.every(m=>m.wordAoiSchema===1&&m.words.every(w=>w.geometry_valid)));
assert.ok(readingAdapter.markers.filter(m=>m.phase!=='show').every(m=>!('words' in m)));
console.log('Reading navigation, visit IDs, repeated-key protection and page-level data checks passed.');

const lineRegions=[{id:'line-1',top:100,height:60},{id:'line-2',top:370,height:60},{id:'line-3',top:637,height:60}];
assert.deepEqual(readingLineBands(lineRegions,1280,800).map(r=>r.line),[1,2,3]);
const twoLineBands=readingLineBands([lineRegions[0],{...lineRegions[2],id:'line-2'}],1280,800);
assert.deepEqual(twoLineBands.map(r=>r.line),[1,null,2]);
assert.equal(twoLineBands[0].width,1280);
assert.equal(twoLineBands[0].height,800/3);
assert.equal(twoLineBands[2].top,1600/3);
assert.ok(pageShows.every(m=>m.lineAssignmentSchema===1&&m.lineAssignmentRegions.length===3));
console.log('Full-third reading line assignment checks passed.');

const readingFontStudy=loadTemplate('provo-large-print-reading');
const readingFontCss=decodeURIComponent(readingFontStudy.files.files['style.css'].content);
assert.ok(readingFontCss.includes('@font-face'));
assert.ok(readingFontCss.includes('cascadia-mono-latin-400-normal.woff2'));
assert.ok(readingFontCss.includes('font-variant-ligatures:none'));
assert.ok(!readingFontCss.includes('Courier New'));
const fontInitCode=readingFontStudy.components.root.messageHandlers[0].code.replace(/const \{ OpenEyeTrackLabAdapter \} = await import\([^\n]+\);/,'');
const fontInit=new AsyncFunction('OpenEyeTrackLabAdapter','document','alert',fontInitCode);
const fontRoot=()=>({data:{},options:fakeRoot.options});
const loadedRoot=fontRoot();
let loadedBeforeAttach=false;
await fontInit.call(loadedRoot,MockAdapter,{fonts:{load:async()=>{loadedBeforeAttach=true;return [{status:'loaded'}];},ready:Promise.resolve()}},()=>{throw Error('Unexpected font error');});
assert.ok(loadedBeforeAttach&&loadedRoot.oet);
assert.ok(loadedRoot.data.oet_reading_font.includes('Cascadia Mono'));
const failedRoot=fontRoot();
let alerted=false;
await assert.rejects(()=>fontInit.call(failedRoot,MockAdapter,{fonts:{load:async()=>[],ready:Promise.resolve()}},()=>{alerted=true;}),/Study font did not load/);
assert.ok(alerted);
assert.equal(failedRoot.oet,undefined);
console.log('Reading font preload and failure guard passed.');

const block=reading.components['reading-block'];
assert.deepEqual(reading.components.root.children,['1','5','reading-block','4']);
assert.equal(block.shuffle,true);
assert.deepEqual(block.children,['p4','p5','p6','p7','p10','p20','p22','p37','p44','p50']);
let totalReadingWords=0;
const answers=[];
for(const id of block.children) {
  const passage=reading.components[id];
  assert.deepEqual(passage.children,[id+'-drift',id+'-page1-fix',id+'-reader',id+'-question']);
  assert.ok(!passage.shuffle);
  const reader=reading.components[id+'-reader'];
  const pages=Array.from(reader.content.matchAll(/<template data-oet-page="(\d+)">([\s\S]*?)<\/template>/g));
  assert.equal(pages.length,Number(passage.parameters.find(p=>p.name==='page_count').value));
  assert.deepEqual(pages.map(m=>Number(m[1])),Array.from({length:pages.length},(_,i)=>i+1));
  for(const [,num,html] of pages){
    const lines=Array.from(html.matchAll(/data-oet-region="line-\d+">([^<]*)<\/span>/g),m=>m[1]);
    assert.ok(html.includes('oet-lines-'+lines.length));
    totalReadingWords+=lines.reduce((sum,l)=>sum+l.trim().split(/\s+/).length,0);
  }
  answers.push(reading.components[id+'-question'].correctResponse);
}
assert.equal(totalReadingWords,520);
assert.equal(answers.filter(a=>a==='yes').length,5);
assert.equal(answers.filter(a=>a==='no').length,5);
assert.equal(loadedRoot.oet.options.requireFullscreen,true);
assert.equal(new OpenEyeTrackLabAdapter().options.requireFullscreen,false);
const fsDoc={fullscreenEnabled:true,fullscreenElement:null,documentElement:{}};
let fullscreenRequests=0;
fsDoc.documentElement.requestFullscreen=async()=>{fullscreenRequests++;fsDoc.fullscreenElement=fsDoc.documentElement;};
assert.equal(await enterStudyFullscreen(fsDoc),true);
assert.equal(await enterStudyFullscreen(fsDoc),false);
assert.equal(fullscreenRequests,1);
await assert.rejects(()=>enterStudyFullscreen({fullscreenEnabled:false,fullscreenElement:null,documentElement:{}}),/Fullscreen is unavailable/);
await assert.rejects(()=>enterStudyFullscreen({fullscreenEnabled:true,fullscreenElement:null,documentElement:{requestFullscreen:async()=>{throw Error('Denied');}}}),/Denied/);
await assert.rejects(()=>enterStudyFullscreen({fullscreenEnabled:true,fullscreenElement:null,documentElement:{requestFullscreen:async()=>{}}}),/Fullscreen was not entered/);
assert.ok(pageShows.every(m=>m.reading.passage_order===1));
console.log('Ten-passage reading study, passage-level randomisation, balanced responses and fullscreen checks passed.');

for(const [name,count] of [['center',1],['vertical3',3],['horizontal3',3],['spatial5',5],['spatial7',7]]){
  assert.equal(DRIFT_LAYOUTS[name].length,count);
  assert.equal(new Set(DRIFT_LAYOUTS[name].map(p=>p.join(','))).size,count);
  assert.ok(DRIFT_LAYOUTS[name].every(p=>p.every(x=>x>0&&x<1)));
}
assert.ok(DRIFT_LAYOUTS.vertical3.every(p=>p[0]===.5));
assert.ok(DRIFT_LAYOUTS.horizontal3.every(p=>p[1]===.5));
const drift=resolveDriftOptions({enabled:true,every:3});
assert.deepEqual(Array.from({length:10},(_,i)=>i+1).filter(i=>shouldRunDrift(drift,i)),[1,4,7,10]);
assert.equal(shouldRunDrift(resolveDriftOptions(),1),false);
assert.throws(()=>resolveDriftOptions({every:0}),/Invalid drift every/);
assert.throws(()=>resolveDriftOptions({layout:'unknown'}),/Unknown drift layout/);
const ds=Array.from({length:20},(_,i)=>({frameId:i,timestamp:1000+40*i,gazeX:110+i%2*2,gazeY:120,calibrationId:'C1',headPoseDistanceFromCalibration:1.5}));
const dresult=summarizeDriftTarget([...ds,ds[0]],{x:100,y:100},drift);
assert.equal(dresult.observedSamples,20);
assert.equal(dresult.validSamples,20);
assert.equal(dresult.dx,11);
assert.equal(dresult.dy,20);
assert.equal(dresult.errorPx,Math.hypot(11,20));
assert.equal(dresult.precisionRmsS2SPx,2);
assert.equal(dresult.calibrationId,'C1');
assert.equal(dresult.head.headPoseDistanceFromCalibration,1.5);
assert.equal(dresult.passed,true);
assert.equal(summarizeDriftTarget([],{x:100,y:100},drift).passed,false);
assert.equal(summarizeDriftTarget(ds,{x:100,y:100},drift,false).passed,false);
const invalid=summarizeDriftTarget(ds.map((s,i)=>i<5?{...s,gazeOutlier:true}:s),{x:100,y:100},drift);
assert.equal(invalid.validFraction,.75);
assert.ok(invalid.issues.includes('insufficient_valid_samples'));
assert.equal(summarizeDriftTarget([{frameId:0,timestamp:10,gazeX:null,gazeY:0}],{x:0,y:0},drift).validSamples,0);
for(const [s,enabled,layout,every,slots] of [[reading,true,'vertical3',1,10],[pro,false,'horizontal3',6,1],[scene,false,'spatial5',2,6]]){
  const params=s.components['5'].parameters;
  assert.equal(params.find(p=>p.name==='driftCheckEnabled').value,String(enabled));
  assert.equal(params.find(p=>p.name==='driftCheckLayout').value,layout);
  assert.equal(params.find(p=>p.name==='driftCheckEvery').value,String(every));
  assert.equal(Object.values(s.components).filter(c=>c.title==='OET: Drift check').length,slots);
  assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.driftCheckLayout'));
}
assert.equal(pro.components['test-sequence'].children[0],'test-sequence-drift');
assert.ok(!pro.components['practice-sequence'].children.some(id=>id.includes('drift')));
for(const id of scene.components['scene-block'].children)assert.equal(scene.components[id].children[0],id+'-drift');

// Simulate DOM and camera frame production on a virtual clock; exercise the
// real scheduled component, not just the pure layout and summary helpers.
const savedGlobals={document:globalThis.document,window:globalThis.window,performance:globalThis.performance,setTimeout:globalThis.setTimeout};
try{
  let tick=0,trial=null,ended=0,stops=0;
  const rows=[];
  globalThis.performance={timeOrigin:1700000000000,now:()=>tick};
  globalThis.setTimeout=(fn,ms)=>{tick+=ms;fn();return 1;};
  const mockNode=()=>({style:{},children:[],attrs:{},append(...xs){this.children.push(...xs);},remove(){},setAttribute(k,v){this.attrs[k]=v;},querySelector(s){return s==='[data-oet-target]'?this.children.find(x=>Object.hasOwn(x.attrs,'data-oet-target'))??null:null;},getBoundingClientRect(){const width=parseFloat(this.style.width),height=parseFloat(this.style.height);return {left:innerWidth*parseFloat(this.style.left)/100-width/2,top:innerHeight*parseFloat(this.style.top)/100-height/2,width,height};}});
  globalThis.document={body:mockNode(),createElement:mockNode,querySelector:()=>null,addEventListener(){},removeEventListener(){},hidden:false,fullscreenElement:null};
  globalThis.window={addEventListener(){},removeEventListener(){}};
  const d=new OpenEyeTrackLabAdapter({drift:{enabled:true,layout:'horizontal3',every:2,settleMs:40,sampleMs:200,minValidSamples:3}});
  d.recording=true;d.acceptedGeometry={width:innerWidth,height:innerHeight,dpr:devicePixelRatio,fullscreen:false};
  d.runtime={getCalibrationConfig:()=>({target:{sizePx:34,shape:'bullseye',color:'#172033'}}),setTrial(id){trial=id;},sendMessage(){},stopRecording(){stops++;},getLastSample(){const t=Math.floor(tick/32)*32;return {frameId:Math.floor(tick/32),timestamp:performance.timeOrigin+t,trial,gazeX:innerWidth/2,gazeY:innerHeight/2,calibrationId:'C1'};}};
  const make=()=>{const c=mk('OET: Drift check');c.options.datastore={commit:r=>rows.push(r)};c.parameters={provo_item_id:7};c.end=async()=>{ended++;await c.emit('end');};return c;};
  const slots=[make(),make(),make()];
  d.attach(mk('root',slots));
  for(const c of slots)await c.emit('show');
  assert.equal(ended,3);
  assert.deepEqual(slots.map(c=>c.data.oet_drift_performed),[true,false,true]);
  assert.equal(rows.length,6);
  assert.ok(rows.every(r=>r.target_size_px===34&&r.target_width_px===34&&r.target_height_px===34&&r.target_shape==='bullseye'));
  assert.ok(d.markers.filter(m=>m.phase==='show').every(m=>m.target.width===34&&m.drift.targetAppearance.sizePx===34));
  const bullseye=createDriftTarget({sizePx:34,shape:'bullseye',color:'#172033'});
  assert.equal(bullseye.style.width,'34px');
  assert.equal(bullseye.style.border,'3px solid #172033');
  assert.equal(bullseye.style.background,'white');
  assert.equal(bullseye.children[0].style.width,'22%');
  const custom=createDriftTarget({sizePx:42,shape:'circle',color:'#000'});
  assert.equal(custom.style.width,'42px');
  assert.equal(custom.style.border,'3px solid #000');
  assert.equal(custom.children.length,0);
  assert.equal(parseFloat(createDriftTarget({sizePx:40,shape:'dot',color:'#000'}).style.width),18);
  assert.equal(createDriftTarget({sizePx:34,shape:'cross',color:'#000'}).children.length,2);
  assert.deepEqual(rows.map(r=>r.drift_slot),[1,1,1,3,3,3]);
  assert.deepEqual(rows.slice(0,3).map(r=>r.target_x_norm),[.5,.2,.8]);
  assert.ok(rows.every(r=>r.validSamples>=3&&r.provo_item_id===7));
  assert.equal(d.markers.length,18);
  assert.equal(new Set(rows.map(r=>r.oet_component_id)).size,6);
  assert.equal(trial,null);
  assert.equal(stops,0);
  assert.equal(d.readingDisposers.size,0);
}finally{Object.assign(globalThis,savedGlobals);}
console.log('Drift layouts, scheduling, quality metrics, reusable component and continuous-recording checks passed.');

const headCfg=resolveHeadOptions({enabled:true});
const headRef=Object.fromEntries(['headX','headY','headZ','headYaw','headPitch','headRoll'].map((k,i)=>[k,{median:[.5,.5,.3,0,0,0][i],robustSd:[.01,.01,.01,2,2,2][i]}]));
const neutral={headX:.5,headY:.5,headZ:.3,headYaw:0,headPitch:0,headRoll:0};
assert.equal(evaluateHeadPose(neutral,headRef,headCfg).exceeded,false);
assert.ok(evaluateHeadPose({...neutral,headX:.54},headRef,headCfg).issues.includes('headX'));
assert.ok(evaluateHeadPose({...neutral,headZ:.33},headRef,headCfg).issues.includes('headZ'));
assert.ok(evaluateHeadPose({...neutral,headPitch:6},headRef,headCfg).issues.includes('headPitch'));
assert.equal(evaluateHeadPose({...neutral,headPitch:null},headRef,headCfg).usable,false);
assert.equal(evaluateHeadPose(null,headRef,headCfg).usable,false);
assert.throws(()=>resolveHeadOptions({enabled:'true'}),/Invalid head enabled/);
const badPose=evaluateHeadPose({...neutral,headPitch:6},headRef,headCfg),goodPose=evaluateHeadPose(neutral,headRef,headCfg);
let monitor={pending:false,badSince:null,goodSince:null,lastTime:null};
for(let t=0;t<=900;t+=100)monitor=advanceHeadMonitor(monitor,badPose,t,headCfg);
assert.equal(monitor.pending,false);
monitor=advanceHeadMonitor(monitor,badPose,1000,headCfg);
assert.equal(monitor.pending,true);
for(let t=1100;t<=2100;t+=100)monitor=advanceHeadMonitor(monitor,goodPose,t,headCfg);
assert.equal(monitor.pending,false);
monitor=advanceHeadMonitor({pending:false,badSince:0,goodSince:null,lastTime:0},badPose,2000,headCfg);
assert.equal(monitor.pending,false);
for(const [s,enabled] of [[reading,true],[pro,false],[scene,false]]){
  assert.equal(s.components['5'].parameters.find(p=>p.name==='headRealignmentEnabled').value,String(enabled));
  assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.headRealignmentEnabled'));
}
const headAdapter=new OpenEyeTrackLabAdapter({head:{enabled:true,movementMs:200,holdMs:200}});
headAdapter.headReference=headRef;headAdapter.headMesh=[];headAdapter.recording=true;
headAdapter.runtime={sendMessage(){}};
const headClock=globalThis.performance;
let ht=0;
try{
  globalThis.performance={timeOrigin:1700000000000,now:()=>ht};
  const frame={detectedFaces:1,face:[{x:.5,y:.5}],features:{...neutral,headPitch:6}};
  headAdapter.observeHead(frame);
  ht=500;headAdapter.observeHead(frame); // cached mesh is not a new observation
  assert.equal(headAdapter.headMonitor.pending,false);
  for(ht=600;ht<=800;ht+=100)headAdapter.observeHead({...frame,face:[{x:.5,y:.5}]});
  assert.equal(headAdapter.headMonitor.pending,true);
  assert.equal(headAdapter.headEvents[0].type,'displacement_detected');
  for(ht=900;ht<=1100;ht+=100)headAdapter.observeHead({...frame,face:[{x:.5,y:.5}],features:neutral});
  assert.equal(headAdapter.headMonitor.pending,false);
  assert.equal(headAdapter.headEvents[1].type,'pose_recovered');
}finally{globalThis.performance=headClock;}
const offHead=new OpenEyeTrackLabAdapter();
offHead.recording=true;
assert.equal(await offHead.realignHead(mk('OET: Drift check'),{}),false);
console.log('Head options, axis thresholds, sustained movement, recovery, stale-frame and opt-out checks passed.');

const headSaved={document:globalThis.document,window:globalThis.window,performance:globalThis.performance,setTimeout:globalThis.setTimeout};
try{
  let clock=0,trial=null,ends=0;
  const rows=[];
  const mock=()=>({style:{},children:[],append(...xs){this.children.push(...xs);},remove(){},setAttribute(){},querySelector(){return null;},getContext(){return {clearRect(){},beginPath(){},arc(){},fill(){}};}});
  globalThis.document={body:mock(),createElement:mock,querySelector:()=>null,hidden:false,fullscreenElement:null};
  globalThis.window={};
  globalThis.performance={timeOrigin:1700000000000,now:()=>clock};
  const h=new OpenEyeTrackLabAdapter({head:{enabled:true,holdMs:200,timeoutMs:1000},drift:{enabled:false}});
  h.headReference=headRef;h.headMesh=[{x:.5,y:.5}];h.headMonitor.pending=true;h.recording=true;
  h.video={srcObject:{},videoWidth:640,videoHeight:360};
  h.acceptedGeometry={width:innerWidth,height:innerHeight,dpr:devicePixelRatio,fullscreen:false};
  h.runtime={setTrial:id=>{trial=id;},sendMessage(){}};
  globalThis.setTimeout=(fn,ms)=>{clock+=ms;h.observeHead({face:[{x:.5,y:.5}],features:neutral,detectedFaces:1});fn();return 1;};
  const component=mk('OET: Drift check');component.options.datastore={commit:r=>rows.push(r)};
  assert.equal(await h.realignHead(component,{slot:2}),true);
  assert.equal(rows[0].head_success,true);
  assert.equal(rows[0].head_reason,'aligned');
  assert.equal(trial,null);
  assert.equal(h.headMonitor.pending,false);
  assert.equal(h.readingDisposers.size,0);
  assert.deepEqual(h.markers.map(m=>m.phase),['run','show','end']);
  h.headMonitor.pending=true;
  globalThis.setTimeout=(fn,ms)=>{clock+=ms;fn();return 1;};
  assert.equal(await h.realignHead(component,{slot:3}),false);
  assert.equal(rows[1].head_reason,'timeout');
  assert.equal(h.recording,true);
  assert.equal(h.readingDisposers.size,0);
  h.headMonitor.pending=false;
  const skipped=mk('OET: Drift check');skipped.end=async()=>{ends++;};
  h.attach(skipped);await skipped.emit('show');
  assert.equal(ends,1);
  assert.equal(skipped.data.oet_drift_performed,false);
}finally{Object.assign(globalThis,headSaved);}
console.log('Realignment overlay, continuous recording, timeout cleanup and disabled drift path passed.');

assert.equal(resolveHeadOptions().guide,'outline');
assert.throws(()=>resolveHeadOptions({guide:'invalid'}),/Invalid head guide/);
const guideMesh=Array.from({length:478},(_,i)=>({x:.2+i/1000,y:.3+i/2000}));
let arcs=[],lines=[],strokes=0;
const guideCtx={clearRect(){},beginPath(){},moveTo(...p){lines.push(p);},lineTo(...p){lines.push(p);},closePath(){},setLineDash(){},stroke(){strokes++;},arc(...p){arcs.push(p);},fill(){}};
drawHeadGuide(guideCtx,guideMesh,guideMesh,640,360,'outline');
assert.equal(arcs.length,12);
assert.ok(lines.length>=36);
assert.ok(strokes>12);
assert.equal(arcs[0][2],8);
assert.equal(arcs[6][2],4.5);
arcs=[];lines=[];
drawHeadGuide(guideCtx,guideMesh,guideMesh,640,360,'sparse');
assert.equal(arcs.length,12);assert.equal(lines.length,0);
arcs=[];
drawHeadGuide(guideCtx,guideMesh,guideMesh,640,360,'mesh');
assert.equal(arcs.length,936);
assert.equal(headGuideHint(evaluateHeadPose({...neutral,headX:.55},headRef,headCfg),headCfg),'Move slightly right');
assert.equal(headGuideHint(evaluateHeadPose({...neutral,headY:.55},headRef,headCfg),headCfg),'Move slightly up');
assert.equal(headGuideHint(null,headCfg),'Keep one face visible to the camera');
for(const s of [reading,pro,scene]){
  assert.equal(s.components['5'].parameters.find(p=>p.name==='headRealignmentGuide').value,'outline');
  assert.ok(s.components.root.messageHandlers[0].code.includes('calibration.headRealignmentGuide'));
}
console.log('Simplified head guide geometry, styles, hints and template options passed.');

const savedPrepGlobals={document:globalThis.document,window:globalThis.window};
try{
  const prepCalls=[];
  let mounted=null,setupButton=null;
  const prepNode=(tag)=>({tag,style:{},children:[],textContent:'',innerHTML:'',disabled:false,
    append(...xs){this.children.push(...xs);if(tag==='body')mounted=xs[0];},
    remove(){},setAttribute(){},
    insertAdjacentElement(_,el){this.adjacent=el;}});
  globalThis.document={body:prepNode('body'),createElement:tag=>prepNode(tag),fullscreenElement:null};
  globalThis.window={addEventListener(){},removeEventListener(){}};
  const prepAdapter=new OpenEyeTrackLabAdapter({calibrationQualityGate:false});
  let releaseSdk;
  prepAdapter.loadSdk=()=>{prepCalls.push('load');return new Promise(resolve=>{releaseSdk=resolve;});};
  prepAdapter.initialize=async()=>{prepCalls.push('initialize');prepAdapter.sdk={defaultCalibrationConfig:()=>({})};prepAdapter.runtime={
    setConnectionState:async()=>{prepCalls.push('camera');return {};},
    runSetupProcedure:async()=>{prepCalls.push('calibrate');return {calibration:{},validation:{meanPx:10,pointResults:[{accuracyPx:10,samplesValid:20}]}};},
    hasCalibration:()=>true,getValidationMetrics:()=>({})};};
  // The attach hook begins a single preload before the setup screen shows.
  const prepComponent=mk('OET: Setup');
  prepAdapter.attach(prepComponent);
  const preload=prepAdapter.preloadPreparation();
  assert.equal(preload,prepAdapter.preloadPreparation());
  assert.deepEqual(prepCalls,['load']);
  assert.equal(mounted,null);
  const pending=prepAdapter.setup();
  await Promise.resolve();
  assert.equal(mounted,null); // no heading, button or partial instructions
  assert.equal(prepAdapter.runtime,undefined);
  releaseSdk({calibrationPreparationMarkup:()=>'<section>six tips</section>'});
  await preload;
  await Promise.resolve();
  assert.ok(mounted);
  const panel=mounted.children[0];
  setupButton=panel.children.find(x=>x.tag==='button');
  assert.ok(panel.children.some(x=>x.innerHTML.includes('six tips')));
  assert.deepEqual(prepCalls,['load']);
  assert.equal(setupButton.disabled,false);
  globalThis.document.addEventListener=()=>{};globalThis.document.removeEventListener=()=>{};
  await setupButton.onclick();await pending;
  assert.deepEqual(prepCalls,['load','initialize','camera','calibrate']);
  assert.equal(prepAdapter.setupAccepted,true);
  const unavailable=new OpenEyeTrackLabAdapter();
  unavailable.loadSdk=async()=>({});
  await assert.rejects(()=>unavailable.setup(),/Preparation guide unavailable/);
  assert.equal(unavailable.runtime,undefined);
  assert.equal(unavailable.preparationPromise,null);
  unavailable.loadSdk=async()=>({calibrationPreparationMarkup:()=>'<section>retry works</section>'});
  assert.equal(await unavailable.preloadPreparation(),'<section>retry works</section>');
  const empty=new OpenEyeTrackLabAdapter();
  empty.loadSdk=async()=>({calibrationPreparationMarkup:()=>''});
  await assert.rejects(()=>empty.preloadPreparation(),/Preparation guide is empty/);
}finally{Object.assign(globalThis,savedPrepGlobals);}
for(const s of [study,reading,pro,scene])assert.ok(s.components.root.messageHandlers.find(h=>h.message==='after:prepare').code.includes('adapter.mjs?v=0.4.21'));
console.log('Early shared preparation preload, atomic guide mounting, camera consent ordering and retry guards passed.');

assert.equal(new OpenEyeTrackLabAdapter().options.calibrationTargetProgress,'none');
assert.equal(new OpenEyeTrackLabAdapter({calibrationTargetProgress:'shade'}).options.calibrationTargetProgress,'shade');
assert.throws(()=>new OpenEyeTrackLabAdapter({calibrationTargetProgress:'animated'}),/Invalid calibrationTargetProgress/);
for(const s of [study,reading,pro,scene]){
  assert.equal(s.components['5'].parameters.find(p=>p.name==='calibrationTargetProgress').value,'none');
  assert.ok(s.components.root.messageHandlers.find(h=>h.message==='after:prepare').code.includes('calibration.calibrationTargetProgress'));
}
console.log('Optional static target progress setting and safe default passed.');


const fullPilot=JSON.parse(readFileSync(new URL('./templates/provo-full-reading-pilot.study.json',import.meta.url),'utf8'));
const fullBlock=fullPilot.components['reading-block'];
assert.equal(fullBlock.shuffle,true);
assert.deepEqual(fullBlock.children,Array.from({length:55},(_,i)=>'p'+(i+1)));
for(const comp of Object.values(fullPilot.components)){
  for(const id of comp.children??[])assert.ok(fullPilot.components[id]);
  for(const h of comp.messageHandlers??[])new AsyncFunction(h.code);
}
const decodeText=t=>t.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"');
let totalPages=0,yesCount=0;
const archiveText=[];
for(let n=1;n<=55;n++){
  const item=fullPilot.components['p'+n];
  assert.deepEqual(item.children,['-drift','-page1-fix','-reader','-question'].map(s=>'p'+n+s));
  const reader=fullPilot.components['p'+n+'-reader'];
  const pages=[...reader.content.matchAll(/<template data-oet-page="(\d+)">([\s\S]*?)<\/template>/g)];
  assert.equal(pages.length,Number(item.parameters.find(p=>p.name==='page_count').value));
  const text=[];
  for(const [_,index,html] of pages){
    const lines=[...html.matchAll(/<span class="oet-reading-line"[^>]*>(.*?)<\/span>/g)].map(m=>decodeText(m[1]));
    assert.ok(lines.length===2||lines.length===3);
    assert.ok(lines.every(l=>l.length<=31));
    text.push(...lines);
  }
  archiveText.push(text.join(' '));totalPages+=pages.length;
  if(fullPilot.components['p'+n+'-question'].correctResponse==='yes')yesCount++;
}
let archiveHash=2166136261;
for(const ch of archiveText.join('\n'))archiveHash=Math.imul(archiveHash^ch.charCodeAt(0),16777619)>>>0;
assert.equal(archiveHash,0x5a6769e8);
assert.equal(archiveText.join(' ').split(/\s+/).length,2745);
assert.equal(totalPages,213);
assert.equal(yesCount,27);
assert.equal(fullPilot.components['5'].parameters.find(p=>p.name==='breakEveryPassages').value,'11');
assert.ok(fullPilot.components.root.messageHandlers[0].code.includes('adapter.mjs?v=0.4.21'));
const blockOptions={every:11,total:55,points:9,repetitions:1,maxAttempts:2};
assert.throws(()=>new OpenEyeTrackLabAdapter({readingBreak:{...blockOptions,every:0}}),/Invalid reading break/);
assert.equal(new OpenEyeTrackLabAdapter().readingBreakConfig,null);

const savedBreakGlobals={document:globalThis.document,window:globalThis.window};
try{
  let overlay=null;
  const el=(tag)=>({tag,style:{},children:[],textContent:'',disabled:false,append(...xs){this.children.push(...xs);if(tag==='body')overlay=xs[0];},remove(){},setAttribute(){}});
  globalThis.document={body:el('body'),createElement:el,querySelector:()=>null,hidden:false,fullscreenElement:null,addEventListener(){},removeEventListener(){}};
  globalThis.window={addEventListener(){},removeEventListener(){}};
  const pilot=new OpenEyeTrackLabAdapter({readingBreak:blockOptions,calibrationQualityGate:true});
  pilot.recording=true;
  let resets=0,stops=0,recalCount=0,trial=null;
  const beforeSamples=[{timestamp:1,trial:'earlier-reading'}];
  const rows=[];
  pilot.runtime={
    setTrial:id=>{trial=id;},sendMessage(){},
    getCalibrationConfig:()=>({points:13,repetitions:5,target:{shape:'bullseye'},adaptiveTargets:true}),
    runSetupProcedure:async({config})=>{
      assert.equal(pilot.inReadingBreak,true);
      assert.equal(config.points,9);assert.equal(config.repetitions,1);assert.equal(config.adaptiveTargets,false);
      recalCount++;
      return {calibration:{id:'new-'+recalCount},validation:{meanPx:50,precisionRmsS2SPx:8,dataLoss:0,points:9,pointResults:Array.from({length:9},()=>({accuracyPx:50,samplesExpected:21,samplesValid:21}))}};
    },
    hasCalibration:()=>true,startRecording(){resets++;},setRecordingState(){resets++;},stopRecording(){stops++;},getRecordingData:()=>beforeSamples
  };
  const component=mk('OET: Drift check');component.options.datastore={commit:r=>rows.push(r)};
  for(const slot of [1,11,13,22,24,55])assert.equal(await pilot.readingBreak(component,{slot}),true);
  for(const slot of [12,23,34,45]){
    const task=pilot.readingBreak(component,{slot,provo_item_id:99});
    const button=overlay.children[0].children.find(x=>x.tag==='button');
    await button.onclick();assert.equal(await task,true);
    assert.equal(trial,null);assert.equal(pilot.recording,true);
  }
  assert.equal(recalCount,4);assert.equal(resets,0);assert.equal(stops,0);
  assert.equal(pilot.runtime.getRecordingData()[0].trial,'earlier-reading');
  assert.deepEqual(pilot.readingBreakEvents.map(e=>e.completedPassages),[11,22,33,44]);
  assert.equal(rows.filter(r=>r.accepted).length,4);
  assert.equal(pilot.markers.filter(m=>m.title==='ET: Break recalibration'&&m.phase==='show').length,4);
  // Cancellation must not advance and must finalise earlier data.
  let partialSaved=false;
  pilot.finish=async store=>{partialSaved=true;assert.ok(store);assert.ok(pilot.incompleteReason);pilot.recording=false;};
  const cancelled=pilot.readingBreak(component,{slot:12});
  const stop=overlay.children[0].children.filter(x=>x.tag==='button')[1];
  stop.onclick();assert.equal(await cancelled,false);assert.equal(partialSaved,true);
}finally{Object.assign(globalThis,savedBreakGlobals);}
console.log('Full 55-item archive, page geometry, break scheduling, recalibration and recording preservation mock checks passed.');


// Practice and participant ID are opt-in components of the full pilot only.
assert.deepEqual(fullPilot.components.root.children,['prolific-id','1','5','practice-intro','guided-practice','practice-reading-intro','practice-reading','practice-1-feedback','practice-2-reading','practice-feedback','reading-block','4']);
assert.equal(fullPilot.components['guided-practice'].parameters.find(p=>p.name==='phase').value,'practice');
assert.equal(fullPilot.components['guided-reader'].parameters.find(p=>p.name==='practice_guided').value,'true');
assert.equal(fullPilot.components['practice-reading'].parameters.find(p=>p.name==='source_corpus').value,'Practice');
assert.ok(!fullPilot.components['practice-reading'].children.some(x=>x.includes('drift')));
assert.ok(fullPilot.components['prolific-id'].content.includes('name="prolific_id"'));
for(const [prefix,seq,id,answer] of [['practice','practice-reading',-2,'yes'],['practice-2','practice-2-reading',-3,'no']]){
  const s=fullPilot.components[seq];
  assert.equal(s.parameters.find(p=>p.name==='phase').value,'practice');
  assert.equal(s.parameters.find(p=>p.name==='provo_item_id').value,String(id));
  assert.equal(s.parameters.find(p=>p.name==='page_count').value,'2');
  assert.deepEqual(s.children,['-fix','-reader','-question'].map(s=>prefix+s));
  const pages=[...fullPilot.components[prefix+'-reader'].content.matchAll(/<template data-oet-page="(\d+)">([\s\S]*?)<\/template>/g)];
  assert.deepEqual(pages.map(p=>p[1]),['1','2']);
  for(const p of pages){
    const lines=[...p[2].matchAll(/<span class="oet-reading-line"[^>]*>(.*?)<\/span>/g)].map(m=>decodeText(m[1]));
    assert.equal(lines.length,3);
    assert.ok(lines.every(l=>l.length<=31));
  }
  assert.equal(fullPilot.components[prefix+'-question'].correctResponse,answer);
}
const savedPracticeGlobals={document:globalThis.document,location:globalThis.location};
try {
  let practiceKey=null,practiceEnds=0;
  const guide={textContent:''};
  const practiceRows=[];
  const practiceAdapter=new OpenEyeTrackLabAdapter();
  practiceAdapter.recording=true;
  practiceAdapter.runtime={setTrial(){},sendMessage(){}};
  const practiceReader={querySelectorAll:()=>fakePages,querySelector:s=>s==='[data-oet-practice-guide]'?guide:mount,hasAttribute:name=>name==='data-oet-word-aois'};
  const practiceScreen=mk('OET: Reading passage');
  practiceScreen.parameters={phase:'practice',practice_guided:true,source_corpus:'Practice',provo_item_id:-1};
  practiceScreen.options.el={querySelector:()=>practiceReader};
  practiceScreen.options.datastore={commit:r=>practiceRows.push(r)};
  practiceScreen.end=async()=>{practiceEnds++;await practiceScreen.emit('end');};
  globalThis.document={querySelector:()=>null,addEventListener:(event,h)=>{practiceKey=h;},removeEventListener:()=>{practiceKey=null;}};
  practiceAdapter.attach(practiceScreen);
  await practiceScreen.emit('show');
  const key=(k,repeat=false)=>practiceKey?.({key:k,repeat,preventDefault(){}});
  assert.ok(guide.textContent.includes('Right Arrow'));
  key('ArrowLeft');key('ArrowRight',true);assert.equal(practiceRows.length,0);
  key('ArrowRight');assert.ok(guide.textContent.includes('Left Arrow'));
  key('ArrowRight');assert.equal(practiceRows.length,1);assert.equal(practiceEnds,0);
  key('ArrowLeft');key('ArrowRight');key('ArrowRight');
  assert.equal(practiceEnds,1);assert.equal(practiceKey,null);
  assert.deepEqual(practiceRows.map(r=>r.page),[1,2,1,2]);
  assert.ok(practiceRows.every(r=>r.phase==='practice'&&r.passage_order===null&&r.practice_order===1));
  assert.ok(practiceAdapter.markers.every(m=>m.practice===true&&m.title==='ET: Practice page'));
  assert.equal(practiceAdapter.readingPassageCounter,0);assert.equal(practiceAdapter.driftSlot,0);
  // Free practice uses normal navigation, and the first experimental page remains order 1.
  for(const [phase,item] of [['practice',-2],['practice',-3],['experimental',4]]){
    const p=mk('OET: Reading passage');
    p.parameters={phase,source_corpus:phase==='practice'?'Practice':'Provo',provo_item_id:item};
    p.options.el={querySelector:()=>reader};
    p.options.datastore={commit:r=>practiceRows.push(r)};
    p.end=async()=>{await p.emit('end');};
    practiceAdapter.attach(p);await p.emit('show');
    key('ArrowRight');key('ArrowRight');
  }
  assert.equal(practiceAdapter.readingPassageCounter,1);
  assert.equal(practiceAdapter.practicePassageCounter,3);
  assert.deepEqual(practiceRows.filter(r=>r.phase==='practice').map(r=>r.practice_order),[1,1,1,1,2,2,3,3]);
  assert.equal(practiceRows.at(-1).passage_order,1);
  assert.equal(practiceRows.at(-1).phase,'experimental');
  assert.equal(practiceAdapter.driftSlot,0);
  // ID form: no automatic advance, reject empty/whitespace IDs, save confirmed ID once.
  for(const supplied of ['abc123','']){
    globalThis.location={search:supplied?'?PROLIFIC_PID='+supplied:''};
    const idAdapter=new OpenEyeTrackLabAdapter();
    const input={value:'',focus(){}},status={textContent:''},button={disabled:false};
    let submit=null,idEnds=0;
    const form={querySelector:s=>s.startsWith('input')?input:s.startsWith('button')?button:status,addEventListener:(e,h)=>{submit=h;},removeEventListener:()=>{submit=null;}};
    const screen=mk('OET: Prolific ID');screen.options.el={querySelector:()=>form};
    screen.end=async()=>{idEnds++;await screen.emit('end');};
    idAdapter.attach(screen);await screen.emit('show');
    assert.equal(input.value,supplied);assert.equal(idEnds,0);
    input.value=' ';submit({preventDefault(){}});assert.equal(idEnds,0);
    input.value='two words';submit({preventDefault(){}});assert.equal(idEnds,0);
    input.value=supplied||'manual123';const submitOnce=submit;
    submitOnce({preventDefault(){}});submitOnce({preventDefault(){}});
    assert.equal(idEnds,1);assert.equal(submit,null);
    assert.equal(idAdapter.prolificId,input.value);assert.equal(screen.data.prolific_id,input.value);
    assert.equal(screen.data.prolific_id_source,supplied?'url_confirmed':'manual');
    assert.equal(screen.data.oet_session_id,idAdapter.sessionId);
  }
}finally{Object.assign(globalThis,savedPracticeGlobals);}
console.log('Guided navigation, separate practice numbering, and confirmed Prolific ID checks passed.');

assert.equal(new OpenEyeTrackLabAdapter().options.blinkDetection,true);
assert.equal(new OpenEyeTrackLabAdapter({blinkDetection:false}).options.blinkDetection,false);
assert.throws(()=>new OpenEyeTrackLabAdapter({blinkDetection:'false'}),/blinkDetection/);
assert.equal(fullPilot.components['5'].parameters.find(p=>p.name==='blinkDetection').value,'true');
assert.ok(fullPilot.components.root.messageHandlers[0].code.includes('blinkDetection: calibration.blinkDetection'));
console.log('EAR standard-profile export, separate event chunks and opt-out checks passed.');

assert.equal(new OpenEyeTrackLabAdapter().options.operatingMode,'normal');
assert.equal(new OpenEyeTrackLabAdapter({recordingProfile:'diagnostic'}).options.operatingMode,'dev');
assert.throws(()=>new OpenEyeTrackLabAdapter({operatingMode:'normal',recordingProfile:'diagnostic'}),/requires dev/);
const modeSelection=prepareSampleExport([{timestamp:1,validationId:1,elgSequenceId:2,elgAcquisitionTimestampMs:0,elgProcessedTimestampMs:1,headX:.5,pupilLeft:.01}]);
for(const key of ['validationId','elgSequenceId','elgAcquisitionTimestampMs','elgProcessedTimestampMs','headX','pupilLeft'])assert.ok(modeSelection.schema.columns.includes(key));

assert.throws(()=>new OpenEyeTrackLabAdapter({frameBufferCapacity:0}),/capacity/i);
assert.throws(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'invalid'}),/frameAcquisition/);

assert.throws(()=>new OpenEyeTrackLabAdapter({samplingStrategy:'elg-result'}),/requires buffered/);
assert.throws(()=>new OpenEyeTrackLabAdapter({samplingStrategy:'invalid'}),/samplingStrategy/);

const {resolveCameraGateOptions,measureCameraDelivery,evaluateCameraDelivery}=await import('./adapter.mjs');
assert.deepEqual(resolveCameraGateOptions(),{enabled:false,minFps:25,durationMs:5000});
assert.deepEqual(resolveCameraGateOptions({cameraQualityGate:true,cameraMinFps:18,cameraCheckDurationMs:3000}),{enabled:true,minFps:18,durationMs:3000});
for(const opts of [{cameraQualityGate:'true'},{cameraMinFps:0},{cameraCheckDurationMs:100}])assert.throws(()=>resolveCameraGateOptions(opts));
function simulatedCamera(hz,{gapEvery=0,duplicateEvery=0,hidden=false}={}){
 let count=0,media=0,presented=0,cancelled=new Set();
 const doc={hidden,addEventListener(){},removeEventListener(){}};
 return {ownerDocument:doc,requestVideoFrameCallback(cb){const id=++count;queueMicrotask(()=>{if(cancelled.has(id))return;const duplicate=duplicateEvery&&id%duplicateEvery===0;if(!duplicate)media+=1/hz;presented+=gapEvery&&id%gapEvery===0?2:1;cb(id*1000/hz,{mediaTime:media,presentedFrames:presented});});return id;},cancelVideoFrameCallback(id){cancelled.add(id);}};
}
const fast=await measureCameraDelivery(simulatedCamera(30),{durationMs:2000});
const slow=await measureCameraDelivery(simulatedCamera(20),{durationMs:2000});
assert.ok(Math.abs(fast.fps-30)<0.001);
assert.ok(Math.abs(slow.fps-20)<0.001);
assert.equal(evaluateCameraDelivery(fast,25),true);
assert.equal(evaluateCameraDelivery(slow,25),false);
const gaps=await measureCameraDelivery(simulatedCamera(30,{gapEvery:5,duplicateEvery:10}),{durationMs:2000});
assert.ok(gaps.browserPresentedGaps>0&&gaps.duplicates>0&&gaps.fps<30);
assert.equal((await measureCameraDelivery(simulatedCamera(30,{hidden:true}),{durationMs:2000})).reason,'tab_not_visible');
assert.equal((await measureCameraDelivery({},{durationMs:2000})).valid,false);
const abort=new AbortController();abort.abort();
await assert.rejects(measureCameraDelivery(simulatedCamera(30),{durationMs:2000,signal:abort.signal}),/cancelled/);
assert.equal(exportedMeta.cameraQualityGate.enabled,false);
const blocked=new OpenEyeTrackLabAdapter({cameraQualityGate:true});assert.throws(()=>blocked.start(),/camera quality check/i);
const gateParams=loadTemplate('provo-large-print-reading').components['5'].parameters;
assert.deepEqual(gateParams.slice(-3).map(x=>[x.name,x.value,x.type]),[['cameraQualityGate','false','boolean'],['cameraMinFps','25','number'],['cameraCheckDurationMs','5000','number']]);
console.log('Optional pre-calibration camera delivery gate: settings, 30/20 Hz, duplicates, gaps, hidden tab, unsupported browser, abort and recording block checks passed.');

// Dedicated gate replaces preparation content, restores it on both success and failure,
// and does nothing when disabled. Minimal DOM mock models moving the existing status node.
{
 const oldDocument=globalThis.document;
 const element=(tag,text='')=>({tag,textContent:text,style:{cssText:''},hidden:false,children:[],parent:null,scrollTop:99,focus(){this.focused=true;},append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}},remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}});
 globalThis.document={createElement:tag=>element(tag)};
 try{
  const check=new OpenEyeTrackLabAdapter({cameraQualityGate:true,cameraCheckDurationMs:2000});
  check.runtime={};check.camera={frameRate:30};check.video=simulatedCamera(30);
  const panel=element('div'),status=element('p'),guide=element('div'),start=element('button'),end=element('button');
  panel.append(guide,start,end,status);
  const promise=check.runCameraQualityGate(panel,status,[guide,start,end]);
  assert.ok([guide,start,end].every(el=>el.hidden));
  assert.equal(panel.scrollTop,0);
  assert.equal(status.parent.children[0].textContent,'Camera frame-rate check');
  await promise;
  assert.ok(check.cameraGateAccepted);
  assert.ok([guide,start,end].every(el=>!el.hidden));
  assert.equal(status.parent,panel);
  check.cameraGateAccepted=false;check.video=simulatedCamera(20);
  const failure=check.runCameraQualityGate(panel,status,[guide,start,end]);
  // Wait until the simulated measurement finishes and its retry/end buttons are mounted.
  for(let i=0;i<200&&!status.parent.children.at(-1).children.length;i++)await Promise.resolve();
  assert.ok([guide,start,end].every(el=>el.hidden));
  const controls=status.parent.children.at(-1);
  assert.equal(controls.children[0].textContent,'Check again');
  assert.equal(controls.children[1].textContent,'End session');
  assert.equal(status.textContent,'20.0 frames/s');
  controls.children[1].onclick();
  await assert.rejects(failure,/Participant ended/);
  assert.ok([guide,start,end].every(el=>!el.hidden));
  assert.equal(status.parent,panel);
  const disabled=new OpenEyeTrackLabAdapter();
  await disabled.runCameraQualityGate(panel,status,[guide,start,end]);
  assert.ok([guide,start,end].every(el=>!el.hidden));
 }finally{globalThis.document=oldDocument;}
}
console.log('Dedicated camera gate screen, preparation restoration and disabled path passed.');

for(const template of [study,pro,reading,scene,fullPilot]){
 const params=Object.fromEntries(template.components['5'].parameters.map(p=>[p.name,p.value]));
 assert.equal(params.elgExecution,'main');assert.equal(params.elgPreprocessing,'paired');
 assert.equal(params.frameAcquisition,'stream-worker');assert.equal(params.samplingStrategy,'elg-result');assert.equal(params.frameBufferCapacity,'1');assert.equal(params.frameBufferOverflow,'drop-oldest');assert.notEqual(params.cameraQualityGate,'true');assert.equal(params.operatingMode,'normal');assert.equal(params.recordingProfile,'standard');assert.equal(params.timingDiagnostics,'false');
 const hook=template.components.root.messageHandlers.find(h=>h.message==='after:prepare').code;
 assert.ok(hook.includes("elgExecution: calibration.elgExecution ?? 'main'"));assert.ok(hook.includes("elgPreprocessing: calibration.elgPreprocessing ?? 'paired'"));
 assert.ok(hook.includes("frameAcquisition: calibration.frameAcquisition ?? 'stream-worker'"));
 assert.ok(hook.includes("samplingStrategy: calibration.samplingStrategy ?? 'elg-result'"));assert.ok(hook.includes('frameBufferCapacity: calibration.frameBufferCapacity ?? 1'));
}
console.log('All five preview templates default to stream-worker result-driven recording, gate remains off.');

assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',frameBufferCapacity:1}));
assert.throws(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker'}),/stream-worker requires/);
assert.throws(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',frameBufferOverflow:'drop-newest'}),/stream-worker requires/);

assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',elgExecution:'worker'}));
assert.throws(()=>new OpenEyeTrackLabAdapter({elgExecution:'worker'}),/ELG worker requires/);
assert.throws(()=>new OpenEyeTrackLabAdapter({elgExecution:'invalid'}),/elgExecution/);

assert.equal(reading.components['5'].parameters.find(p=>p.name==='elgExecution').value,'main');

assert.equal(reading.components['5'].parameters.find(p=>p.name==='elgPreprocessing').value,'paired');
assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter({elgPreprocessing:'paired'}));
assert.throws(()=>new OpenEyeTrackLabAdapter({elgPreprocessing:'bad'}),/elgPreprocessing/);

assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',elgExecution:'hybrid'}));
assert.throws(()=>new OpenEyeTrackLabAdapter({elgExecution:'hybrid'}),/ELG worker requires/);

const {assertMatchingBuild,assertExecutionMode}=await import('./adapter.mjs');
assert.doesNotThrow(()=>assertMatchingBuild('abc','abc'));
assert.throws(()=>assertMatchingBuild('abc','old'),/build mismatch/);
assert.throws(()=>assertExecutionMode({}, {elgExecution:'hybrid'}),/unavailable/);
assert.doesNotThrow(()=>assertExecutionMode({getFrameBufferDiagnostics:()=>({elgExecution:'hybrid',strategy:'stream-worker',samplingStrategy:'elg-result'})},{elgExecution:'hybrid',frameAcquisition:'stream-worker',samplingStrategy:'elg-result'}));

assert.doesNotThrow(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',elgExecution:'hybrid-pipeline',frameBufferCapacity:1}));
assert.throws(()=>new OpenEyeTrackLabAdapter({elgExecution:'hybrid-pipeline'}),/ELG worker requires/);
assert.throws(()=>new OpenEyeTrackLabAdapter({frameAcquisition:'stream-worker',samplingStrategy:'elg-result',elgExecution:'hybrid-pipeline',frameBufferCapacity:3}),/capacity 1|Capacity 1/);

assert.throws(()=>assertExecutionMode({}, {mediaPipeDelegate:'GPU'}),/MediaPipe GPU/);
assert.doesNotThrow(()=>assertExecutionMode({getFrameBufferDiagnostics:()=>({mediaPipe:{requested:'GPU',active:null}})}, {mediaPipeDelegate:'GPU'}));
assert.throws(()=>new OpenEyeTrackLabAdapter({mediaPipeDelegate:'invalid'}),/mediaPipeDelegate/);



for(const name of ['../openeyetrack-example.study.json','pro-anti-saccade.study.json','provo-large-print-reading.study.json','provo-full-reading-pilot.study.json','scene-viewing.study.json','provo-eyelink-validation.study.json','provo-eyelink-filter-timing.study.json']){
 const template=JSON.parse(readFileSync(new URL('./templates/'+name,import.meta.url),'utf8'));
 const expected=name.includes('filter-timing')?'none':'offline-adaptive';
 const params=Object.fromEntries(template.components['5'].parameters.map(p=>[p.name,p.value]));
 assert.equal(params.elgSmoothing,undefined);assert.equal(params.gazeFiltering,expected);
 if(name.includes('eyelink')){assert.equal(params.gazeModel,'gam');assert.equal(params.recordingProfile,'diagnostic');}
 const hook=template.components.root.messageHandlers.find(h=>h.message==='after:prepare').code;
 assert.ok(hook.includes("gazeFiltering: calibration.gazeFiltering ?? '"+expected+"'"));
 assert.ok(!hook.includes('elgSmoothing:'));
 assert.ok(hook.includes('GAZE_FILTER_MODES_SUPPORTED'));
 for(const c of Object.values(template.components)){
  for(const id of c.children??[])assert.ok(template.components[id]);
  for(const h of c.messageHandlers??[])new AsyncFunction(h.code);
 }
}
assert.equal(OpenEyeTrackLabAdapter.FILTER_OPTIONS_SUPPORTED,true);
assert.equal(OpenEyeTrackLabAdapter.GAZE_FILTER_MODES_SUPPORTED,true);
assert.equal(new OpenEyeTrackLabAdapter().options.elgSmoothing,false);
assert.equal(new OpenEyeTrackLabAdapter().options.gazeFiltering,'offline-adaptive');
for(const mode of ['offline-adaptive','low-latency','balanced','none']){
 const adapter=new OpenEyeTrackLabAdapter({gazeFiltering:mode});
 assert.equal(adapter.options.gazeFiltering,mode);
 assert.equal(adapter.options.elgSmoothing,false);
 assert.throws(()=>assertExecutionMode({}, {gazeFiltering:mode}),/unavailable/);
 assert.doesNotThrow(()=>assertExecutionMode({getFrameBufferDiagnostics:()=>({gazeFiltering:mode})},{gazeFiltering:mode}));
}
assert.throws(()=>new OpenEyeTrackLabAdapter({gazeFiltering:'false'}),/gazeFiltering/);
assert.throws(()=>new OpenEyeTrackLabAdapter({elgSmoothing:'false'}),/Boolean/);
for(const key of ['elgSmoothing','gazeFiltering']){
 assert.throws(()=>assertExecutionMode({}, {[key]:false}),/unavailable/);
 assert.doesNotThrow(()=>assertExecutionMode({getFrameBufferDiagnostics:()=>({[key]:false})},{[key]:false}));
}
assert.equal(new OpenEyeTrackLabAdapter({gazeFiltering:true}).options.elgSmoothing,true);
assert.equal(new OpenEyeTrackLabAdapter({gazeFiltering:false}).options.elgSmoothing,true);
assert.equal(new OpenEyeTrackLabAdapter({elgSmoothing:false}).options.gazeFiltering,true);
assert.equal(new OpenEyeTrackLabAdapter({elgSmoothing:false,gazeFiltering:false}).options.elgSmoothing,false);
console.log('Unified gaze filtering modes, legacy compatibility and template defaults passed.');

// Advisory lighting check by default, opt-in low-rate monitoring, Boolean Builder options.
assert.equal(new OpenEyeTrackLabAdapter().options.lightingCheck,true);
assert.equal(new OpenEyeTrackLabAdapter().options.continuousLightingMonitoring,false);
assert.equal(new OpenEyeTrackLabAdapter({lightingCheck:false,continuousLightingMonitoring:true}).options.continuousLightingMonitoring,true);
for(const key of ['lightingCheck','continuousLightingMonitoring'])assert.throws(()=>new OpenEyeTrackLabAdapter({[key]:'true'}),/Boolean/);
for(const template of [study,pro,reading,scene,fullPilot,loadTemplate('provo-eyelink-validation'),loadTemplate('provo-eyelink-filter-timing')]){
  const params=Object.fromEntries(template.components['5'].parameters.map(p=>[p.name,p]));
  assert.equal(params.lightingCheck.value,'true');assert.equal(params.lightingCheck.type,'boolean');
  assert.equal(params.continuousLightingMonitoring.value,'false');assert.equal(params.continuousLightingMonitoring.type,'boolean');
  assert.ok(template.components.root.messageHandlers.find(h=>h.message==='after:prepare').code.includes('continuousLightingMonitoring: calibration.continuousLightingMonitoring ?? false'));
}
assert.throws(()=>assertExecutionMode({}, {continuousLightingMonitoring:true}),/lighting monitoring/);
assert.doesNotThrow(()=>assertExecutionMode({getContinuousLightingMonitoring:()=>true},{continuousLightingMonitoring:true}));
console.log('Lighting setup and continuous monitoring option checks passed.');
