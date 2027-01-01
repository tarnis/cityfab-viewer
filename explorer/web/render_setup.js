// Renderer, camera, controls, sky, sun and post-processing for the three.js test page.
// Frame: the tilesets are re-oriented so the city centre's ground point is near the
// origin, +Y up, +X WEST, +Z NORTH (ReorientationPlugin at the city's lat / lon — measured 2026-12-26 with
// geo_frame.toWorld; the sun used to assume +X east / −Z north and stood 180° off in azimuth).
// Sun: azimuth / elevation in degrees (solar.js); the sky lights the scene through a
// PMREM environment map rebuilt when the sun moves. Ambient occlusion: N8AO with its
// denoise pass. Tone mapping: PBR Neutral, as the Cesium viewers. Post chain: post_fx.js.
// Night, as the Cesium viewers (gui/static/time_of_day.js, render_quality.js): a night
// factor 0 at 3° sun elevation … 1 at −8°; once the sun is dimmer than the moon, the
// one shadow-casting light becomes a dim blue moonlight; exposure opens 1.0 → 1.3;
// Night glow = bloom from half night on.
// Atmosphere (atmosphere.js, ?atmo=0 turns it off): once its textures are generated and the city's
// frame is known, its sky + haze replace the Preetham sky and its sky light the PMREM sky fill
// (the PMREM map stays at ENV_SPECULAR for reflections). Clouds (clouds.js) ride in the same pass,
// in front of the haze; setClouds(on) adds / removes them, setWeather drives them; their shadow map darkens
// the sun on our materials (cloudShadow() → cloud_shadow_glsl.js, C4), so the even sun dimming applies only
// without it (and to the moon). Stars + the real moon (sky_ephemeris.js, C5): setDate() with the time slider.
import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { Sky } from "three/addons/objects/Sky.js";
import { createPost } from "./post_fx.js";
import { Atmosphere, LIGHT_SCALE } from "./atmosphere.js";
import { Clouds } from "./clouds.js";
import { SkyEphemeris } from "./sky_ephemeris.js";

export const SHADOW_BOX_M = 450;   // shadow camera half-width around the view target
const SUN_LUX = 2.6;
const NIGHT_LIGHTS = { moon: 8, fill: 0.45, exposure: 1.6 };   // × moonlight, + sky fill, × exposure at full night
const MOON = { azimuth: 140, elevation: 55, lux: SUN_LUX * 0.45 / 3.0, color: 0xa9bce0 };   // full moon (Cesium: 0.45 vs sun 3.0);
                                   // azimuth / elevation: the fixed moon without the atmosphere (?atmo=0)
const EXPOSURE = { day: 1.0, night: 1.3 };
const NIGHT_SKY = new THREE.Color(0x070b16);
const ENV_SPECULAR = 0.3;          // PMREM share left under the atmosphere's sky light
const EARTH_R = 6371000;
const EARTH_CENTRE = new THREE.Vector3(0, -EARTH_R, 0);       // the local frame's ground is near y = 0

