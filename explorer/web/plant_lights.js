// Plant lights on the three.js page (CityFab I5, industrial_design.md § Lighting), from
// plant.json asset.extras.cityfab.plantLights (step 5: [lon, lat, ellipsoidal h, code,
// metres above its ground] per fixture). The lenses themselves and the light baked into
// each part are in the plant material patch (plant_glsl.js); this file adds:
// - halos: one point sprite per lens (code 5 tinted per zone, 7 red and blinking), at night;
// - flames: a flickering billboard on every flare stack (code 8), day and night, with a
//   large warm glow at night;
// - ground pools, for a plant with no ground skin: painted once into a texture over the plant
//   (world x / z, as the terrain mask) and added to the globe's surface at night by
//   PlantPoolsPlugin. With a skin (step 1e in the plant, I6) step 5 bakes the same pools
//   into the skin (_PLANTNIGHT) and the ground shader tints them; nothing is painted.
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";
import { POOL_GAIN, RED, blinkOn, zoneTint } from "./plant_glsl.js";

const HALO = { sizeM: 1.2, minPx: 2.0, strength: 1.2 };
const GLOW = { sizeM: 45, minPx: 6, strength: 0.45 };
const FLAME = { w: 7, h: 16 };
const POOL = { mPerPx: 0.5, maxPx: 4096, marginM: 40, reachM: 30, flareM: 160, gain: POOL_GAIN, peak: 0.45, flarePeak: 0.22 };

const POINT_VS = `
uniform float u_scale, u_sizeM, u_minPx;
attribute vec3 color; attribute float blink;
varying vec3 v_col; varying float v_blink;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xyz += normalize(-mv.xyz) * 0.5;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(u_sizeM * u_scale / max(-mv.z, 0.1), u_minPx);
  v_col = color; v_blink = blink;
}`;
const POINT_FS = `
uniform float u_strength, u_blinkOn;
varying vec3 v_col; varying float v_blink;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-r * r * 6.0) * (1.0 - smoothstep(0.6, 1.0, r)) * mix(1.0, u_blinkOn, v_blink);
  gl_FragColor = vec4(v_col * a * u_strength, 1.0);
}`;
const FLAME_VS = "varying vec2 v_uv; void main() { v_uv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
const FLAME_FS = `
uniform float u_t, u_seed;
varying vec2 v_uv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = v_uv; float t = u_t * 2.2 + u_seed;
  float flick = 0.55 * n(vec2(p.x * 4.0, p.y * 3.0 - t)) + 0.3 * n(vec2(p.x * 9.0, p.y * 7.0 - t * 1.7)) + 0.15;
  float width = mix(0.42, 0.03, pow(p.y, 0.8)) * (0.8 + 0.4 * flick);
  float body = 1.0 - smoothstep(width * 0.6, width, abs(p.x - 0.5 + 0.06 * sin(t + p.y * 4.0)));
  float k = body * smoothstep(0.0, 0.08, p.y) * (1.0 - smoothstep(0.55, 1.0, p.y * (0.9 + 0.3 * flick)));
  vec3 c = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.85, 0.45), k * k);
  #ifdef CORE
  if (k * 1.4 < 0.5) discard;       // depth-only core: clouds and haze treat the flame as solid
  #endif
  gl_FragColor = vec4(c * 1.6, clamp(k * 1.4, 0.0, 1.0));
}`;

function points(world, colours, blink, cfg) {
  const g = new THREE.BufferGeometry().setFromPoints(world);
  g.setAttribute("color", new THREE.Float32BufferAttribute(colours.flat(), 3));
  g.setAttribute("blink", new THREE.Float32BufferAttribute(blink, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { u_scale: { value: 1 }, u_sizeM: { value: cfg.sizeM }, u_minPx: { value: cfg.minPx },
                u_strength: { value: 0 }, u_blinkOn: { value: 1 } },
    vertexShader: POINT_VS, fragmentShader: POINT_FS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 10;
  return p;
}

export class PlantLights {
  /** list: plant.json's plantLights (or undefined); scene: where halos / flames go. */
  constructor(list, scene) {
    this.list = list ?? [];
    this.scene = scene;
    this.halos = this.glows = null;
    this.flames = [];
    this.pools = new PlantPoolsPlugin();
    this.placed = this.list.length === 0;
  }

  /** Once the city tileset's frame is ready. skin: the city has a ground skin (ground.json) —
   *  its vertices carry the pools (_PLANTNIGHT, step 5), so none are painted on the globe. */
  place(tiles, skin = false) {
    if (this.placed) return;
    this.placed = true;
    const lights = this.list.map(([lon, lat, h, code, above]) => ({ w: toWorld(tiles, lon, lat, h), code, above }));
    const lens = lights.filter((l) => l.code === 5 || l.code === 7);
    this.halos = points(lens.map((l) => l.w), lens.map((l) => (l.code === 7 ? RED : zoneTint(l.w.x, l.w.z))),
                        lens.map((l) => (l.code === 7 ? 1 : 0)), HALO);
    this.scene.add(this.halos);
    const flares = lights.filter((l) => l.code === 8);
    this.glows = points(flares.map((l) => l.w.clone().add(new THREE.Vector3(0, FLAME.h * 0.4, 0))),
                        flares.map(() => [1.0, 0.5, 0.15]), flares.map(() => 0), GLOW);
    this.scene.add(this.glows);
    flares.forEach((l, i) => {
      const m = new THREE.ShaderMaterial({ uniforms: { u_t: { value: 0 }, u_seed: { value: i * 7.3 } },
        vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, toneMapped: false });
      const geo = new THREE.PlaneGeometry(FLAME.w, FLAME.h).translate(0, FLAME.h / 2, 0);
      const q = new THREE.Mesh(geo, m);
      // The flame's bright core also writes depth (no colour): the clouds composite over every pixel with
      // nothing solid in it, and drew over the see-through flame (Matthew, 2026-12-25).
      const core = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: m.uniforms, vertexShader: FLAME_VS,
        fragmentShader: FLAME_FS, defines: { CORE: 1 }, colorWrite: false, side: THREE.DoubleSide }));
      for (const o of [core, q]) { o.position.copy(l.w); this.flames.push(o); this.scene.add(o); }
      core.renderOrder = 10.5;
      q.renderOrder = 11;
    });
    if (!skin) this.pools.paint(lights);
  }

  /** Every frame: night 0–1, t = seconds. */
  update(camera, renderer, night, t) {
    const scale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const [p, cfg] of [[this.halos, HALO], [this.glows, GLOW]]) {
      if (!p) continue;
      p.visible = night > 0.01 && !this.hidden;
      p.material.uniforms.u_scale.value = scale;
      p.material.uniforms.u_strength.value = cfg.strength * night;
      p.material.uniforms.u_blinkOn.value = blinkOn(t);
    }
    for (const f of this.flames) {
      f.material.uniforms.u_t.value = t;
      f.lookAt(camera.position.x, f.position.y, camera.position.z);    // turns about up only
    }
    this.pools.U.u_poolNight.value = night;
  }
}

