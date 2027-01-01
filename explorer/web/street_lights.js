// Street lights on the three.js page, from scene.json asset.extras.cityfab.streetLights
// (step 5: [lon, lat, ellipsoidal height of the lens, "led" | "sodium"] per lamp).
// Two things at night (strength = the night factor):
// - a halo sprite at each lens: the lens itself is a 3 cm box under the cobra head,
//   hidden from above and a pixel thin from afar, so its glow blinked in and out; the
//   sprite sits a little toward the camera (pokes past the head), keeps a minimum
//   size in pixels, and fades with distance only through its size;
// - the lamps' light on our patched materials (lamp_light_glsl.js): every frame the
//   nearest MAX_LAMPS lenses to the view target go into the shared uniforms in view space.
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";
import { MAX_LAMPS } from "./lamp_light_glsl.js";

const COLOURS = { led: [0.95, 0.93, 0.86], sodium: [1.0, 0.58, 0.22] };   // as night_lights.py
const HALO = { sizeM: 1.6, minPx: 3.0, toCamM: 0.7, strength: 1.4 };

const HALO_VS = `
uniform float u_scale, u_sizeM, u_minPx, u_toCam;
attribute vec3 color;
varying vec3 v_col;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xyz += normalize(-mv.xyz) * u_toCam;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(u_sizeM * u_scale / max(-mv.z, 0.1), u_minPx);
  v_col = color;
}`;
const HALO_FS = `
uniform float u_strength;
varying vec3 v_col;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-r * r * 4.5) * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(v_col * a * u_strength, 1.0);
}`;

export class StreetLights {
  /** list: scene.json's streetLights; U: the shared shader uniforms (tile_shaders.js). */
  constructor(list, U, scene) {
    this.list = list ?? [];
    this.U = U;
    this.world = [];
    this.colours = this.list.map((l) => new THREE.Vector3(...(COLOURS[l[3]] ?? COLOURS.led)));
    this.data = new Float32Array(MAX_LAMPS * 2 * 4);   // row 0: view-space positions, row 1: colours
    const tex = new THREE.DataTexture(this.data, MAX_LAMPS, 2, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    U.u_lamps = { value: tex };
    this.v = new THREE.Vector3();
    U.u_lampN = { value: 0 };
    U.u_downV = { value: new THREE.Vector3(0, -1, 0) };
    this.halo = new THREE.ShaderMaterial({
      uniforms: { u_scale: { value: 1 }, u_sizeM: { value: HALO.sizeM }, u_minPx: { value: HALO.minPx },
                  u_toCam: { value: HALO.toCamM }, u_strength: { value: 0 } },
      vertexShader: HALO_VS, fragmentShader: HALO_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.points = null;
    this.scene = scene;
  }

  get placed() { return this.points !== null || this.list.length === 0; }

  /** Put the lamps in the world frame; call once the city tileset's frame is ready. */
  place(tiles) {
    if (this.placed) return;
    this.world = this.list.map(([lon, lat, h]) => toWorld(tiles, lon, lat, h));
    const g = new THREE.BufferGeometry().setFromPoints(this.world);
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colours.flatMap((c) => c.toArray()), 3));
    this.points = new THREE.Points(g, this.halo);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.scene.add(this.points);
  }

  /** Every frame: night 0–1, target = what the camera looks at. */
  update(camera, renderer, night, target) {
    const U = this.U;
    this.halo.uniforms.u_strength.value = HALO.strength * night;
    this.halo.uniforms.u_scale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (this.points) this.points.visible = night > 0.01 && !this.hidden;
    const n = night > 0.01 ? Math.min(this.world.length, MAX_LAMPS) : 0;
    const order = n ? this.world.map((p, i) => [p.distanceToSquared(target), i]).sort((a, b) => a[0] - b[0]) : [];
    for (let k = 0; k < n; k++) {
      const i = order[k][1], d = this.data, c = this.colours[i];
      this.v.copy(this.world[i]).applyMatrix4(camera.matrixWorldInverse);
      d.set([this.v.x, this.v.y, this.v.z, 1], k * 4);
      d.set([c.x * night, c.y * night, c.z * night, 1], (MAX_LAMPS + k) * 4);
    }
    if (n > 0) U.u_lamps.value.needsUpdate = true;     // one upload a frame, at night only
    U.u_lampN.value = n;
    U.u_downV.value.set(0, -1, 0).transformDirection(camera.matrixWorldInverse);
  }
}
