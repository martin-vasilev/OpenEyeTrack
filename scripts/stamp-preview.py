"""Stamp preview code with the checked-out revision; never use main's adapter."""
from pathlib import Path
import json, re, shutil, subprocess, sys
source, dest, version = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
revision = subprocess.check_output(["git","-C",str(source),"rev-parse","HEAD"],text=True).strip()
assert re.fullmatch(r"[0-9a-f]{40}", revision)
root = "https://martin-vasilev.github.io/OpenEyeTrack/dev/"
sdk = dest / "sdk" / version
build = sdk / "builds" / revision
build.mkdir(parents=True,exist_ok=True)
for name in ("openeyetrack.es.js","openeyetrack.iife.js","workers","sdk-manifest.json"):
    src=sdk/name
    if src.is_dir(): shutil.copytree(src,build/name,dirs_exist_ok=True)
    else: shutil.copy2(src,build/name)
assert revision in (build/"openeyetrack.es.js").read_text(), "SDK revision mismatch"
lab=dest/"integrations/labjs"
adapter=lab/"adapter.mjs"
code=adapter.read_text()
code=code.replace("ADAPTER_BUILD_ID = 'unpublished'",f"ADAPTER_BUILD_ID = '{revision}'")
code=code.replace(root+f"sdk/{version}/",root+f"sdk/{version}/builds/{revision}/")
assert f"ADAPTER_BUILD_ID = '{revision}'" in code and f"builds/{revision}/" in code
adapter.write_text(code)
versioned=lab/"builds"/revision
versioned.mkdir(parents=True,exist_ok=True)
(versioned/"adapter.mjs").write_text(code)
adapter_url=root+f"integrations/labjs/builds/{revision}/adapter.mjs"
# Pin all published templates to the exact adapter, without changing source templates.
for p in [lab/"openeyetrack-example.study.json", *sorted((lab/"templates").glob("*.study.json"))]:
    value=p.read_text()
    value,n=re.subn(re.escape(root+"integrations/labjs/adapter.mjs")+r"(?:\?[^'\"\\\s]*)?",adapter_url,value)
    assert n>=1 and adapter_url in value,p
    study=json.loads(value)
    # Keep a revision-pinned copy for reproducibility and a revision-specific
    # download of the latest-dev template to bypass stale catalog/download caches.
    relative=p.relative_to(lab)
    pinned=versioned/"pinned"/relative
    pinned.parent.mkdir(parents=True,exist_ok=True)
    pinned.write_text(value)
    hook=next(h for h in study["components"]["root"]["messageHandlers"] if h["message"]=="after:prepare")
    original="const { OpenEyeTrackLabAdapter } = await import('"+adapter_url+"');"
    assert original in hook["code"],p
    loader="""const oetBuildManifestURL = new URL('https://martin-vasilev.github.io/OpenEyeTrack/dev/integrations/labjs/build.json');
oetBuildManifestURL.searchParams.set('request', String(Date.now()) + '-' + Math.random().toString(36).slice(2));
const oetBuildResponse = await fetch(oetBuildManifestURL, {cache:'no-store'});
if (!oetBuildResponse.ok) throw new Error('OpenEyeTrack development manifest unavailable. No trials will run.');
const oetBuild = await oetBuildResponse.json();
if (!/^[0-9a-f]{40}$/.test(oetBuild.buildId) || oetBuild.adapterUrl !== 'https://martin-vasilev.github.io/OpenEyeTrack/dev/integrations/labjs/builds/' + oetBuild.buildId + '/adapter.mjs') throw new Error('Invalid OpenEyeTrack development manifest. No trials will run.');
const oetModule = await import(oetBuild.adapterUrl);
if (oetModule.ADAPTER_BUILD_ID !== oetBuild.buildId) throw new Error('OpenEyeTrack adapter build mismatch. No trials will run.');
const { OpenEyeTrackLabAdapter } = oetModule;"""
    hook["code"]=hook["code"].replace(original,loader)
    # Embed the revision that produced the template, separately from the
    # revision resolved at runtime; post-deployment check verifies this.
    study["components"]["root"]["messageHandlers"]=[{**h,"code":h["code"]+"\n// OpenEyeTrack template built with "+revision+"; pinned adapter: "+adapter_url} if h is hook else h for h in study["components"]["root"]["messageHandlers"]]
    value=json.dumps(study,ensure_ascii=False,indent=2)+"\n"
    json.loads(value)
    assert '\n// OpenEyeTrack template built with ' in next(h for h in json.loads(value)['components']['root']['messageHandlers'] if h['message']=='after:prepare')['code']
    p.write_text(value)
    latest=versioned/relative
    latest.parent.mkdir(parents=True,exist_ok=True)
    latest.write_text(value)
manifest={"buildId":revision,"adapterUrl":adapter_url,"sdkBase":root+f"sdk/{version}/builds/{revision}/","templatesBase":root+"integrations/labjs/templates/","assetPolicy":"shared versioned model and WASM assets; revision-specific JavaScript and workers"}
(lab/"build.json").write_text(json.dumps(manifest,indent=2)+"\n")
# Give template downloads unique URLs automatically, including when the catalog itself was cached.
for p in [lab/"templates/index.html",lab/"index.html"]:
    if p.exists():
        html=p.read_text()
        html=re.sub(r'(href=")([^"]+\.study\.json)(?:\?[^"]*)?"',lambda m:m[1]+root+"integrations/labjs/builds/"+revision+"/"+("templates/" if p.parent.name=="templates" else "")+m[2]+'"',html)
        if p.name=="index.html" and p.parent.name=="templates":
            html=html.replace("</header>",f"<p>Development build <code>{revision[:12]}</code></p></header>")
        p.write_text(html)
print("Verified preview source revision",revision)
