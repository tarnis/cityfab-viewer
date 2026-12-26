// Street lights as real light on buildings, trees, poles and props (three.js page).
// The ground keeps its baked pools (_NIGHT, Module 05 night_lights.py); this term is
// calibrated to match them: a lamp 8.7 m up gives 1.8 × the surface colour straight
// below and about 1.1 at 5 m out, as the baked Gaussian (σ 5 m) does. Falloff 1 / d²
// windowed to REACH_M; cobra heads throw light down, so surfaces level with or above a
// lamp get little; a soft wrap on N·L so leaf cards light on both faces. No shadows
// (light reaches 25 m, so a wall can light behind a corner). All in view space; the
// page fills u_lamps (a MAX_LAMPS × 2 float texture: row 0 view-space lens positions,
// row 1 colour × night) and u_lampN each frame (street_lights.js). A texture, not two
// uniform arrays: three re-uploads a material's uniforms on every draw that switches
// material, and 2 × 64 vec3 per draw was CPU-bound work on the Heights' ~1,500 draws.
// Result is added as emissive × diffuse.
export const MAX_LAMPS = 64;

export const LAMP_LIGHT_GLSL = `
#define CF_LAMPS ${MAX_LAMPS}
uniform highp sampler2D u_lamps;
uniform int u_lampN;
uniform vec3 u_downV;                                  // world down, in view space
vec3 cf_lampLight(vec3 posV, vec3 nV) {
  const float POWER = 135.0, REACH2 = 625.0, WRAP = 0.4;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < CF_LAMPS; i++) {
    if (i >= u_lampN) break;
    vec3 d = texelFetch(u_lamps, ivec2(i, 0), 0).xyz - posV;
    float d2 = dot(d, d);
    if (d2 > REACH2) continue;
    vec3 l = d * inversesqrt(max(d2, 1e-4));
    float down = smoothstep(-0.1, 0.5, dot(-l, u_downV));
    float ndl = max((dot(nV, l) + WRAP) / (1.0 + WRAP), 0.0);
    float win = 1.0 - d2 / REACH2;
    sum += texelFetch(u_lamps, ivec2(i, 1), 0).rgb * (POWER / max(d2, 1.0)) * ndl * win * win * (0.15 + 0.85 * down);
  }
  return min(sum, vec3(3.0));
}`;
