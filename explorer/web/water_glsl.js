// Water shader (water/water_design.md W2), spliced into a MeshStandardMaterial (onBeforeCompile).
// Waves: OCTAVES of moving gradient noise (analytic derivatives), 6 m … 0.2 m, each octave rotated ~37° from
// the last, stretched across the wind (crests longer than they are wide) and drifting downwind at its own
// deep-water speed (c = √(gλ/2π)) — no repeating lattice (the first cut summed sine trains: Matthew, "too much
// of a repeating pattern"). Slope rises with the 10 m wind; patches of calmer / rougher water from a slow noise.
// Only the normal moves (the mesh is a 40 m grid). An octave smaller than ~2 pixels fades out and its slope
// variance goes into the roughness instead (far water turns into a soft sheen instead of flickering).
// Colour: shallow near the shore → deep by 25 m (until bathymetry). Foam: a ragged band along the shore,
// wider and brighter with wind. Reflection: the planar reflection (water_reflect.js), distorted by the
// wave normal, replaces the environment map's radiance where the fragment lies on the mirror's level
// (± REFL_BAND_M); the PBR Fresnel then weights it (dark looking down, bright at grazing angles). Reflected
// sky greys out with cloud cover (the clouds are a post effect: not in the reflection).
// Sun glint = the sun's own specular on the waves; the clouds' shadow takes it away (cloud_shadow_glsl.js).
import { patchCloudShadow } from "./cloud_shadow_glsl.js";

export const OCTAVES = 6;
const REFL_BAND_M = [0.4, 1.2];

const VS_HEAD = "attribute float shore;\nvarying float w_shore; varying vec3 w_world;";
const VS_BODY = "w_shore = shore; w_world = (modelMatrix * vec4(transformed, 1.0)).xyz;";

const FS_HEAD = `varying float w_shore; varying vec3 w_world;
uniform float u_wTime, u_wSpeed, u_wCover, u_wReflOn, u_wReflH;
uniform vec2 u_wDir;
uniform vec3 u_wShallow, u_wDeep;
uniform sampler2D u_wRefl, u_wReflDepth;
uniform mat4 u_wReflMat;
float w_hash(vec2 i) {                         // cell → −1…1; wrapped so large world coordinates keep precision
  vec2 p = 50.0 * fract(mod(i, 4096.0) * 0.3183099 + vec2(0.71, 0.113));
  return -1.0 + 2.0 * fract(p.x * p.y * (p.x + p.y));
}
vec3 w_noised(vec2 x) {                        // value noise (quintic) + its gradient: (n, dn/dx, dn/dy)
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = w_hash(i), b = w_hash(i + vec2(1.0, 0.0)), c = w_hash(i + vec2(0.0, 1.0)), d = w_hash(i + vec2(1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
}
float w_noise(vec2 p) { return 0.5 + 0.5 * w_noised(p).x; }
float w_lost;                                  // slope variance of the octaves faded out (→ roughness)
vec2 w_slope(vec2 p, float pxm) {              // (dh/dx, dh/dz) in world metres
  float steep = (0.04 + 0.18 * smoothstep(0.5, 9.0, u_wSpeed))
              * (0.55 + 0.9 * w_noise(p * 0.012 + u_wDir * u_wTime * 0.02));
  vec2 dir = u_wDir, side = vec2(-dir.y, dir.x);
  vec2 q = vec2(dot(p, dir), dot(p, side));    // wind frame: x downwind
  const vec2 STRETCH = vec2(1.0, 0.45);
  mat2 R = mat2(0.8, 0.6, -0.6, 0.8), M = mat2(1.0);
  vec2 g = vec2(0.0);
  float lambda = 6.0;
  w_lost = 0.0;
  for (int i = 0; i < ${OCTAVES}; i++) {
    float c = sqrt(9.81 * lambda / 6.2831853);
    vec2 sc = STRETCH / lambda;
    vec3 n = w_noised(sc * (M * (q - vec2(c * u_wTime, 0.0))) + float(i) * 17.31);
    vec2 dq = (transpose(M) * (sc * n.yz)) * (steep * lambda * 0.5);   // slope in the wind frame
    float keep = 1.0 - smoothstep(0.25, 0.6, pxm / lambda);
    g += dq * keep;
    w_lost += 0.16 * steep * steep * (1.0 - keep);
    M = R * M;
    lambda *= 0.53;
  }
  return dir * g.x + side * g.y;
}`;

