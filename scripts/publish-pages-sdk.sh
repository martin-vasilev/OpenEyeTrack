#!/usr/bin/env bash
# Publish a packaged SDK and matching lab.js templates into one Pages channel.
set -euo pipefail
SOURCE="$1"
DEST="$2"
CHANNEL="$3"
VERSION=$(node -p "require('./$SOURCE/package.json').version")
mkdir -p "$DEST/sdk/$VERSION" "$DEST/integrations/labjs/templates/fonts"
cp -R "$SOURCE/dist-sdk/." "$DEST/sdk/$VERSION/"
cp "$SOURCE/LICENSE" "$DEST/sdk/$VERSION/LICENSE"
cp "$SOURCE/examples/labjs-pilot/index.html" "$DEST/integrations/labjs/index.html"
cp "$SOURCE/integrations/labjs/adapter.mjs" "$SOURCE/integrations/labjs/openeyetrack-example.study.json" "$DEST/integrations/labjs/"
cp "$SOURCE/integrations/labjs/templates/"*.study.json "$SOURCE/integrations/labjs/templates/index.html" "$DEST/integrations/labjs/templates/"
FONT_DIR="$DEST/integrations/labjs/templates/fonts"
curl --fail --location --retry 3 'https://raw.githubusercontent.com/fontsource/font-files/8d43b4d24a9be5cb5e958cb21cc0345df7bb542f/fonts/google/cascadia-mono/files/cascadia-mono-latin-400-normal.woff2' -o "$FONT_DIR/cascadia-mono-latin-400-normal.woff2"
curl --fail --location --retry 3 'https://raw.githubusercontent.com/fontsource/font-files/8d43b4d24a9be5cb5e958cb21cc0345df7bb542f/fonts/google/cascadia-mono/LICENSE' -o "$FONT_DIR/OFL.txt"
node "$SOURCE/integrations/labjs/templates/embed-reading-font.mjs" "$DEST/integrations/labjs/templates"
# Keep source templates portable and unchanged; rewrite only preview deployment copies.
if [[ "$CHANNEL" == preview ]]; then
  python3 - "$DEST" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1]) / "integrations" / "labjs"
base = "https://martin-vasilev.github.io/OpenEyeTrack/"
for p in [root / "adapter.mjs", *root.rglob("*.study.json")]:
    text = p.read_text()
    for segment in ("sdk/", "integrations/labjs/"):
        text = text.replace(base + segment, base + "dev/" + segment)
    p.write_text(text)
    assert base + "sdk/" not in text and base + "integrations/labjs/" not in text, p
PY
  python3 "$SOURCE/scripts/stamp-preview.py" "$SOURCE" "$DEST" "$VERSION"
elif [[ "$CHANNEL" != stable ]]; then
  echo "Unknown channel: $CHANNEL" >&2
  exit 1
fi
for file in pro-anti-saccade provo-large-print-reading provo-full-reading-pilot scene-viewing; do
  test -s "$DEST/integrations/labjs/templates/$file.study.json"
done
test -s "$DEST/integrations/labjs/adapter.mjs"
test -s "$DEST/integrations/labjs/openeyetrack-example.study.json"
test -s "$DEST/integrations/labjs/index.html"
test -s "$DEST/sdk/$VERSION/sdk-manifest.json"
test -s "$DEST/sdk/$VERSION/workers/face-landmarker.worker.js"
find "$DEST/sdk/$VERSION" -type f -size +100M -print
