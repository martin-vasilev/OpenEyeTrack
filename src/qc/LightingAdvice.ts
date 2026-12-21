import type { LightingSummary } from "./LightingQuality";

/** Advisory actions, not an estimate of gaze error or a diagnosis of a light source. */
export function lightingAdvice(s: LightingSummary): string[] {
  if (s.meanLqi === null || s.coverage < .5) return [
    "Move so your whole face and both eyes are in the frame. Face the camera, keep your head level, and hold still for a few seconds.",
    "If your face is hard to see, turn on a soft light in front of you and check again."
  ];
  const advice: string[] = [];
  if ((s.meanExposure ?? 100) < 75) {
    if ((s.brightClipping ?? 0) > .01 || (s.eyeMedian ?? 0) > 175)
      advice.push("Your eye region may be too bright. Move the lamp farther away, diffuse direct light, or turn away from direct sunlight.");
    else
      advice.push("Your eye region may be too dark or lack usable exposure. Turn on a soft lamp in front of you; avoid sitting with a bright window or lamp behind you.");
  }
  if ((s.meanUniformity ?? 100) < 75)
    advice.push("One side of your face appears brighter than the other. Move the light towards the middle, behind or beside the screen, or add a soft fill light to the darker side. Keep your face pointing at the camera.");
  if ((s.meanContrastQuality ?? 100) < 75)
    advice.push("Eye detail is low. Clean the camera lens, check focus, and avoid shadows, reflections or hair covering your eyes.");
  if ((s.meanClippingQuality ?? 100) < 75) {
    if ((s.darkClipping ?? 0) > .02) advice.push("Deep shadows are visible near the eyes. Add diffuse front lighting rather than a bright light behind you.");
    if ((s.brightClipping ?? 0) > .01) advice.push("Bright glare or washed-out pixels are visible near the eyes. Avoid direct sunlight and harsh lamps; reposition or diffuse the light.");
  }
  return advice.length ? [...new Set(advice), "Wait a few seconds for the camera exposure to settle, then check again."] :
    ["Lighting looks suitable by this experimental check. Keep the same lighting and camera position during the study."];
}
