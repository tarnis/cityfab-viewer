// Every frame: each running train's cars on its route (IM4). A car stands on its two bogie centres, both on the
// track polyline (so it chords the curves as a real car does); its pose is the line from the rear bogie to the
// front one. Near models within NEAR_M of the camera, far beyond; cars past either end of the route (outside the
// area) are not drawn. At night: the lead unit's head and ditch lights when it leads, and a blinking red
// end-of-train marker. Model frame (glTF): +X right, +Y up, −Z forward, origin on the rail head under the centre.
import * as THREE from "three";
import { pointAt } from "../traffic/traffic_net.js";
import { CAPACITY } from "../traffic/vehicle_models.js";
import { HALO_VS, HALO_FS } from "../traffic/vehicle_draw.js";
import { runAt } from "./rail_schedule.js";

const NEAR_M = 260, HALO_MAX = 400, EOT_H = 1.3;
const UP = new THREE.Vector3(0, 1, 0);
const F = new THREE.Vector3(), R = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), L = new THREE.Vector3();

export class RailDraw {
  constructor(lib, group) {
    this.lib = lib;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    this.haloMat = new THREE.ShaderMaterial({ uniforms: { u_scale: { value: 1 } }, vertexShader: HALO_VS, fragmentShader: HALO_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.halos = new THREE.Points(g, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 10;
    group.add(this.halos);
  }

  /** Route position of run-frame u (m from the run's entry end), or null off the route. */
  static at(run, u, out) {
    const p = run.route.piece, s = run.dir > 0 ? u : p.len - u;
    return s < 0 || s > p.len ? null : pointAt(p, s, out);
  }

  /** One car (centre of its bogies) → instance; returns the pose matrix or null. */
  putCar(run, uHead, car, camPos) {
    if (!RailDraw.at(run, uHead - car.bogies[0], F) || !RailDraw.at(run, uHead - car.bogies[1], R)) return null;
    C.addVectors(F, R).multiplyScalar(0.5);
    D.subVectors(F, R).normalize();
    Z.copy(D).negate();
    X.crossVectors(UP, Z).normalize();
    Y.crossVectors(Z, X);
    M.makeBasis(X, Y, Z).setPosition(C);
    const mod = this.lib.models[car.model], lod = C.distanceTo(camPos) < NEAR_M ? "near" : "far", mesh = mod[lod], i = mesh.count;
    if (i >= CAPACITY[lod]) return null;
    mesh.setMatrixAt(i, M);
    mesh.geometry.attributes.iPaint.setXYZ(i, car.paint.r, car.paint.g, car.paint.b);
    mesh.count++;
    return M;
  }

  halo(p, r, g, b) {
    if (this.n >= HALO_MAX) return;
    this.hp.setXYZ(this.n, p.x, p.y, p.z);
    this.hc.setXYZ(this.n++, r, g, b);
  }

  /** runs / parked: rail_schedule.daySchedule(); t: scene seconds of the day; night 0–1; extra(halo): more lights
   *  (the crossings' flashers). Returns {running, standing, switching}: through / transfer trains moving, standing, and
   *  switching moves (moving or not; a parked cut counts as standing). */
  update(runs, parked, t, camera, renderer, night, on, extra) {
    for (const mod of Object.values(this.lib.models)) { mod.near.count = 0; mod.far.count = 0; }
    this.hp = this.halos.geometry.attributes.position;
    this.hc = this.halos.geometry.attributes.color;
    this.n = 0;
    let running = 0, standing = 0, switching = 0;
    const camPos = camera.position, blink = (performance.now() % 1500) < 750;
    const draw = (run, u, v) => {
      for (const [k, car] of run.consist.cars.entries()) {
        const m = this.putCar(run, u, car, camPos);
        if (!m || night < 0.02) continue;
        if (k === 0 && v > 0.1) for (const l of this.lib.models[car.model].lens.head) this.halo(L.copy(l).applyMatrix4(m), 1.3 * night, 1.2 * night, night);
      }
      if (night > 0.02 && blink && RailDraw.at(run, u - run.consist.len, L)) this.halo(L.setY(L.y + EOT_H), night * 1.5, 0.05, 0.03);
    };
    if (on) {
      for (const run of runs) {
        const h = runAt(run, t);
        if (!h) continue;
        if (run.consist.kind === "switching") switching++;
        else Math.abs(h[1]) > 0.1 ? running++ : standing++;
        draw(run, h[0], h[1]);
      }
      for (const p of parked) if (!runs.some((r) => r.route === p.route && runAt(r, t))) { draw(p, p.u, 0); standing++; }
    }
    for (const mod of Object.values(this.lib.models)) for (const m of [mod.near, mod.far]) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.iPaint.needsUpdate = true;
    }
    if (on) extra?.((p, r, g, b) => this.halo(p, r, g, b));
    this.halos.geometry.setDrawRange(0, this.n);
    this.hp.needsUpdate = true; this.hc.needsUpdate = true;
    this.haloMat.uniforms.u_scale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    return { running, standing, switching };
  }

  setVisible(on) { this.halos.visible = on; }
}
