// Planar reflection for the water (water/water_design.md W2, decided 2026-12-26): the scene drawn once a
// frame from the camera mirrored in the water level nearest the view target, at SCALE of the screen
// resolution, into a half-float target with depth (the water shader reads the depth to tell sky from
// scene). The near plane is the water plane itself (oblique projection, as three's Reflector), so nothing
// under the water shows. Not drawn: the water itself; when the camera is below the level; when no water
// mesh is in view. The clouds and haze are post effects, so they are not in the reflection.
// One mirror level at a time: bodies (or parts of a sloped stream) more than ~1 m off it keep the sky map.
// Cost (Matthew: refinery views at 22 fps with it, CPU-bound per draw): redrawn every EVERY-th frame (the
// shader keeps sampling the last one with its own matrix, so it stays in place) and only out to FAR_M — the
// far plant blocks and globe tiles beyond are left to the sky (?reflevery=1 = every frame).
import * as THREE from "three";

const SCALE = 0.5;
const FAR_M = 2500;
const EVERY = Number(new URLSearchParams(location.search).get("reflevery") ?? 2);
const CLIP_BIAS = 0.0;
// Skipped (sky map instead) when the water covers less than MIN_COVER of the screen: a thin bayou far off
// (White Oak Bayou from 150 m up: 10–18 fps with the whole scene redrawn for a sliver; Matthew's FPS log
// 2026-12-29). ?reflmin=0 = always reflect.
const MIN_COVER = Number(new URLSearchParams(location.search).get("reflmin") ?? 0.03);

export class PlanarReflection {
  constructor(renderer, W) {
    this.renderer = renderer;
    this.W = W;                                       // the water material's uniforms (water_glsl.js)
    this.mirror = new THREE.PerspectiveCamera();
    this.mirror.matrixAutoUpdate = true;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
    this.target.depthTexture.type = THREE.UnsignedIntType;
    W.u_wRefl.value = this.target.texture;
    W.u_wReflDepth.value = this.target.depthTexture;
    this._v = new THREE.Vector3(); this._t = new THREE.Vector3(); this._q = new THREE.Vector4();
    this._plane = new THREE.Plane(); this._clip = new THREE.Vector4(); this._rot = new THREE.Matrix4();
    this._size = new THREE.Vector2(); this._frustum = new THREE.Frustum(); this._m = new THREE.Matrix4();
    this._frame = 0; this._level = null;
  }

  /** Draw the reflection of `scene` in the plane y = level (world metres) for `camera`; `water` (a Group)
   *  is hidden while drawing and tells whether any water is in view. Returns whether it drew. */
  render(scene, camera, water, level) {
    const W = this.W, r = this.renderer;
    if (level === null || camera.position.y < level + 0.3 || !this._inView(camera, water)) { W.u_wReflOn.value = 0; return false; }
    if (W.u_wReflOn.value && level === this._level && ++this._frame % Math.max(1, EVERY)) return false;   // keep the last one
    this._level = level;
    this._fit();
    this._place(camera, level);
    const rt = r.getRenderTarget(), shadow = r.shadowMap.autoUpdate, xr = r.xr.enabled;
    water.visible = false;
    r.shadowMap.autoUpdate = false;
    r.xr.enabled = false;
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, this.mirror);
    r.setRenderTarget(rt);
    r.shadowMap.autoUpdate = shadow;
    r.xr.enabled = xr;
    water.visible = true;
    W.u_wReflMat.value.multiplyMatrices(this.mirror.projectionMatrix, this.mirror.matrixWorldInverse);
    W.u_wReflH.value = level;
    W.u_wReflOn.value = 1;
    return true;
  }

  _inView(camera, water) {
    this._frustum.setFromProjectionMatrix(this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seen = water.children.filter((m) => { const s = m.geometry.boundingSphere; return s && this._frustum.intersectsSphere(s); });
    return seen.length > 0 && (MIN_COVER <= 0 || this._cover(seen) >= MIN_COVER);
  }

  /** Share of the screen the water triangles cover (projected, clamped to the screen; occlusion ignored). */
  _cover(meshes) {
    const vp = this._m, a = new THREE.Vector4(), b = new THREE.Vector4(), c = new THREE.Vector4();
    const ndc = (v) => [Math.max(-1, Math.min(1, v.x / v.w)), Math.max(-1, Math.min(1, v.y / v.w))];
    let area = 0;
    for (const m of meshes) {
      const pos = m.geometry.attributes.position, idx = m.geometry.index, mw = m.matrixWorld;
      const n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i += 3) {
        const k = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
        const v = [a, b, c].map((t, j) => t.set(pos.getX(k[j]), pos.getY(k[j]), pos.getZ(k[j]), 1).applyMatrix4(mw).applyMatrix4(vp));
        if (v.some((t) => t.w <= 0)) continue;
        const [p, q, r] = v.map(ndc);
        area += Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2;
        if (area >= 4 * MIN_COVER) return 1;          // enough: stop counting
      }
    }
    return area / 4;                                 // NDC square = 4
  }

  _fit() {
    this.renderer.getDrawingBufferSize(this._size);
    const w = Math.max(1, Math.round(this._size.x * SCALE)), h = Math.max(1, Math.round(this._size.y * SCALE));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
  }

  _place(camera, level) {                           // three's Reflector.js, for the horizontal plane y = level
    const n = new THREE.Vector3(0, 1, 0), p = this._v.set(camera.position.x, level, camera.position.z);
    const m = this.mirror;
    this._rot.extractRotation(camera.matrixWorld);
    const look = this._t.set(0, 0, -1).applyMatrix4(this._rot).add(camera.position);
    m.position.subVectors(p, camera.position).reflect(n).negate().add(p);   // camera mirrored in the plane
    look.subVectors(p, look).reflect(n).negate().add(p);
    m.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    m.lookAt(look);
    Object.assign(m, { fov: camera.fov, aspect: camera.aspect, zoom: camera.zoom, near: camera.near, far: Math.min(camera.far, FAR_M) });
    m.updateMatrixWorld();
    m.updateProjectionMatrix();
    // oblique near plane = the water plane (Lengyel), in the mirror camera's view space
    this._plane.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(m.matrixWorldInverse);
    const c = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const e = m.projectionMatrix.elements, q = this._q;
    q.x = (Math.sign(c.x) + e[8]) / e[0];
    q.y = (Math.sign(c.y) + e[9]) / e[5];
    q.z = -1.0;
    q.w = (1.0 + e[10]) / e[14];
    c.multiplyScalar(2.0 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1.0 - CLIP_BIAS; e[14] = c.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
  }
}
