// Terrain mask on the three.js page, as in the Cesium viewers (gui/static/terrain_mask.js):
// the globe's terrain is cut away under our ground skin, so it never shows through
// (or over) the skin. The outline is ground.json asset.extras.cityfab.terrainMask
// (step 5, terrain_mask.py: polygons in degrees, already inset 0.5 m). Here it is drawn
// once into a mask texture over its bounding box in the world frame (~0.4 m a pixel);
// globe fragments whose world x / z land on it are discarded. A plugin on the globe
// tileset patches every terrain tile's material (chaining any earlier hook), adding the cloud shadows (C4).
// A second mask cuts the globe under the water (W1, water.json `cut`: 5 m inside the shore, islands kept).
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";
import { patchCloudShadow } from "./cloud_shadow_glsl.js";

const MAX_PX = 4096;

const VS_HEAD = "varying vec3 cf_wp;";
const VS_BODY = "cf_wp = (modelMatrix * vec4(transformed, 1.0)).xyz;";
const FS_HEAD = `varying vec3 cf_wp; uniform sampler2D u_mask; uniform vec2 u_maskMin, u_maskSize; uniform float u_maskOn;
uniform sampler2D u_water; uniform vec2 u_waterMin, u_waterSize; uniform float u_waterOn;`;
const FS_BODY = `if (u_maskOn > 0.5) {
  vec2 cf_m = (cf_wp.xz - u_maskMin) / u_maskSize;
  if (all(greaterThan(cf_m, vec2(0.0))) && all(lessThan(cf_m, vec2(1.0))) && texture(u_mask, cf_m).r > 0.5) discard;
}
if (u_waterOn > 0.5) {
  vec2 cf_w = (cf_wp.xz - u_waterMin) / u_waterSize;
  if (all(greaterThan(cf_w, vec2(0.0))) && all(lessThan(cf_w, vec2(1.0))) && texture(u_water, cf_w).r > 0.5) discard;
}`;
const UNIFORMS = ["u_mask", "u_maskMin", "u_maskSize", "u_maskOn", "u_water", "u_waterMin", "u_waterSize", "u_waterOn"];

/** World-frame polygons (each [exterior, hole, …] of Vector3) → a mask texture over their box (x / z). */
function paint(polys) {
  const pts = polys.flat(2);
  const min = new THREE.Vector2(Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.z)));
  const max = new THREE.Vector2(Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.z)));
  const size = max.clone().sub(min);
  const s = MAX_PX / Math.max(size.x, size.y);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(size.x * s);
  canvas.height = Math.ceil(size.y * s);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  for (const rings of polys) {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"]((p.x - min.x) * s, (p.z - min.y) * s));
      ctx.closePath();
    }
    ctx.fill("evenodd");                                // holes (islands) stay globe
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;                                    // row 0 = min z, as the shader reads it
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  return { canvas, tex, min, size };
}

export class TerrainMaskPlugin {
  /** cloudU: the page's uniforms holding cloudShadowUniforms() — globe tiles take the cloud shadows too. */
  constructor(cloudU = null) {
    this.cloudU = cloudU;
    this.name = "CITYFAB_TERRAIN_MASK";
    this.U = { u_mask: { value: null }, u_maskMin: { value: new THREE.Vector2() },
               u_maskSize: { value: new THREE.Vector2(1, 1) }, u_maskOn: { value: 0 },
               u_water: { value: null }, u_waterMin: { value: new THREE.Vector2() },
               u_waterSize: { value: new THREE.Vector2(1, 1) }, u_waterOn: { value: 0 } };
    this.patched = 0;
  }

  /** rings: terrainMask polygons ([[lon, lat], …] each); city = a tileset in the same frame. */
  setMask(rings, city, h) {
    const { canvas, tex, min, size } = paint(rings.map((r) => [r.map(([lon, lat]) => toWorld(city, lon, lat, h))]));
    this.canvas = canvas;                               // skin_feather.js blurs it into the edge distance
    this.U.u_mask.value = tex;
    this.U.u_maskMin.value.copy(min);
    this.U.u_maskSize.value.copy(size);
    this.U.u_maskOn.value = 1;
  }

  /** bodies: water.json bodies ({level_h, cut: [[exterior, hole…] in degrees]}); city = a tileset in the frame. */
  setWaterCut(bodies, city) {
    const polys = bodies.flatMap((b) => b.cut.map((rings) =>
      rings.map((r) => r.map(([lon, lat]) => toWorld(city, lon, lat, b.level_h)))));
    if (!polys.length) return;
    const { tex, min, size } = paint(polys);
    this.U.u_water.value = tex;
    this.U.u_waterMin.value.copy(min);
    this.U.u_waterSize.value.copy(size);
    this.U.u_waterOn.value = 1;
  }

  setEnabled(on) { this.U.u_maskOn.value = on && this.U.u_mask.value ? 1 : 0; }

  processTileModel(scene) {
    scene.traverse((o) => {
      if (o.isMesh && !o.material.userData.cityfabMask) this._patch(o.material);
    });
  }

  _patch(m) {
    m.userData.cityfabMask = true;
    const prev = m.onBeforeCompile, U = this.U;
    const prevKey = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => `cityfab_mask|${prevKey()}`;
    m.onBeforeCompile = (shader, renderer) => {
      prev?.call(m, shader, renderer);
      for (const k of UNIFORMS) shader.uniforms[k] = U[k];
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${VS_HEAD}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VS_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${FS_HEAD}`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${FS_BODY}`);
      if (this.cloudU) patchCloudShadow(shader, this.cloudU);
    };
    m.needsUpdate = true;
    this.patched++;
  }
}
