/**
 * OpenEyeTrack lab.js adapter, preview 0.1.0 (lab.js 20.2.4 / Experiment API v1).
 * No upload endpoint is hard-coded. Records go into the host study datastore.
 */
export const ADAPTER_VERSION = '0.1.0';
const DEFAULT_BASE = 'https://martin-vasilev.github.io/OpenEyeTrack/sdk/0.3.0/';
const now = () => performance.timeOrigin + performance.now();
function node(tag, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}
export class OpenEyeTrackLabAdapter {
  constructor(options = {}) {
    this.options = {sdkBase: DEFAULT_BASE, preset:'full', titlePrefix:'ET:', setupTitle:'OET: Setup', chunkSize:200, maxValidationPx:null, ...options};
    if (!Number.isInteger(this.options.chunkSize) || this.options.chunkSize < 1) throw new Error('Invalid chunkSize');
    this.sessionId = crypto.randomUUID();
    this.markers = [];
    this.counter = 0;
    this.recording = false;
    this.attached = new WeakSet();
    this.pagehide = () => this.close();
  }
  async initialize() {
    if (this.runtime) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Webcam requires HTTPS or localhost and camera permission.');
    const base = new URL(this.options.sdkBase, location.href);
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    this.base = base.href;
    const sdk = await import(new URL('openeyetrack.es.js',base).href);
    if (String(sdk.OPEN_EYE_TRACK_API_VERSION) !== '1') throw new Error('Unsupported OpenEyeTrack Experiment API');
    this.sdk = sdk;
    const worker = new URL('workers/face-landmarker.worker.js',base);
    // Worker constructor requires a same-origin entry. The blob imports the
    // packaged module via CORS; the SDK passes absolute model and WASM URLs.
    const assets = {};
    if (worker.origin !== location.origin) {
      this.workerBlob = URL.createObjectURL(new Blob(['import '+JSON.stringify(worker.href)+';'],{type:'text/javascript'}));
      assets.faceLandmarkerWorkerUrl = this.workerBlob;
    }
    const video = this.video = node('video');
    video.autoplay = true; video.muted = true; video.playsInline = true;
    video.style.cssText = 'position:fixed;left:-10000px;top:0;width:240px;height:180px;pointer-events:none;';
    document.body.append(video);
    this.runtime = new sdk.OpenEyeTrackRuntime({video,assetBaseUrl:base.href,assets});
    window.addEventListener('pagehide',this.pagehide);
  }
  async setup() {
    // User gesture and a visible error rather than silently proceeding.
    const overlay = node('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:white;color:#172033;display:grid;place-items:center;padding:24px;';
    const panel = node('div');
    panel.style.cssText = 'max-width:580px;font:18px system-ui;text-align:center;';
    const title = node('h2','Webcam eye-tracking setup');
    const text = node('p','This example estimates gaze locally from your webcam. Click to allow camera access and follow the calibration targets. No video is saved by this adapter.');
    const button = node('button','Start camera and calibration');
    const status = node('p');
    status.setAttribute('role','status');
    panel.append(title,text,button,status); overlay.append(panel); document.body.append(overlay);
    await new Promise((resolve,reject) => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          status.textContent = 'Loading eye tracker…';
          await this.initialize();
          this.camera = await this.runtime.setConnectionState(true,{frameRate:60});
          overlay.remove();
          const config = this.sdk.defaultCalibrationConfig();
          if (this.options.preset === 'quick') Object.assign(config,{points:5,repetitions:1,settleMs:400,sampleMs:700});
          this.setupResult = await this.runtime.runSetupProcedure({ui:'default',config});
          this.validation = this.runtime.getValidationMetrics();
          if (!this.runtime.hasCalibration() || !this.validation) throw new Error('Calibration or validation failed');
          if (this.options.maxValidationPx != null && !(this.validation.meanPx <= this.options.maxValidationPx)) throw new Error('Validation exceeded the configured error threshold; reload to retry.');
          resolve();
        } catch (error) {
          this.close();
          status.textContent = 'Eye-tracking setup failed: '+String(error)+'. Reload to retry. No experimental trials will run.';
          button.remove(); document.body.append(overlay);
          console.error(error); reject(error);
        }
      };
    });
  }
  start() {
    if (!this.runtime?.hasCalibration()) throw new Error('Calibrate before recording');
    this.runtime.clearMessages();
    this.runtime.setRecordingState(true);
    this.recording = true;
    this.runtime.sendMessage('RECORDING_START');
  }
  marker(component, id, phase, frameTime=null) {
    const timestamp = now();
    const marker = {id,phase,title:component.options.title ?? '',timestamp,performanceMs:timestamp-performance.timeOrigin,frameTimeMs:frameTime};
    if (phase === 'show') {
      const target = component.options.el?.querySelector?.('[data-oet-target]') ?? document.querySelector('[data-labjs-section="main"] [data-oet-target]');
      if (target) {
        const r = target.getBoundingClientRect();
        marker.target = {x:r.x+r.width/2,y:r.y+r.height/2,width:r.width,height:r.height};
      }
    }
    this.markers.push(marker);
    this.runtime.sendMessage('COMPONENT_'+phase.toUpperCase()+' '+id);
  }
  attach(root) {
    // Run after root preparation: loop clones are now in options.content,
    // not the unexecuted template. No per-screen scripts needed.
    const visit = component => {
      if (!component || typeof component.on !== 'function' || this.attached.has(component)) return;
      this.attached.add(component);
      const content = component.options.content;
      const children = Array.isArray(content) ? content.filter(c=>c && typeof c.on==='function') : (content && typeof content.on==='function' ? [content] : []);
      if (children.length) { children.forEach(visit); return; }
      // A dedicated setup screen can follow ordinary consent/instruction screens.
      // Do not await calibration in before:run, which would delay rendering
      // with a stale frame timestamp. This screen has no timeout or responses.
      if (component.options.title === this.options.setupTitle) {
        let started = false;
        component.on('show', async () => {
          if (started) return;
          started = true;
          try {
            await this.setup();
            this.start();
            await component.end('eye-tracking setup complete');
          } catch (error) {
            // The setup UI displays a blocking error and closes the camera.
            console.error('OpenEyeTrack setup aborted',error);
          }
        });
        return;
      }
      if (!String(component.options.title ?? '').startsWith(this.options.titlePrefix)) return;
      let id = null;
      component.on('run', () => {
        if (!this.recording) return;
        id = this.sessionId+':'+(++this.counter);
        component.data.oet_component_id = id;
        component.data.oet_session_id = this.sessionId;
        this.runtime.setTrial(id);
        this.marker(component,id,'run');
      });
      component.on('show', frameTime => {
        if (this.recording && id) this.marker(component,id,'show',frameTime);
      });
      component.on('end', () => {
        if (!this.recording || !id) return;
        this.marker(component,id,'end');
        this.runtime.setTrial(null);
        id = null;
      });
    };
    visit(root);
  }
  async finish(store) {
    if (!this.recording) throw new Error('No active recording');
    try {
      this.runtime.sendMessage('RECORDING_END');
      this.runtime.stopRecording();
      this.recording = false;
      await this.runtime.drain();
      const samples = this.runtime.getRecordingData();
      const messages = this.runtime.getMessages();
      const metadata = {adapterVersion:ADAPTER_VERSION,sdkApi:'1',sdkBase:this.base,sessionId:this.sessionId,setup:this.setupResult,validation:this.validation,camera:this.camera,benchmark:this.sdk.summarizeRecordingBenchmark(samples),viewport:[innerWidth,innerHeight],devicePixelRatio,crossOriginIsolated:window.crossOriginIsolated,timeOrigin:performance.timeOrigin};
      this.result = {metadata,samples,messages,markers:this.markers};
      // Commit before root completion, so native lab.js transmit / JATOS
      // export sees gaze records in the same data array as behavioural rows.
      const commit = (kind, index, payload) => store.commit({oet_record_type:kind,oet_session_id:this.sessionId,oet_chunk_index:index,oet_payload:JSON.stringify(payload)});
      commit('metadata',0,metadata);
      for (const [kind,items] of [['samples',samples],['messages',messages],['markers',this.markers]]) {
        for (let i=0;i<items.length;i+=this.options.chunkSize) commit(kind,i/this.options.chunkSize,items.slice(i,i+this.options.chunkSize));
      }
      commit('summary',0,{sampleCount:samples.length,messageCount:messages.length,markerCount:this.markers.length,componentCount:this.counter,complete:samples.length>0});
      if (!samples.length) console.error('OpenEyeTrack recorded no gaze samples');
      return this.result;
    } finally { this.close(); }
  }
  getRecordingData() { return this.result?.samples ?? []; }
  sendMessage(text) { if (this.recording) this.runtime.sendMessage(String(text)); }
  close() {
    this.recording = false;
    this.runtime?.close();
    this.video?.remove();
    if (this.workerBlob) URL.revokeObjectURL(this.workerBlob);
    this.workerBlob = null;
    window.removeEventListener('pagehide',this.pagehide);
  }
}
