import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import { resolve } from "node:path";

let buildId = 'local';
try { buildId = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(); } catch { /* repository-independent build */ }
export default defineConfig({
  define: { __OET_BUILD_ID__: JSON.stringify(buildId) },
  build: {
    outDir: "dist-sdk",
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, "src/sdk/index.ts"),
      name: "OpenEyeTrackSDK",
      formats: ["es", "iife"],
      fileName: format => format === "es" ? "openeyetrack.es.js" : "openeyetrack.iife.js"
    }
  }
});
