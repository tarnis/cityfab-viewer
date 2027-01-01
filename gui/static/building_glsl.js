// GLSL of the building shader, shared by the Cesium viewers (building_shader.js wraps
// it in a CustomShader) and the three.js page (explorer/web/tile_shaders.js patches
// it into three's materials). No engine names inside: the wrapper passes everything in.
//   bw_shade(p, uv, kind, seedPos, eye, diffuse, alpha, emissive)
//   p: position in the model's own coordinates (glTF y-up, meters; p.y = height above
//   the base); uv: TEXCOORD_0; kind: TEXCOORD_1.x (Module 05 glazing_flag: 1 paned
//   window, 2 plain glass, 3 sign, 4 shop glass, 0 wall); seedPos: the model's origin in the engine's world
//   frame (one random seed per building); eye: the camera in model coordinates;
//   diffuse / alpha: the material's linear base colour and texture alpha (brick
//   textures: alpha 0 on the mortar joints); emissive: linear, added to.
// Uniforms the wrapper declares: u_weather, u_mortar (linear rgb), u_mortarOn, u_night, u_lit, u_shop, u_hour
// (clock hours for the shops' own hours, SI2; < 0 = not set: u_shop for all)
// (0 closed … 1 open: the shops behind storefront glass, SG3).
// What it does (weathering, mortar, lit rooms): see building_shader.js.
import { INTERIOR } from "./interior_shader.js";
import { SHOP } from "./shop_shader.js";

