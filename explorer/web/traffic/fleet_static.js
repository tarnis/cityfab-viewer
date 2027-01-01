// Vehicles standing still in the plants (traffic/port_traffic_design.md PT5): guard cars at the gates, maintenance
// vehicles parked at their work sites. One InstancedMesh per model and detail level with the moving cars' material
// (as parked_cars.js); set() replaces the list, drawn at most every REBUILD_S and when the camera has moved.
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";

const NEAR_M = 140, NEAR_STEP_M = 25, LIFT_M = 0.03, REBUILD_S = 0.25;
const UP = new THREE.Vector3(0, 1, 0);

/** World matrix (+ position) for a vehicle standing at lon / lat / h, nose to compass heading hdg (°). */
export function poseAt(tiles, lon, lat, h, hdg) {
  const p = toWorld(tiles, lon, lat, h + LIFT_M, new THREE.Vector3()), a = THREE.MathUtils.degToRad(hdg);
  const Z = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), X = new THREE.Vector3().crossVectors(UP, Z).normalize();
  return { m: new THREE.Matrix4().makeBasis(X, UP, Z).setPosition(p), pos: p };
}

export class StaticCars {
  constructor(lib, models, cap, group) {
    this.meshes = {};
    for (const key of models) {
      const src = lib.models[key];
      if (!src) continue;
      this.meshes[key] = { near: this.instanced(src.near, cap), far: this.instanced(src.far, cap) };
      group.add(this.meshes[key].near, this.meshes[key].far);
    }
    this.items = []; this.dirty = true; this.last = null; this.builtAt = -1e9; this.visible = true;
  }

  instanced(src, cap) {
    const g = src.geometry.clone();
    g.setAttribute("iPaint", new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3));
    g.setAttribute("iBrake", new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
    const m = new THREE.InstancedMesh(g, src.material, cap);
    m.count = 0; m.frustumCulled = false; m.receiveShadow = true;
    return m;
  }

  /** items: [{model, paint (THREE.Color), m (Matrix4), pos (Vector3)}]. */
  set(items) { this.items = items; this.dirty = true; }

  update(camera, now = performance.now() / 1000) {
    if (!this.visible) return;
    const moved = !this.last || this.last.distanceTo(camera.position) >= NEAR_STEP_M;
    if (!moved && !(this.dirty && now - this.builtAt >= REBUILD_S)) return;
    if (moved) this.last = camera.position.clone();
    this.dirty = false; this.builtAt = now;
    for (const mm of Object.values(this.meshes)) { mm.near.count = 0; mm.far.count = 0; }
    for (const it of this.items) {
      const mm = this.meshes[it.model];
      if (!mm) continue;
      const mesh = mm[it.pos.distanceTo(this.last) < NEAR_M ? "near" : "far"];
      if (mesh.count >= mesh.instanceMatrix.count) continue;
      const i = mesh.count++;
      mesh.setMatrixAt(i, it.m);
      mesh.geometry.attributes.iPaint.setXYZ(i, it.paint.r, it.paint.g, it.paint.b);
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
