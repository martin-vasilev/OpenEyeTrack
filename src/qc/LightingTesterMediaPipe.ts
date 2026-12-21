import { FilesetResolver } from "@mediapipe/tasks-vision";

/**
 * The lighting tester runs face detection synchronously in a document, so
 * MediaPipe injects its WASM loader using a classic <script> element.
 * Selecting its ES-module loader here fails to expose ModuleFactory.
 * The OET module workers intentionally retain their own ES-module loader.
 */
export function resolveLightingTesterFileset(pageUrl: string | URL) {
  const base = new URL("./", pageUrl);
  return FilesetResolver.forVisionTasks(new URL("mediapipe/wasm/", base).href.replace(/\/$/, ""), false);
}