/** Globe plugin: adds the painted pools to the terrain's colour at night. */
export class PlantPoolsPlugin {
  constructor() {
    this.name = "CITYFAB_PLANT_POOLS";
    this.U = { u_pools: { value: null }, u_poolMin: { value: new THREE.Vector2() },
               u_poolSize: { value: new THREE.Vector2(1, 1) }, u_poolOn: { value: 0 }, u_poolNight: { value: 0 } };
    this.patched = 0;
  }

  paint(lights) {
    const lit = lights.filter((l) => (l.code === 5 && l.above < POOL.reachM) || l.code === 8);
    if (!lit.length) return;
    const xs = lit.map((l) => l.w.x), zs = lit.map((l) => l.w.z), m = POOL.marginM + POOL.flareM;
    const min = new THREE.Vector2(Math.min(...xs) - m, Math.min(...zs) - m);
    const size = new THREE.Vector2(Math.max(...xs) + m - min.x, Math.max(...zs) + m - min.y);
    const s = Math.min(1 / POOL.mPerPx, POOL.maxPx / Math.max(size.x, size.y));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(size.x * s);
    canvas.height = Math.ceil(size.y * s);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";                             // opaque, colour pre-scaled: the canvas stores premultiplied
    ctx.fillRect(0, 0, canvas.width, canvas.height);    // alpha, so a translucent stop would upload at full colour
    ctx.globalCompositeOperation = "lighter";
    for (const l of lit) {
      const flare = l.code === 8;
      const r = (flare ? POOL.flareM : Math.min(Math.max(l.above * 1.3 + 4, 6), 30)) * s;
      const a = flare ? POOL.flarePeak : POOL.peak * Math.min(Math.max(5 / Math.max(l.above, 1), 0.12), 1);
      const tint = flare ? [1.0, 0.45, 0.12] : zoneTint(l.w.x, l.w.z);
      const x = (l.w.x - min.x) * s, y = (l.w.z - min.y) * s;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1]) {       // ~Gaussian falloff: no visible rim
        const k = a * Math.exp(-f * f * 4.0) * (1 - f);
        g.addColorStop(f, `rgb(${tint.map((c) => Math.round(c * k * 255)).join(",")})`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false;                                  // row 0 = min z, as the shader reads it
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    this.U.u_pools.value = tex;
    this.U.u_poolMin.value.copy(min);
    this.U.u_poolSize.value.copy(size);
    this.U.u_poolOn.value = 1;
  }

  processTileModel(scene) {
    scene.traverse((o) => { if (o.isMesh && !o.material.userData.cityfabPools) this._patch(o.material); });
  }

  _patch(m) {
    m.userData.cityfabPools = true;
    const prev = m.onBeforeCompile, U = this.U;
    const prevKey = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => `cityfab_pools|${prevKey()}`;
    m.onBeforeCompile = (shader, renderer) => {
      prev?.call(m, shader, renderer);
      if (!shader.fragmentShader.includes("#include <emissivemap_fragment>")) return;   // unlit material
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 cf_pw;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ncf_pw = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying vec3 cf_pw; uniform sampler2D u_pools; uniform vec2 u_poolMin, u_poolSize; uniform float u_poolOn, u_poolNight;`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (u_poolOn > 0.5 && u_poolNight > 0.01) {
  vec2 cf_q = (cf_pw.xz - u_poolMin) / u_poolSize;
  if (all(greaterThan(cf_q, vec2(0.0))) && all(lessThan(cf_q, vec2(1.0))))
    totalEmissiveRadiance += diffuseColor.rgb * texture(u_pools, cf_q).rgb * ${POOL.gain.toFixed(1)} * u_poolNight;
}`);
    };
    m.needsUpdate = true;
    this.patched++;
  }
}
