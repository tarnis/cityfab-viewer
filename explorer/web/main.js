// Explorer page — wiring only. Settings: site_config.js (URL parameters, config.js, or the
// tileset's own frame). Inside the CityFab GUI it reports building clicks (gui_link.js).
import { siteConfig } from "./site_config.js";
import { contactLink } from "./contact_link.js";
import { BuildingPicker, loadBlocks } from "./building_pick.js";
import { guiLink } from "./gui_link.js";
import { createView } from "./render_setup.js";
import { cityTiles, globeTiles } from "./city_tiles.js";
import { CityShaderPlugin, makeUniforms, setGlass, setNight, setWeathering, setLitShare, setShops, setTime } from "./tile_shaders.js";
import { shopOpen } from "../../gui/static/shop_shader.js";
import { PlantLights } from "./plant_lights.js";
import { StreetLights } from "./street_lights.js";
import { useLamps } from "./traffic/vehicle_models.js";
import { TerrainMaskPlugin } from "./terrain_mask.js";
import { setFeather } from "./skin_feather.js";
import { frameReady } from "./geo_frame.js";
import { percentSlider, playClock } from "./panel_controls.js";
import { carSeconds, carMode } from "./scene_clock.js";
import { GlobeFirst } from "./load_order.js";
import { homeButton, camFromQuery, viewFor, withoutPlace } from "./hotspots.js";
import { homeView } from "./home_view.js";
import { followButton } from "./air/follow_button.js";
import { LoadingScreen, LOADING_CSS } from "./loading_screen.js";
import { weatherPanel } from "./weather_panel.js";
import { sceneDatePanel, todayAt } from "./scene_date.js";
import { sunPosition, localStandardTime } from "../../gui/static/solar.js";
import { updateCloudShadow } from "./cloud_shadow_glsl.js";
import { TrafficLayer } from "./traffic/traffic_layer.js";
import { dataPanel } from "./data_panel.js";
import { fold } from "./panel_fold.js";
import { TimeBar } from "./time_bar.js";
import { ParcelCard } from "./parcel_card.js";
import { WaterLayer } from "./water.js";
import { ShipsLayer } from "./ships/ships_layer.js";
import { AirLayer } from "./air/air_layer.js";
import { RailLayer } from "./rail/rail_layer.js";
import { FlightLog } from "./perf_log.js";
import { TreeLod } from "./tree_lod.js";

const q = new URLSearchParams(location.search);
if (!["tileset", "cam", "building"].some((k) => q.has(k))) {   // a link to a place opens there, no chooser
  const { runChooser } = await import("./area_pick.js"); await runChooser(q);
}
const view = createView(document.body);
const { renderer, scene, camera, controls, composer, ao: aoPass } = view;
const CONFIG = await siteConfig();
const { lat, lon } = CONFIG;
contactLink(CONFIG.contact);                         // the demo's contact link (config.js only)

