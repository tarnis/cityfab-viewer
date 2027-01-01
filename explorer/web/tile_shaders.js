// Our custom shaders on the three.js page, as a 3DTilesRendererJS plugin: each tile's
// materials are patched by what the tile is (its content URI, as step 5 names them):
// buildings/*.glb → building shader, plant/*.glb → weathering only, instanced/ground_*.glb
// → terrain blend, other
// instanced/*.glb (tree / prop / wire cells) → scene shader (lens glow, lamp light); far-tree
// impostor materials (tree_impostor, extras.cityfab_impostor) also get the billboard (impostor_glsl.js).
// One set of uniforms for all tiles; setters below drive them from the page's controls
// (the lamp uniforms are added by street_lights.js, before any tile compiles).
import * as THREE from "three";
import { patchMaterial } from "./material_patch.js";
import { impostorDepth, patchImpostor } from "./impostor_glsl.js";
import { TEX, groundUniformValues } from "../../gui/static/ground_glsl.js";
import { DEFAULT_WEATHER, DEFAULT_LIT, MORTAR_HEX } from "../../gui/static/building_shader.js";
import { LAMP_GLOW } from "../../gui/static/scene_shader.js";
import { featherUniforms } from "./skin_feather.js";
import { cloudShadowUniforms } from "./cloud_shadow_glsl.js";

export const GLASS_SEE = 0.75;   // how see-through the windows are (Matthew 2027-01-01: "try 75% see through")
const U_ANISO = 8;   // three clamps it to what the GPU has
const ONE_PLANE = /^(trim|fabric|metal)/;   // railings, awnings, fascia boards: single planes, seen from both sides

export function kindOf(uri) {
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
    u_night: { value: 0 }, u_weather: { value: DEFAULT_WEATHER }, u_lit: { value: DEFAULT_LIT }, u_shop: { value: 1 }, u_hour: { value: -1 },
    u_shopAtlas: { value: new THREE.Texture() }, u_shopRooms: { value: 0 },   // SI3: loadShopRooms
    u_see: { value: GLASS_SEE }, u_mirror: { value: 1 },     // how see-through, how reflecting (× the design values)
    u_glass: { value: 0 },                           // the shared glass: setGlass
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

/** The modelled shop rooms (step 5 copies the atlas beside a tileset that has shops); until it is there, or without
 *  it, storefronts keep the drawn shops of shop_shader.js. */
function loadShopRooms(U, baseUrl) {
  new THREE.TextureLoader().load(`${baseUrl}shops/rooms.webp`, (t) => {
    Object.assign(t, { colorSpace: THREE.SRGBColorSpace, anisotropy: U_ANISO });
    U.u_shopAtlas.value = t; U.u_shopRooms.value = 1;
  }, undefined, () => {});
}

export class CityShaderPlugin {
  constructor(uniforms, baseUrl = "") {
    this.name = "CITYFAB_SHADERS";
    this.U = uniforms;
    this.baseUrl = baseUrl;
    this.shopsAsked = false;                         // the room atlas loads with the first shop front
    this.counts = { building: 0, plant: 0, ground: 0, scene: 0, impostor: 0 };
  }

  processTileModel(scene, tile) {
    const kind = kindOf(tile.content?.uri ?? "");
    if (!kind) return;
    const bridge = /(^|\/)instanced\/bridge_[^/]+\.glb/.test(tile.content?.uri ?? "");
    scene.traverse((o) => {
      if (!o.isMesh) return;
      if (kind === "building" && !this.shopsAsked && o.geometry.attributes._shop) {
        this.shopsAsked = true;
        loadShopRooms(this.U, this.baseUrl);
      }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        // Buildings are exported double-sided; their walls / roofs / openings are closed and wound
        // consistently (checked: 343k detail triangles, none flipped), and the detail district's layered
        // recesses doubled the pixel work (Matthew's 2070 Super: 24 fps). Thin parts stay two-sided.
        if (kind === "building" && !ONE_PLANE.test(m.name ?? "")) m.side = THREE.FrontSide;
        // Trees (T6): billboard impostors; their shadow comes from a depth material turned to the sun.
        if (kind === "scene" && patchImpostor(m)) {
          Object.assign(o, { castShadow: true, customDepthMaterial: impostorDepth(m) });
          this.counts.impostor++;
        }
        // Bridge decks (B2) end on the DEM, level with the ground skin under them: pulled forward in depth
        // so the deck wins where the two meet (Matthew: flickering where the I-10 deck reaches the ground).
        if (bridge) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
        // Far ground (1 km tiles, module_05_tiles/ground_far.py): one baked picture, mostly seen at low angles.
        if (m.name === "ground_far" && m.map) m.map.anisotropy = U_ANISO;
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
export const setShops = (U, open, hours = -1) => { U.u_shop.value = clamp01(open); U.u_hour.value = hours; };   // SG3 / SI2 shop hours
/** One glass for every window (glass_glsl.js): on / off, how see-through and how reflecting (1 = as designed). */
export const setGlass = (U, on, see = GLASS_SEE, mirror = 1) => { U.u_glass.value = on ? 1 : 0; U.u_see.value = see; U.u_mirror.value = mirror; };
export const setTime = (U, seconds) => { U.u_time.value = seconds % 3600; };
