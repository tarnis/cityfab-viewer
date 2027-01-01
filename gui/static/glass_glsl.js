// One glass for every window (detail/window_interiors_design.md WR1; Matthew: "the windows need to all jive with a similar
// look"): shop fronts, paned house windows and detail-model panes get the same dark reflecting surface; only what lies
// behind it differs. Needs building_glsl.js and shop_room_glsl.js spliced in before it. GLSL only; no engine names.
//   kind: TEXCOORD_1.x — shops 4 … 4.5 as before; windows 1.t (paned) or 2.t (plain), t = room type 1 living, 2 bedroom,
//   3 kitchen, 4 plain office (1.0 / 2.0: no room given → dark glass, the old drawn rooms at night);
//   room: _SHOP. Windows: metres along the room, metres above its floor, width + 100 · seed (0–99, one per room), height.
// Home rooms: one baked layer each, atlas cells 60–63 (tools/shop_library/build_library.py HOME), 5.4 × 2.7 × 5 m.
// The seed picks mirroring, wall tint, lit or not, and blinds (25 %) or sheer curtains (15 %): all the same across the room.

// u_see: how see-through the glass is (1 = as designed, 0 = rooms hidden by day, only a glow at night); u_mirror: × its reflection.

export const GLASS = `
const vec3 BW_HOME = vec3(5.4, 2.7, 5.0);
vec3 bw_homeRoom(sampler2D atlas, float type, vec3 p, vec3 eye, vec2 at, vec2 size, float mirrored) {
  vec3 n = cross(dFdx(p), dFdy(p)), dir = normalize(p - eye);
  if (dot(n, n) < 1e-20) return vec3(0.0);
  n = normalize(n);
  if (dot(dir, n) < 0.0) n = -n;                                     // into the room
  vec3 t = cross(n, vec3(0.0, 1.0, 0.0));
  if (length(t) < 1e-3) return vec3(0.0);                            // skylight
  vec2 k = BW_HOME.xy / size;
  vec3 o = vec3(clamp(at * k, vec2(0.0), BW_HOME.xy), 0.0);
  vec3 r = vec3(dot(dir, normalize(t)) * k.x, dir.y * k.y, max(dot(dir, n), 1e-3));
  vec3 wall = mix(-o, BW_HOME - o, step(0.0, r)) / (abs(r) + 1e-6) * sign(r + 1e-9);
  vec3 h = o + r * min(wall.x, min(wall.y, wall.z));
  if (mirrored > 0.5) h.x = BW_HOME.x - h.x;
  h.xy *= BW_ROOM.xy / BW_HOME.xy;                                   // bw_roomCell measures in shop rooms
  return bw_roomCell(atlas, h, 59.0 + type, 0.6 * dFdx(at) / size, 0.6 * dFdy(at) / size).rgb;
}
vec3 bw_lampColour(float h) {                                        // as bw_glazing: warm, neutral, cool, TV blue
  return h < 0.45 ? vec3(1.0, 0.70, 0.40) : h < 0.75 ? vec3(1.0, 0.87, 0.68) : h < 0.92 ? vec3(0.80, 0.88, 1.0) : vec3(0.25, 0.35, 0.6);
}
// What is behind a window: light = what shines out, cover.a = share hidden by a blind or curtain of colour cover.rgb.
void bw_behindWindow(sampler2D atlas, vec3 p, float type, vec4 room, vec3 seedPos, vec3 eye, out vec3 light, out vec4 cover) {
  float seed = floor(room.z / 100.0), width = room.z - 100.0 * seed, near = 1.0 - smoothstep(40.0, 80.0, length(p - eye));
  vec3 building = floor(seedPos / 7.0), cell = vec3(seed, type, 3.0) + fract(building * 0.013) * 97.0;
  float share = u_lit * (0.3 + 1.4 * bw_hash(building + 9.0)), h = bw_hash(cell + 5.3);
  float lit = step(bw_hash(cell + 1.7), share) * step(bw_hash(cell + 4.4), u_night * 1.05) * step(0.01, u_night);
  vec3 lamp = bw_lampColour(h) * 1.3 * (0.8 + 0.5 * bw_hash(cell + 8.1)) * lit;
  vec3 tint = mix(vec3(1.0), vec3(0.85) + 0.3 * vec3(bw_hash(cell + 11.0), bw_hash(cell + 12.0), bw_hash(cell + 13.0)), 0.6);
  float day = (type > 3.5 ? 0.13 : 0.08) * (1.0 - u_night);          // barely visible by day; offices a little more
  vec3 inside = vec3(0.42);                                          // far away: the room's average
  if (near > 0.0) inside = mix(inside, bw_homeRoom(atlas, type, p, eye, room.xy, vec2(width, room.w), step(0.5, bw_hash(cell + 2.9))), near);
  inside = mix(vec3(0.42), inside, mix(1.0, min(u_see, 1.0), u_night));   // less see-through at night: detail melts into a glow
  light = inside * tint * (lamp + day);
  float c = bw_hash(cell + 7.7);
  cover = vec4(0.0);
  if (c < 0.25) {                                                    // blind, lowered part of the way
    float foot = room.w * (0.35 + 0.4 * bw_hash(cell + 9.9)), slat = abs(fract(room.y / 0.05) - 0.5) * 2.0;
    cover = vec4(vec3(0.34, 0.33, 0.30) * mix(0.9, 0.7 + 0.3 * slat, near), step(foot, room.y));
  } else if (c < 0.40) {                                             // sheer curtain across the whole window
    float fold = 0.5 + 0.5 * sin(room.x * 42.0 + 2.0 * sin(room.x * 9.0 + seed));
    cover = vec4(vec3(0.33, 0.325, 0.31) * mix(0.85, 0.7 + 0.3 * fold, near), 0.85);
  }
  light = mix(light, cover.rgb * 1.5 * lamp, cover.a);               // lit from behind
}
void bw_glass(sampler2D atlas, float haveAtlas, vec3 p, vec2 uv, float kind, vec4 room, vec3 seedPos, vec3 eye, vec3 facing,
              inout vec3 diffuse, inout float rough, inout float metal, inout vec3 emissive) {
  float glass = kind < 1.5 ? bw_panes(uv) : 1.0, type = floor(fract(kind) * 10.0 + 0.5);
  vec3 light = vec3(0.0), spare = vec3(0.0);
  vec4 cover = vec4(0.0);
  if (kind > 3.5) {                                                  // a shop: less than before by day, so its glass still reads
    if (room.z > 0.5 && haveAtlas > 0.5) bw_modelledShop(atlas, p, eye, room, kind, spare, light);
    else bw_shopfront(p, uv, kind, seedPos, eye, spare, light);
    light *= mix(0.65, 1.0, u_night);
  } else if (type > 0.5 && room.z > 0.5 && haveAtlas > 0.5) {
    bw_behindWindow(atlas, p, type, room, seedPos, eye, light, cover);
  } else {
    bw_glazing(p, uv, 2.0, seedPos, eye, spare, light);              // no room given: lit rooms as before
  }
  float away = 1.0 - clamp(abs(dot(facing, normalize(eye - p))), 0.0, 1.0);
  light *= mix(u_see, 1.0, u_night);                                 // less see-through by day; lit rooms keep their light
  light *= 0.87 * (1.0 - pow(away, 5.0));                            // at flat angles the sky wins
  // A dark mirror: no colour of its own, reflects 13 % straight on and all of it at flat angles.
  diffuse = mix(diffuse, mix(vec3(0.125, 0.135, 0.14) * u_mirror, cover.rgb, cover.a), glass);
  rough = mix(rough, 0.08, glass);
  metal = mix(metal, 1.0 - cover.a, glass);
  emissive += light * glass;
}`;