const base = new URL(".", new URL(CONFIG.tilesetUrl, location.href)).href;
const extras = async (name) => (await fetch(`${base}${name}`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
  ?.asset?.extras?.cityfab ?? {};
const [groundX, sceneX, plantX] = await Promise.all([extras("ground.json"), extras("scene.json"), extras("plant.json")]);
// no ground.json (a city with no ground skin, e.g. all plant): no ground textures to load
const U = makeUniforms(base, groundX.frame ? groundX.shaderTextureExt ?? "webp" : null, renderer);
const lamps = new StreetLights(sceneX.streetLights, U, scene);
const water = new WaterLayer(base, scene, q, renderer, U);          // W1–W2: water, its shader + reflection, globe cut
useLamps(U);                                                       // cars take the street lamps' light
const traffic = new TrafficLayer(base, scene, q);                  // TR3: cars on the 1i lanes
const air = new AirLayer(base, scene, q);                          // IM9: modelled airline flights at Hobby
const ships = new ShipsLayer(base, scene, q);                      // W5: the AIS day replayed on the water
traffic.ships = ships;                                             // PT4: dock trucks follow the ships at the berths
const rail = new RailLayer(base, scene, q);                        // IM4: track, trains, crossings
const shaders = new CityShaderPlugin(U, base);
const plantLights = new PlantLights(plantX.plantLights, scene);    // I5: halos, flames, ground pools
const city = cityTiles(CONFIG.tilesetUrl, lat, lon, renderer, camera, [shaders]);
scene.add(city.group);
const treeLod = new TreeLod(camera).attach(city);   // 3D trees within ~80 m, impostors beyond
const mask = new TerrainMaskPlugin(U);              // globe tiles: terrain mask + cloud shadows
const globe = globeTiles(CONFIG.globeUrl, lat, lon, renderer, camera, [mask, plantLights.pools]);
globe.addEventListener("load-root-tileset", ({ tileset }) => {
  const c = tileset?.asset?.extras?.cityfab?.credits;
  if (c) document.getElementById("globe-credits").textContent = c;
});
if (globe) scene.add(globe.group);
for (const ev of ["tile-visibility-change", "load-model", "dispose-model"]) city.addEventListener(ev, view.markShadowDirty);

const ground = CONFIG.groundHeight;                 // ellipsoidal height of the streets (m)
const home = await homeView(CONFIG.tilesetUrl, lon, CONFIG.lat, viewFor(CONFIG.tilesetUrl));   // centred on the 3D area
const cam = camFromQuery(q) ?? home;                 // ?cam= links open where they point
camera.position.set(cam[0], ground + cam[1], cam[2]);
controls.target.set(cam[3], ground + cam[4], cam[5]);
homeButton("home-slot", camera, controls, ground, home, () => stopFollow());   // ⌂: the home view
controls.update();

let night = 0, hoursNow = 0;
const skyPanel = weatherPanel(view, lat, lon, q, (w) => water.setWeather(w));
const label = (h) => { const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
function applyTime(hours) {
  hoursNow = hours;
  const date = localStandardTime(hours, lon, dayNow);
  view.setDate(date);                                // stars + moon (C5)
  const s = sunPosition(date, lat, lon);
  night = view.setSun(s.azimuth, s.elevation);
  skyPanel.onTime(hours);
  ships.setTime(hours);
  air.setTime(hours);
  rail.setTime(hours);
  setNight(U, night);
  setShops(U, shopOpen(hours), hours);              // SG3 / SI2: each shop its own hours
  document.getElementById("time-v").textContent = `${label(hours)} · sun ${s.azimuth.toFixed(0)}° / ${s.elevation.toFixed(0)}°`;
}
let rolling = false;                                 // ▶ past midnight: the roads carry on (no refill)
let dayNow = todayAt(lon), timeReady = false;
const timeBar = new TimeBar(document.getElementById("timebar"), lat, lon);   // full-width time slider (ui_layout_design.md step 2)
timeBar.setDay(dayNow);
const datePanel = sceneDatePanel(lon, q, (day) => {                  // one scene date: sun, moon, stars, weather, AIS day
  dayNow = day;
  timeBar.setDay(day);
  skyPanel.setDay(day, todayAt(lon), !rolling);
  ships.setDay(day);
  air.setDay(day);
  traffic.setDay(day);
  if (!rolling) traffic.resync(hoursNow);                    // a picked date: its traffic at once
  rail.setDay(day);
  if (timeReady) applyTime(hoursNow);
});
const time = document.getElementById("time");
if (q.get("t")) time.value = q.get("t");
time.addEventListener("input", () => applyTime(Number(time.value)));
time.addEventListener("change", () => traffic.resync(hoursNow));   // let go of the slider: the cars for that time at once
applyTime(Number(time.value));
timeReady = true;
const clock = playClock("play", time, applyTime, q, () => { rolling = true; datePanel.step(1); rolling = false; });   // the one clock (IM0); past midnight: next day (TD2)

// Exposure, shadows, weathering, lit windows, night glow: no panel controls (Matthew, 2026-12-28); URL still works
const num = (k, d) => (q.get(k) != null && q.get(k) !== "" ? Number(q.get(k)) : d);
view.setExposure(num("exposure", 1));
view.setTone(q.get("tone") ?? "neutral");
view.setShadowStrength(num("shadow", 1));
setWeathering(U, num("weather", U.u_weather.value));
setLitShare(U, num("lit", U.u_lit.value));
setGlass(U, q.get("windowrooms") !== "0", num("see", U.u_see.value), num("mirror", 1));   // rooms behind every window (WR3); ?windowrooms=0 = before
view.setNightGlow(q.get("glow") !== "0");
const nightLights = document.getElementById("nightlights");   // see the scene after dark (Matthew)
nightLights.checked = q.get("nightlights") === "1";
view.setNightLights(nightLights.checked);
nightLights.addEventListener("change", () => view.setNightLights(nightLights.checked));
const trafficBox = document.getElementById("traffic");
trafficBox.checked = traffic.on;
trafficBox.addEventListener("change", () => traffic.setEnabled(trafficBox.checked));
const shipsBox = document.getElementById("ships");
shipsBox.checked = ships.on;
shipsBox.addEventListener("change", () => ships.setEnabled(shipsBox.checked));
const airBox = document.getElementById("air");
airBox.checked = air.on;
airBox.addEventListener("change", () => air.setEnabled(airBox.checked));
const stopFollow = followButton(air, camera, controls);   // Follow / Next / Stop
const trainsBox = document.getElementById("trains");
trainsBox.checked = rail.on;
trainsBox.addEventListener("change", () => rail.setEnabled(trainsBox.checked));
percentSlider("density", traffic.density, (v) => traffic.setDensity(v), q);
const dataBox = document.getElementById("data");
const updateData = dataPanel(dataBox, base, traffic, ships, rail, air);
const leftPanel = document.getElementById("panel");
fold(leftPanel, leftPanel.querySelector("h1"), null, "cityfab.panelOpen.v2", false);   // starts folded (ui_layout_design.md)

aoPass.enabled = q.get("ao") !== "0";              // ambient occlusion, terrain, terrain mask: on, no panel
if (globe && q.get("globe") === "0") globe.group.visible = false;   // controls (Matthew); URL ?ao=0 ?globe=0 ?mask=0
const maskOn = q.get("mask") !== "0";
let placed = false;
function placeOnce() {                               // lamps + mask need the tileset's frame
  if (placed || !frameReady(city)) return;
  placed = true;
  view.setFrame(city);
  lamps.place(city);
  traffic.place(city);
  plantLights.place(city, Boolean(groundX.terrainMask));   // a skin carries its own pools
  if (groundX.terrainMask) { mask.setMask(groundX.terrainMask, city, ground); mask.setEnabled(maskOn); }
  water.place(city, mask);
  ships.indexReady.then((idx) => datePanel.offerDays(idx?.days));   // recorded days in the date list
  ships.place(city, water, ground, dayNow);
  air.place(city, dayNow);
  rail.place(city, dayNow);
  if (goBid) blocksReady.then(() => picker.goTo(goBid, goFrom?.length === 2 ? goFrom : null));
  if (q.get("feather") !== "0") setFeather(U, groundX.aerial, base, mask, city, ground);   // ?feather=0 = hard edge
}

let link = null;
let card = null;                                     // county record on click (not in the GUI: its inspector shows it)
const picker = new BuildingPicker(city, camera, controls, scene, renderer.domElement, (bid) => { link?.pick(bid); card?.show(bid); });
const blocksReady = loadBlocks(base).then((b) => picker.setBlocks(b));   // batched buildings (WA3): ids per block
const goBid = q.get("building"), goFrom = q.get("from")?.split(",").map(Number);   // ?building=<id>&from=lat,lon
link = guiLink(picker);
card = new ParcelCard(document.getElementById("parcel"), base, !link.embedded);
if (link.embedded) { document.getElementById("panel").classList.add("embedded"); dataBox.classList.add("embedded"); }
link.ready();
const flight = new FlightLog(city, camera, controls, renderer, ground, q);   // FPS + viewpoint log
flight.bind(document);
window.APP = { air, treeLod, city, globe, camera, controls, scene, composer, view, U, shaders, lamps, mask, picker, plantLights, traffic, card, water, ships, rail, flight };
const flightExtra = () => ({ hour: +hoursNow.toFixed(2), cars: traffic.count,
  ships: ships.vessels ? ships.stats().onWater : 0, trains: rail.runs ? rail.stats().running : 0 });
const order = new GlobeFirst(globe);
document.head.append(Object.assign(document.createElement("style"), { textContent: LOADING_CSS }));
const loading = link.embedded || q.get("loading") === "0" ? null : new LoadingScreen(document, globe, city, order);
if (!loading) document.body.classList.remove("booting");                       // no splash: the windows show at once
document.getElementById("switch-area").addEventListener("click", () => {
  location.search = withoutPlace(q).toString();
});
const status = document.getElementById("status"), statsOn = document.getElementById("stats-on");
statsOn.checked = localStorage.getItem("cityfab.statsOn.v2") === "1";          // own window, off by default (Matthew 2026-12-30)
const showStats = () => { status.hidden = !statsOn.checked; localStorage.setItem("cityfab.statsOn.v2", statsOn.checked ? "1" : "0"); };
statsOn.addEventListener("change", showStats);
showStats();
let frames = 0, lastT = null, dataAt = 0;
const frameMs = [];                               // last 60 frame times (status line)
renderer.info.autoReset = false;
renderer.setAnimationLoop(() => {
  controls.update();
  view.followTarget();
  view.fitClipping();
  camera.updateMatrixWorld();
  if (globe) globe.update();
  if (order.cityMayLoad()) city.update();
  placeOnce();
  treeLod.update();
  lamps.update(camera, renderer, night, controls.target);
  const t = performance.now() / 1000, dt = t - (lastT ?? t);
  lastT = t;
  if (dt > 0) { frameMs.push(dt * 1000); if (frameMs.length > 60) frameMs.shift(); }
  setTime(U, t);
  plantLights.update(camera, renderer, night, t);
  traffic.clockMode = carMode(clock.running(), clock.rate());
  traffic.update(carSeconds(dt, clock.running(), clock.rate()), camera, renderer, hoursNow, night, 1 - night);
  ships.update(camera, renderer, night);
  air.update(camera, renderer, night);
  rail.update(camera, renderer, night, traffic.sim?.net ?? null);
  if (t - dataAt >= 1) { dataAt = t; updateData(); }   // Data box: once a second
  const cs = view.cloudShadow();
  updateCloudShadow(U, cs.shadow, camera, cs.sunUp, cs.on);   // C4
  renderer.info.reset();                           // counts every pass of this frame (status line)
  water.update(dt, camera, controls.target);         // W2: wave clock + planar reflection pass
  composer.render();
  frames++;
  flight.frame(flightExtra);
  loading?.update(t);
  if (frames % 30 === 0) {
    // Median frame rate of the last 60 frames + the slowest of them: one long pause (a tile parse, a shader
    // compile) no longer drags a smooth view's number down (Matthew: "very smooth" at a reported 10 fps).
    const n = city.stats, ms = [...frameMs].sort((a, b) => a - b), worst = ms[ms.length - 1] ?? 0;
    const fps = ms.length ? Math.round(1000 / ms[ms.length >> 1]) : 0;
    const ri = renderer.info.render;
    status.textContent = `${fps} fps · worst ${worst >= 1000 ? (worst / 1000).toFixed(1) + " s" : Math.round(worst) + " ms"} · ${ri.calls} draws · ${(ri.triangles / 1e6).toFixed(1)} M tris · ` + (order.open ? `city tiles: ${n.downloading + n.parsing} loading, ${city.visibleTiles.size} shown`
      : `terrain loading (${globe.stats.downloading + globe.stats.parsing} tiles) — city next`);
    window.READY = n.downloading + n.parsing === 0 && city.visibleTiles.size > 0 && frames > 120;
  }
});
