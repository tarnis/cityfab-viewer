// Inspection lighting for the Viewer: a directional "sun" set by compass
// direction and height (not by the clock), a brighter light, and soft
// shadows that buildings cast on each other and on the terrain. The clock is
// pinned to local solar noon so the sky stays daytime whatever the light.
/* global Cesium */

export const DEFAULT_SUN = { azimuth: 235, elevation: 28 };  // from the SW, low
export const SUN_INTENSITY = 3.0;                // Cesium's default is 2.0 (models read dark)
export const DEFAULT_SHADOW = 0.25;      // shadow strength 0–1 (0 = none, 1 = black); Cesium darkness = 1 − it

export function applyLighting(viewer) {
  viewer.shadows = true;
  viewer.terrainShadows = Cesium.ShadowMode.RECEIVE_ONLY;
  const sm = viewer.scene.shadowMap;
  sm.softShadows = true;
  sm.size = 4096;
  sm.darkness = 1 - DEFAULT_SHADOW;
  sm.maximumDistance = 1500.0;            // meters from the camera
  viewer.clock.shouldAnimate = false;
}

/** Shadow strength 0–1 (0 = none, 1 = black). */
export function setShadowStrength(viewer, strength) {
  viewer.scene.shadowMap.darkness = 1 - Math.min(Math.max(strength, 0), 1);
}

// Daytime sky: today's local solar noon at longitude lonDeg.
export function pinSolarNoon(viewer, lonDeg) {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const t = new Date(day.getTime() + (12 - lonDeg / 15.0) * 3600 * 1000);
  viewer.clock.currentTime = Cesium.JulianDate.fromDate(t);
}

// Light FROM compass bearing azimuthDeg (0 = north, 90 = east), elevationDeg
// above the horizon, in the local east-north-up frame at `center` (ECEF).
export function setSun(viewer, center, azimuthDeg, elevationDeg) {
  const az = Cesium.Math.toRadians(azimuthDeg);
  const el = Cesium.Math.toRadians(elevationDeg);
  const toSunEnu = new Cesium.Cartesian3(Math.sin(az) * Math.cos(el),
                                         Math.cos(az) * Math.cos(el), Math.sin(el));
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(center);
  const toSun = Cesium.Matrix4.multiplyByPointAsVector(enu, toSunEnu, new Cesium.Cartesian3());
  const dir = Cesium.Cartesian3.normalize(Cesium.Cartesian3.negate(toSun, toSun), toSun);
  viewer.scene.light = new Cesium.DirectionalLight({ direction: dir, intensity: SUN_INTENSITY });
  viewer.scene.requestRender();
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const azimuthLabel = (deg) => `${Math.round(deg)}° ${COMPASS[Math.round(deg / 45) % 8]}`;
export const elevationLabel = (deg) => `${Math.round(deg)}°`;
