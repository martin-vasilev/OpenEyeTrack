import {defineConfig} from "vite";
import {resolve} from "node:path";
export default defineConfig({build:{outDir:"dist-sdk/workers",emptyOutDir:false,lib:{entry:resolve(__dirname,"src/features/ElgInference.worker.ts"),formats:["es"],fileName:()=>"elg-inference.worker.js"},rollupOptions:{output:{inlineDynamicImports:true}}}});
