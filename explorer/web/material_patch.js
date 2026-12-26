// Splices our Cesium viewers' shader code (the shared GLSL in gui/static) into the
// glTF materials three.js builds (MeshStandard / MeshPhysical), via onBeforeCompile.
// Kinds: "building" (weathering, mortar, lit rooms with interiors), "plant" (weathering
// per instance + the plant's lenses and baked self-light at night: plant_glsl.js), "ground" (terrain
// blend + street-light pools + plant pools `_PLANTNIGHT`, tinted per zone), "scene" (trees, poles, props, wires: street-light
// lenses glow at night). Buildings and the scene also take the street lamps' light
// (lamp_light_glsl.js); the ground keeps its baked pools.
// What Cesium hands its CustomShaders, rebuilt here from three's own values:
//   positionMC → the position attribute (glTF y-up, meters); czm_model[3] → the
//   mesh's modelMatrix origin (one seed per building — a different frame from
//   Cesium's, so lit rooms fall differently, but stay put per building); the eye
//   in model coordinates → inverse(modelMatrix) × cameraPosition; material.diffuse /
//   alpha / emissive → diffuseColor / totalEmissiveRadiance, right before lighting.
// glTF attributes map to lower-case names (GLTFLoader): TEXCOORD_1 → uv1, _SPLAT →
// _splat, _NIGHT → _night. A mesh without one reads the material's default (zeros).
// All materials of a kind share one program and the same uniform objects, so a
// slider changes every tile at once. A hook already on the material (another plugin's)
// runs first. Every kind also takes the clouds' shadow on its sun light (cloud_shadow_glsl.js).
import { BUILDING_GLSL } from "../../gui/static/building_glsl.js";
import { GROUND_GLSL } from "../../gui/static/ground_glsl.js";
import { LAMP_GLSL } from "../../gui/static/scene_shader.js";
import { LAMP_LIGHT_GLSL } from "./lamp_light_glsl.js";
import { PLANT_GLSL, POOL_GAIN } from "./plant_glsl.js";
import { FEATHER_GLSL } from "./skin_feather.js";
import { patchCloudShadow } from "./cloud_shadow_glsl.js";

const LAMP_UNIFORMS = ["u_lamps", "u_lampN", "u_downV"];   // declared in LAMP_LIGHT_GLSL
const LIT = "totalEmissiveRadiance += diffuseColor.rgb * cf_lampLight(-vViewPosition, normal);";

const UV1 = "#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\n";

