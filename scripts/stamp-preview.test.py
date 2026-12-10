"""Exercise actual preview publishing transformation without downloading models."""
from pathlib import Path
import json, shutil, subprocess, tempfile

root=Path(__file__).resolve().parents[1]
revision=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
with tempfile.TemporaryDirectory() as tmp:
    dest=Path(tmp)
    sdk=dest/"sdk/0.3.0"
    (sdk/"workers").mkdir(parents=True)
    for name in ("openeyetrack.es.js","openeyetrack.iife.js","sdk-manifest.json"):
        (sdk/name).write_text(revision)
    (sdk/"workers/elg-inference.worker.js").write_text("worker")
    lab=dest/"integrations/labjs"
    (lab/"templates").mkdir(parents=True)
    for src in [root/"integrations/labjs/adapter.mjs",root/"integrations/labjs/openeyetrack-example.study.json",*sorted((root/"integrations/labjs/templates").glob("*.study.json")),root/"integrations/labjs/templates/index.html"]:
        target=dest/src.relative_to(root)
        target.write_text(src.read_text().replace("https://martin-vasilev.github.io/OpenEyeTrack/sdk/","https://martin-vasilev.github.io/OpenEyeTrack/dev/sdk/").replace("https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/","https://martin-vasilev.github.io/OpenEyeTrack/dev/integrations/labjs/"))
    subprocess.run(["python3",str(root/"scripts/stamp-preview.py"),str(root),str(dest),"0.3.0"],check=True)
    manifest=json.loads((lab/"build.json").read_text())
    assert manifest["buildId"]==revision
    assert (sdk/"builds"/revision/"workers/elg-inference.worker.js").is_file()
    for path in [lab/"openeyetrack-example.study.json",*sorted((lab/"templates").glob("*.study.json"))]:
        relative=path.relative_to(lab)
        study=json.loads(path.read_text())
        code=next(h["code"] for h in study["components"]["root"]["messageHandlers"] if h["message"]=="after:prepare")
        assert "await import(oetBuild.adapterUrl)" in code
        assert "\n// OpenEyeTrack template built with "+revision in code
        assert (lab/"builds"/revision/relative).read_text()==path.read_text()
        pinned=json.loads((lab/"builds"/revision/"pinned"/relative).read_text())
        pinned_code=next(h["code"] for h in pinned["components"]["root"]["messageHandlers"] if h["message"]=="after:prepare")
        assert manifest["adapterUrl"] in pinned_code and "oetBuildManifestURL" not in pinned_code
        # Parse the complete generated script as an async function in Node.
        subprocess.run(["node","--input-type=module","-e","const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor; new AsyncFunction(process.argv[1]);",code],check=True)
    assert "/builds/"+revision+"/templates/provo-large-print-reading.study.json" in (lab/"templates/index.html").read_text()
print("Preview publisher transformation tests passed")