export function createView(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });   // MSAA: the composer
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = new URLSearchParams(location.search).get("shadowmap") !== "0";   // ?shadowmap=0: tests
  renderer.shadowMap.type = THREE.PCFShadowMap;      // PCFSoft was removed in r187
  renderer.shadowMap.autoUpdate = false;             // redrawn on change only (followTarget): the plants are
                                                     // heavy, and the shadow pass drew them all again every frame
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 60000);   // near / far: fitClipping()
  const controls = new MapControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.49;

  const sky = new Sky();
  sky.scale.setScalar(50000);
  sky.material.uniforms.turbidity.value = 2.5;
  sky.material.uniforms.rayleigh.value = 1.0;
  scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffffff, SUN_LUX);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -SHADOW_BOX_M, right: SHADOW_BOX_M, top: SHADOW_BOX_M,
                                      bottom: -SHADOW_BOX_M, near: 1, far: 4000 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);

  const post = createPost(renderer, scene, camera);
  const state = { glow: true, night: 0, exposure: 1, ramp: 1, assist: false };   // assist: Night lights (panel)   // exposure: the panel's; ramp: day → night
  const applyExposure = () => post.setExposure(state.exposure * state.ramp);
  const updateBloom = () => post.setGlow(state.glow && state.night >= 0.5);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  envScene.add(envSky);
  let envTarget = null;
  const envAt = { el: 0, az: 0 };

  const direction = (azDeg, elDeg) => {
    const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
    return new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));   // x west, z north
  };

  const atmo = new URLSearchParams(location.search).get("atmo") === "0" ? null : new Atmosphere(renderer, camera);
  const fixedMoon = direction(MOON.azimuth, MOON.elevation);
  const clouds = atmo ? new Clouds(camera, atmo.effect) : null;
  const eph = atmo ? new SkyEphemeris(atmo) : null;
  state.cloudShadowOn = new URLSearchParams(location.search).get("cloudshadow") !== "0";
  const atmoEffects = () => (state.clouds && clouds?.ready ? [clouds.effect, atmo.effect] : [atmo.effect]);
  function atmosphereOn() {                          // once: textures generated + frame known
    if (state.atmo || !atmo?.ready || !atmo.framed) return;
    try {
      clouds?.share(atmo.textures, atmo.toEcef, atmo._sun);
      post.useAtmosphere(atmoEffects(), LIGHT_SCALE);
      scene.add(atmo.probe, atmo.sky);
      state.atmo = true;
    } catch (e) { console.error("atmosphere off:", e); atmo.ready = false; return; }
    if (state.lastSun) setSun(...state.lastSun);
  }

  /** Sun at azimuth / elevation (degrees); returns the night factor 0 (day) – 1 (night). */
  function setSun(azimuthDeg, elevationDeg) {
    state.lastSun = [azimuthDeg, elevationDeg];
    const dir = direction(azimuthDeg, elevationDeg);
    const moon = eph?.framed ? eph.moonLight() : { dir: fixedMoon, share: 1 };
    if (atmo?.framed) { atmo.setSky(dir, eph?.framed ? eph.moon.world : fixedMoon); clouds?.share(null, null, atmo._sun); eph?.material.sunDirection.copy(atmo._sun); }
    sky.material.uniforms.sunPosition.value.copy(dir);
    for (const k of ["turbidity", "rayleigh", "sunPosition"]) envSky.material.uniforms[k].value = sky.material.uniforms[k].value;
    const night = 1 - THREE.MathUtils.smoothstep(elevationDeg, -8, 3);
    const shade = state.sunShade ?? 1, mapped = cloudShadowLive();
    const sunI = SUN_LUX * THREE.MathUtils.smoothstep(elevationDeg, -1, 12) * (mapped ? 1 : shade);
    const moonI = MOON.lux * moon.share * night * shade * (state.assist ? NIGHT_LIGHTS.moon : 1);
    state.sunIsLight = sunI >= moonI;
    state.sunUp = Math.max(0, dir.y);
    if (state.sunIsLight) {
      sun.intensity = sunI;
      sun.color.setRGB(1, 0.72, 0.45).lerp(new THREE.Color(1, 1, 1), THREE.MathUtils.smoothstep(elevationDeg, 0, 20));
      sun.userData.dir = elevationDeg >= 2 ? dir : direction(azimuthDeg, 2);   // never from below the ground
    } else {
      sun.intensity = moonI;
      sun.color.set(MOON.color);
      sun.userData.dir = moon.dir;
    }
    if (!envTarget || Math.abs(elevationDeg - envAt.el) > 0.5 || Math.abs(azimuthDeg - envAt.az) > 2) {
      if (envTarget) envTarget.dispose();          // the ▶ clock calls this every frame: rebuild on real change
      envTarget = pmrem.fromScene(envScene);
      scene.environment = envTarget.texture;
      Object.assign(envAt, { el: elevationDeg, az: azimuthDeg });
    }
    scene.environmentIntensity = (0.12 + 0.33 * THREE.MathUtils.smoothstep(elevationDeg, -6, 10)   // sky fill; the sun does the rest
      + (state.assist ? NIGHT_LIGHTS.fill * night : 0)) * (state.atmo ? ENV_SPECULAR : 1);
    sky.visible = !state.atmo && night < 0.5;        // Preetham's sky turns muddy red-brown below the horizon
    scene.background = state.atmo || sky.visible ? null : NIGHT_SKY;
    state.ramp = (EXPOSURE.day + (EXPOSURE.night - EXPOSURE.day) * night) * (state.assist ? 1 + (NIGHT_LIGHTS.exposure - 1) * night : 1);
    applyExposure();
    state.night = night;
    updateBloom();
    return night;
  }

  function setNightGlow(on) { state.glow = on; updateBloom(); }
  /** Night lights: a strong moon, more sky fill and exposure after dark — to see the scene at night. */
  function setNightLights(on) { state.assist = on; if (state.lastSun) setSun(...state.lastSun); }
  /** Panel exposure (× the day → night ramp) and tone mapping ("neutral" | "agx"). */
  function setExposure(x) { state.exposure = x; applyExposure(); }

  /** Shadow strength 0–1: share of the sun / moon light a shadow takes away (1 = all). */
  function setShadowStrength(s) { sun.shadow.intensity = Math.min(Math.max(s, 0), 1); }

  /** Near / far planes from the camera's height (street level … space): the globe stays
   *  visible to the horizon from any height while depth precision stays fine close up. */
  function fitClipping() {
    const r = EARTH_R, alt = Math.max(1, camera.position.distanceTo(EARTH_CENTRE) - r);
    camera.near = THREE.MathUtils.clamp(alt * 0.002, 0.5, 2e5);
    camera.far = Math.sqrt(alt * (2 * r + alt)) * 1.2 + r * Math.min(1, alt / 1e6) + 5000;
    camera.updateProjectionMatrix();
    clouds?.fitShadow(camera.far);
  }

  /** The city tileset once re-oriented: gives the atmosphere its world → ECEF frame. */
  function setFrame(tiles) {
    if (!atmo) return;
    atmo.setFrame(tiles);
    clouds?.share(null, atmo.toEcef);
    eph?.setFrame();
    if (state.lastSun) setSun(...state.lastSun);
  }

  /** The sky's date (a Date: today + the time slider); call before setSun. */
  function setDate(date) { state.date = date; eph?.setDate(date); }

  /** Clouds drawn with their shadow map, and cloud shadows not switched off (?cloudshadow=0). */
  function cloudShadowLive() { return Boolean(state.cloudShadowOn && state.clouds && clouds?.ready && state.atmo); }
  /** For updateCloudShadow (once a frame): {shadow, sunUp, on}. */
  function cloudShadow() { return { shadow: clouds?.effect.atmosphereShadow, sunUp: state.sunUp ?? 1, on: cloudShadowLive() && state.sunIsLight }; }

  /** Sun dimmed by cloud (1 = clear … 0); weather_panel.js. */
  function setSunShade(f) { if (f !== state.sunShade) { state.sunShade = f; if (state.lastSun) setSun(...state.lastSun); } }

  /** Clouds on / off (rebuilds the atmosphere pass once both are loaded). */
  async function setClouds(on) {
    state.clouds = on;
    if (on && clouds && !clouds.ready) await clouds.whenReady;
    if (atmo && clouds) {               // the haze reads the clouds' overlay / shadow / shaft length: off = none
      const c = clouds.effect;          // (left set, the last cloud shadow drew a stale light shaft in the sky)
      Object.assign(atmo.effect, on ? { overlay: c.atmosphereOverlay, shadow: c.atmosphereShadow, shadowLength: c.atmosphereShadowLength }
                                    : { overlay: null, shadow: null, shadowLength: null });
    }
    if (state.atmo) post.useAtmosphere(atmoEffects(), LIGHT_SCALE);
    if (state.lastSun) setSun(...state.lastSun);     // the sun's dimming: by the map or evenly
  }

  let shadowKey = "", shadowDirty = true;
  const markShadowDirty = () => { shadowDirty = true; };
  function followTarget() {           // keep the shadow box on what the camera looks at
    atmosphereOn();
    if (state.atmo && eph?.points && !eph.points.parent) scene.add(eph.points);
    const t = controls.target, d = sun.userData.dir || new THREE.Vector3(0, 1, 0);
    sun.target.position.copy(t);
    sun.position.copy(t).addScaledVector(d, 1500);
    // Shadow map (and sky light) only when the view target moves ~1 m, the sun turns, or tiles appear /
    // disappear (markShadowDirty, from the tile events): a timed refresh redrew the Heights' trees as a hitch.
    const key = [t.x, t.y, t.z].map(Math.round).join() + d.toArray().map((v) => v.toFixed(3)).join() + sun.intensity.toFixed(3);
    if (key !== shadowKey || shadowDirty) {
      shadowKey = key; shadowDirty = false;
      renderer.shadowMap.needsUpdate = true;
      if (state.atmo) atmo.update(t);
    }
  }

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
  });
  return { renderer, scene, camera, controls, composer: post.composer, ao: post.ao, setSun, setNightGlow, setNightLights, setExposure, setTone: post.setTone, setFrame, setClouds, setSunShade, setDate, cloudShadow, markShadowDirty, clouds, atmo, state, setShadowStrength, followTarget, fitClipping };
}