export const BUILDING_GLSL = `
float bw_hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1); p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float bw_noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bw_hash(i), bw_hash(i + vec3(1, 0, 0)), f.x), mix(bw_hash(i + vec3(0, 1, 0)), bw_hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bw_hash(i + vec3(0, 0, 1)), bw_hash(i + vec3(1, 0, 1)), f.x), mix(bw_hash(i + vec3(0, 1, 1)), bw_hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float bw_fbm(vec3 p) { return 0.5 * bw_noise(p) + 0.3 * bw_noise(p * 2.1 + 5.0) + 0.2 * bw_noise(p * 4.3 + 9.0); }
${INTERIOR}
${SHOP}
// Panes of the library 'window' texture (uv 0-1 per window; measured from
// window/albedo.png): 3 x 4 lights inside the frame, muntins and the meeting
// rail between them. Symmetric enough that a flipped v changes nothing.
float bw_band(float x, float a, float b) {
  float w = fwidth(x);
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
float bw_panes(vec2 uv) {
  float u = uv.x, v = uv.y;
  return bw_band(u, 0.14, 0.857) * bw_band(v, 0.10, 0.905)
       * (1.0 - bw_band(u, 0.371, 0.386)) * (1.0 - bw_band(u, 0.614, 0.629))
       * (1.0 - bw_band(v, 0.288, 0.299)) * (1.0 - bw_band(v, 0.478, 0.524)) * (1.0 - bw_band(v, 0.71, 0.721));
}
void bw_glazing(vec3 p, vec2 uv, float kind, vec3 seedPos, vec3 eye, inout vec3 diffuse, inout vec3 emissive) {
  float glass = kind < 1.5 ? bw_panes(uv) : 1.0;
  if (u_night <= 0.01 || glass <= 0.0) { return; }
  vec3 seed = floor(seedPos / 7.0);                                  // one per building
  float rw = bw_hash(seed + 3.0) < 0.5 ? 5.0 : 9.0;                  // room width per building, m
  // The room is picked at the WINDOW's centre, not this pixel, so a window never splits:
  // window quads span uv 0..1, so centre = p + (0.5 - uv) * dp/duv (from screen derivatives).
  vec3 dpx = dFdx(p), dpy = dFdy(p);
  vec2 dux = dFdx(uv), duy = dFdy(uv);
  float det = dux.x * duy.y - dux.y * duy.x;
  vec3 ctr = p, dPdu = vec3(1.0, 0.0, 0.0), dPdv = vec3(0.0, 1.0, 0.0);
  if (abs(det) > 1e-12) {
    dPdu = (dpx * duy.y - dpy * dux.y) / det; dPdv = (dpy * dux.x - dpx * duy.x) / det;
    ctr = p + (0.5 - uv.x) * dPdu + (0.5 - uv.y) * dPdv;
  }
  vec3 cell = floor(vec3(ctr.x / rw, ctr.y / 3.2, ctr.z / rw)) + fract(seed * 0.013) * 97.0;
  float share = u_lit * (0.3 + 1.4 * bw_hash(seed + 9.0));
  if (bw_hash(cell + 1.7) < share && bw_hash(cell + 4.4) < u_night * 1.05) {   // dusk: rooms switch on one by one
    float h = bw_hash(cell + 5.3);
    vec3 col = h < 0.45 ? vec3(1.0, 0.70, 0.40) : h < 0.75 ? vec3(1.0, 0.87, 0.68)
             : h < 0.92 ? vec3(0.80, 0.88, 1.0) : vec3(0.42, 0.58, 1.0);
    float k = (h >= 0.92 ? 0.6 : 1.0) * (0.8 + 0.5 * bw_hash(cell + 8.1));
    vec3 inside = bw_interior(p, eye, ctr, dPdu, dPdv, cell, col, rw);    // interior_shader.js
    emissive += inside * k * 1.3 * glass;
    diffuse = mix(diffuse, vec3(0.01), glass);
  }
}
void bw_weather(vec3 p, inout vec3 diffuse) {
  float patchv = bw_fbm(p / 4.0) - 0.5;                              // -0.5 .. 0.5, meters-wide
  float blot = smoothstep(0.62, 0.82, bw_noise(p / 0.55 + 7.0));
  float streak = smoothstep(0.58, 0.9, bw_noise(vec3(p.x * 3.0, p.y * 0.12, p.z * 3.0) + 3.0));
  float grime = 1.0 - smoothstep(0.0, 1.3, p.y);
  float line = (1.0 - smoothstep(0.0, 0.025, abs(bw_noise(p * 1.7 + 11.0) - 0.5)))
             * step(0.62, bw_noise(p / 2.5 + 21.0));                 // scratches, in some places only
  float speck = bw_hash(floor(p * 35.0)) - 0.5;
  vec3 cell = floor(p / vec3(0.23, 0.08, 0.23));                    // ~brick-sized cells
  vec3 mottle = vec3(bw_hash(cell), bw_hash(cell + 31.0), bw_hash(cell + 57.0)) - 0.5;
  vec3 c = diffuse;
  c *= 1.0 + u_weather * (0.75 * patchv - 0.45 * blot - 0.25 * streak - 0.40 * grime + 0.18 * speck);
  vec3 drift = patchv > 0.0 ? vec3(1.10, 1.0, 0.88) : vec3(0.90, 1.0, 1.10);
  c *= mix(vec3(1.0), drift, clamp(u_weather * abs(patchv) * 2.5, 0.0, 1.0));
  c *= 1.0 + u_weather * (0.16 * mottle.x + 0.10 * (mottle - mottle.x));    // value + a little hue per cell
  c = mix(c, c * 1.5 + 0.02, u_weather * 0.7 * line);
  diffuse = max(c, 0.0);
}
void bw_shopfront(vec3 p, vec2 uv, float flag, vec3 seedPos, vec3 eye, inout vec3 diffuse, inout vec3 emissive) {
  if (u_shop <= 0.01 && u_hour < 0.0) { return; }                    // closed: plain dark glass
  vec3 dpx = dFdx(p), dpy = dFdy(p);                                 // pane centre and edges, as bw_glazing
  vec2 dux = dFdx(uv), duy = dFdy(uv);
  float det = dux.x * duy.y - dux.y * duy.x;
  vec3 ctr = p, dPdu = vec3(1.0, 0.0, 0.0), dPdv = vec3(0.0, 1.0, 0.0);
  if (abs(det) > 1e-12) {
    dPdu = (dpx * duy.y - dpy * dux.y) / det; dPdv = (dpy * dux.x - dpx * duy.x) / det;
    ctr = p + (0.5 - uv.x) * dPdu + (0.5 - uv.y) * dPdv;
  }
  vec3 cell = floor(ctr / 6.0) + fract(floor(seedPos / 7.0) * 0.013) * 97.0;   // one shop per ~6 m
  float kind = bw_shopKind(flag, cell), open = bw_open(kind);        // SI2: the business behind this pane
  if (open <= 0.01) { diffuse = mix(diffuse, vec3(0.02), 0.55 + 0.35 * u_night); return; }
  vec3 inside = bw_shop(p, eye, ctr, dPdu, dPdv, cell, kind);        // shop_shader.js
  emissive += inside * open * (0.22 + 1.1 * u_night);               // faint by day, bright after dusk
  diffuse = mix(diffuse, vec3(0.02), 0.55 + 0.35 * u_night);
}
void bw_shade(vec3 p, vec2 uv, float kind, vec3 seedPos, vec3 eye,
              inout vec3 diffuse, inout float alpha, inout vec3 emissive) {
  if (kind > 3.5) {                                                  // shop glass (SG3)
    bw_shopfront(p, uv, kind, seedPos, eye, diffuse, emissive);
    return;
  }
  if (kind > 2.5) {                                                  // a sign (SG2): low alpha = lit letters
    emissive += diffuse * (1.0 - smoothstep(0.45, 0.8, alpha)) * u_night * 2.5;
    alpha = 1.0;
    return;
  }
  if (kind > 0.5) {                                                  // glazing: no weathering; lit at night
    bw_glazing(p, uv, kind, seedPos, eye, diffuse, emissive);
    return;
  }
  float mortar = 1.0 - smoothstep(0.25, 0.75, alpha);                // brick textures: alpha 0 on the joints
  if (mortar > 0.0) {
    float mv = 0.92 + 0.16 * bw_noise(p * 9.0);                      // a little grain in the joints
    diffuse = mix(diffuse, u_mortar * mv, mortar * u_mortarOn);
  }
  alpha = 1.0;
  if (u_weather >= 0.001) { bw_weather(p, diffuse); }
}`;
