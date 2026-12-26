// GLSL + texture table of the terrain shader, shared by the Cesium viewers
// (ground_shader.js wraps it in a CustomShader) and the three.js page
// (explorer/web/tile_shaders.js). No engine names inside.
//   gs_shade(w, p, diffuse): w = the _SPLAT vertex attribute (weights + kind in w.w:
//   0 hard surface, 1 soft ground, 2 asphalt, 3 plant yard: gravel / concrete / soil), p = position in the tile's own
//   coordinates (glTF y-up, meters); diffuse = linear base colour, replaced on soft
//   ground and asphalt. Uniforms the wrapper declares: the TEX samplers (raw sRGB
//   bytes, no colour conversion), u_tile / u_tile2 (meters per repeat), u_gainA–C.
// What it does: see ground_shader.js.

// The textures, packed: three strips of four cells (module_05_tiles/shader_atlas.py — one
// sampler per strip; ten separate samplers took a program over the 16 texture units most
// GPUs give WebGL). TEX = sampler → [file key]: the viewers load instanced/tex/<key>_albedo.<ext>.
export const TEX = { u_atlasS: ["ground_atlas_soft"], u_atlasR: ["ground_atlas_road"], u_atlasY: ["ground_atlas_yard"] };
// Meters per repeat of each cell: soft (grass A, grass B, patchy, dirt), road (asphalt A–C), yard (gravel A, B, concrete).
const TILE = { soft: [1.4, 1.4, 2.1, 3.5], road: [1.85, 1.85, 2.2], yard: [1.5, 1.5, 2.4] };

// Mean albedo (sRGB 0–255) of each asphalt texture, measured from the library PNGs.
const ASPHALT_MEAN = { A: [96, 96, 92], B: [99, 100, 96], C: [164, 157, 140] };
const ASPHALT_TARGET = [99, 100, 96];                // shared colour: Asphalt022's
const ASPHALT_SPREAD = [0.9, 1.0, 1.1];              // fresh / worn / aged brightness

/** Uniform values as plain arrays: {u_tile, u_tile2, u_gainA, u_gainB, u_gainC} (each [x, y, z]). */
export function groundUniformValues() {
  const out = {
    u_tile: [TILE.soft[0], TILE.soft[2], TILE.soft[3]],
    u_tile2: TILE.road,
    u_tile3: TILE.yard,
  };
  ["A", "B", "C"].forEach((k, i) => {
    const m = ASPHALT_MEAN[k];
    out[`u_gain${k}`] = ASPHALT_TARGET.map((t, j) => (t / m[j]) * ASPHALT_SPREAD[i]);
  });
  return out;
}

export const GROUND_GLSL = `
float gs_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gs_noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gs_hash(i), gs_hash(i + vec2(1.0, 0.0)), u.x),
             mix(gs_hash(i + vec2(0.0, 1.0)), gs_hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 gs_linear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }   // sRGB → linear, as Cesium's czm_srgbToLinear
// One cell of a strip (4 cells of 1024 px in one row: 896 px of texture + a 64 px wrap-around
// gutter), tiled at q = xy / meters-per-repeat; textureGrad on the unwrapped q keeps the mip
// level smooth across the wrap (no seam lines), and the footprint is capped at 32 texels a
// pixel (mip ≤ 5) so the gutter stays ≥ 2 texels — deeper mips bled the neighbour cell in as a
// dot grid at every repeat. Far ground then aliases a little instead (it is noise-like).
vec3 gs_cell(sampler2D s, float cell, vec2 q) {
  vec2 f = fract(q);
  vec2 uv = vec2((cell * 1024.0 + 64.0 + f.x * 896.0) / 4096.0, (64.0 + f.y * 896.0) / 1024.0);
  vec2 k = vec2(896.0 / 4096.0, 896.0 / 1024.0);
  vec2 dx = dFdx(q) * k, dy = dFdy(q) * k;
  float m = max(length(dx * vec2(4096.0, 1024.0)), length(dy * vec2(4096.0, 1024.0)));
  float c = min(1.0, 32.0 / max(m, 1e-6));
  return textureGrad(s, uv, dx * c, dy * c).rgb;
}
void gs_shade(vec4 w, vec3 p, inout vec3 diffuse) {
  if (w.w < 0.5) { return; }                         // hard surface: its own material
  vec2 xy = vec2(p.x, -p.z);                         // glTF y-up: the ground plane is x / -z
  float n1 = gs_noise(xy / 3.0), n2 = gs_noise(xy / 0.8 + 17.0);
  if (w.w > 2.5) {                                   // plant yard: gravel / concrete / soil (I6c)
    vec3 yw = max(w.xyz * (0.5 + vec3(n1, 1.0 - n1, 0.4 * n1 + 0.8 * n2)), 0.0);
    yw = yw * yw;                                    // ragged seams, as the lawns
    float yt = yw.x + yw.y + yw.z;
    if (yt < 1e-5) { return; }
    yw /= yt;
    vec3 gravel = mix(gs_cell(u_atlasY, 0.0, xy / u_tile3.x), gs_cell(u_atlasY, 1.0, xy / u_tile3.x),
                      smoothstep(0.3, 0.7, gs_noise(xy / 9.0 + 5.0)));
    vec3 c = yw.x * gravel + yw.y * gs_cell(u_atlasY, 2.0, xy / u_tile3.y) + yw.z * gs_cell(u_atlasY, 3.0, xy / u_tile.z);
    diffuse = gs_linear(c);
    return;
  }
  if (w.w > 1.5) {                                   // asphalt: fresh / worn / aged
    vec3 aw = max(w.xyz * (0.55 + vec3(n1, 1.0 - n1, 0.5 * n1 + 0.6 * n2)), 0.0);
    aw = aw * aw;
    float at = aw.x + aw.y + aw.z;
    if (at < 1e-5) { return; }
    aw /= at;
    vec3 a = aw.x * gs_cell(u_atlasR, 0.0, xy / u_tile2.x) * u_gainA
           + aw.y * gs_cell(u_atlasR, 1.0, xy / u_tile2.y) * u_gainB
           + aw.z * gs_cell(u_atlasR, 2.0, xy / u_tile2.z) * u_gainC;
    diffuse = gs_linear(a);
    return;
  }
  vec3 lw = max(w.xyz * (0.45 + vec3(n1, 1.0 - n1, 0.5 * n1 + n2)), 0.0);
  lw = lw * lw;                                      // sharpen: patches, not mush
  float t = lw.x + lw.y + lw.z;
  if (t < 1e-5) { return; }
  lw /= t;
  vec3 grass = mix(gs_cell(u_atlasS, 0.0, xy / u_tile.x), gs_cell(u_atlasS, 1.0, xy / u_tile.x),
                   smoothstep(0.35, 0.65, gs_noise(xy / 12.0)));
  vec3 c = lw.x * grass + lw.y * gs_cell(u_atlasS, 2.0, xy / u_tile.y) + lw.z * gs_cell(u_atlasS, 3.0, xy / u_tile.z);
  diffuse = gs_linear(c);
}`;
