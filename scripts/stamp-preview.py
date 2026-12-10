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
for p in lab.rglob("*.study.json"):
    value=p.read_text()
    value,n=re.subn(re.escape(root+"integrations/labjs/adapter.mjs")+r"(?:\?[^'\"\\\s]*)?",adapter_url,value)
    assert n>=1 and adapter_url in value,p
    json.loads(value)
    p.write_text(value)
manifest={"buildId":revision,"adapterUrl":adapter_url,"sdkBase":root+f"sdk/{version}/builds/{revision}/","templatesBase":root+"integrations/labjs/templates/","assetPolicy":"shared versioned model and WASM assets; revision-specific JavaScript and workers"}
(lab/"build.json").write_text(json.dumps(manifest,indent=2)+"\n")
# Give template downloads unique URLs automatically, including when the catalog itself was cached.
for p in [lab/"templates/index.html",lab/"index.html"]:
    if p.exists():
        html=p.read_text()
        html=re.sub(r'(href="[^"]+\.study\.json)(?:\?[^"]*)?"',lambda m:m[1]+"?build="+revision+'"',html)
        if p.name=="index.html" and p.parent.name=="templates":
            html=html.replace("</header>",f"<p>Development build <code>{revision[:12]}</code></p></header>")
        p.write_text(html)
print("Verified preview source revision",revision)