const KINDS = {
  building: {
    uniforms: ["u_weather", "u_mortar", "u_mortarOn", "u_night", "u_lit"],
    vsHead: `${UV1}varying vec3 cf_p; varying vec2 cf_uv; varying float cf_kind; varying vec3 cf_eye; varying vec3 cf_seed;`,
    vsBody: `cf_p = position; cf_uv = uv; cf_kind = uv1.x;
      cf_eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; cf_seed = modelMatrix[3].xyz;`,
    fsHead: "varying vec3 cf_p; varying vec2 cf_uv; varying float cf_kind; varying vec3 cf_eye; varying vec3 cf_seed;",
    glsl: BUILDING_GLSL + LAMP_LIGHT_GLSL,
    lamps: true,
    fsBody: `{ float cf_a = diffuseColor.a;
      bw_shade(cf_p, cf_uv, cf_kind, cf_seed, cf_eye, diffuseColor.rgb, cf_a, totalEmissiveRadiance);
      diffuseColor.a = cf_a; }
      ${LIT}`,
  },
  ground: {
    uniforms: ["u_atlasS", "u_atlasR", "u_atlasY", "u_tile", "u_tile2", "u_tile3", "u_gainA", "u_gainB", "u_gainC",
               "u_night", "u_time",                   // textures packed: 3 samplers (ground_glsl.js TEX)
               "u_feather", "u_aerial", "u_edge", "u_aerialO", "u_aerialU", "u_aerialV", "u_edgeMin", "u_edgeSize"],
    vsHead: "attribute vec4 _splat; attribute vec3 _night; attribute float _plantnight; varying vec3 cf_p; varying vec4 cf_splat; varying vec3 cf_night; varying float cf_pn; varying vec3 cf_w;",
    vsBody: "cf_p = position; cf_splat = _splat; cf_night = _night; cf_pn = _plantnight; cf_w = (modelMatrix * vec4(position, 1.0)).xyz;",
    fsHead: "varying vec3 cf_p; varying vec4 cf_splat; varying vec3 cf_night; varying float cf_pn; varying vec3 cf_w;",
    glsl: GROUND_GLSL + PLANT_GLSL + FEATHER_GLSL,
    fsBody: `gs_shade(cf_splat, cf_p, diffuseColor.rgb);
      sf_feather(cf_w, diffuseColor.rgb, normal, nonPerturbedNormal, roughnessFactor);   // skin edge → aerial photo
      if (u_night > 0.01) { totalEmissiveRadiance += diffuseColor.rgb * cf_night * 1.8 * u_night;
        totalEmissiveRadiance += diffuseColor.rgb * pl_tint(cf_w) * cf_pn * ${POOL_GAIN.toFixed(1)} * u_night; }`,
  },
  plant: {                    // industrial plant cells: weathering (I4) + their own lights at night (I5)
    uniforms: ["u_weather", "u_mortar", "u_mortarOn", "u_night", "u_lit", "u_time"],   // BUILDING_GLSL declares the first five
    vsHead: `${UV1}attribute vec3 _night; varying vec3 cf_p; varying vec3 cf_w; varying float cf_kind; varying float cf_baked;`,
    vsBody: `#ifdef USE_INSTANCING
      cf_p = (instanceMatrix * vec4(position, 1.0)).xyz;   // per instance: copies weather differently
      #else
      cf_p = position;
      #endif
      cf_w = (modelMatrix * vec4(cf_p, 1.0)).xyz; cf_kind = uv1.x; cf_baked = _night.x;`,
    fsHead: "varying vec3 cf_p; varying vec3 cf_w; varying float cf_kind; varying float cf_baked;",
    glsl: BUILDING_GLSL + PLANT_GLSL,
    fsBody: `if (u_weather >= 0.001 && cf_kind < 4.5) { bw_weather(cf_w, diffuseColor.rgb); }   // world position: near
                                               // cells and the merged far blocks (I7) weather alike, copies still differ
      pl_shade(cf_w, cf_kind, cf_baked, diffuseColor.rgb, totalEmissiveRadiance);`,
  },
  scene: {
    uniforms: ["u_night", "u_glow"],
    vsHead: `${UV1}varying float cf_kind;`,
    vsBody: "cf_kind = uv1.x;",
    fsHead: "varying float cf_kind;",
    glsl: LAMP_GLSL + LAMP_LIGHT_GLSL,
    lamps: true,
    fsBody: `${LIT}
      ss_lamp(cf_kind, diffuseColor.rgb, totalEmissiveRadiance);`,
  },
};

const DEFAULTS = { uv1: [0, 0], _splat: [0, 0, 0, 0], _night: [0, 0, 0], _plantnight: [0] };

function glslType(value) {
  if (typeof value === "number") return "float";
  if (value?.isTexture) return "sampler2D";
  if (value?.isVector3) return "vec3";
  if (value?.isVector2) return "vec2";
  throw new Error(`material_patch: no GLSL type for ${value}`);
}

/** Patch material m as `kind`; U = the shared uniforms ({name: {value}}). Idempotent. */
export function patchMaterial(m, kind, U) {
  if (m.userData.cityfabKind) return;
  const k = KINDS[kind];
  m.userData.cityfabKind = kind;
  m.defaultAttributeValues = DEFAULTS;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `cityfab_${kind}|${prevKey()}`;
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    const decl = k.uniforms.map((n) => `uniform ${glslType(U[n].value)} ${n};`).join("\n");
    for (const n of k.uniforms) shader.uniforms[n] = U[n];
    if (k.lamps) for (const n of LAMP_UNIFORMS) shader.uniforms[n] = U[n];
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${k.vsHead}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${k.vsBody}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${decl}\n${k.fsHead}\n${k.glsl}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${k.fsBody}`);
    patchCloudShadow(shader, U);                     // C4: sun light × cloud transmittance
  };
  m.needsUpdate = true;
}

export const KIND_NAMES = Object.keys(KINDS);
