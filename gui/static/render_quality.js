// Rendering closer to a game engine (Unreal), within what CesiumJS offers:
// - HDR with the PBR Neutral tonemapper (highlights roll off instead of clipping;
//   ACES was tried — it darkens and desaturates our calibrated material colours);
//   the sky's own light dimmed to match (HDR alone washes it out white);
// - exposure that opens up after dark (setExposure, a simple eye adaptation
//   driven by time_of_day.js's night factor);
// - sky light: Cesium's dynamic environment map lights the models from the sky
//   as the sun moves (on by default; city_tilesets.js makes it refresh often);
//   the atmosphere takes the real sun, so dusk ambient turns warm, then blue;
// - distance haze (fog);
// - Night glow (setNightGlow): bloom after dusk, so lit windows and lamps glow.
//   Ambient occlusion was tried and dropped (Matthew: "just makes it noisy"):
//   Cesium 1.130's HBAO samples with per-pixel random directions and has no
//   blur pass, so the noise can't be tuned away; it also rendered black
//   together with bloom.
// Not possible in CesiumJS: bounced light (Lumen-style GI), point lights,
// volumetric clouds.
/* global Cesium */

const BLOOM = { contrast: 180, brightness: -0.6, delta: 1.0, sigma: 3.78, stepSize: 1.0 };  // -0.3 / 128 hazed whole walls yellow
const EXPOSURE = { day: 1.0, night: 1.3 };            // 2.2 made night look like day
const SKY_LIGHT = 20;                                 // Cesium's 50 is tuned for LDR

export function applyRendering(viewer) {
  const scene = viewer.scene;
  if (scene.highDynamicRangeSupported) scene.highDynamicRange = true;
  scene.postProcessStages.tonemapper = Cesium.Tonemapper.PBR_NEUTRAL;
  if (scene.highDynamicRange && scene.skyAtmosphere) scene.skyAtmosphere.atmosphereLightIntensity = SKY_LIGHT;
  scene.postProcessStages.exposure = EXPOSURE.day;
  scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.SUNLIGHT;
  scene.fog.enabled = true;
  scene.fog.density = 2.0e-4;
  scene.fog.minimumBrightness = 0.03;
}

const state = new WeakMap();                          // viewer → {glow, night}

function updateEffects(viewer) {
  const st = state.get(viewer) ?? { glow: false, night: 0 };
  const pp = viewer.scene.postProcessStages;
  pp.ambientOcclusion.enabled = false;
  pp.bloom.enabled = st.glow && st.night >= 0.5;   // by day bloom only hazes the walls
  Object.assign(pp.bloom.uniforms, BLOOM, { glowOnly: false });
  viewer.scene.requestRender();
}

/** Night glow on / off (bloom after dusk). */
export function setNightGlow(viewer, on) {
  state.set(viewer, { ...(state.get(viewer) ?? { night: 0 }), glow: on });
  updateEffects(viewer);
}

/** night 0 (day) – 1 (night): the eye adapts (exposure); night glow follows. */
export function setExposure(viewer, night) {
  viewer.scene.postProcessStages.exposure = EXPOSURE.day + (EXPOSURE.night - EXPOSURE.day) * night;
  state.set(viewer, { ...(state.get(viewer) ?? { glow: false }), night });
  updateEffects(viewer);
}
