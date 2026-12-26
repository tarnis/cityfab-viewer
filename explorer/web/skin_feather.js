// Ground skin → globe without a hard line (CityFab2/ground/terrain_design.md § Where the ground
// skin meets the globe). Over the skin's outer FEATHER_M the ground shader blends our surfaces
// into the aerial photo step 5 writes (ground.json asset.extras.cityfab.aerial: the NAIP the
// globe's imagery comes from), ragged with noise like the splat edges; normals flatten and
// roughness rises with it. Distance to the edge = the terrain mask (terrain_mask.js) blurred
// in the page: 0.5 at the skin edge, → 1 inside. A city without `aerial` keeps the hard edge.
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";

export const FEATHER_M = 25;          // photo alone over the first ~5 m, half by ~10 m, our skin past ~20 m
const EDGE_PX = 2048;

/** Uniform defaults (merged into the shared uniforms; GLSL in FEATHER_GLSL). */
export function featherUniforms() {
  return {
    u_feather: { value: 0 }, u_aerial: { value: new THREE.Texture() }, u_edge: { value: new THREE.Texture() },
    u_aerialO: { value: new THREE.Vector2() }, u_aerialU: { value: new THREE.Vector2() },
    u_aerialV: { value: new THREE.Vector2() },
    u_edgeMin: { value: new THREE.Vector2() }, u_edgeSize: { value: new THREE.Vector2(1, 1) },
  };
}

// cf_w = world position; runs after gs_shade, before lighting (three's `normal`,
// `nonPerturbedNormal`, `roughnessFactor` are in scope there).
export const FEATHER_GLSL = `
void sf_feather(vec3 w, inout vec3 diffuse, inout vec3 n, vec3 n0, inout float rough) {
  if (u_feather < 0.5) return;
  vec2 xz = w.xz - u_aerialO;
  vec2 am = vec2(dot(xz, u_aerialU), dot(xz, u_aerialV));
  if (any(lessThan(am, vec2(0.0))) || any(greaterThan(am, vec2(1.0)))) return;
  float e = texture(u_edge, (w.xz - u_edgeMin) / u_edgeSize).r;
  float d = clamp((e - 0.5) / 0.47, 0.0, 1.0);          // 0 at the skin edge, 1 FEATHER_M inside
  if (d > 0.999) return;
  float nz = gs_noise(w.xz / 4.0) - 0.5 + 0.6 * (gs_noise(w.xz / 1.3 + 9.0) - 0.5);
  float f = smoothstep(0.2, 0.85, d + nz * 0.35);      // 1 = our skin; ragged, never a straight line
  diffuse = mix(gs_linear(texture(u_aerial, am).rgb), diffuse, f);
  n = normalize(mix(n0, n, f));
  rough = mix(1.0, rough, f);
}`;

/** Turn the feather on: aerial = ground.json's `aerial`, base = the tileset folder URL,
 *  mask = the TerrainMaskPlugin after setMask, city = a tileset in the frame, h = ground height. */
export function setFeather(U, aerial, base, mask, city, h) {
  if (!aerial || !mask.canvas) return false;
  const nw = toWorld(city, aerial.west, aerial.north, h), ne = toWorld(city, aerial.east, aerial.north, h);
  const sw = toWorld(city, aerial.west, aerial.south, h);
  const ax = new THREE.Vector2(ne.x - nw.x, ne.z - nw.z), ay = new THREE.Vector2(sw.x - nw.x, sw.z - nw.z);
  U.u_aerialO.value.set(nw.x, nw.z);
  U.u_aerialU.value.copy(ax).divideScalar(ax.lengthSq());         // world xz → u (west → east)
  U.u_aerialV.value.copy(ay).divideScalar(ay.lengthSq());         // world xz → v (north → south)
  const tex = new THREE.TextureLoader().load(base + aerial.file, () => { U.u_feather.value = 1; });
  tex.colorSpace = THREE.NoColorSpace;                // raw sRGB bytes: the GLSL converts
  tex.flipY = false;                                  // row 0 = north = v 0
  tex.anisotropy = 8;
  U.u_aerial.value = tex;
  U.u_edge.value = edgeTexture(mask);
  U.u_edgeMin.value.copy(mask.U.u_maskMin.value);
  U.u_edgeSize.value.copy(mask.U.u_maskSize.value);
  return true;
}

/** The mask canvas, smaller and blurred so 0.5 → 1 spans ~FEATHER_M (Gaussian σ = FEATHER_M / 2). */
function edgeTexture(mask) {
  const src = mask.canvas, k = Math.min(1, EDGE_PX / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.ceil(src.width * k);
  c.height = Math.ceil(src.height * k);
  const pxPerM = c.width / mask.U.u_maskSize.value.x;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";                             // opaque: a blurred edge over transparency would
  ctx.fillRect(0, 0, c.width, c.height);              // upload as white with partial alpha
  ctx.filter = `blur(${(FEATHER_M / 2) * pxPerM}px)`;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;                                    // as the mask: row 0 = min z
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
}
