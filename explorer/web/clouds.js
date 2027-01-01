// Volumetric clouds from Takram's three-clouds (explorer/clouds_design.md C3), composited by the
// atmosphere's haze effect (overlay / shadow / shadow length). Textures (shape, detail, local
// weather, turbulence, blue noise) are the library's own published files in assets/clouds/ (MIT).
// Three layers, driven by the hour's cloud cover (weather.js) or the panel's manual coverage:
//   low  (r)  cumulus     750 m, 650 m deep
//   mid  (g)  altocumulus 3 km,  900 m deep
//   high (b)  cirrus      7.5 km, thin
// A layer's cover sets its density (0 = layer off) and how much of the weather pattern it fills
// (weatherExponent: sparse → solid); the overall coverage follows the cloudiest layer. The weather
// pattern drifts with the 850 hPa wind over simulated time (the time slider / ▶ clock).
import * as THREE from "three";
import { CloudsEffect, CLOUD_SHAPE_TEXTURE_SIZE, CLOUD_SHAPE_DETAIL_TEXTURE_SIZE } from "@takram/three-clouds";
import { DataTextureLoader, parseUint8Array, STBNLoader } from "@takram/three-geospatial";

const DIR = new URL("../../assets/clouds/", import.meta.url).href;
const LAYERS = [   // [channel, altitude m, height m, densityScale at full cover, shape, detail]
  ["r", 750, 650, 0.2, 1, 1],
  ["g", 3000, 900, 0.12, 0.8, 0.6],
  ["b", 7500, 500, 0.003, 0.4, 0],
];
const TILE_KM = 100;
// The clouds' shadow (on the haze and the ground) is fitted to the camera's far plane, ~35 km from street level:
// past it an overcast deck stopped shading the sky, a brighter band with a straight edge (Matthew: "the weird sky
// glare"). Its reach is kept at SHADOW_FAR_M whatever the camera's far plane.
const SHADOW_FAR_M = 120000;     // local weather tile: cube-sphere edge (~10,000 km) / repeat 100
// Switches for the flicker around trees (Matthew 2026-12-26): the clouds render at low resolution and
// blend over frames against the scene's depth; their haze and light shafts ride on that buffer.
// Matthew: "?cloudtaa=0 fixes it" → full-resolution clouds every frame by default (costlier);
// URL ?cloudtaa=1 brings the temporal blending back; ?cloudhaze=0 · ?shafts=0 still switch those off.
const Q = new URLSearchParams(location.search);
const OVERRIDES = { temporalUpscale: false, ...Object.fromEntries([["cloudhaze", "haze"], ["shafts", "lightShafts"], ["cloudtaa", "temporalUpscale"]]
  .filter(([k]) => Q.has(k)).map(([k, prop]) => [prop, Q.get(k) !== "0"])) };

function tileable(t) {
  t.minFilter = THREE.LinearMipMapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
function volume(t) {
  t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

export class Clouds {
  constructor(camera, atmosphereEffect, quality = "medium") {
    const c = this.effect = new CloudsEffect(camera);
    c.qualityPreset = quality;
    Object.assign(c, OVERRIDES);
    this.cover = { low: 0, mid: 0, high: 0 };
    this.wind = { kmh: 0, fromDeg: 0 };
    LAYERS.forEach(([channel, altitude, height, density, shape, detail], i) =>
      Object.assign(c.cloudLayers[i], { channel, altitude, height, shapeAmount: shape, shapeDetailAmount: detail, densityScale: 0 }));
    Object.assign(c.cloudLayers[3], { height: 0, densityScale: 0 });
    c.events.addEventListener("change", (e) => {
      if (e.property === "atmosphereOverlay") atmosphereEffect.overlay = c.atmosphereOverlay;
      if (e.property === "atmosphereShadow") atmosphereEffect.shadow = c.atmosphereShadow;
      if (e.property === "atmosphereShadowLength") atmosphereEffect.shadowLength = c.atmosphereShadowLength;
    });
    const load = (loader, file) => new Promise((ok, fail) => loader.load(DIR + file, ok, undefined, fail));
    const dl = (size) => new DataTextureLoader(THREE.Data3DTexture, parseUint8Array, { width: size, height: size, depth: size });
    this.whenReady = Promise.all([
      load(new THREE.TextureLoader(), "local_weather.png").then((t) => { c.localWeatherTexture = tileable(t); }),
      load(new THREE.TextureLoader(), "turbulence.png").then((t) => { c.turbulenceTexture = tileable(t); }),
      load(dl(CLOUD_SHAPE_TEXTURE_SIZE), "shape.bin").then((t) => { c.shapeTexture = volume(t); }),
      load(dl(CLOUD_SHAPE_DETAIL_TEXTURE_SIZE), "shape_detail.bin").then((t) => { c.shapeDetailTexture = volume(t); }),
      load(new STBNLoader(), "stbn.bin").then((t) => { c.stbnTexture = t; atmosphereEffect.stbnTexture = t; }),
    ]).then(() => { this.ready = true; }).catch((e) => console.error("cloud textures:", e));
  }

  /** The atmosphere's precomputed textures, frame and sun (call when they change). */
  share(textures, worldToECEF, sunEcef) {
    if (textures) Object.assign(this.effect, textures);
    if (worldToECEF) this.effect.worldToECEFMatrix.copy(worldToECEF);
    if (sunEcef) this.effect.sunDirection.copy(sunEcef);
  }

  /** Cover per layer 0–1 ({low, mid, high}); wind {kmh, fromDeg}. */
  setWeather(cover, wind) {
    Object.assign(this.cover, cover);
    if (wind) Object.assign(this.wind, wind);
    const c = this.effect, v = [cover.low, cover.mid, cover.high];
    v.forEach((x, i) => {
      const layer = c.cloudLayers[i];
      layer.densityScale = x > 0.02 ? LAYERS[i][3] * THREE.MathUtils.lerp(0.5, 1, x) : 0;
      layer.weatherExponent = THREE.MathUtils.lerp(3, 0.4, x);
    });
    c.coverage = THREE.MathUtils.lerp(0.15, 0.85, Math.max(...v));
  }

  /** Keep the cloud shadow reaching SHADOW_FAR_M for a camera far plane of `cameraFar` metres. */
  fitShadow(cameraFar) {
    if (this.effect?.shadow) this.effect.shadow.farScale = Math.max(1, SHADOW_FAR_M / cameraFar);
  }

  /** Weather pattern offset at simulated time `hours`: drifts downwind. */
  setTime(hours) {
    const to = THREE.MathUtils.degToRad(this.wind.fromDeg + 180), d = this.wind.kmh * hours / TILE_KM;
    this.effect.localWeatherOffset.set(Math.sin(to) * d, Math.cos(to) * d);
  }

  setQuality(q) { this.effect.qualityPreset = q; Object.assign(this.effect, OVERRIDES); }   // a preset resets them
}