const FS_COLOR = `{ float w_d = smoothstep(0.0, 25.0, w_shore);
  diffuseColor.rgb = mix(u_wShallow, u_wDeep, w_d); }`;
const FS_NORMAL = `vec3 w_n; float w_foam;
{ float pxm = max(length(fwidth(w_world.xz)), 1e-3);
  vec2 g = w_slope(w_world.xz, pxm);
  w_n = normalize(vec3(-g.x, 1.0, -g.y));
  normal = normalize((viewMatrix * vec4(w_n, 0.0)).xyz);
  float fw = 0.8 + 2.2 * smoothstep(1.0, 10.0, u_wSpeed);
  float rag = w_noise(w_world.xz * 0.7 + u_wDir * u_wTime * 0.3) * 0.6 + w_noise(w_world.xz * 2.3) * 0.4;
  w_foam = (1.0 - smoothstep(0.0, fw, w_shore + (rag - 0.5) * fw)) * smoothstep(0.35, 0.7, rag)
         * (0.35 + 0.65 * smoothstep(0.5, 8.0, u_wSpeed));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75), w_foam); }`;
// material.roughness is set in lights_physical_fragment (after the normal, before lights_fragment_begin)
const FS_ROUGH = `{ float a0 = material.roughness * material.roughness, a = sqrt(a0 * a0 + 2.0 * w_lost);   // GGX α² + 2σ²
  material.roughness = min(mix(sqrt(a), 0.7, w_foam), 1.0); }`;
const FS_REFL = `#if defined( RE_IndirectSpecular )
{ vec4 c = u_wReflMat * vec4(w_world + vec3(w_n.x, 0.0, w_n.z) * 6.0, 1.0);
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  float w = u_wReflOn * (1.0 - smoothstep(${REFL_BAND_M[0]}, ${REFL_BAND_M[1]}, abs(w_world.y - u_wReflH)))
          * step(0.0, c.w) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0) * (1.0 - w_foam);
  if (w > 0.0) {
    vec3 r = texture2D(u_wRefl, uv).rgb;
    if (texture2D(u_wReflDepth, uv).r > 0.99999) {          // sky: greyed by the cloud cover
      float l = dot(r, vec3(0.2126, 0.7152, 0.0722));
      r = mix(r, vec3(min(l, 2.0)) * 0.85, u_wCover);
    }
    radiance = mix(radiance, r, w);
  }
}
#endif`;

/** Uniforms for one water material (values set by WaterLayer / PlanarReflection). */
export function waterUniforms(THREE) {
  return {
    u_wTime: { value: 0 }, u_wSpeed: { value: 3 }, u_wDir: { value: new THREE.Vector2(0, 1) },
    u_wCover: { value: 0 }, u_wReflOn: { value: 0 }, u_wReflH: { value: 0 },
    u_wRefl: { value: null }, u_wReflDepth: { value: null }, u_wReflMat: { value: new THREE.Matrix4() },
    u_wShallow: { value: new THREE.Color(0x4a5440) }, u_wDeep: { value: new THREE.Color(0x1e2e29) },
  };
}

/** Patch a MeshStandardMaterial into the water material; W = waterUniforms(), U = page uniforms (cloud shadow). */
export function makeWaterMaterial(material, W, U) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, W);
    patchCloudShadow(shader, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VS_HEAD}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${VS_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FS_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FS_COLOR}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${FS_NORMAL}`)
      .replace("#include <lights_fragment_begin>", `${FS_ROUGH}\n#include <lights_fragment_begin>`)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${FS_REFL}`);
  };
  material.customProgramCacheKey = () => "cityfab-water-w2";
  return material;
}

