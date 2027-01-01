// Weathering shader for the building tiles (buildings.json): the shared library
// albedo + one tint per wall reads flat, where the old per-building textures
// mixed colours. Per pixel, in each building's own coordinates (never repeats
// like a tiled texture): light / dark patches a few meters across with a warm /
// cool drift, blotches (~0.5 m), grime toward the ground, faint rain streaks,
// thin scratches, a colour mottle at about brick size (several colours in one
// wall, as the old per-building textures had) and fine speckle. Glazing is
// left alone: Module 05 flags it (glazing_flag.py, TEXCOORD_1 = kind), never
// guessed from roughness (brick / siding roughness dips low in spots, which
// lit specks on walls at night). Strength 0 = no weathering.
// Mortar: brick library textures carry a mortar mask in their albedo alpha
// (material converter; opaque glTF ignores it); those pixels take MORTAR_HEX
// instead of the brick tint, so white / grey mortar on red brick shows. One
// default colour for now; per-building colours later.
// Night (u_night 0 day … 1 night; dusk in between, rooms switch on one by one
// as it rises): window glass glows by ROOM — windows of one building in
// one cell of the wall (5 or 9 m wide per building, one storey high) share
// on / off and light colour (warm, neutral, cool LED, TV blue); each building
// has its own share of lit rooms around u_lit; a lit window shows the room
// behind it (interior_shader.js). Used by the GUI Viewer and the
// public page; other viewers show the plain materials. The GLSL itself is in
// building_glsl.js (shared with the three.js page).
/* global Cesium */
import { BUILDING_GLSL } from "./building_glsl.js";

export const DEFAULT_WEATHER = 0.35;
export const MORTAR_HEX = "#B9B4AA";                 // light grey: the common Houston brick mortar
export const DEFAULT_LIT = 0.3;                      // share of rooms lit at night

const FRAGMENT = `${BUILDING_GLSL}
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 eye = (czm_inverseModelView * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  bw_shade(fsInput.attributes.positionMC, fsInput.attributes.texCoord_0, fsInput.attributes.texCoord_1.x,
           fsInput.attributes.texCoord_1.y > 0.5 ? vec3(fsInput.attributes.texCoord_1.y * 7.0 + 3.5, 3.5, 3.5)   // batched (WA3)
             : czm_model[3].xyz, eye, material.diffuse, material.alpha, material.emissive);
}`;

function mortarLinear(hex) {                         // sRGB hex → linear (shader works in linear)
  const c = Cesium.Color.fromCssColorString(hex);
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return new Cesium.Cartesian3(lin(c.red), lin(c.green), lin(c.blue));
}

/** CustomShader for the buildings; strength 0–1 (setWeathering changes it live). */
export function buildingShader(strength = DEFAULT_WEATHER) {
  return new Cesium.CustomShader({
    uniforms: {
      u_weather: { type: Cesium.UniformType.FLOAT, value: strength },
      u_mortar: { type: Cesium.UniformType.VEC3, value: mortarLinear(MORTAR_HEX) },
      u_mortarOn: { type: Cesium.UniformType.FLOAT, value: 1.0 },
      u_night: { type: Cesium.UniformType.FLOAT, value: 0.0 },
      u_lit: { type: Cesium.UniformType.FLOAT, value: DEFAULT_LIT },
      u_shop: { type: Cesium.UniformType.FLOAT, value: 1.0 },      // shops open (SG3); setShops by the clock
      u_hour: { type: Cesium.UniformType.FLOAT, value: -1.0 },     // SI2 shop hours: not set here → u_shop for all
    },
    fragmentShaderText: FRAGMENT,
  });
}

/** Shops behind storefront glass: 0 closed … 1 open (shop_shader.shopOpen(hours)). */
export function setShops(shader, open) {
  shader?.setUniform("u_shop", Math.min(Math.max(open, 0), 1));
}

/** Share of rooms lit at night, 0–1. */
export function setLitShare(shader, share) {
  shader?.setUniform("u_lit", Math.min(Math.max(share, 0), 1));
}

export function setWeathering(shader, strength) {
  shader?.setUniform("u_weather", Math.min(Math.max(strength, 0), 1));
}
