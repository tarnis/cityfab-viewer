// Train make-up (traffic/intermodal_design.md IM4), seeded so a scene date replays the same trains:
// - through train on a main line (the UP subdivision): 2–3 road units + a manifest of 30–70 cars
//   (tank cars and covered hoppers first — the Ship Channel ships chemicals and plastic pellets);
// - transfer run on an industrial lead (PTRA): 1–2 road units + 8–30 cars;
// - switching move: one switcher + 3–15 tank cars / hoppers.
// Cars are laid behind the head coupler to coupler; each keeps its two bogie centres (library attach).
import * as THREE from "three";

const MIX = {
  main: [["tank_car", 0.42], ["covered_hopper", 0.3], ["boxcar", 0.1], ["gondola", 0.06], ["well_car", 0.12]],
  transfer: [["tank_car", 0.6], ["covered_hopper", 0.3], ["boxcar", 0.1]],
  switching: [["tank_car", 0.7], ["covered_hopper", 0.3]],
};
const SHAPE = { main: ["loco_road", 2, 3, 30, 70], transfer: ["loco_road", 1, 2, 8, 30], switching: ["loco_switcher", 1, 1, 3, 15] };

/** Seeded uniform 0–1 (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** String → 32-bit seed (FNV-1a). */
export function seedOf(s) {
  let h = 0x811C9DC5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

const pick = (r, mix) => { let x = r() * mix.reduce((a, m) => a + m[1], 0); for (const m of mix) { x -= m[1]; if (x <= 0) return m[0]; } return mix[0][0]; };
const colors = new Map();
const paint = (r, manifest, model) => {
  const mix = manifest[model]?.paint?.mix;
  const hex = mix ? pick(r, mix.map(([, h, w]) => [h, w])) : "#FFFFFF";
  if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex));
  return colors.get(hex);
};

/** kind: main | transfer | switching; maxLen: the most train the route has room for (m).
 *  Returns {kind, len, cars: [{model, centre (m behind the head), bogies [front, rear] (m behind the head), paint, loco}]}. */
export function makeConsist(kind, r, manifest, maxLen = Infinity) {
  const [loco, l0, l1, c0, c1] = SHAPE[kind], units = l0 + Math.floor(r() * (l1 - l0 + 1));
  let n = c0 + Math.floor(r() * (c1 - c0 + 1));
  const models = [];
  for (let i = 0; i < units; i++) models.push(loco);
  for (let i = 0; i < n; i++) models.push(pick(r, MIX[kind]));
  const length = (ms) => ms.reduce((a, m) => a + manifest[m].length_m, 0);
  while (models.length > units + 1 && length(models) > maxLen) models.pop();
  n = models.length - units;
  const livery = paint(r, manifest, loco), cars = [];
  let at = 0;
  for (const model of models) {
    const m = manifest[model], c = at + m.length_m / 2, [b0, b1] = m.attach?.bogies ?? [-m.length_m / 3, m.length_m / 3];
    cars.push({ model, centre: c, bogies: [c - b1, c - b0], paint: model === loco ? livery : paint(r, manifest, model), loco: model === loco });
    at += m.length_m;
  }
  return { kind, len: at, units, n, cars };
}

/** Smoke test. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`rail_consist: ${m}`); };
  const lib = { loco_road: { length_m: 23.2, attach: { bogies: [-6.9, 6.9] } }, loco_switcher: { length_m: 14.4 },
    tank_car: { length_m: 18.6, attach: { bogies: [-6.2, 6.2] } }, covered_hopper: { length_m: 18.6 }, boxcar: { length_m: 17.4 },
    gondola: { length_m: 16.6 }, well_car: { length_m: 21.6 } };
  const a = makeConsist("main", rng(7), lib), b = makeConsist("main", rng(7), lib);
  ok(a.len === b.len && a.cars.length === b.cars.length, "same seed, same train");
  ok(a.units >= 2 && a.cars[0].loco && a.cars[0].model === "loco_road" && a.cars.length >= 32, "road units first");
  ok(Math.abs(a.cars[0].bogies[0] - (11.6 - 6.9)) < 1e-9 && Math.abs(a.cars[0].bogies[1] - (11.6 + 6.9)) < 1e-9, "bogies behind the head");
  const s = makeConsist("switching", rng(3), lib, 120);
  ok(s.cars[0].model === "loco_switcher" && s.len <= 120 + 18.6 && s.cars.length >= 2, "switcher cut fits its room");
  ok(seedOf("2023-09-01r10") !== seedOf("2023-09-02r10"), "seed per date");
  return "OK rail_consist";
}
