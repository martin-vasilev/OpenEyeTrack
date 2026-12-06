import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OpenEyeTrackLabAdapter} from './adapter.mjs';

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
const mk = (title,content) => ({
  options:{title,content,el:{querySelector:()=>null}},data:{},hooks:{},
  on(event,fn){(this.hooks[event]??=[]).push(fn);},
  async emit(event,...args){for(const fn of this.hooks[event]??[]) await fn(...args);}
});
globalThis.document={querySelector:()=>null};
globalThis.window={crossOriginIsolated:false,removeEventListener(){}};
globalThis.innerWidth=1272;globalThis.innerHeight=681;globalThis.devicePixelRatio=1;
const adapter = new OpenEyeTrackLabAdapter({chunkSize:2});
const events=[], records=[];
const samples=[{timestamp:1},{timestamp:2},{timestamp:3}];
adapter.runtime={
  hasCalibration:()=>true, clearMessages(){events.length=0;}, setRecordingState(){},
  sendMessage(message){events.push({message});}, setTrial(id){this.trial=id;},
  stopRecording(){}, async drain(){}, getRecordingData:()=>samples, getMessages:()=>events, close(){}
};
adapter.sdk={summarizeRecordingBenchmark:()=>({effectiveHz:29})};
const a=mk('ET: Target'), b=mk('ET: Target'), skip=mk('Instructions');
const root=mk('root',[skip,mk('Loop',[a,b])]);
adapter.attach(root);adapter.attach(root);adapter.start();
for(const c of [skip,a,b]) {await c.emit('run');await c.emit('show',100);await c.emit('end');}
assert.equal(adapter.markers.length,6);
assert.notEqual(a.data.oet_component_id,b.data.oet_component_id);
assert.equal(skip.data.oet_component_id,undefined);
await adapter.finish({commit:r=>records.push(r)});
assert.equal(records.filter(r=>r.oet_record_type==='samples').length,2);
assert.deepEqual(records.filter(r=>r.oet_record_type==='samples').flatMap(r=>JSON.parse(r.oet_payload)),samples);
assert.equal(JSON.parse(records.at(-1).oet_payload).componentCount,2);
assert.equal(JSON.parse(records.at(-1).oet_payload).complete,true);
assert.equal(adapter.recording,false);
const setupAdapter = new OpenEyeTrackLabAdapter();
const setupScreen = mk('OET: Setup');
const calls = [];
setupAdapter.setup = async () => calls.push('calibrate');
setupAdapter.start = () => calls.push('start');
setupScreen.end = async () => calls.push('advance');
setupAdapter.attach(mk('root',[setupScreen]));
await setupScreen.emit('show');
await setupScreen.emit('show');
assert.deepEqual(calls,['calibrate','start','advance']);
console.log('Builder structure, handler syntax, marker, setup and datastore mock checks passed.');
