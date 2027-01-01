// Parked cars in the plant lots (traffic/port_traffic_design.md PT2–PT3): traffic.json `plant.lots` (step 1i) gives
// each lot its spaces and, per half hour and kind of day, how full it is (`occ`). Cars take the spaces nearest the
// lot's entry first (with a little seeded scatter: people don't all park at the door); a space remembers the car
// standing in it, so the car that pulls out is the one that parked (plant_trips.js drives them). setCount() jumps a
// lot straight to a fill (clock jumps), arrive() / depart() move one car. One InstancedMesh per model and detail
// level with the moving cars' material; rebuilt at most every REBUILD_S, and when the camera has moved NEAR_STEP_M.
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";
import { pickPaint } from "./vehicle_mix.js";

const KINDS = [["sedan", 0.36], ["suv", 0.32], ["pickup", 0.26], ["van", 0.06]];   // a plant lot: more pickups
const NEAR_M = 140, NEAR_STEP_M = 25, LIFT_M = 0.03, REBUILD_S = 0.25, SCATTER_M = 40;
const UP = new THREE.Vector3(0, 1, 0);

/** Deterministic 0–1 from a string and an integer (FNV-1a + a mix). */
export function hash01(s, i) {
  let h = 2166136261 ^ i;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A plant-lot car: {model, paint} drawn from r (0–1) — a seeded or a random draw. */
export function lotCar(manifest, r = Math.random(), r2 = Math.random()) {
  let x = r * KINDS.reduce((a, [, w]) => a + w, 0), model = "sedan";
  for (const [k, w] of KINDS) { x -= w; if (x <= 0) { model = k; break; } }
  model = manifest[model] ? model : "sedan";
  return { model, paint: pickPaint(model, manifest, new THREE.Color(), r2) };
}

/** Lot state without a page: spaces in preference order (entry nearest first, scattered), each {lon, lat, h, hdg, car}. */
export function lotState(lot, entryLL) {
  const cos = Math.cos((entryLL?.[1] ?? 30) * Math.PI / 180);
  const pref = lot.spaces.map(([lon, lat, h, hdg], i) => {
    const d = entryLL ? Math.hypot((lon - entryLL[0]) * 111320 * cos, (lat - entryLL[1]) * 110574) : 0;
    return { lon, lat, h, hdg, i, car: null, rank: d + hash01(lot.id, i) * SCATTER_M };
  });
  pref.sort((a, b) => a.rank - b.rank);
  return { id: lot.id, spaces: pref, n: 0 };
}

/** Occupy the best free space with car (or a seeded lot car); false when full. */
export function occupy(st, manifest, car = null) {
  const sp = st.spaces.find((s) => !s.car);
  if (!sp) return false;
  sp.car = car ?? lotCar(manifest, hash01(st.id, sp.i + 7919), hash01(st.id, sp.i + 104729));
  st.n++;
  return true;
}

/** Free one taken space (random among them) → its car, or null. */
export function vacate(st, r = Math.random()) {
  const taken = st.spaces.filter((s) => s.car);
  if (!taken.length) return null;
  const sp = taken[Math.floor(r * taken.length)], car = sp.car;
  sp.car = null;
  st.n--;
  return car;
}

export class ParkedCars {
  /** lib: loadVehicles() result (its material is reused); lots: traffic.json plant.lots; nodes: Map id → {lon, lat}. */
  constructor(lib, lots, nodes, tiles, group) {
    this.manifest = lib.manifest;
    this.lots = new Map(lots.map((l) => {
      const e = nodes.get(l.entry);
      return [l.id, lotState(l, e ? [e.lon, e.lat] : null)];
    }));
    const p = new THREE.Vector3(), f = new THREE.Vector3(), X = new THREE.Vector3(), Z = new THREE.Vector3();
    for (const st of this.lots.values()) for (const s of st.spaces) {   // heading: compass ° → world (+X west, +Z north)
      toWorld(tiles, s.lon, s.lat, s.h + LIFT_M, p);
      const a = THREE.MathUtils.degToRad(s.hdg);
      f.set(-Math.sin(a), 0, Math.cos(a));
      Z.copy(f).negate();                                                 // model −Z forward
      X.crossVectors(UP, Z).normalize();
      s.m = new THREE.Matrix4().makeBasis(X, UP, Z).setPosition(p);
      s.pos = p.clone();
    }
    const total = [...this.lots.values()].reduce((a, st) => a + st.spaces.length, 0);
    this.meshes = {};
    for (const [key] of KINDS) {
      const src = lib.models[key];
      if (!src) continue;
      this.meshes[key] = { near: this.instanced(src.near, total), far: this.instanced(src.far, total) };
      group.add(this.meshes[key].near, this.meshes[key].far);
    }
    this.last = null; this.dirty = true; this.builtAt = -1e9; this.visible = true;
  }

  instanced(src, cap) {
    const g = src.geometry.clone();
    g.setAttribute("iPaint", new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3));
    g.setAttribute("iBrake", new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
    const m = new THREE.InstancedMesh(g, src.material, cap);
    m.count = 0; m.frustumCulled = false; m.receiveShadow = true;
    return m;
  }

  count(lot) { return this.lots.get(lot)?.n ?? 0; }

  /** Jump a lot to k parked cars (a clock jump; seeded cars fill, the most recent leave first is not tracked). */
  setCount(lot, k) {
    const st = this.lots.get(lot);
    if (!st) return;
    k = Math.max(0, Math.min(st.spaces.length, Math.round(k)));
    while (st.n < k && occupy(st, this.manifest));
    while (st.n > k) vacate(st, hash01(st.id, st.n));
    this.dirty = true;
  }

  arrive(lot, car) { const st = this.lots.get(lot); const ok = st && occupy(st, this.manifest, car); this.dirty ||= !!ok; return ok; }

  depart(lot) { const st = this.lots.get(lot), car = st && vacate(st); this.dirty ||= !!car; return car; }

  get total() { let n = 0; for (const st of this.lots.values()) n += st.n; return n; }

  update(camera, now = performance.now() / 1000) {
    if (!this.visible) return;
    const moved = !this.last || this.last.distanceTo(camera.position) >= NEAR_STEP_M;
    if (!moved && !(this.dirty && now - this.builtAt >= REBUILD_S)) return;
    if (moved) this.last = camera.position.clone();
    this.dirty = false; this.builtAt = now;
    for (const mm of Object.values(this.meshes)) { mm.near.count = 0; mm.far.count = 0; }
    for (const st of this.lots.values()) for (const s of st.spaces) {
      const mm = s.car && this.meshes[s.car.model];
      if (!mm) continue;
      const mesh = mm[s.pos.distanceTo(this.last) < NEAR_M ? "near" : "far"], i = mesh.count++;
      mesh.setMatrixAt(i, s.m);
      mesh.geometry.attributes.iPaint.setXYZ(i, s.car.paint.r, s.car.paint.g, s.car.paint.b);
    }
    for (const mm of Object.values(this.meshes)) for (const m of [mm.near, mm.far]) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.iPaint.needsUpdate = true;
    }
  }

  setVisible(on) {
    this.visible = on;
    for (const mm of Object.values(this.meshes)) mm.near.visible = mm.far.visible = on;
    if (on) this.last = null;
  }
}

