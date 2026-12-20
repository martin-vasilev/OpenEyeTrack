import { LIGHTING_SETTINGS, type LightingCheck, type LightingCheckAttempt } from "../qc/LightingQuality";

/** Self-contained advisory setup screen. Uses only the existing, local camera stream. */
export async function showLightingCheck(
  source:HTMLVideoElement,
  measure:(signal:AbortSignal)=>Promise<LightingCheck>,
  record:(attempt:LightingCheckAttempt)=>void,
  cancelSignal?:AbortSignal
):Promise<boolean>{
  if(cancelSignal?.aborted)return false;
  const root=document.createElement("div");
  root.className="oet-lighting-check";
  root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","Lighting check");
  root.innerHTML=`<style>
  .oet-lighting-check{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;background:#f4f6f8;color:#172033;font:16px/1.45 system-ui,sans-serif;padding:18px;box-sizing:border-box}
  .oet-lighting-check *{box-sizing:border-box}
  .oet-lighting-check article{width:min(620px,100%);max-height:100%;overflow:auto;border:1px solid #dbe2ea;background:white;border-radius:18px;padding:24px;box-shadow:0 12px 48px #17203315}
  .oet-lighting-check h2{margin:0 0 8px;font-size:1.7rem}.oet-lighting-check p{margin:8px 0;color:#46546a}
  .oet-lighting-check video{width:100%;max-height:180px;object-fit:contain;transform:scaleX(-1);background:#111827;border-radius:9px}
  .oet-lighting-check .summary{font-size:1.3rem;font-weight:750;margin:12px 0}
  .oet-lighting-check .details{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}
  .oet-lighting-check .metric{border:1px solid #e2e8f0;padding:8px;border-radius:8px;font-size:13px}
  .oet-lighting-check .metric strong{display:block;font-size:16px}
  .oet-lighting-check footer{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
  .oet-lighting-check button{font:inherit;font-weight:650;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;color:#172033;background:white;cursor:pointer}
  .oet-lighting-check button.primary{color:white;background:#172033;border-color:#172033}
  .oet-lighting-check button.primary:hover:not(:disabled){background:#087f5b}.oet-lighting-check button:disabled{opacity:.45;cursor:default}
  .oet-lighting-check .privacy{font-size:12px}.oet-lighting-check [hidden]{display:none!important}
  </style><article><h2>Check your lighting</h2><p>Face the screen with both eyes visible. Use soft, even light from in front of you.</p>
  <video autoplay muted playsinline></video><div class="summary" role="status" aria-live="polite">Checking lighting…</div>
  <p class="advice"></p><div class="details" hidden></div><p class="privacy">Only numerical quality measures are retained. Camera images remain on your device and are not saved or uploaded.</p>
  <footer><button class="cancel" type="button">Cancel</button><button class="retry" type="button" disabled>Check again</button><button class="primary" type="button" disabled>Continue</button></footer></article>`;
  const q=<T extends HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
  const preview=q<HTMLVideoElement>("video"),summary=q<HTMLDivElement>(".summary"),advice=q<HTMLParagraphElement>(".advice"),details=q<HTMLDivElement>(".details");
  const cancel=q<HTMLButtonElement>(".cancel"),retry=q<HTMLButtonElement>(".retry"),proceed=q<HTMLButtonElement>(".primary");
  let result:LightingCheck|null=null,controller=new AbortController(),closed=false;
  const previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
  document.body.append(root);preview.srcObject=source.srcObject;void preview.play().catch(()=>{});cancel.focus();
  return new Promise<boolean>(resolve=>{
    const finish=(accepted:boolean)=>{
      if(closed)return;closed=true;controller.abort();cancelSignal?.removeEventListener("abort",cancelFromHost);
      if(result)record({...result,decision:accepted?"continue":"cancel"});
      preview.pause();preview.srcObject=null;root.remove();previousFocus?.focus();resolve(accepted);
    };
    const cancelFromHost=()=>finish(false);
    cancelSignal?.addEventListener("abort",cancelFromHost,{once:true});
    const run=async()=>{
      if(closed)return;
      controller.abort();controller=new AbortController();result=null;
      retry.disabled=proceed.disabled=true;details.hidden=true;summary.textContent="Checking lighting for a few seconds…";summary.style.color="";advice.textContent="";
      try{result=await measure(controller.signal);}catch{if(closed)return;}
      if(closed)return;
      if(!result||result.coverage<LIGHTING_SETTINGS.minimumSetupCoverage||result.meanLqi===null){
        summary.textContent="Lighting could not be reliably assessed";summary.style.color="#92400e";
        advice.textContent="Keep your face centred and visible, then check again. You can continue if needed.";
      }else{
        const score=Math.round(result.meanLqi),warnings:string[]=[];
        summary.textContent=`Lighting quality: ${score} / 100 (experimental)`;
        summary.style.color=score>=75?"#087f5b":"#92400e";
        if((result.meanExposure??100)<75)warnings.push("Improve lighting in front of your face; avoid strong backlighting.");
        if((result.meanUniformity??100)<75)warnings.push("Move the light towards the centre so both sides of your face are evenly illuminated.");
        if((result.meanContrastQuality??100)<75)warnings.push("Make sure your eyes are clearly visible and the camera is in focus.");
        if((result.meanClippingQuality??100)<75)warnings.push("Avoid harsh light, deep shadows and reflections around your eyes.");
        advice.textContent=warnings.join(" ")||"Lighting looks suitable. Keep the same conditions during the study.";
        details.replaceChildren();
        for(const [name,value] of [["Exposure",result.meanExposure],["Even illumination",result.meanUniformity],["Eye detail",result.meanContrastQuality],["Clipping / glare",result.meanClippingQuality]] as const){
          const item=document.createElement("div");item.className="metric";
          const label=document.createElement("span");label.textContent=name;
          const valueElement=document.createElement("strong");valueElement.textContent=value===null?"Unavailable":`${Math.round(value)} / 100`;
          item.append(label,valueElement);details.append(item);
        }
        details.hidden=false;
      }
      retry.disabled=proceed.disabled=false;proceed.textContent=result&&result.coverage>=LIGHTING_SETTINGS.minimumSetupCoverage&&(result.meanLqi??0)>=75?"Continue to calibration":"Continue anyway";
    };
    cancel.onclick=()=>finish(false);proceed.onclick=()=>finish(true);
    retry.onclick=()=>{if(result)record({...result,decision:"retry"});void run();};
    root.onkeydown=e=>{
      if(e.key==="Escape")finish(false);
      if(e.key==="Tab"){
        const available=[cancel,retry,proceed].filter(b=>!b.disabled);
        const index=available.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();available[(index+(e.shiftKey?-1:1)+available.length)%available.length].focus();
      }
    };
    void run();
  });
}
