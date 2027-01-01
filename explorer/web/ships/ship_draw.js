// Every frame: each vessel on the water at the ship clock → its model's InstancedMesh (near within NEAR_M of the
// camera, far beyond), scaled and raised per its plan (ship_fleet.js), its barges ahead of it, its wakes
// (ship_wakes.js), and at night a halo at each navigation-light lens (sprites like the vehicles' lights).
// Pose: world yaw from ship_tracks.js (dir = (sin yaw, 0, cos yaw)); the model's bow is −Z.
import * as THREE from "three";
import { poseAt } from "./ship_tracks.js";
import { LENS, shipUniforms } from "./ship_models.js";
import { ShipWakes } from "./ship_wakes.js";

const NEAR_M = 900, HALO_MAX = 4000;
const P = {}, M = new THREE.Matrix4(), H = new THREE.Matrix4(), B = new THREE.Matrix4(), Sc = new THREE.Matrix4();
const Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), L = new THREE.Vector3();

const HALO_VS = `uniform float u_scale; attribute vec3 color; varying vec3 v_col;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.xyz += normalize(-mv.xyz) * 0.5;
  gl_Position = projectionMatrix * mv; gl_PointSize = max(1.6 * u_scale / max(-mv.z, 0.1), 2.5); v_col = color; }`;
const HALO_FS = `varying vec3 v_col; void main() { float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(v_col * exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r)), 1.0); }`;

export class ShipDraw {
  constructor(lib, group) {
    this.lib = lib;
    this.wakes = new ShipWakes(group);
    const hg = new THREE.BufferGeometry();
    hg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    hg.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    this.haloMat = new THREE.ShaderMaterial({ uniforms: { u_scale: { value: 1 } }, vertexShader: HALO_VS, fragmentShader: HALO_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.halos = new THREE.Points(hg, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 10;
    group.add(this.halos);
  }

  /** One model instance at matrix m (lenses → halos at night). */
  put(name, m, camPos, paint) {
    const mod = this.lib.models[name], lod = V.setFromMatrixPosition(m).distanceTo(camPos) < NEAR_M ? "near" : "far";
    const mesh = mod[lod], i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(i, m);
    mesh.geometry.attributes.iPaint.setXYZ(i, paint[0], paint[1], paint[2]);
    mesh.count++;
    if (this.night < 0.02) return;
    for (const l of mod.lenses) {
      if (this.nHalo >= HALO_MAX) return;
      const c = LENS[l.code], s = this.night * 1.4;
      L.copy(l.p).applyMatrix4(m);
      this.hp.setXYZ(this.nHalo, L.x, L.y, L.z);
      this.hc.setXYZ(this.nHalo++, c[0] * s, c[1] * s, c[2] * s);
    }
  }

  /** vessels: [{track, plan}]; ts: ship clock (s since local midnight). Returns how many are on the water. */
  update(vessels, ts, camera, renderer, night, on) {
    shipUniforms.u_night.value = night;
    this.night = night;
    for (const mod of Object.values(this.lib.models)) { mod.near.count = 0; mod.far.count = 0; }
    this.hp = this.halos.geometry.attributes.position;
    this.hc = this.halos.geometry.attributes.color;
    this.nHalo = 0;
    this.wakes.begin();
    const camPos = camera.position;
    let shown = 0;
    for (const { track, plan } of on ? vessels : []) {
      if (!poseAt(track, ts, P)) { track.now = null; continue; }
      track.now = P.sog;
      shown++;
      Q.setFromAxisAngle(UP, P.yaw + Math.PI);                     // model −Z → world dir (sin yaw, cos yaw)
      H.compose(V.set(P.x, P.y, P.z), Q, L.set(1, 1, 1));           // hull frame on the waterline
      const s = plan.s;
      M.compose(V.set(0, plan.rise, 0), Q.identity(), L.set(s.sx, s.sy, s.sz)).premultiply(H);
      this.put(plan.model, M, camPos, plan.paint);
      for (const b of plan.barges) {
        B.makeTranslation(b.side, b.rise, -b.fwd).premultiply(H);
        this.put(plan.barge, B, camPos, b.paint);
      }
      if (P.sog > 0.8) {
        const shift = plan.barges.length ? (plan.len - plan.s.sz * this.lib.models[plan.model].hull.L) / 2 : 0;
        Sc.makeTranslation(0, 0, -shift).premultiply(H);           // centre of the whole tow
        this.wakes.add(Sc, plan.len, Math.max(plan.beam, this.lib.models[plan.model].hull.B * s.sx), P.sog);
      }
    }
    for (const mod of Object.values(this.lib.models)) for (const m of [mod.near, mod.far]) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.iPaint.needsUpdate = true;
    }
    this.wakes.end();
    this.halos.geometry.setDrawRange(0, this.nHalo);
    this.hp.needsUpdate = true; this.hc.needsUpdate = true;
    this.haloMat.uniforms.u_scale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    return shown;
  }

  setVisible(on) { this.halos.visible = on; this.wakes.setVisible(on); }
}
