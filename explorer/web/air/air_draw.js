// Every frame (IM9): each flight in the air or on the runway at the clock → its model's InstancedMesh (near within
// NEAR_M of the camera, far beyond), posed by air_tracks.poseAt; at night a halo at each lens (wingtips, tail,
// beacons — the beacons blink), so distant aircraft read as moving lights. Model: nose −Z, right wing +X, up +Y.
import * as THREE from "three";
import { poseAt } from "./air_tracks.js";
import { LENS, airUniforms, modelFor } from "./air_models.js";

const NEAR_M = 2500, HALO_MAX = 1200;
const O = { pos: new THREE.Vector3() }, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ");
const ONE = new THREE.Vector3(1, 1, 1), L = new THREE.Vector3();
const HALO_VS = `uniform float u_scale; attribute vec3 color; varying vec3 v_col;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
  gl_PointSize = max(3.0 * u_scale / max(-mv.z, 0.1), 2.5); v_col = color; }`;
const HALO_FS = `varying vec3 v_col; void main() { float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(v_col * exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r)), 1.0); }`;

export class AirDraw {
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

  setVisible(on) { for (const m of Object.values(this.lib.models)) m.near.visible = m.far.visible = on; this.halos.visible = on; }

  /** flights from buildFlights; ts clock s; seconds: real time (beacon blink). Returns {aloft, ground}. */
  update(flights, ts, camera, renderer, night, seconds, on) {
    airUniforms.u_night.value = night;
    airUniforms.u_time.value = seconds;
    this.haloMat.uniforms.u_scale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const m of Object.values(this.lib.models)) { m.near.count = 0; m.far.count = 0; }
    const hp = this.halos.geometry.attributes.position, hc = this.halos.geometry.attributes.color;
    let nh = 0, aloft = 0, ground = 0;
    const blink = (seconds * 0.9) % 1 > 0.85 ? 1 : 0;
    for (const f of on ? flights : []) {
      if (!poseAt(f, ts, O)) { f.now = null; continue; }
      f.now = O.speed;
      if (Math.abs(O.pitch) < 0.01 && O.speed < 80) ground++; else aloft++;     // rolling on the runway
      const key = (f.model ??= modelFor(this.lib.manifest, f.airline, f.type)), mod = this.lib.models[key];
      if (!mod) continue;
      E.set(O.pitch, O.yaw + Math.PI, -O.bank);
      M.compose(O.pos, Q.setFromEuler(E), ONE);
      const mesh = O.pos.distanceTo(camera.position) < NEAR_M ? mod.near : mod.far;
      if (mesh.count < mesh.instanceMatrix.count) { mesh.setMatrixAt(mesh.count++, M); }
      for (const l of mod.lenses) {
        if (nh >= HALO_MAX) break;
        const s = l.code === 12 ? blink * 1.6 : night * 1.2;
        if (s <= 0.01) continue;
        const c = LENS[l.code];
        L.copy(l.p).applyMatrix4(M);
        hp.setXYZ(nh, L.x, L.y, L.z);
        hc.setXYZ(nh++, c[0] * s, c[1] * s, c[2] * s);
      }
    }
    for (const m of Object.values(this.lib.models)) { m.near.instanceMatrix.needsUpdate = true; m.far.instanceMatrix.needsUpdate = true; }
    this.halos.geometry.setDrawRange(0, nh);
    hp.needsUpdate = hc.needsUpdate = true;
    return { aloft, ground };
  }
}
