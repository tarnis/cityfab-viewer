// Time of day for our viewers. setTimeOfDay(hours) puts the real sun where it
// stands today at that local standard time (solar.js) and moves Cesium's clock
// there, so sky, stars and globe shading follow. Dusk and night come by
// themselves: as the sun sinks the light warms and dims, and a night factor
// (0 at 3° above the horizon … 1 at 8° below, past civil twilight) fades in a dim
// blue moonlight and drives u_night on the shaders: windows switch on room by
// room (building_shader.js), street-light pools fade in (ground_shader.js).
// setManualSun() is the inspection light: direction + height sliders, sky
// pinned to solar noon, no night.
/* global Cesium */
import { pinSolarNoon, setSun, SUN_INTENSITY } from "./viewer_light.js";
import { sunPosition, localStandardTime } from "./solar.js";
import { setExposure } from "./render_quality.js";

export const DEFAULT_HOUR = 15;
const MOON = { azimuth: 140, elevation: 55, intensity: 0.45, color: "#A9BCE0" };
const LOW_SUN = new Cesium.Color(1.0, 0.72, 0.45);           // warm light near the horizon

const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const lonLat = (center) => {
  const c = Cesium.Cartographic.fromCartesian(center);
  return [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)];
};

/** hours 0–24 (local standard time, today); shaders: CustomShaders with u_night.
 *  Returns {azimuth, elevation, night} (degrees; night 0–1). */
export function setTimeOfDay(viewer, center, hours, shaders) {
  const [lon, lat] = lonLat(center);
  const when = localStandardTime(hours, lon);
  const sun = sunPosition(when, lat, lon);
  const night = smooth(3, -8, sun.elevation);
  const sunI = SUN_INTENSITY * smooth(-1, 12, sun.elevation);
  if (sunI >= MOON.intensity * night) {
    setSun(viewer, center, sun.azimuth, Math.max(sun.elevation, 2));    // never from below the ground
    viewer.scene.light.intensity = sunI;
    viewer.scene.light.color = Cesium.Color.lerp(LOW_SUN, Cesium.Color.WHITE, smooth(0, 20, sun.elevation), new Cesium.Color());
  } else {
    setSun(viewer, center, MOON.azimuth, MOON.elevation);
    viewer.scene.light.intensity = MOON.intensity * night;
    viewer.scene.light.color = Cesium.Color.fromCssColorString(MOON.color);
  }
  viewer.clock.currentTime = Cesium.JulianDate.fromDate(when);
  const globe = viewer.scene.globe;
  globe.enableLighting = true;                       // imagery darkens with the real sun
  globe.dynamicAtmosphereLightingFromSun = true;     // sky follows the sun, not the moonlight
  globe.lightingFadeOutDistance = 1;                 // shade the globe close up too (default: only from space)
  globe.lightingFadeInDistance = 2;
  for (const s of shaders) s?.setUniform("u_night", night);
  setExposure(viewer, night);
  viewer.scene.requestRender();
  return { ...sun, night };
}

/** Inspection light from the sliders: sun = {azimuth, elevation}; daytime sky, no night. */
export function setManualSun(viewer, center, sun, shaders) {
  viewer.scene.globe.enableLighting = false;
  pinSolarNoon(viewer, lonLat(center)[0]);
  setSun(viewer, center, sun.azimuth, sun.elevation);
  for (const s of shaders) s?.setUniform("u_night", 0.0);
  setExposure(viewer, 0);
  viewer.scene.requestRender();
}

/** "15:30" for hours = 15.5. */
export function timeLabel(hours) {
  const m = Math.round(hours * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

