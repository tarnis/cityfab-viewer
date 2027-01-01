// Water surfaces (water/water_design.md W1 + W2): water.json beside the tileset (step 5) holds each water
// body as a mesh at its level (degrees + ellipsoidal metres, vertices on a 40 m grid so the surface
// follows the Earth's curve, plus each vertex's distance to the shore) and the outline the globe is cut
// away under. W2: the water shader (water_glsl.js: waves by the 10 m wind, shore foam, depth colour,
// cloud shadows) and a planar reflection (water_reflect.js) at the level nearest the view target.
// The surface sits LIFT_M above its height: in the 5 m shore band the globe stays (it carries the bank) and
// lies at the level there, so the lift keeps the two from fighting.
// URL: ?water=0 = no water; ?reflect=0 = no planar reflection (sky map only).
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";
import { waterUniforms, makeWaterMaterial } from "./water_glsl.js";
import { PlanarReflection } from "./water_reflect.js";

const LIFT_M = 0.15;
const CALM = { kmh: 10, fromDeg: 150 };        // no weather (manual / off / offline): a light south-easterly
const LEVEL_EVERY_M = 5;                        // re-pick the mirror level when the view target moves this far

export class WaterLayer {
  constructor(base, scene, q, renderer, U) {
    this.scene = scene;
    this.on = q.get("water") !== "0";
    this.group = new THREE.Group();
    this.group.name = "water";
    this.doc = null;
    this.city = this.mask = null;
    this.W = waterUniforms(THREE);
    this.material = makeWaterMaterial(new THREE.MeshStandardMaterial({ roughness: 0.04, metalness: 0.0 }), this.W, U);
    this.reflection = q.get("reflect") === "0" ? null : new PlanarReflection(renderer, this.W);
    this.time = 0;
    this.level = null;
    this._at = new THREE.Vector3(Infinity, 0, 0);
    this.setWeather(null);
    this.loaded = fetch(`${base}water.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((doc) => { this.doc = doc; if (this.on) this._build(); return doc; });   // ships read the levels even with ?water=0
  }

  /** The tileset's frame is ready: build the surfaces and cut the globe (mask = TerrainMaskPlugin). */
  place(city, mask) {
    this.city = city;
    this.mask = mask;
    this._build();
  }

  /** Weather at the scene time: {cover 0–1, wind10Kmh, wind10FromDeg} or null (calm default). */
  setWeather(w) {
    const kmh = w?.wind10Kmh ?? CALM.kmh, from = THREE.MathUtils.degToRad(w?.wind10FromDeg ?? CALM.fromDeg);
    this.W.u_wSpeed.value = kmh / 3.6;
    this.W.u_wDir.value.set(Math.sin(from), -Math.cos(from));   // blowing toward from + 180°; frame +X west, +Z north
    this.W.u_wCover.value = Math.min(1, w?.cover ?? 0);
  }

  get stats() {
    const b = this.doc?.bodies ?? [];
    return { bodies: b.length, area_m2: b.reduce((s, x) => s + x.area_m2, 0) };
  }

  /** Once a frame, before the composer: wave clock + the planar reflection. */
  update(dt, camera, target) {
    if (!this.group.children.length) return;
    this.time = (this.time + Math.min(dt, 0.1)) % 3600;
    this.W.u_wTime.value = this.time;
    if (!this.reflection) return;
    if (this._at.distanceToSquared(target) > LEVEL_EVERY_M ** 2) { this._at.copy(target); this.level = this._nearestLevel(target); }
    this.reflection.render(this.scene, camera, this.group, this.level);
  }

  /** Ellipsoidal height (m) of the water surface nearest lon / lat (degrees), or null without water.json. */
  heightAt(lon, lat) {
    let best = Infinity, h = null;
    const k = Math.cos(lat * Math.PI / 180) ** 2;
    for (const b of this.doc?.bodies ?? []) {
      for (let i = 0; i < b.v.length; i += 4) {
        const d = (b.v[i] - lon) ** 2 * k + (b.v[i + 1] - lat) ** 2;
        if (d < best) { best = d; h = b.v[i + 2]; }
      }
    }
    return h;
  }

  _nearestLevel(t) {                            // world y of the water vertex nearest the target (horizontally)
    let best = Infinity, y = null;
    for (const m of this.group.children) {
      const p = m.geometry.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        const d = (p[i] - t.x) ** 2 + (p[i + 2] - t.z) ** 2;
        if (d < best) { best = d; y = p[i + 1]; }
      }
    }
    return y;
  }

  _build() {
    if (!this.on || !this.doc || !this.city || this.group.children.length || !this.doc.bodies.length) return;
    const p = new THREE.Vector3();
    for (const b of this.doc.bodies) {
      const n = b.v.length / 4, pos = new Float32Array(n * 3), shore = new Float32Array(n);
      for (let i = 0; i < n; i++) {                   // v: lon, lat, surface h, shore distance (m)
        toWorld(this.city, b.v[4 * i], b.v[4 * i + 1], b.v[4 * i + 2] + LIFT_M, p);
        pos.set([p.x, p.y, p.z], 3 * i);
        shore[i] = b.v[4 * i + 3];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("shore", new THREE.BufferAttribute(shore, 1));
      g.setIndex(b.t);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.material);
      m.name = b.id;
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.scene.add(this.group);
    this.mask?.setWaterCut(this.doc.bodies, this.city);
  }
}
