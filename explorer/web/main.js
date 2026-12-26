// Explorer page — wiring only. Settings: site_config.js (URL parameters, config.js, or the
// tileset's own frame). Inside the CityFab GUI it reports building clicks (gui_link.js).
import { siteConfig } from "./site_config.js";
import { BuildingPicker } from "./building_pick.js";
import { guiLink } from "./gui_link.js";
import { createView } from "./render_setup.js";
import { cityTiles, globeTiles } from "./city_tiles.js";
import { CityShaderPlugin, makeUniforms, setNight, setWeathering, setLitShare, setTime } from "./tile_shaders.js";
import { PlantLights } from "./plant_lights.js";
import { StreetLights } from "./street_lights.js";
import { TerrainMaskPlugin } from "./terrain_mask.js";
import { setFeather } from "./skin_feather.js";
import { frameReady } from "./geo_frame.js";
import { percentSlider, playClock } from "./panel_controls.js";
import { GlobeFirst } from "./load_order.js";
import { hotspotMenu, camFromQuery } from "./hotspots.js";
import { weatherPanel } from "./weather_panel.js";
import { sunPosition, localStandardTime } from "../../gui/static/solar.js";
import { updateCloudShadow } from "./cloud_shadow_glsl.js";

const q = new URLSearchParams(location.search);
const view = createView(document.body);
const { renderer, scene, camera, controls, composer, ao: aoPass } = view;
const CONFIG = await siteConfig();
const { lat, lon } = CONFIG;

const base = new URL(".", new URL(CONFIG.tilesetUrl, location.href)).href;
const extras = async (name) => (await fetch(`${base}${name}`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
  ?.asset?.extras?.cityfab ?? {};
const [groundX, sceneX, plantX] = await Promise.all([extras("ground.json"), extras("scene.json"), extras("plant.json")]);
// no ground.json (a city with no ground skin, e.g. all plant): no ground textures to load
const U = makeUniforms(base, groundX.frame ? groundX.shaderTextureExt ?? "webp" : null, renderer);
const lamps = new StreetLights(sceneX.streetLights, U, scene);     // adds the lamp uniforms: before any tile
const shaders = new CityShaderPlugin(U);
const plantLights = new PlantLights(plantX.plantLights, scene);    // I5: halos, flames, ground pools
const city = cityTiles(CONFIG.tilesetUrl, lat, lon, renderer, camera, [shaders]);
scene.add(city.group);
const mask = new TerrainMaskPlugin(U);              // globe tiles: terrain mask + cloud shadows
const globe = globeTiles(CONFIG.globeUrl, lat, lon, renderer, camera, [mask, plantLights.pools]);
globe.addEventListener("load-root-tileset", ({ tileset }) => {
  const c = tileset?.asset?.extras?.cityfab?.credits;
  if (c) document.getElementById("globe-credits").textContent = c;
});
if (globe) scene.add(globe.group);
for (const ev of ["tile-visibility-change", "load-model", "dispose-model"]) city.addEventListener(ev, view.markShadowDirty);

const ground = CONFIG.groundHeight;                 // ellipsoidal height of the streets (m)
const cam = camFromQuery(q) ?? [-260, 240, 320, 0, 0, 0];
camera.position.set(cam[0], ground + cam[1], cam[2]);
controls.target.set(cam[3], ground + cam[4], cam[5]);
hotspotMenu("hotspot", q);
controls.update();

let night = 0;
const skyPanel = weatherPanel(view, lat, lon, q);
const label = (h) => { const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
function applyTime(hours) {
  const date = localStandardTime(hours, lon);
  view.setDate(date);                                // stars + moon (C5)
  const s = sunPosition(date, lat, lon);
  night = view.setSun(s.azimuth, s.elevation);
  skyPanel.onTime(hours);
  setNight(U, night);
  document.getElementById("time-v").textContent = `${label(hours)} · sun ${s.azimuth.toFixed(0)}° / ${s.elevation.toFixed(0)}°`;
}
const time = document.getElementById("time");
if (q.get("t")) time.value = q.get("t");
time.addEventListener("input", () => applyTime(Number(time.value)));
applyTime(Number(time.value));
playClock("play", time, applyTime);

percentSlider("exposure", 1, view.setExposure, q);
view.setTone(q.get("tone") ?? "neutral");          // no panel control (Matthew): ?tone=agx still works
percentSlider("shadow", 1, view.setShadowStrength, q);
percentSlider("weather", U.u_weather.value, (v) => setWeathering(U, v), q);
percentSlider("lit", U.u_lit.value, (v) => setLitShare(U, v), q);
const glow = document.getElementById("glow");
glow.addEventListener("change", () => view.setNightGlow(glow.checked));

aoPass.enabled = q.get("ao") !== "0";              // ambient occlusion, terrain, terrain mask: on, no panel
if (globe && q.get("globe") === "0") globe.group.visible = false;   // controls (Matthew); URL ?ao=0 ?globe=0 ?mask=0
const maskOn = q.get("mask") !== "0";
let placed = false;
function placeOnce() {                               // lamps + mask need the tileset's frame
  if (placed || !frameReady(city)) return;
  placed = true;
  view.setFrame(city);
  lamps.place(city);
  plantLights.place(city, Boolean(groundX.terrainMask));   // a skin carries its own pools
  if (groundX.terrainMask) { mask.setMask(groundX.terrainMask, city, ground); mask.setEnabled(maskOn); }
  if (q.get("feather") !== "0") setFeather(U, groundX.aerial, base, mask, city, ground);   // ?feather=0 = hard edge
}

let link = null;
const picker = new BuildingPicker(city, camera, controls, scene, renderer.domElement, (bid) => link?.pick(bid));
link = guiLink(picker);
if (link.embedded) document.getElementById("panel").classList.add("embedded");
link.ready();
window.APP = { city, globe, camera, controls, scene, composer, view, U, shaders, lamps, mask, picker, plantLights };
const order = new GlobeFirst(globe);
const status = document.getElementById("status");
let frames = 0, fpsAt = performance.now();
renderer.info.autoReset = false;
renderer.setAnimationLoop(() => {
  controls.update();
  view.followTarget();
  view.fitClipping();
  camera.updateMatrixWorld();
  if (globe) globe.update();
  if (order.cityMayLoad()) city.update();
  placeOnce();
  lamps.update(camera, renderer, night, controls.target);
  const t = performance.now() / 1000;
  setTime(U, t);
  plantLights.update(camera, renderer, night, t);
  const cs = view.cloudShadow();
  updateCloudShadow(U, cs.shadow, camera, cs.sunUp, cs.on);   // C4
  renderer.info.reset();                           // counts every pass of this frame (status line)
  composer.render();
  frames++;
  if (frames % 30 === 0) {
    const n = city.stats, now = performance.now(), fps = Math.round(30000 / (now - fpsAt));
    fpsAt = now;                                     // frame rate over the last 30 frames
    const ri = renderer.info.render;
    status.textContent = `${fps} fps · ${ri.calls} draws · ${(ri.triangles / 1e6).toFixed(1)} M tris · ` + (order.open ? `city tiles: ${n.downloading + n.parsing} loading, ${city.visibleTiles.size} shown`
      : `terrain loading (${globe.stats.downloading + globe.stats.parsing} tiles) — city next`);
    window.READY = n.downloading + n.parsing === 0 && city.visibleTiles.size > 0 && frames > 120;
  }
});
