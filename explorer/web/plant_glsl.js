// Plant lighting, shared by the plant material patch (material_patch.js, kind "plant")
// and the halos / pools / flames (plant_lights.js), CityFab I5 (industrial_design.md
// § Lighting). The light colour is picked per ~120 m zone of the world frame — sodium or
// LED, "mixed per plant unit" — by an integer hash that the GLSL and zoneTint() below
// compute identically (32-bit wrap-around multiply, as Math.imul), so a lens, its halo,
// its ground pool and the light baked into the part around it always agree.
// Codes (TEXCOORD_1, fixtures.py): 5 plant light, 7 obstruction (red, blinking), 8 flare.
export const ZONE_M = 120.0;
export const SODIUM_SHARE = 300;        // of 1024: ~30 % of zones high-pressure sodium
export const SODIUM = [1.0, 0.56, 0.2];
export const LED = [0.95, 0.94, 0.88];
export const RED = [1.0, 0.06, 0.03];
export const BLINK_S = 2.0;             // obstruction lights: on for 1 s of every 2 (30 flashes a minute)
export const BAKE = 4.0;                // baked _NIGHT → emissive (night_bake.py intensities ~0.05 at 4 m)
export const BAKE_MAX = 0.9;            // right next to a lamp: lit, not blown out
export const LENS = 6.0;                // a lit lens, emissive
export const POOL_GAIN = 2.0;           // plant ground pools: baked _PLANTNIGHT (step 5) or painted (globe), → emissive

export function zoneHash(x, z) {
  const zx = Math.floor(x / ZONE_M), zz = Math.floor(z / ZONE_M);
  return ((Math.imul(zx, 73856093) ^ Math.imul(zz, 19349663)) >>> 0) & 1023;
}

/** [r, g, b] of a plant light at world x / z. */
export function zoneTint(x, z) {
  return zoneHash(x, z) < SODIUM_SHARE ? SODIUM : LED;
}

/** 0 or 1: an obstruction light's blink at time t (s). */
export function blinkOn(t) {
  return (t / BLINK_S) % 1 < 0.5 ? 1 : 0;
}

const v3 = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(", ")})`;

// Needs uniforms u_night, u_time (declared by the material patch).
export const PLANT_GLSL = `
vec3 pl_tint(vec3 w) {
  ivec2 z = ivec2(floor(w.xz / ${ZONE_M.toFixed(1)}));
  int h = (z.x * 73856093) ^ (z.y * 19349663);
  return (h & 1023) < ${SODIUM_SHARE} ? ${v3(SODIUM)} : ${v3(LED)};
}
float pl_blink() { return fract(u_time / ${BLINK_S.toFixed(1)}) < 0.5 ? 1.0 : 0.0; }
// w: world position; kind: TEXCOORD_1; baked: _NIGHT.x; adds the plant's night light.
void pl_shade(vec3 w, float kind, float baked, vec3 diffuse, inout vec3 emissive) {
  if (u_night < 0.01) return;
  vec3 tint = pl_tint(w);
  emissive += diffuse * tint * min(baked * ${BAKE.toFixed(1)}, ${BAKE_MAX.toFixed(2)}) * u_night;
  if (abs(kind - 5.0) < 0.5) emissive += tint * ${LENS.toFixed(1)} * u_night;
  if (abs(kind - 7.0) < 0.5) emissive += ${v3(RED)} * ${LENS.toFixed(1)} * pl_blink() * u_night;
}`;
