// Every frame: each vehicle's pose from its place on its path → its model's InstancedMesh (near
// within NEAR_M of the camera, far beyond), plus
// - the semi's trailer: kingpin on the tractor's fifth wheel, heading toward it from a point the
//   tractor passed (so it swings wide of nothing and cuts the corner a little, as trailers do);
// - halos at the head / tail lights at night (sprites like the street lamps'), tails also when braking;
// - a soft contact shadow under each vehicle by day (the sun's shadow map is static, see vehicle_models.js).
// Model frame (glTF): +X right, +Y up, −Z forward, origin on the ground under the centre.
import * as THREE from "three";
import { pointAt } from "./traffic_net.js";
import { CAPACITY, vehicleUniforms } from "./vehicle_models.js";

const NEAR_M = 140, HALO_MAX = 6000, BLOB_MAX = 2000;
const FIFTH = 2.45, KINGPIN = 7.2, STEER = 0.9;   // m from the library's attach points; STEER: share of kingpin → rear
                                                  // axles the heading is taken over (a little short: cuts corners)

const UP = new THREE.Vector3(0, 1, 0);
const pos = new THREE.Vector3(), dir = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
const M = new THREE.Matrix4(), B = new THREE.Matrix4(), K = new THREE.Vector3(), R = new THREE.Vector3(), V = new THREE.Vector3(), L = new THREE.Vector3();
const HEAD = [1, 0.95, 0.85], TAIL = [1, 0.05, 0.03];

/** Point (and direction) d metres back from the car's front along the path it drove. */
function along(car, d, p, t) {
  let s = car.s - d, piece = car.piece, i = 0;
  while (s < 0 && i < car.prev.length) { piece = car.prev[i++]; s += piece.len; }
  return pointAt(piece, s, p, t);
}

/** Pose matrix: centre c on the ground, heading f. */
function pose(c, f, out) {
  Z.copy(f).negate();
  X.crossVectors(UP, Z).normalize();
  Y.crossVectors(Z, X);
  return out.makeBasis(X, Y, Z).setPosition(c);
}

export const HALO_VS = `uniform float u_scale; attribute vec3 color; varying vec3 v_col;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.xyz += normalize(-mv.xyz) * 0.3;
  gl_Position = projectionMatrix * mv; gl_PointSize = max(0.55 * u_scale / max(-mv.z, 0.1), 2.0); v_col = color; }`;
export const HALO_FS = `varying vec3 v_col; void main() { float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(v_col * exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r)), 1.0); }`;

function blobTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, "rgba(0,0,0,1)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class VehicleDraw {
  constructor(lib, group) {
    this.lib = lib;
    const hg = new THREE.BufferGeometry();
    hg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    hg.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(HALO_MAX * 3), 3));
    this.haloMat = new THREE.ShaderMaterial({ uniforms: { u_scale: { value: 1 } }, vertexShader: HALO_VS, fragmentShader: HALO_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.halos = new THREE.Points(hg, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 10;
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.5,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.blobs = new THREE.InstancedMesh(plane, this.blobMat, BLOB_MAX);
    this.blobs.frustumCulled = false;
    group.add(this.halos, this.blobs);
  }

  /** Write one model instance; returns its matrix's position for lights. */
  put(key, m, camPos, car, isTrailer) {
    const mod = this.lib.models[key], lod = V.setFromMatrixPosition(m).distanceTo(camPos) < NEAR_M ? "near" : "far";
    const mesh = mod[lod], i = mesh.count;
    if (i >= CAPACITY[lod]) return;
    mesh.setMatrixAt(i, m);
    const paint = isTrailer && car.trailerPaint ? car.trailerPaint : car.paint;   // a container has its own colour
    mesh.geometry.attributes.iPaint.setXYZ(i, paint.r, paint.g, paint.b);
    mesh.geometry.attributes.iBrake.setX(i, car.brake ? 1 : 0);
    mesh.count++;
    const spec = this.lib.manifest[key];
    if (this.nBlob < BLOB_MAX) {
      this.blobs.setMatrixAt(this.nBlob++, B.makeScale(spec.width_m * 1.25, 1, spec.length_m * 1.1).premultiply(m));
    }
    if (car.beacon && !isTrailer && this.night > 0.05 && performance.now() % 900 < 300 && this.nHalo < HALO_MAX) {
      L.set(0, 2.1, 0).applyMatrix4(m);                 // a plant patrol's amber roof beacon (PT5)
      this.hp.setXYZ(this.nHalo, L.x, L.y, L.z);
      this.hc.setXYZ(this.nHalo++, 1.6 * this.night, 0.75 * this.night, 0.05);
    }
    if (this.night < 0.02 && !car.brake) return;
    for (const kind of isTrailer ? ["tail"] : ["head", "tail"]) {
      const s = kind === "head" ? this.night * 1.3 : this.night * 0.6 + (car.brake ? 0.9 : 0);
      if (s < 0.02) continue;
      for (const l of mod.lens[kind]) {
        if (this.nHalo >= HALO_MAX) return;
        const c = kind === "head" ? HEAD : TAIL;
        L.copy(l).applyMatrix4(m);
        this.hp.setXYZ(this.nHalo, L.x, L.y, L.z);
        this.hc.setXYZ(this.nHalo++, c[0] * s, c[1] * s, c[2] * s);
      }
    }
  }

  update(cars, camera, renderer, night, dayShadow) {
    vehicleUniforms.u_night.value = night;
    this.night = night;
    for (const mod of Object.values(this.lib.models)) { mod.near.count = 0; mod.far.count = 0; }
    this.hp = this.halos.geometry.attributes.position;
    this.hc = this.halos.geometry.attributes.color;
    this.nHalo = 0; this.nBlob = 0;
    const camPos = camera.position;
    for (const car of cars) {
      along(car, car.bodyLen / 2, pos, dir);
      pose(pos, dir, M);
      this.put(car.model, M, camPos, car, false);
      if (!car.trailer) continue;
      const t = this.lib.manifest[car.trailer], kp = t.attach?.kingpin?.[1] ?? KINGPIN;
      const ax = t.axles_y ? t.axles_y.reduce((a, b) => a + b, 0) / t.axles_y.length : -6.6;
      along(car, car.bodyLen / 2 + FIFTH, K);                   // fifth wheel ≈ on the path
      along(car, car.bodyLen / 2 + FIFTH + STEER * (kp - ax), R);
      dir.subVectors(K, R).normalize();
      pos.copy(K).addScaledVector(dir, -kp);
      pose(pos, dir, M);
      this.put(car.trailer, M, camPos, car, true);
    }
    for (const mod of Object.values(this.lib.models)) for (const m of [mod.near, mod.far]) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.iPaint.needsUpdate = true;
      m.geometry.attributes.iBrake.needsUpdate = true;
    }
    this.blobs.count = dayShadow > 0.02 ? this.nBlob : 0;
    this.blobs.instanceMatrix.needsUpdate = true;
    this.blobMat.opacity = 0.55 * dayShadow;
    this.halos.geometry.setDrawRange(0, this.nHalo);
    this.hp.needsUpdate = true; this.hc.needsUpdate = true;
    this.haloMat.uniforms.u_scale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }

  setVisible(on) { this.halos.visible = this.blobs.visible = on; }
}