/** Smoke test: entry-first filling, seeded, arrive / depart keep the count. */
export function selfTest() {
  const m = { sedan: {}, suv: {}, pickup: {}, van: {} };
  const lot = { id: "way/1", spaces: Array.from({ length: 400 }, (_, i) => [-95.2 + i * 1e-5, 29.7, 1, 90]) };
  const a = lotState(lot, [-95.2, 29.7]), b = lotState(lot, [-95.2, 29.7]);
  for (let k = 0; k < 100; k++) { occupy(a, m); occupy(b, m); }
  const near = a.spaces.slice(0, 100).filter((s) => s.car).length;
  if (near !== 100 || a.n !== 100) throw new Error("parked_cars: not filling from the entry");
  const meanI = a.spaces.filter((s) => s.car).reduce((x, s) => x + s.i, 0) / 100;
  if (meanI > 120) throw new Error(`parked_cars: filled far from the entry (${meanI})`);
  if (a.spaces.some((s, i) => (s.car?.model) !== (b.spaces[i].car?.model))) throw new Error("parked_cars: not seeded");
  const car = vacate(a, 0.5);
  if (!car || a.n !== 99 || !occupy(a, m, car) || a.n !== 100) throw new Error("parked_cars: arrive / depart");
  return `OK parked_cars (100 cars, mean space ${meanI.toFixed(0)} of 400 from the entry)`;
}
