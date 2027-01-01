// Cloud shadows on our materials (explorer/clouds_design.md C4): the sun light three.js adds at a
// pixel (reflectedLight.directDiffuse / directSpecular, i.e. the one directional light) is multiplied
// by the clouds' transmittance there, read from the clouds effect's own cascaded shadow map
// (three-clouds 0.7.6 `atmosphereShadow`, a sampler2DArray: r front depth m, g mean extinction 1/m,
// b max optical depth). Read as the library's haze reads it (readShadowOpticalDepth, MIT): optical
// depth = min(b, g × (distance to the shadow top − r)), cascade by view depth, 4 taps.
// Distance to the shadow top ≈ (top height − world y) / sin(sun elevation): world y is the height
// above the ellipsoid near the city (the frame's origin sits on it) — flat-earth, fine near the city.
// Street lamps, lit rooms and plant lights are emissive, so they stay lit under clouds; sky light stays.
// patchCloudShadow() is spliced into a material's onBeforeCompile (material_patch.js, terrain_mask.js);
// updateCloudShadow() runs once a frame. The map is drawn inside the composer: materials read the
// previous frame's (invisible lag).
import * as THREE from "three";

const MAX_CASCADES = 4;
const MIN_SUN_UP = 0.1;                        // sin(elevation) floor: ~6°, stops the distance blowing up

const VS_HEAD = "varying vec3 cs_w;";
const VS_BODY = `{ vec4 cs_p = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cs_p = instanceMatrix * cs_p;
  #endif
  cs_w = (modelMatrix * cs_p).xyz; }`;

const FS_HEAD = `varying vec3 cs_w;
uniform sampler2DArray u_csMap; uniform mat4 u_csMat[${MAX_CASCADES}]; uniform vec2 u_csInt[${MAX_CASCADES}];
uniform float u_csN, u_csNear, u_csFar, u_csTop, u_csSunUp, u_csOn;
float cs_depth(vec2 uv, float dTop, float layer) {
  vec4 s = texture(u_csMap, vec3(uv, layer));
  return min(s.b, s.g * max(0.0, dTop - s.r));
}
float cs_transmittance() {
  if (u_csOn < 0.5) return 1.0;
  float vz = (viewMatrix * vec4(cs_w, 1.0)).z;
  float d = (vz + u_csNear) / (u_csNear - u_csFar);     // orthographic depth 0 (near) … 1 (shadow far)
  if (d >= 1.0) return 1.0;
  int ci = int(u_csN) - 1;
  for (int i = ${MAX_CASCADES - 1}; i >= 0; --i) if (float(i) < u_csN && d < u_csInt[i].y) ci = i;
  vec4 c = u_csMat[ci] * vec4(cs_w, 1.0);
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 1.0;
  float dTop = max(0.0, u_csTop - cs_w.y) / max(u_csSunUp, ${MIN_SUN_UP.toFixed(2)});
  vec2 px = 0.75 / vec2(textureSize(u_csMap, 0).xy);
  float l = float(ci);
  float od = 0.25 * (cs_depth(uv + vec2(-px.x, -px.y), dTop, l) + cs_depth(uv + vec2(px.x, -px.y), dTop, l)
                   + cs_depth(uv + vec2(-px.x, px.y), dTop, l) + cs_depth(uv + vec2(px.x, px.y), dTop, l));
  return exp(-od);
}`;
const FS_BODY = `{ float cs_t = cs_transmittance();
  reflectedLight.directDiffuse *= cs_t; reflectedLight.directSpecular *= cs_t; }`;

/** The shared uniforms ({name: {value}}): add to a page's uniform set once. Off until updated. */
export function cloudShadowUniforms() {
  return {
    u_csMap: { value: null }, u_csN: { value: 1 }, u_csNear: { value: 1 }, u_csFar: { value: 1 },
    u_csTop: { value: 0 }, u_csSunUp: { value: 1 }, u_csOn: { value: 0 },
    u_csMat: { value: Array.from({ length: MAX_CASCADES }, () => new THREE.Matrix4()) },
    u_csInt: { value: Array.from({ length: MAX_CASCADES }, () => new THREE.Vector2()) },
  };
}

/** Splice into onBeforeCompile's shader (any lit three.js material); U holds cloudShadowUniforms(). */
export function patchCloudShadow(shader, U) {
  for (const k of Object.keys(cloudShadowUniforms())) shader.uniforms[k] = U[k];
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VS_HEAD}`)
    .replace("#include <project_vertex>", `#include <project_vertex>\n${VS_BODY}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${FS_HEAD}`)
    .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${FS_BODY}`);
}

/** Once a frame. shadow = CloudsEffect.atmosphereShadow (or null); sunUp = sin(sun elevation);
 *  on = clouds drawn, the sun is the light, and the switch is on. */
export function updateCloudShadow(U, shadow, camera, sunUp, on) {
  const live = Boolean(on && shadow?.map);
  U.u_csOn.value = live ? 1 : 0;
  if (!live) return;
  const n = Math.min(shadow.cascadeCount, MAX_CASCADES);
  U.u_csMap.value = shadow.map;
  U.u_csN.value = n;
  for (let i = 0; i < n; i++) { U.u_csMat.value[i].copy(shadow.matrices[i]); U.u_csInt.value[i].copy(shadow.intervals[i]); }
  U.u_csNear.value = camera.near;
  U.u_csFar.value = shadow.far;
  U.u_csTop.value = shadow.topHeight;
  U.u_csSunUp.value = sunUp;
}
