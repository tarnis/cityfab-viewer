// Our custom shaders on the three.js page, as a 3DTilesRendererJS plugin: each tile's
// materials are patched by what the tile is (its content URI, as step 5 names them):
// buildings/*.glb → building shader, plant/*.glb → weathering only, instanced/ground_*.glb
// → terrain blend, other
// instanced/*.glb (tree / prop / wire cells) → scene shader (lens glow, lamp light).
// One set of uniforms for all tiles; setters below drive them from the page's controls
// (the lamp uniforms are added by street_lights.js, before any tile compiles).
import * as THREE from "three";
import { patchMaterial } from "./material_patch.js";
import { TEX, groundUniformValues } from "../../gui/static/ground_glsl.js";
import { DEFAULT_WEATHER, DEFAULT_LIT, MORTAR_HEX } from "../../gui/static/building_shader.js";
import { LAMP_GLOW } from "../../gui/static/scene_shader.js";
import { featherUniforms } from "./skin_feather.js";
import { cloudShadowUniforms } from "./cloud_shadow_glsl.js";

const ONE_PLANE = /^(trim|fabric|metal)/;   // railings, awnings, fascia boards: single planes, seen from both sides

function kindOf(uri) {
  if (/(^|\/)buildings\/[^/]+\.glb/.test(uri)) return "building";
  if (/(^|\/)plant\/[^/]+\.glb/.test(uri)) return "plant";
  if (/(^|\/)instanced\/ground_[^/]+\.glb/.test(uri)) return "ground";
  if (/(^|\/)instanced\/[^/]+\.glb/.test(uri)) return "scene";
  return null;
}

/** Shared uniforms; baseUrl = the tileset's folder (ends with "/"), ext = the ground
 *  shader textures' type (ground.json asset.extras.cityfab.shaderTextureExt; null = no ground skin). */
export function makeUniforms(baseUrl, ext, renderer) {
  const mortar = new THREE.Color(MORTAR_HEX);        // three keeps colours linear
  const U = {
    u_night: { value: 0 }, u_weather: { value: DEFAULT_WEATHER }, u_lit: { value: DEFAULT_LIT },
    u_mortar: { value: new THREE.Vector3(mortar.r, mortar.g, mortar.b) }, u_mortarOn: { value: 1 },
    u_glow: { value: LAMP_GLOW }, u_time: { value: 0 },     // u_time: s, obstruction lights blink (I5)
  };
  for (const [k, v] of Object.entries(groundUniformValues())) U[k] = { value: new THREE.Vector3(...v) };
  Object.assign(U, featherUniforms());                // off until setFeather (skin edge → aerial photo)
  Object.assign(U, cloudShadowUniforms());            // off until clouds draw (C4)
  const loader = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  for (const [name, [key]] of Object.entries(TEX)) {
    const t = ext ? loader.load(`${baseUrl}instanced/tex/${key}_albedo.${ext}`) : new THREE.Texture();
    t.colorSpace = THREE.NoColorSpace;               // raw sRGB bytes: the GLSL converts, as in Cesium
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, aniso);
    U[name] = { value: t };
  }
  return U;
}

export class CityShaderPlugin {
  constructor(uniforms) {
    this.name = "CITYFAB_SHADERS";
    this.U = uniforms;
    this.counts = { building: 0, plant: 0, ground: 0, scene: 0 };
  }

  processTileModel(scene, tile) {
    const kind = kindOf(tile.content?.uri ?? "");
    if (!kind) return;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        // Buildings are exported double-sided; their walls / roofs / openings are closed and wound
        // consistently (checked: 343k detail triangles, none flipped), and the detail district's layered
        // recesses doubled the pixel work (Matthew's 2070 Super: 24 fps). Thin parts stay two-sided.
        if (kind === "building" && !ONE_PLANE.test(m.name ?? "")) m.side = THREE.FrontSide;
        patchMaterial(m, kind, this.U);
        this.counts[kind]++;
      }
    });
  }
}

const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
export const setNight = (U, night) => { U.u_night.value = clamp01(night); };
export const setWeathering = (U, s) => { U.u_weather.value = clamp01(s); };
export const setLitShare = (U, s) => { U.u_lit.value = clamp01(s); };
export const setTime = (U, seconds) => { U.u_time.value = seconds % 3600; };
