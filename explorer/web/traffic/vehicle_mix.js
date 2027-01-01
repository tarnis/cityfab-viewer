// Which vehicle a spawn is (by road class and hour) and its paint (the library manifest's colour
// mix, TR2 paint.py). City buses come with their schedule in TR4; here they never spawn.
import * as THREE from "three";

const CARS = [["sedan", 0.36], ["suv", 0.30], ["pickup", 0.18], ["van", 0.06], ["box_truck", 0.05]];
const MAIN = new Set(["motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"]);
export const HEAVY = new Set(["box_truck", "dump_truck", "semi_tractor", "school_bus", "city_bus"]);
// What a semi pulls (intermodal IM1): roads with a measured truck share (FRA crossings: industrial areas) lean to
// tanks and containers; elsewhere the 53 ft van dominates.
const TRAILERS = { plain: [["semi_trailer", 0.6], ["tank_trailer", 0.15], ["chassis_container", 0.15], ["flatbed_trailer", 0.1]],
                   freight: [["semi_trailer", 0.35], ["tank_trailer", 0.3], ["chassis_container", 0.2], ["flatbed_trailer", 0.15]] };
const SCHOOL_RUN = (h) => (h >= 6.5 && h < 8.5) || (h >= 14.5 && h < 16.5);

function weighted(list, r = Math.random()) {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = r * total;
  for (const [k, w] of list) { x -= w; if (x <= 0) return k; }
  return list[list.length - 1][0];
}

/** Model key for a vehicle entering road cls at hour h (local time). truck: the road's measured truck share 0–1
 *  (traffic.json `truck`, FRA crossing counts; intermodal IM1) — replaces the default truck mix when given. */
export function pickModel(cls, h, manifest, truck = null, school = true) {
  if (truck != null) {
    const r = Math.random();
    const k = r < truck * 0.3 ? "box_truck" : r < truck * 0.4 ? "dump_truck" : r < truck ? "semi_tractor"
      : weighted(CARS.filter(([c]) => !HEAVY.has(c)));
    return manifest[k] ? k : "sedan";
  }
  const list = CARS.slice();
  if (MAIN.has(cls) && h >= 5 && h < 21) list.push(["semi_tractor", 0.025]);
  if (school && SCHOOL_RUN(h)) list.push(["school_bus", 0.01]);   // school days only (day_type.js)
  const k = weighted(list);
  return manifest[k] ? k : "sedan";
}

/** Trailer model for a semi; freight = the road has a measured truck share. Falls back to the van trailer. */
export function pickTrailer(manifest, freight = false) {
  const k = weighted(TRAILERS[freight ? "freight" : "plain"].filter(([t]) => manifest[t]));
  return manifest[k] ? k : "semi_trailer";
}

const paintCache = new Map();
/** Linear-RGB paint colour for a model (white for models that carry their own paint); r: a 0–1 draw (seeded callers). */
export function pickPaint(model, manifest, out = new THREE.Color(), r = Math.random()) {
  const mix = manifest[model]?.paint?.mix;
  if (!mix) return out.setRGB(1, 1, 1);
  const hex = mix[0][1] ? weighted(mix.map(([name, h, w]) => [h, w]), r) : "#FFFFFF";
  if (!paintCache.has(hex)) paintCache.set(hex, new THREE.Color(hex));   // sRGB hex → linear (ColorManagement)
  return out.copy(paintCache.get(hex));
}

/** Smoke test. */
export function selfTest() {
  const m = { sedan: { paint: { mix: [["white", "#FFFFFF", 1]] } }, suv: {}, pickup: {}, van: {}, box_truck: {}, semi_tractor: {}, school_bus: {} };
  const seen = new Set();
  for (let i = 0; i < 500; i++) seen.add(pickModel("residential", 3, m));
  let heavy = 0;
  for (let i = 0; i < 4000; i++) heavy += HEAVY.has(pickModel("primary", 12, m, 0.25)) ? 1 : 0;
  if (Math.abs(heavy / 4000 - 0.25) > 0.04) throw new Error("vehicle_mix: measured truck share not kept");
  const tm = { semi_trailer: {}, tank_trailer: {} }, got = new Set();
  for (let i = 0; i < 300; i++) got.add(pickTrailer(tm, true));
  if (!got.has("tank_trailer") || got.has("chassis_container")) throw new Error("vehicle_mix: trailer pick");
  if (seen.has("semi_tractor") || seen.has("school_bus")) throw new Error("vehicle_mix: heavy at night on a side street");
  if (pickPaint("sedan", m).r !== 1 || pickPaint("suv", m).g !== 1) throw new Error("vehicle_mix: paint");
  return "OK vehicle_mix";
}
